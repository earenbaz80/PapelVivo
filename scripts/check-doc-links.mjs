#!/usr/bin/env bun
/**
 * Comprueba que los enlaces internos de la documentación apunten a archivos y
 * anclas que existen de verdad. Las anclas se calculan con la misma regla que
 * usa GitHub al renderizar un heading, así que renombrar una sección rompe el
 * chequeo en vez de dejar un enlace muerto.
 *
 *   bun scripts/check-doc-links.mjs              # README.md y RUNBOOK.md
 *   bun scripts/check-doc-links.mjs RUNBOOK.md   # sólo los que se indiquen
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dir, '..');
const DEFAULT_FILES = ['README.md', 'RUNBOOK.md'];

const requested = process.argv.slice(2).filter((arg) => !arg.startsWith('-'));
const files = (requested.length > 0 ? requested : DEFAULT_FILES).map((name) => ({
  relative: name,
  absolute: path.resolve(ROOT, name),
}));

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

const failures = [];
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

    if (!fs.existsSync(resolved)) {
      failures.push(`${file.relative} → ${target}: no existe ${path.relative(ROOT, resolved)}`);
      continue;
    }

    if (anchor && resolved.endsWith('.md')) {
      const anchors = anchorsOf(readMarkdown(resolved));
      if (!anchors.has(anchor)) {
        failures.push(
          `${file.relative} → ${target}: el ancla «${anchor}» no está en ${path.relative(ROOT, resolved)}`
        );
        continue;
      }
    }
    checked += 1;
  }

  summary.push(`${file.relative}: ${checked}`);
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`✖ ${failure}`);
  console.error(`\n${failures.length} enlace(s) roto(s) en la documentación.`);
  process.exit(1);
}

console.log(`Enlaces internos revisados (${summary.join(', ')}): todos apuntan a archivos y anclas existentes.`);
