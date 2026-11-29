/**
 * Tolerancia del cotejo de paginado: canvas falso contra navegador real.
 *
 * Vive acá, y no dentro de `check-pagination.mjs`, para que la matriz de casos
 * (`check-pagination-tolerance.mjs`) ejerza exactamente el mismo código que
 * decide el veredicto en `verify`, sin abrir un navegador por caso.
 *
 * Las dos reglas están explicadas en la cabecera de `check-pagination.mjs`:
 * ninguna maquetación se desvía más de una página y el canvas falso nunca cuenta
 * menos que el navegador. Un corrimiento uniforme de +1 las cumple, así que sólo
 * se informa; no hay tope por cantidad de maquetaciones desviadas.
 */

/** Páginas de diferencia admitidas por maquetación. */
export const MAX_PAGE_DELTA = 1;

/**
 * La tolerancia en una línea: el mismo texto que imprimen el resumen de
 * `check-pagination` y el cierre de la matriz. Está acá para que no se separen
 * —y para que el número salga de `MAX_PAGE_DELTA` y no de un literal—.
 */
export const TOLERANCE_SUMMARY =
  `hasta ${MAX_PAGE_DELTA} página${MAX_PAGE_DELTA === 1 ? '' : 's'} por maquetación, ` +
  'nunca por debajo del navegador, sin tope por cantidad';

/**
 * Clasifica las diferencias de `compareCounts` (cada una con `from` = canvas
 * falso y `to` = navegador) en los dos casos que cortan el chequeo.
 *
 * `delta` positivo es el falso contando de más —inofensivo si es una página—;
 * negativo es el falso cortando antes que el navegador, que es donde un desborde
 * quedaría tapado.
 */
export function evaluateDiffs(diffs) {
  const deltas = diffs.map((diff) => ({ ...diff, delta: diff.from - diff.to }));
  const outside = deltas.filter((diff) => Math.abs(diff.delta) > MAX_PAGE_DELTA);
  // Sólo el desvío de una página hacia abajo se informa como «cuenta menos»; los
  // que pasan de una página ya salen en `outside`, y no conviene listarlos dos veces.
  const shortcuts = deltas.filter(
    (diff) => diff.delta < 0 && Math.abs(diff.delta) <= MAX_PAGE_DELTA
  );
  return { deltas, outside, shortcuts };
}

/** Verdadero si las diferencias quedan dentro de la tolerancia. */
export function toleranceOk({ outside, shortcuts }) {
  return outside.length === 0 && shortcuts.length === 0;
}
