/**
 * Zoom del lector.
 *
 * Dos formas de agrandar la lectura con dos dedos, según lo que se esté
 * leyendo: las páginas dibujadas —CBZ y PDF— se agrandan como imagen, y el
 * texto se agranda subiendo el cuerpo de la letra, que se recompagina en vez de
 * quedar cortado.
 */

/** Tope del zoom de las páginas dibujadas: más allá se pixela. */
export const COMIC_MAX_ZOOM = 2.2;

/** Cuerpo mínimo y máximo del texto, en píxeles. */
export const FONT_MIN_SIZE = 14;
export const FONT_MAX_SIZE = 30;

/** Zoom de la página a partir del pellizco, redondeado a dos decimales. */
export function pinchZoom(start: number, ratio: number): number {
  const next = start * ratio;
  if (!Number.isFinite(next)) return start;
  return Math.min(COMIC_MAX_ZOOM, Math.max(1, Number(next.toFixed(2))));
}

/** Cuerpo del texto a partir del pellizco, en píxeles enteros. */
export function pinchFontSize(start: number, ratio: number): number {
  const next = Math.round(start * ratio);
  if (!Number.isFinite(next)) return start;
  return Math.min(FONT_MAX_SIZE, Math.max(FONT_MIN_SIZE, next));
}
