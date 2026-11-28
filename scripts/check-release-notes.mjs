#!/usr/bin/env bun
/**
 * Comprueba que exista `notas-release-v<versión>.md`, el cuerpo del release, y
 * que el tag local `v<versión>` lleve exactamente ese mismo texto.
 *
 *   bun scripts/check-release-notes.mjs
 *
 * `scripts/publish-release.sh` aborta si el archivo de la versión del tag no
 * está, pero eso se descubre en el runner, después de crear el tag. Este
 * chequeo lo adelanta a `verify`: la versión sale de `package.json`, así que
 * falta el archivo o no cuadra con el tag que se va a empujar.
 *
 * Además, el workflow hace checkout del tag, no de `main`, y el cuerpo del
 * release es la nota *de ese árbol*. Por eso lo que se exige es el texto, no
 * la posición del tag: si el tag quedó atrás de HEAD pero la nota es la misma,
 * el release sale con el cuerpo correcto y sólo se avisa; se falla cuando el
 * tag no trae el archivo o cuando su nota difiere de la copia de trabajo,
 * porque ahí sí el release publicaría un texto viejo.
 *
 * Sin red y sin `gh`: sólo mira el repositorio.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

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

/** Salida de `git` o null si falla (sin git, sin repositorio, sin el objeto). */
function git(args) {
  const result = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  if (result.error || result.status !== 0) return null;
  return result.stdout;
}

/** Qué lleva el tag para esa nota: ausente el tag, falta el archivo, o texto. */
function readTagNotes(tag, name) {
  const commit = git(['rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`]);
  if (commit === null) return { state: 'absent' };
  const sha = commit.trim();
  const blob = git(['cat-file', 'blob', `${tag}:${name}`]);
  if (blob === null) return { state: 'missing', sha };
  return { state: 'present', body: blob, sha };
}

const short = (sha) => sha.slice(0, 7);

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
  console.error('  Escribilo en la raíz del repositorio y commiteálo en el commit del tag:');
  console.error('  publish-release.sh lo usa con --notes-file y se detiene si no está.');
  process.exit();
}

const body = fs.readFileSync(notesPath, 'utf8');
if (body.trim() === '') {
  fail(`${notesName} está vacío`, 'el release saldría sin notas');
  process.exit();
}

const tag = `v${version}`;
const tagNotes = readTagNotes(tag, notesName);
const head = git(['rev-parse', 'HEAD']);
// Commit atrás no es cuerpo viejo: el cuerpo es la nota del tag. Si el texto
// coincide, el release publica lo correcto y esto es sólo un aviso.
if (tagNotes.sha && head && tagNotes.sha !== head.trim()) {
  console.warn(
    `⚠ El tag ${tag} no apunta a HEAD (${short(tagNotes.sha)} · HEAD ${short(head.trim())}): ` +
      'el release sale del árbol del tag; las notas coinciden.'
  );
}

if (tagNotes.state === 'missing') {
  fail(`El tag ${tag} no incluye ${notesName}`, 'el release del tag saldría sin cuerpo');
  console.error(`  El workflow hace checkout de ${tag}: commiteá la nota y mové el tag ahí.`);
  process.exit();
}

if (tagNotes.state === 'present' && tagNotes.body !== body) {
  fail(
    `El tag ${tag} tiene otra versión de ${notesName}`,
    'el release publicaría el texto del tag, no el del árbol'
  );
  console.error('  Commiteá la nota y repuntá el tag al commit nuevo:');
  console.error(`  git tag -f -a ${tag} -m "PapelVivo ${version}" <commit>`);
  process.exit();
}

const lines = body.trim().split('\n').length;
const sections = body.split('\n').filter((line) => line.startsWith('## ')).length;
const tagNote = tagNotes.state === 'present' ? `, igual al tag ${tag}` : '';
console.log(
  `✔ Notas del release: ${notesName} (v${version}, ${lines} líneas, ${sections} secciones${tagNote})`
);
