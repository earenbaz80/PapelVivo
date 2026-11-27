#!/usr/bin/env bun
/**
 * Flujo reproducible de release Android.
 *
 * Delega en `scripts/build-apks.mjs --build`, que ejecuta exactamente:
 *   1. `bun run --bun cap:sync`
 *   2. `./gradlew bundleRelease --no-daemon --rerun-tasks`
 *   3. `bundletool build-apks` firmado con la clave de subida
 *   4. Validación de manifiesto, splits, firma JAR y huella
 *
 * Al terminar imprime fecha, tamaño y SHA-256 de `dist/index.html`, del AAB y
 * del `.apks`, y falla si los artefactos no son posteriores a su entrada. Así
 * se detectan AAB o `.apks` viejos aunque la validación interna haya pasado.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SOURCE = path.join(ROOT, 'dist/index.html');
const AAB = path.join(ROOT, 'android/app/build/outputs/bundle/release/app-release.aab');
const APKS = path.join(ROOT, 'android/app/build/outputs/bundletool/papelvivo.apks');

function runPipeline() {
  console.log('→ Flujo release Android: cap:sync + AAB + .apks + validación');
  const result = spawnSync('bun', ['scripts/build-apks.mjs', '--build'], {
    cwd: ROOT,
    stdio: 'inherit',
    maxBuffer: 64 * 1024 * 1024,
  });

  if (result.error) {
    throw new Error(`No se pudo ejecutar build-apks: ${result.error.message}`);
  }
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
    return false;
  }
  return true;
}

function artifactInfo(file, label) {
  if (!fs.existsSync(file)) {
    throw new Error(`No se generó ${label}: ${path.relative(ROOT, file)}`);
  }
  const stat = fs.statSync(file);
  const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  return {
    label,
    path: path.relative(ROOT, file),
    date: new Date(stat.mtimeMs).toISOString(),
    bytes: stat.size,
    hash,
  };
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} B`;
}

function printArtifactTable(artifacts) {
  console.log('\nArtefactos de release');
  for (const artifact of artifacts) {
    console.log(`  ${artifact.label}`);
    console.log(`    ruta:   ${artifact.path}`);
    console.log(`    fecha:  ${artifact.date}`);
    console.log(`    tamaño: ${formatBytes(artifact.bytes)} (${artifact.bytes} bytes)`);
    console.log(`    sha256: ${artifact.hash}`);
  }
}

function checkFreshness(label, newer, older) {
  const ok = newer.date >= older.date;
  if (ok) {
    console.log(`✔ ${label}: ${newer.date} >= ${older.date}`);
  } else {
    console.error(`✖ ${label}: ${newer.date} es anterior a ${older.date}`);
    process.exitCode = 1;
  }
}

function main() {
  if (!runPipeline()) return;

  const source = artifactInfo(SOURCE, 'dist/index.html');
  const aab = artifactInfo(AAB, 'AAB de release');
  const apks = artifactInfo(APKS, '.apks de release');

  printArtifactTable([source, aab, apks]);
  console.log('\nControl de frescura');
  checkFreshness('AAB posterior a dist/index.html', aab, source);
  checkFreshness('.apks posterior al AAB', apks, aab);

  if (process.exitCode) {
    console.error('\n✖ Hay artefactos viejos o faltantes.');
    return;
  }
  console.log('\n✔ Release Android reproducible y con artefactos actualizados.');
}

try {
  main();
} catch (error) {
  console.error(`✖ ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
