#!/usr/bin/env bun
/**
 * Verifica que los artefactos compilados estén al día con el código fuente.
 *
 *   bun scripts/check-artifacts.mjs
 *   bun scripts/check-artifacts.mjs --json
 *
 * Compara la fecha de modificación del fuente más nuevo (src/, public/, build/ y
 * los archivos de configuración de la raíz) con la de cada artefacto publicado:
 * dist, sites/app, ios/App/App/public y android/app/src/main/assets/public.
 *
 * El artefacto se fecha por su index.html, que se escribe en cada build. Si el
 * directorio no existe, se omite: no hay nada que publicar ni nada desfasado.
 *
 * Además comprueba que el bundle referenciado desde index.html exista, para
 * detectar copias incompletas.
 *
 * `package.json` no se compara por fecha: el build deja en `dist/` el recorte de
 * los campos que sí pueden cambiar un artefacto (`build/buildInputs.ts`) y acá
 * se compara ese contenido con el de ahora. Tocar sólo `scripts` no marca nada
 * como viejo; cambiar la versión o una dependencia sí, y el aviso dice cuál.
 * Un artefacto sin ese registro no se puede comparar por contenido: se avisa y
 * deja de mirar la fecha de `package.json`, que era el falso positivo.
 */
import { readdir, stat, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { BUILD_INPUTS_FILE, buildInputsOf, changedInputs } from '../build/buildInputs.ts';

const ROOT = process.cwd();
const SOURCE_DIRS = ['src', 'public', 'build'];
// `package.json` no está acá a propósito: se compara por contenido, campo por
// campo, más abajo. Su fecha cambia cuando se toca un script, y eso no entra en
// ningún artefacto.
const SOURCE_FILES = [
  'index.html',
  'vite.config.ts',
  'tsconfig.json',
  'capacitor.config.ts',
];
const ARTIFACTS = [
  { label: 'dist', dir: 'dist' },
  { label: 'sites/app', dir: 'sites/app' },
  { label: 'iOS', dir: 'ios/App/App/public' },
  { label: 'Android', dir: 'android/app/src/main/assets/public' },
];

// Margen para sistemas de archivos con marcas de tiempo de baja resolución:
// un build no debe marcarse como viejo por escribir fuente en el mismo segundo.
const SLACK_MS = 1000;
const MAX_LISTED = 5;

// Rechazos del hosting al publicar `sites/app`: un `_redirects` con catch-all en
// modo SPA forma un bucle que Cloudflare rechaza (error 100324), y los
// originales de `dist/src/assets/images` (4,9 MiB) empujan el paquete por encima
// del límite de subida. Los dos aparecen cuando alguien arma `sites/app` con
// `rsync` de `dist` en vez de `sites/prepare.py`.
const DEPLOY_DIR = 'sites/app';
const DEPLOY_MAX_BYTES = 10 * 1024 * 1024;
const IMAGES_SUBDIR = 'src/assets/images';
const IMAGE_MAX_BYTES = 512 * 1024;

const asJson = process.argv.slice(2).includes('--json');

async function walk(dir, files) {
  let entries;
  try {
    entries = await readdir(path.join(ROOT, dir), { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walk(rel, files);
    } else if (entry.isFile()) {
      files.push(rel);
    }
  }
}

async function newestSource() {
  const files = [...SOURCE_FILES];
  for (const dir of SOURCE_DIRS) await walk(dir, files);

  let newest = { file: null, mtime: 0 };
  await Promise.all(
    files.map(async (file) => {
      try {
        const info = await stat(path.join(ROOT, file));
        if (info.mtimeMs > newest.mtime) newest = { file, mtime: info.mtimeMs };
      } catch {
        // Archivo declarado que no existe: no aporta fecha.
      }
    })
  );
  return newest;
}

/** Archivos de fuente más nuevos que `since`, del más nuevo al más viejo. */
async function sourcesAfter(since) {
  const files = [...SOURCE_FILES];
  for (const dir of SOURCE_DIRS) await walk(dir, files);

  const newer = [];
  for (const file of files) {
    try {
      const info = await stat(path.join(ROOT, file));
      if (info.mtimeMs > since) newer.push({ file, mtime: info.mtimeMs });
    } catch {
      // Ignorado arriba.
    }
  }
  newer.sort((a, b) => b.mtime - a.mtime);
  return newer;
}

/** Referencias a /assets/... dentro del index.html del artefacto. */
function assetRefs(html) {
  const refs = new Set();
  const re = /(?:src|href)="(\/assets\/[^"]+)"/g;
  let match;
  while ((match = re.exec(html)) !== null) refs.add(match[1]);
  return [...refs];
}

/** Recorte de `package.json` que dejó el build, o null si el artefacto no lo trae. */
async function readBuiltInputs(dir) {
  const file = path.join(dir, BUILD_INPUTS_FILE);
  if (!existsSync(file)) return null;
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8'));
    return parsed && typeof parsed.package === 'object' && parsed.package !== null
      ? parsed.package
      : null;
  } catch {
    return null;
  }
}

async function checkArtifact(artifact, source, currentInputs) {
  const dir = path.join(ROOT, artifact.dir);
  const indexPath = path.join(dir, 'index.html');
  const result = { label: artifact.label, dir: artifact.dir, state: 'absent' };

  if (!existsSync(indexPath)) return result;

  const index = await stat(indexPath);
  result.mtime = new Date(index.mtimeMs).toISOString();
  result.state = 'current';

  const built = await readBuiltInputs(dir);
  result.inputs = built ? 'checked' : 'unknown';
  if (built) {
    const changed = changedInputs(built, currentInputs);
    if (changed.length > 0) {
      result.state = 'stale';
      result.inputsChanged = changed;
    }
  }

  const stale = source.mtime > index.mtimeMs + SLACK_MS;
  if (stale) {
    result.state = 'stale';
    const newer = await sourcesAfter(index.mtimeMs + SLACK_MS);
    result.newer = newer.slice(0, MAX_LISTED).map((entry) => entry.file);
    result.newerCount = newer.length;
  }

  const html = await readFile(indexPath, 'utf8');
  const missing = assetRefs(html).filter(
    (ref) => !existsSync(path.join(dir, ref))
  );
  if (missing.length > 0) {
    result.state = result.state === 'stale' ? 'stale' : 'broken';
    result.missing = missing;
  }

  return result;
}

async function hashOf(file) {
  return crypto.createHash('sha256').update(await readFile(file)).digest('hex');
}

async function dirBytes(dir) {
  const entries = await readdir(path.join(ROOT, dir), { withFileTypes: true });
  let total = 0;
  for (const entry of entries) {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) total += await dirBytes(rel);
    else if (entry.isFile()) total += (await stat(path.join(ROOT, rel))).size;
  }
  return total;
}

/**
 * Comprueba que `sites/app` sea salida de `sites/prepare.py` y no un copia de
 * `dist`: sin `_redirects`, sin imágenes a tamaño completo y dentro del límite
 * de subida. Si no se preparó, el deploy falla con 100324.
 */
async function checkDeployCopy() {
  const deployPath = path.join(ROOT, DEPLOY_DIR);
  if (!existsSync(path.join(deployPath, 'index.html'))) return null;

  const problems = [];

  if (existsSync(path.join(deployPath, '_redirects'))) {
    problems.push('_redirects presente: Cloudflare rechaza el upload con 100324');
  }

  const imagesPath = path.join(deployPath, IMAGES_SUBDIR);
  if (existsSync(imagesPath)) {
    for (const name of (await readdir(imagesPath)).sort()) {
      const file = path.join(imagesPath, name);
      const info = await stat(file).catch(() => null);
      if (!info || !info.isFile()) continue;

      const original = path.join(ROOT, 'dist', IMAGES_SUBDIR, name);
      // El arte vectorial viaja tal cual: `sites/prepare.py` no lo reescala, así
      // que la copia idéntica a dist es lo esperado y no un paquete sin preparar.
      const isVector = name.toLowerCase().endsWith('.svg');
      const isCopy =
        !isVector &&
        existsSync(original) &&
        (await stat(original)).size === info.size &&
        (await hashOf(original)) === (await hashOf(file));

      if (isCopy) {
        problems.push(`${IMAGES_SUBDIR}/${name} es el original de dist, sin reducir`);
      } else if (info.size > IMAGE_MAX_BYTES) {
        problems.push(
          `${IMAGES_SUBDIR}/${name} pesa ${(info.size / 1024).toFixed(0)} KiB (tope ${IMAGE_MAX_BYTES / 1024} KiB)`
        );
      }
    }
  }

  const bytes = await dirBytes(DEPLOY_DIR);
  if (bytes > DEPLOY_MAX_BYTES) {
    problems.push(
      `el paquete pesa ${(bytes / 1048576).toFixed(2)} MiB (tope ${DEPLOY_MAX_BYTES / 1048576} MiB)`
    );
  }

  return { label: `${DEPLOY_DIR} listo para publicar`, problems, bytes };
}

const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
const currentInputs = buildInputsOf(pkg);

const source = await newestSource();
const artifacts = [];
for (const artifact of ARTIFACTS) {
  artifacts.push(await checkArtifact(artifact, source, currentInputs));
}

const deploy = await checkDeployCopy();

const failures = artifacts.filter(
  (artifact) => artifact.state === 'stale' || artifact.state === 'broken'
);
const deployFailed = Boolean(deploy && deploy.problems.length > 0);

if (asJson) {
  console.log(
    JSON.stringify(
      {
        source: {
          file: source.file,
          mtime: source.mtime ? new Date(source.mtime).toISOString() : null,
        },
        artifacts,
        deploy,
        ok: failures.length === 0 && !deployFailed,
      },
      null,
      2
    )
  );
} else {
  const when = source.mtime
    ? `fuente más nueva: ${source.file} (${new Date(source.mtime).toISOString()})`
    : 'sin fuentes';
  console.log(when);
  for (const artifact of artifacts) {
    if (artifact.state === 'absent') {
      console.log(`· ${artifact.label}: no existe, se omite`);
    } else if (artifact.state === 'stale') {
      if (artifact.inputsChanged) {
        console.log(
          `✗ ${artifact.label}: package.json cambió en ${artifact.inputsChanged.join(', ')} desde el build; reconstruye antes de publicar`
        );
      }
      if (artifact.newer) {
        const list = artifact.newer.join(', ');
        const rest =
          artifact.newerCount > MAX_LISTED
            ? ` (+${artifact.newerCount - MAX_LISTED} más)`
            : '';
        console.log(
          `✗ ${artifact.label}: más viejo que ${list}${rest}; reconstruye antes de publicar`
        );
      }
    } else if (artifact.state === 'broken') {
      console.log(
        `✗ ${artifact.label}: falta ${artifact.missing.join(', ')} referenciado en index.html`
      );
    } else {
      const note =
        artifact.inputs === 'unknown'
          ? ' — sin registro de package.json: reconstruí una vez para compararlo'
          : '';
      console.log(`✓ ${artifact.label}: al día (${artifact.mtime})${note}`);
    }
  }
  if (deploy) {
    if (deployFailed) {
      for (const problem of deploy.problems) {
        console.log(`✗ ${DEPLOY_DIR}: ${problem}`);
      }
      console.log(`  armalo con: bun run sites:app (usa sites/prepare.py)`);
    } else {
      console.log(
        `✓ ${deploy.label}: ${(deploy.bytes / 1048576).toFixed(2)} MiB, sin _redirects ni originales`
      );
    }
  }

  const total = failures.length + (deployFailed ? 1 : 0);
  console.log(
    total === 0
      ? '\nArtefactos al día y paquete de publicación limpio.'
      : `\n${total} comprobación(es) de artefactos fallida(s).`
  );
}

process.exit(failures.length === 0 && !deployFailed ? 0 : 1);
