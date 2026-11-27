#!/usr/bin/env bun
/**
 * Falla si una clase Tailwind se arma pegándole algo a una interpolación, porque
 * Tailwind sólo genera las clases que ve escritas literalmente en el fuente:
 *
 *   `${t.bgClass}/95`        alfa concatenado → `bg-[#F3F2EC]/95` no existe
 *   `hover:${t.bgClass}`     modificador concatenado → `hover:bg-[#F3F2EC]` no existe
 *   `${t.bgClass}!`          `!important` concatenado → `bg-[#F3F2EC]!` no existe
 *   `bg-${t.bgClass}`        utilidad concatenada → `bg-bg-[#F3F2EC]` no existe
 *
 * En los tres casos la clase no se genera y la superficie queda sin el color o
 * sin el estado (hover, foco, breakpoint) que se pretendía: es la misma familia
 * de bug que dejó cinco superficies transparentes.
 *
 *   bun scripts/check-dynamic-classes.mjs
 *   bun scripts/check-dynamic-classes.mjs --json
 *
 * Salida 1 si encuentra alguno. La solución es escribir el token opaco completo
 * (`${t.bgClass}`) y, cuando haga falta un estado o una opacidad, una clase
 * literal propia del tema (`t.hoverBgClass`) o una capa aparte con `opacity`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const ROOT = join(import.meta.dir, '..');
const SRC = join(ROOT, 'src');
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx']);
const asJson = process.argv.includes('--json');

// Variantes de Tailwind: si tocan la interpolación, la clase resultante no está
// en ningún literal y Tailwind no la genera.
const VARIANTS = [
  'hover',
  'focus',
  'focus-visible',
  'focus-within',
  'active',
  'visited',
  'disabled',
  'checked',
  'enabled',
  'group-hover',
  'group-focus',
  'group-active',
  'group-focus-within',
  'peer-hover',
  'peer-focus',
  'peer-checked',
  'first',
  'last',
  'only',
  'odd',
  'even',
  'first-of-type',
  'last-of-type',
  'before',
  'after',
  'placeholder',
  'file',
  'marker',
  'selection',
  'sm',
  'md',
  'lg',
  'xl',
  '2xl',
  'max-sm',
  'max-md',
  'max-lg',
  'max-xl',
  'max-2xl',
  'dark',
  'print',
  'motion-safe',
  'motion-reduce',
  'portrait',
  'landscape',
  'rtl',
  'ltr',
];

// Las variantes con corchetes (`aria-[...]`, `data-[...]`, `supports-[...]`) se
// listan aparte porque llevan su propio patrón.
const BRACKET_VARIANT = /(?:aria|data|supports)-\[[^\]\n]{1,60}\]/;

const INTERPOLATION = String.raw`\$\{[^}\n]{1,120}\}`;

/**
 * Utilidades cuyo prefijo no se usa en este proyecto para otra cosa. Quedan
 * fuera `p-` y `m-` porque las claves de bloque de lectura y voz tienen esa
 * forma (`p-${pageIndex}-b-${bIdx}`) y marcarían falso positivo.
 */
const BASE_UTILITIES = [
  'bg',
  'text',
  'border',
  'ring',
  'ring-offset',
  'fill',
  'stroke',
  'from',
  'via',
  'to',
  'divide',
  'outline',
  'decoration',
  'placeholder',
  'caret',
  'accent',
  'shadow',
  'opacity',
  'font',
  'leading',
  'tracking',
  'rounded',
  'inset',
  'translate',
  'scale',
  'rotate',
  'gap',
  'z',
  'w',
  'h',
  'min-w',
  'max-w',
  'grid-cols',
  'col-span',
  'row-span',
  'basis',
  'order',
];

const CHECKS = [
  {
    kind: 'alfa',
    reason: 'alfa concatenado',
    pattern: new RegExp(`${INTERPOLATION}\\/\\d{1,3}\\b`, 'g'),
  },
  {
    kind: 'modificador',
    reason: 'modificador concatenado',
    // `hover:${x}`, `md:${x}`, `aria-[...]:${x}` y sus cadenas (`md:hover:${x}`),
    // que se reportan enteras en lugar de recortadas por el último eslabón.
    pattern: new RegExp(
      String.raw`(?<![\w-])(?:(?:(?:${VARIANTS.join('|')})|${BRACKET_VARIANT.source}):)+${INTERPOLATION}`,
      'g'
    ),
  },
  {
    kind: 'importante',
    reason: '`!` concatenado',
    // `${x}!` (Tailwind 4) y `!${x}` (Tailwind 3).
    pattern: new RegExp(`(?:${INTERPOLATION}!|!${INTERPOLATION})`, 'g'),
  },
  {
    kind: 'base',
    reason: 'utilidad concatenada',
    // `bg-${t.bgClass}`, `text-${algo}`: la clase resultante no existe como literal.
    pattern: new RegExp(`(?<![\\w-])(?:${BASE_UTILITIES.join('|')})-${INTERPOLATION}`, 'g'),
  },
];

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

const findings = [];
const seen = new Set();

for (const file of collectSourceFiles(SRC)) {
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((text, index) => {
    for (const check of CHECKS) {
      for (const match of text.matchAll(check.pattern)) {
        const key = `${file}:${index + 1}:${match.index}:${match[0]}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push({
          file: relative(ROOT, file),
          line: index + 1,
          code: match[0],
          kind: check.kind,
          reason: check.reason,
          snippet: text.trim().slice(0, 120),
        });
      }
    }
  });
}

if (asJson) {
  console.log(JSON.stringify({ findings }, null, 2));
} else if (findings.length > 0) {
  console.log(`Clases dinámicas que Tailwind no puede generar: ${findings.length}.`);
  for (const finding of findings) {
    console.log(`  · ${finding.file}:${finding.line}  ${finding.code}  (${finding.reason})`);
  }
  console.log(
    '\nUsá la clase completa del tema (${t.bgClass} y sus variantes) en lugar de pegarle modificadores o alfa a una interpolación.'
  );
} else {
  console.log('Clases dinámicas que Tailwind no puede generar: ninguna.');
}

process.exit(findings.length > 0 ? 1 : 0);
