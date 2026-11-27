#!/usr/bin/env bun
/**
 * Comprueba que `docs/` —la copia que publica GitHub Pages— coincide con lo que
 * genera `scripts/build-privacy-page.mjs` desde `src/i18n/privacyContent.ts`.
 *
 *   bun scripts/check-privacy-docs.mjs
 *   bun scripts/check-privacy-docs.mjs --dir docs
 *
 * Genera en un directorio temporal (no toca `docs/`) y compara archivo por
 * archivo. Falla si falta alguno, si sobra una traducción que ya no existe en el
 * contenido o si el HTML cambió sin regenerar, que es cómo la política publicada
 * se desincroniza del texto de la app.
 */
import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dir, '..');
const args = process.argv.slice(2);
const dirIndex = args.indexOf('--dir');
const targetArg = dirIndex === -1 ? 'docs' : args[dirIndex + 1];
if (!targetArg) {
  console.error('--dir necesita un valor');
  process.exit(1);
}
const target = path.resolve(ROOT, targetArg);
const GENERATOR = 'scripts/build-privacy-page.mjs';

/** Rutas que administra el generador dentro de la carpeta publicada. */
function isOwned(relative) {
  return relative === 'index.html' || relative === '.nojekyll' || relative.startsWith('privacidad/');
}

async function walk(base, prefix = '') {
  const entries = await readdir(path.join(base, prefix), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await walk(base, relative)));
    } else if (entry.isFile()) {
      files.push(relative);
    }
  }
  return files;
}

async function exists(file) {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

const temp = await mkdtemp(path.join(tmpdir(), 'papelvivo-privacy-'));
try {
  const generated = spawnSync('bun', [GENERATOR, '--out', temp], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  if (generated.status !== 0) {
    console.error(`✗ ${GENERATOR} falló; no se puede comparar nada.`);
    console.error((generated.stderr || generated.stdout || '').trim());
    process.exit(1);
  }

  const expected = (await walk(temp)).sort();
  const missing = [];
  const different = [];

  for (const file of expected) {
    const published = path.join(target, file);
    if (!(await exists(published))) {
      missing.push(file);
      continue;
    }
    const [fresh, current] = await Promise.all([readFile(path.join(temp, file)), readFile(published)]);
    if (!fresh.equals(current)) different.push(file);
  }

  const extra = (await exists(target))
    ? (await walk(target)).filter((file) => isOwned(file) && !expected.includes(file)).sort()
    : [];

  if (missing.length === 0 && different.length === 0 && extra.length === 0) {
    const relative = path.relative(ROOT, target) || '.';
    console.log(`Política publicada al día: ${expected.length} archivos de ${relative}/ coinciden con el generador.`);
    process.exit(0);
  }

  const relative = path.relative(ROOT, target) || '.';
  console.error(`✗ ${relative}/ no coincide con ${GENERATOR}:`);
  if (missing.length > 0) console.error(`  faltan ${missing.length}: ${missing.slice(0, 6).join(', ')}`);
  if (different.length > 0) console.error(`  distintos ${different.length}: ${different.slice(0, 6).join(', ')}`);
  if (extra.length > 0) console.error(`  sobran ${extra.length}: ${extra.slice(0, 6).join(', ')}`);
  console.error(`\nRegenerá y commiteá:\n  bun ${GENERATOR} --out ${relative}`);
  process.exit(1);
} finally {
  await rm(temp, { recursive: true, force: true });
}
