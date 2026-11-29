#!/usr/bin/env bun
/**
 * Matriz de la tolerancia del cotejo de paginado.
 *
 * Siete casos que fijan el comportamiento de `check-pagination` cuando el canvas
 * falso y el navegador no coinciden: las tres desviaciones reales de hoy, una
 * maquetación que cuenta una página de menos, otra que cuenta tres de más, siete
 * desviadas de una página y el corrimiento uniforme de +1 —que sólo se informa—
 * en sus dos direcciones.
 *
 * El informe del navegador se inyecta como objeto y la decisión sale de
 * `evaluateDiffs`, el mismo código que corre el verificador: así la matriz no
 * abre un navegador por caso (serían siete arranques de Chromium y siete
 * auditorías de 48 maquetaciones dentro de `verify`) y sigue probando el veredicto
 * real, no una copia. La auditoría se mide una sola vez, con el canvas falso.
 *
 *   bun scripts/check-pagination-tolerance.mjs
 *
 * Sale con 1 si algún caso da un veredicto distinto del esperado.
 */
import { compareCounts, runPaginationAudit } from './lib/pagination-audit.mjs';
import { installFakeCanvas } from './lib/fake-canvas.mjs';
import { TOLERANCE_SUMMARY, evaluateDiffs, toleranceOk } from './lib/pagination-tolerance.mjs';

const fake = installFakeCanvas({ gutter: 15 });
let report;
try {
  report = runPaginationAudit();
} finally {
  fake.uninstall();
}

if (report.engine !== 'canvas') {
  console.error(
    'Tolerancia: el canvas falso no quedó instalado y la auditoría midió con la estimación ' +
      'de respaldo; los conteos no son los del lector.'
  );
  process.exit(1);
}

/** Informe de navegador con los conteos movidos: `[índice, páginas]`. */
function browserReport(changes) {
  const counts = report.counts.map((entry) => ({ ...entry }));
  for (const [index, delta] of changes) counts[index].pages += delta;
  return { ...report, counts, pagesChecked: counts.reduce((sum, c) => sum + c.pages, 0) };
}

function indexOf(needle) {
  const index = report.counts.findIndex((entry) => entry.key.includes(needle));
  if (index < 0) throw new Error(`la auditoría no mide ${needle}`);
  return index;
}

const everyIndex = (delta) => report.counts.map((_, index) => [index, delta]);

const cases = [
  {
    label: 'canvas y navegador iguales',
    browser: browserReport([]),
    expect: { outside: 0, shortcuts: 0, passes: true },
  },
  {
    label: 'las 3 desviaciones reales, una página de más cada una',
    browser: browserReport([
      [indexOf('Faros del Sur · 390×732 · 22px'), -1],
      [indexOf('Faros del Sur · 320×516'), -1],
      [indexOf('Oficio de la Letra y el Margen · 773×900'), -1],
    ]),
    expect: { outside: 0, shortcuts: 0, passes: true },
  },
  {
    label: 'una maquetación donde el falso cuenta menos',
    browser: browserReport([[0, 1]]),
    expect: { outside: 0, shortcuts: 1, passes: false },
  },
  {
    label: 'una maquetación con tres páginas de más',
    browser: browserReport([[10, -3]]),
    expect: { outside: 1, shortcuts: 0, passes: false },
  },
  {
    label: 'siete desviadas de una página: ya no hay tope por cantidad',
    browser: browserReport([[1, -1], [2, -1], [3, -1], [4, -1], [5, -1], [6, -1], [7, -1]]),
    expect: { outside: 0, shortcuts: 0, passes: true },
  },
  {
    label: 'corrimiento uniforme: todas una página de más, sólo se informa',
    browser: browserReport(everyIndex(-1)),
    expect: { outside: 0, shortcuts: 0, passes: true },
  },
  {
    label: 'corrimiento uniforme al revés: todas una de menos, falla',
    browser: browserReport(everyIndex(1)),
    expect: { outside: 0, shortcuts: report.counts.length, passes: false },
  },
];

let failures = 0;
for (const { label, browser, expect } of cases) {
  const verdict = evaluateDiffs(compareCounts(report, browser));
  const actual = { outside: verdict.outside.length, shortcuts: verdict.shortcuts.length };
  const passes = toleranceOk(verdict);
  // Se comprueba el reparto y también el veredicto: si `toleranceOk` dejara de
  // mirar las dos listas, el chequeo real pasaría todo y esta matriz tiene que
  // notarlo, no sólo contar desvíos.
  const ok =
    actual.outside === expect.outside &&
    actual.shortcuts === expect.shortcuts &&
    passes === expect.passes;
  if (!ok) failures += 1;
  const detail =
    `desviadas ${verdict.deltas.length}/${report.counts.length} · ` +
    `fuera de una página ${actual.outside} · cuenta menos ${actual.shortcuts} · ` +
    (passes ? 'pasa' : 'falla');
  console.log(`${ok ? '✔' : '✖'} ${label}: ${detail}`);
  if (!ok) {
    console.log(
      `  esperaba fuera de una página ${expect.outside}, cuenta menos ${expect.shortcuts} ` +
        `y que ${expect.passes ? 'pase' : 'falle'}`
    );
  }
}

if (failures > 0) {
  console.error('');
  console.error(
    `Tolerancia: ${failures} de ${cases.length} casos no dan lo esperado. ` +
      'Revisá scripts/lib/pagination-tolerance.mjs y la cabecera de check-pagination.mjs.'
  );
  process.exit(1);
}

// Una sola línea, con el texto que comparte con check-pagination: nada de
// concatenar la frase en pedazos que el log después corta.
console.log('');
console.log(`Tolerancia: ${cases.length} casos como se esperaba (${TOLERANCE_SUMMARY}).`);
