#!/usr/bin/env bun
/**
 * Comprueba que exista `notas-release-v<versión>.md`, el cuerpo del release.
 *
 *   bun scripts/check-release-notes.mjs
 *
 * `scripts/publish-release.sh` aborta si el archivo de la versión del tag no
 * está, pero eso se descubre en el runner, después de crear el tag. Este
 * chequeo lo adelanta a `verify`: la versión sale de `package.json`, así que
 * falta el archivo o no cuadra con el tag que se va a empujar.
 *
 * Sin red y sin `gh`: sólo mira el repositorio.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dir, '..');

/**
 * Resuelve un archivo del repositorio por ruta absoluta o relativa: en rutas
 * con tildes o guiones en otra normalización Unicode, la absoluta armada desde
 * el módulo puede no abrir aunque el archivo esté donde corresponde.
 */
function findInRepo(name) {
  const candidates = [name, path.join(ROOT, name), path.join(process.cwd(), name)];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

function fail(message, detail) {
  console.error(`✖ ${message}${detail ? `: ${detail}` : ''}`);
  process.exitCode = 1;
}

const pkgPath = findInRepo('package.json');
if (!pkgPath) {
  fail('No se encontró package.json', 'el chequeo corre desde el repositorio');
  process.exit();
}

const { version } = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
if (typeof version !== 'string' || version.trim() === '') {
  fail('package.json no declara "version"');
  process.exit();
}

const notesName = `notas-release-v${version}.md`;
const notesPath = findInRepo(notesName);
if (!notesPath) {
  fail(`Falta ${notesName}`, `es el cuerpo del release v${version}`);
  console.error('  Escribilo en la raíz del repositorio y commiteálo antes de crear el tag:');
  console.error('  publish-release.sh lo usa con --notes-file y se detiene si no está.');
  process.exit();
}

const body = fs.readFileSync(notesPath, 'utf8');
if (body.trim() === '') {
  fail(`${notesName} está vacío`, 'el release saldría sin notas');
  process.exit();
}

const lines = body.trim().split('\n').length;
const sections = body.split('\n').filter((line) => line.startsWith('## ')).length;
console.log(
  `✔ Notas del release: ${notesName} (v${version}, ${lines} líneas, ${sections} secciones)`
);
