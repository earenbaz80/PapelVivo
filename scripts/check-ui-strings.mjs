#!/usr/bin/env bun
/**
 * Verifica el contrato de textos `UIStrings` de la interfaz:
 *
 *   1. ninguna clave declarada queda sin uso en `src/`;
 *   2. ninguna clave declarada falta en algún idioma (es, en, de, fr, it, pt);
 *   3. cada clave lleva los mismos marcadores `{count}`/`{name}` en los seis
 *      idiomas, para que `fill()` no deje texto a medias en alguno.
 *
 *   bun scripts/check-ui-strings.mjs
 *   bun scripts/check-ui-strings.mjs --json
 *
 * Usos: se leen todos los fuentes de `src/` una sola vez y se buscan las claves
 * del contrato con tres reglas, que cubren las formas reales de acceso del
 * proyecto:
 *
 *   - propiedad: `ui.navHome`, `t?.impPage`, y el atajo `{ navHome }` detrás de
 *     `{` o `,` (mapas de objetos y props literales);
 *   - literal: `'navHome'`, `"navHome"` y `` `navHome` `` — es lo que alimenta
 *     los mapas `Record<..., keyof UIStrings>` que después se leen como
 *     `ui[MAPA[x]]` o `ui[propKey]`;
 *   - plantilla dinámica: cualquier plantilla con `${…}` se traduce a un patrón
 *     (`` `${prefix}Title` `` → `/^.*Title$/`) y cubre las claves que podría
 *     construir; los fragmentos concatenados con `+` quedan fuera (no se usan).
 *
 * El propio `translations.ts` se excluye: ahí toda clave coincide con su
 * declaración y con su valor, así que contaría como usada siempre.
 *
 * Ante la duda, la clave cuenta como usada. Una clave sin uso que igual aparece
 * como palabra suelta en el código (por ejemplo, una desestructuración partida
 * en varias líneas, que ninguna regla atribuye) no se propone borrar: se
 * informa aparte para revisarla a mano.
 *
 * Nunca modifica archivos; devuelve código de salida 1 si hay claves sin uso o
 * faltantes, para que la verificación falle antes de que se acumulen.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';

const ROOT = join(import.meta.dir, '..');
const SRC = join(ROOT, 'src');
const CONTRACT_FILE = join(SRC, 'i18n', 'translations.ts');
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs']);
const asJson = process.argv.includes('--json');

/** Archivos fuente del proyecto (no hay artefactos compilados dentro de src). */
function collectSourceFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...collectSourceFiles(full));
    else if (SOURCE_EXTENSIONS.has(extname(full))) files.push(full);
  }
  return files;
}

/** Claves declaradas en la interfaz `UIStrings`, con su línea. */
function readContractKeys(source) {
  const start = source.indexOf('export interface UIStrings {');
  if (start === -1) throw new Error('No se encontró `export interface UIStrings` en translations.ts');
  const bodyStart = source.indexOf('{', start) + 1;
  const bodyEnd = source.indexOf('\n}', bodyStart);
  if (bodyEnd === -1) throw new Error('No se pudo delimitar el cuerpo de `UIStrings`');

  const keys = [];
  const lines = source.slice(0, bodyEnd).split('\n');
  const firstBodyLine = source.slice(0, bodyStart).split('\n').length;
  for (let index = firstBodyLine - 1; index < lines.length; index += 1) {
    const match = /^\s*([A-Za-z_$][\w$]*)\??\s*:\s*[^;]+;/.exec(lines[index]);
    if (match) keys.push({ key: match[1], line: index + 1 });
  }
  return keys;
}

/**
 * Claves presentes en cada idioma de `TRANSLATIONS`, leídas de los bloques
 * `nombre: { … }`, con las claves y los marcadores `{nombre}` de cada valor.
 * Cada valor se corta en la clave siguiente, así que una traducción de dos
 * líneas conserva sus marcadores completos. Falla si un idioma queda sin
 * claves legibles, para no dar por bueno un archivo que el parser no entendió.
 */
function readTranslationKeys(source) {
  const anchor = 'const TRANSLATIONS: Record<AppLanguage, UIStrings> = {';
  const start = source.indexOf(anchor);
  if (start === -1) throw new Error('No se encontró `const TRANSLATIONS` en translations.ts');
  const body = source.slice(start);

  const languages = new Map();
  for (const match of body.matchAll(/^ {2}([a-z]{2}): \{$/gm)) {
    const lang = match[1];
    const from = match.index + match[0].length;
    const to = body.indexOf('\n  },', from);
    if (to === -1) throw new Error(`No se pudo delimitar el bloque del idioma «${lang}»`);
    const block = body.slice(from, to);
    const entries = [...block.matchAll(/^ {4}([A-Za-z_$][\w$]*)\s*:/gm)];
    const keys = new Map();
    entries.forEach((entry, index) => {
      const valueStart = entry.index + entry[0].length;
      const valueEnd = index + 1 < entries.length ? entries[index + 1].index : block.length;
      const placeholders = new Set();
      for (const found of block.slice(valueStart, valueEnd).matchAll(/\{(\w+)\}/g)) {
        placeholders.add(found[1]);
      }
      keys.set(entry[1], placeholders);
    });
    if (keys.size === 0) throw new Error(`El idioma «${lang}» no tiene claves legibles`);
    languages.set(lang, keys);
  }
  if (languages.size === 0) throw new Error('No se pudo leer ningún idioma de `TRANSLATIONS`');
  return languages;
}

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const contractSource = readFileSync(CONTRACT_FILE, 'utf8');
const contractKeys = readContractKeys(contractSource);
const languages = readTranslationKeys(contractSource);
const sources = collectSourceFiles(SRC)
  .filter((file) => file !== CONTRACT_FILE)
  .map((file) => readFileSync(file, 'utf8'));

// Una sola alternancia con todas las claves alimenta las tres reglas.
const keysPattern = contractKeys
  .map(({ key }) => escapeRegExp(key))
  .sort((a, b) => b.length - a.length)
  .join('|');
const propertyRule = new RegExp(`[.?]\\s*(${keysPattern})\\b|[{,]\\s*(${keysPattern})\\b`, 'g');
const literalRule = new RegExp(`(['"\`])(${keysPattern})\\1`, 'g');
const mentionRule = new RegExp(`\\b(?:${keysPattern})\\b`, 'g');

const used = new Set();
const templatePatterns = [];

for (const text of sources) {
  for (const match of text.matchAll(propertyRule)) used.add(match[1] ?? match[2]);
  for (const match of text.matchAll(literalRule)) used.add(match[2]);
  for (const [literal] of text.matchAll(/`[^`]*\$\{[^`]*`/g)) {
    const parts = literal.split(/\$\{[^}]*\}/).map(escapeRegExp);
    templatePatterns.push(new RegExp(`^${parts.join('.*')}$`));
  }
}

// Las plantillas dinámicas pueden producir cualquier clave compatible.
for (const pattern of templatePatterns) {
  for (const { key } of contractKeys) if (pattern.test(key)) used.add(key);
}

const mentioned = new Set();
for (const text of sources) for (const [key] of text.matchAll(mentionRule)) mentioned.add(key);

const unused = [];
const suspicious = [];
for (const entry of contractKeys) {
  if (used.has(entry.key)) continue;
  if (mentioned.has(entry.key)) suspicious.push(entry);
  else unused.push(entry);
}

// Cobertura: toda clave del contrato tiene que existir en cada idioma.
const coverage = [...languages.entries()].map(([lang, keys]) => ({
  lang,
  keys: keys.size,
  missing: contractKeys.filter(({ key }) => !keys.has(key)).map(({ key }) => key),
}));
const missingTotal = coverage.reduce((total, entry) => total + entry.missing.length, 0);

// Marcadores: la misma plantilla `{count}`/`{name}` en los seis idiomas, o
// `fill()` deja el texto a medias en alguno. Se compara contra el primer idioma.
const formatPlaceholders = (names) => (names.size > 0 ? [...names].sort().join(', ') : '—');
const [referenceLanguage, referenceKeys] = [...languages.entries()][0];
const placeholderIssues = [];
for (const [key, reference] of referenceKeys) {
  const variants = [];
  for (const [lang, keys] of languages) {
    const placeholders = keys.get(key);
    if (!placeholders) continue;
    const same =
      placeholders.size === reference.size && [...placeholders].every((name) => reference.has(name));
    if (!same) variants.push(`${lang}[${formatPlaceholders(placeholders)}]`);
  }
  if (variants.length > 0) {
    placeholderIssues.push({
      key,
      reference: `${referenceLanguage}[${formatPlaceholders(reference)}]`,
      variants,
    });
  }
}
placeholderIssues.sort((a, b) => a.key.localeCompare(b.key));

const sorted = (list) => [...list].sort((a, b) => a.key.localeCompare(b.key));
const result = {
  keys: contractKeys.length,
  used: contractKeys.length - unused.length,
  unused: sorted(unused),
  suspicious: sorted(suspicious),
  languages: Object.fromEntries(
    coverage.map(({ lang, keys, missing }) => [lang, { keys, missing }])
  ),
  placeholders: placeholderIssues,
};

if (asJson) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(
    `UIStrings: ${result.keys} claves declaradas, ${result.used} en uso, ${result.unused.length} sin uso.`
  );
  console.log(
    `Idiomas: ${coverage
      .map(({ lang, keys, missing }) => `${lang} ${keys}${missing.length ? ` (faltan ${missing.length})` : ''}`)
      .join(', ')}.`
  );
  if (result.unused.length > 0) {
    console.log('\nSin uso (eliminar del contrato y de los idiomas):');
    for (const entry of result.unused) console.log(`  · ${entry.key}  (translations.ts:${entry.line})`);
  }
  if (result.suspicious.length > 0) {
    console.log('\nMencionadas sin uso reconocible (revisar antes de borrar):');
    for (const entry of result.suspicious) console.log(`  · ${entry.key}  (translations.ts:${entry.line})`);
  }
  if (missingTotal > 0) {
    console.log('\nFaltan en algún idioma (agregarlas en cada idioma o quitarlas del contrato):');
    for (const { lang, missing } of coverage) {
      if (missing.length === 0) continue;
      console.log(`  · ${lang} (${missing.length}): ${missing.join(', ')}`);
    }
  }
  if (placeholderIssues.length > 0) {
    console.log('\nMarcadores distintos entre idiomas (mismos {nombre} en todos):');
    for (const issue of placeholderIssues) {
      console.log(`  · ${issue.key}  ${issue.reference} · ${issue.variants.join(' · ')}`);
    }
  }
  if (
    result.unused.length === 0 &&
    result.suspicious.length === 0 &&
    missingTotal === 0 &&
    placeholderIssues.length === 0
  ) {
    console.log('\nSin claves huérfanas, faltantes ni marcadores distintos.');
  }
}

const failed =
  result.unused.length > 0 || missingTotal > 0 || placeholderIssues.length > 0;
process.exit(failed ? 1 : 0);
