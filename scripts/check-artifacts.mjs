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
 */
import { readdir, stat, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SOURCE_DIRS = ['src', 'public', 'build'];
const SOURCE_FILES = [
  'index.html',
  'vite.config.ts',
  'tsconfig.json',
  'package.json',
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

async function checkArtifact(artifact, source) {
  const dir = path.join(ROOT, artifact.dir);
  const indexPath = path.join(dir, 'index.html');
  const result = { label: artifact.label, dir: artifact.dir, state: 'absent' };

  if (!existsSync(indexPath)) return result;

  const index = await stat(indexPath);
  result.mtime = new Date(index.mtimeMs).toISOString();
  result.state = 'current';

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

const source = await newestSource();
const artifacts = [];
for (const artifact of ARTIFACTS) {
  artifacts.push(await checkArtifact(artifact, source));
}

const failures = artifacts.filter(
  (artifact) => artifact.state === 'stale' || artifact.state === 'broken'
);

if (asJson) {
  console.log(
    JSON.stringify(
      {
        source: {
          file: source.file,
          mtime: source.mtime ? new Date(source.mtime).toISOString() : null,
        },
        artifacts,
        ok: failures.length === 0,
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
      const list = artifact.newer.join(', ');
      const rest =
        artifact.newerCount > MAX_LISTED
          ? ` (+${artifact.newerCount - MAX_LISTED} más)`
          : '';
      console.log(
        `✗ ${artifact.label}: más viejo que ${list}${rest}; reconstruye antes de publicar`
      );
    } else if (artifact.state === 'broken') {
      console.log(
        `✗ ${artifact.label}: falta ${artifact.missing.join(', ')} referenciado en index.html`
      );
    } else {
      console.log(`✓ ${artifact.label}: al día (${artifact.mtime})`);
    }
  }
  console.log(
    failures.length === 0
      ? '\nArtefactos al día.'
      : `\n${failures.length} artefacto(s) desfasado(s) o incompleto(s).`
  );
}

process.exit(failures.length === 0 ? 0 : 1);
