#!/usr/bin/env bun
/**
 * Comprueba que los enlaces internos de RUNBOOK.md apunten a archivos y anclas
 * que existen de verdad. Las anclas se calculan con la misma regla que usa
 * GitHub al renderizar un heading, así que un renombre de sección en el README
 * rompe el chequeo en vez de dejar un enlace muerto.
 *
 *   bun scripts/check-doc-links.mjs
 *   bun scripts/check-doc-links.mjs RUNBOOK.md
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dir, '..');
const relative = process.argv[2] ?? 'RUNBOOK.md';
const file = path.resolve(ROOT, relative);

if (!fs.existsSync(file)) {
  console.error(`✖ No existe ${relative}`);
  process.exit(1);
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

const markdown = readMarkdown(file);
const links = [...markdown.matchAll(/\[([^\]]*)\]\(([^)\s]+)\)/g)].map((match) => ({
  text: match[1],
  target: match[2],
}));

const failures = [];
let checked = 0;

for (const link of links) {
  if (/^(https?:|mailto:|tel:)/i.test(link.target)) continue;

  const [rawPath, anchor] = link.target.split('#');
  const target = rawPath === '' ? file : path.resolve(path.dirname(file), rawPath);

  if (!fs.existsSync(target)) {
    failures.push(`${link.target}: no existe ${path.relative(ROOT, target)}`);
    continue;
  }

  if (anchor && target.endsWith('.md')) {
    const anchors = anchorsOf(readMarkdown(target));
    if (!anchors.has(anchor)) {
      failures.push(`${link.target}: el ancla «${anchor}» no está en ${path.relative(ROOT, target)}`);
      continue;
    }
  }
  checked += 1;
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`✖ ${relative} → ${failure}`);
  console.error(`\n${failures.length} enlace(s) roto(s) en ${relative}.`);
  process.exit(1);
}

console.log(`Enlaces de ${relative}: ${checked} apuntan a archivos y anclas existentes.`);
