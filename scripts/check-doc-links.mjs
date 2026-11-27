#!/usr/bin/env bun
/**
 * Comprueba que los enlaces internos de la documentación apunten a archivos y
 * anclas que existen de verdad. Las anclas se calculan con la misma regla que
 * usa GitHub al renderizar un heading, así que renombrar una sección rompe el
 * chequeo en vez de dejar un enlace muerto.
 *
 *   bun scripts/check-doc-links.mjs              # todos los .md versionados
 *   bun scripts/check-doc-links.mjs RUNBOOK.md   # sólo los que se indiquen
 *
 * Un enlace a una ruta ignorada por git (por ejemplo `play-store/ficha/`, que
 * se genera en local) no falla: avisa. Así el chequeo distingue «roto» de
 * «existe sólo en tu máquina».
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dir, '..');

/** Los .md que git versiona: la lista no envejece cuando se agrega un doc. */
function versionedMarkdown() {
  const result = spawnSync('git', ['ls-files', '-z', '--', '*.md'], { cwd: ROOT, encoding: 'utf8' });
  if (result.status !== 0) return ['README.md', 'RUNBOOK.md'];
  return result.stdout.split('\0').filter(Boolean).sort();
}

/** ¿La ruta está en .gitignore? (no se puede chequear fuera del repo) */
function isIgnored(absolute) {
  const relative = path.relative(ROOT, absolute);
  if (!relative || relative.startsWith('..')) return false;
  const result = spawnSync('git', ['check-ignore', '-q', '--', relative], { cwd: ROOT });
  return result.status === 0;
}

/** Ancla que genera GitHub para un heading: minúsculas, sin puntuación, guiones. */
function slugify(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-');
}

/** Anclas de un Markdown, con el sufijo -1, -2 que agrega GitHub a los repetidos. */
function anchorsOf(markdown) {
  const seen = new Map();
  const anchors = new Set();
  for (const match of markdown.matchAll(/^#{1,6}[ \t]+(.+?)[ \t]*$/gm)) {
    const base = slugify(match[1]);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }
  return anchors;
}

const cache = new Map();
function readMarkdown(target) {
  if (!cache.has(target)) cache.set(target, fs.readFileSync(target, 'utf8'));
  return cache.get(target);
}

const requested = process.argv.slice(2).filter((arg) => !arg.startsWith('-'));
const files = (requested.length > 0 ? requested : versionedMarkdown()).map((name) => ({
  relative: name,
  absolute: path.resolve(ROOT, name),
}));

const failures = [];
const warnings = [];
const summary = [];

for (const file of files) {
  if (!fs.existsSync(file.absolute)) {
    failures.push(`${file.relative}: el archivo no existe`);
    continue;
  }

  const markdown = readMarkdown(file.absolute);
  const links = [...markdown.matchAll(/\[([^\]]*)\]\(([^)\s]+)\)/g)].map((match) => match[2]);
  let checked = 0;

  for (const target of links) {
    if (/^(https?:|mailto:|tel:)/i.test(target)) continue;

    const [rawPath, anchor] = target.split('#');
    const resolved = rawPath === '' ? file.absolute : path.resolve(path.dirname(file.absolute), rawPath);
    const relative = path.relative(ROOT, resolved) || '.';

    if (!fs.existsSync(resolved)) {
      if (isIgnored(resolved)) {
        warnings.push(`${file.relative} → ${target}: ${relative} está en .gitignore (sólo existe en local)`);
      } else {
        failures.push(`${file.relative} → ${target}: no existe ${relative}`);
      }
      continue;
    }

    if (isIgnored(resolved)) {
      warnings.push(`${file.relative} → ${target}: ${relative} está en .gitignore y no se publica con el repo`);
      checked += 1;
      continue;
    }

    if (anchor && resolved.endsWith('.md')) {
      const anchors = anchorsOf(readMarkdown(resolved));
      if (!anchors.has(anchor)) {
        failures.push(`${file.relative} → ${target}: el ancla «${anchor}» no está en ${relative}`);
        continue;
      }
    }
    checked += 1;
  }

  summary.push(`${file.relative}: ${checked}`);
}

for (const warning of warnings) console.warn(`⚠ ${warning}`);

if (failures.length > 0) {
  for (const failure of failures) console.error(`✖ ${failure}`);
  console.error(`\n${failures.length} enlace(s) roto(s) en la documentación.`);
  process.exit(1);
}

const warningNote = warnings.length > 0 ? ` ${warnings.length} aviso(s) por rutas en .gitignore.` : '';
console.log(
  `Enlaces internos revisados (${summary.join(', ')}): todos apuntan a archivos y anclas existentes.${warningNote}`
);
