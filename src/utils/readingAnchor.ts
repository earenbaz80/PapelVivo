import type { PaginatedPage } from '../types/reader';

/**
 * Ancla de lectura: capítulo y primeros caracteres del primer bloque visible de
 * una página. Al repaginar (plegar, rotar, cambiar fuente o márgenes) se busca
 * ese texto en las páginas nuevas y se cae en la que lo contiene, así el lector
 * no se mueve aunque la página cambie de tamaño.
 *
 * El desplazamiento dentro del bloque queda resuelto por el propio corte: el
 * prefijo empieza donde empezaba la página, y se reencuentra aunque ahora caiga
 * en el medio de otra página o en la columna de al lado.
 */
export interface ReadingAnchor {
  chapterIndex: number;
  prefix: string;
}

/** Caracteres del ancla: suficientes para no chocar con un texto repetido. */
const PREFIX_CHARS = 60;
/** Prefijo mínimo para dar por buena una coincidencia. */
const MIN_CHARS = 16;

const normalize = (text: string): string => text.replace(/\s+/g, ' ').trim();

export function captureReadingAnchor(
  pages: PaginatedPage[],
  pageIndex: number
): ReadingAnchor | null {
  const page = pages[pageIndex];
  if (!page) return null;
  const prefix = normalize(page.blocks[0]?.text ?? '').slice(0, PREFIX_CHARS);
  return prefix ? { chapterIndex: page.chapterIndex, prefix } : null;
}

/**
 * Primera página cuyo texto contiene el ancla, mirando antes las de su propio
 * capítulo. Se prueba el prefijo completo y después prefijos más cortos, porque
 * el corte de línea de la nueva paginación puede partir justo esas palabras.
 */
export function findPageByAnchor(pages: PaginatedPage[], anchor: ReadingAnchor): number {
  if (anchor.prefix.length === 0) return -1;
  const texts = pages.map((page) =>
    normalize(
      page.blocks
        .map((block) => block.text ?? '')
        .join(' ')
    )
  );
  const find = (prefix: string, onlyChapter: boolean): number => {
    for (let i = 0; i < pages.length; i += 1) {
      if (onlyChapter && pages[i].chapterIndex !== anchor.chapterIndex) continue;
      if (texts[i].includes(prefix)) return i;
    }
    return -1;
  };
  for (let len = anchor.prefix.length; len >= MIN_CHARS; len -= 8) {
    const probe = anchor.prefix.slice(0, len);
    const inChapter = find(probe, true);
    if (inChapter >= 0) return inChapter;
    const anywhere = find(probe, false);
    if (anywhere >= 0) return anywhere;
  }
  return -1;
}
