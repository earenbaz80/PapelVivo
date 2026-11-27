/**
 * Auditoría de paginado: recorre la biblioteca de ejemplo con el paginador real
 * en varias geometrías y devuelve un informe en datos, sin imprimir nada.
 *
 * La usan dos motores:
 * - `check-pagination.mjs` en Bun, donde no hay DOM y el paginador mide con la
 *   estimación de respaldo (ancho medio por carácter).
 * - `pagination-probe.js` dentro de un navegador, donde mide el canvas real.
 *
 * Todo lo que depende del motor está en `paginateChapters`; acá sólo se compara
 * el resultado, así que los dos informes son directamente comparables por
 * `counts` (misma clave por libro y geometría).
 */
import {
  measurePageFill,
  pageGeometry,
  paginateChapters,
  scrollbarGutterPx,
  SCROLLBAR_GUTTER_FALLBACK_PX,
} from '../../src/utils/pagination.ts';
import { INITIAL_LIBRARY } from '../../src/data/library.ts';
import { FONT_FAMILY_META } from '../../src/utils/themeTokens.ts';

const norm = (text) => (text ?? '').trim().split(/\s+/).join(' ');

/**
 * El lector compone con la familia elegida; el verificador usa la de fábrica
 * (Lora), que es la que ve la mayoría, y así el canvas del navegador mide con
 * la tipografía real en vez de con la serif de reserva.
 */
const FONT_FAMILY = FONT_FAMILY_META.lora.cssFont;

/** Geometrías y ajustes que cubren móvil, tableta, escritorio y casos extremos. */
export const CONFIGS = [
  { containerWidth: 390, containerHeight: 732, fontSize: 16, lineHeight: 'normal', margins: 'minimal', columns: 1 },
  { containerWidth: 390, containerHeight: 732, fontSize: 22, lineHeight: 'relaxed', margins: 'wide', columns: 1 },
  { containerWidth: 390, containerHeight: 520, fontSize: 18, lineHeight: 'compact', margins: 'medium', columns: 1, paragraphSpacing: 'relaxed' },
  { containerWidth: 320, containerHeight: 300, fontSize: 16, lineHeight: 'normal', margins: 'narrow', columns: 1 },
  { containerWidth: 375, containerHeight: 240, fontSize: 32, lineHeight: 'relaxed', margins: 'minimal', columns: 1 },
  // Caso fijado: donde el descuento de 1 px de borde irregular costaba una
  // página en el navegador (34 -> 33 con 32 px e interlineado normal).
  { containerWidth: 320, containerHeight: 516, fontSize: 32, lineHeight: 'normal', margins: 'minimal', columns: 1 },
  { containerWidth: 768, containerHeight: 1024, fontSize: 18, lineHeight: 'normal', margins: 'medium', columns: 2 },
  { containerWidth: 768, containerHeight: 480, fontSize: 16, lineHeight: 'compact', margins: 'wide', columns: 2, verticalMargins: 'compact' },
  { containerWidth: 1024, containerHeight: 768, fontSize: 20, lineHeight: 'relaxed', margins: 'medium', columns: 2, contentWidth: 'editorial' },
  { containerWidth: 1200, containerHeight: 1000, fontSize: 18, lineHeight: 'normal', margins: 'medium', columns: 1, contentWidth: 'editorial' },
  { containerWidth: 1280, containerHeight: 800, fontSize: 22, lineHeight: 'compact', margins: 'wide', columns: 2, paragraphSpacing: 'relaxed' },
  { containerWidth: 1440, containerHeight: 900, fontSize: 16, lineHeight: 'normal', margins: 'minimal', columns: 2 },
  { containerWidth: 1920, containerHeight: 1080, fontSize: 24, lineHeight: 'relaxed', margins: 'wide', columns: 2, contentWidth: 'editorial', verticalMargins: 'normal' },
  // Fold: plegado en la mano y desplegado en las dos medidas con las que se
  // probó el pliego. Con 18 px y márgenes minimales, plegado da una columna de
  // 311 px de texto y desplegado dos de 343 (773) y 366 (820).
  { containerWidth: 344, containerHeight: 876, fontSize: 18, lineHeight: 'normal', margins: 'minimal', columns: 1 },
  { containerWidth: 773, containerHeight: 900, fontSize: 18, lineHeight: 'normal', margins: 'minimal', columns: 2 },
  { containerWidth: 820, containerHeight: 910, fontSize: 18, lineHeight: 'normal', margins: 'minimal', columns: 2 },
];

const withFont = (config) => ({ ...config, fontFamily: FONT_FAMILY });

export const label = (config) =>
  `${config.containerWidth}×${config.containerHeight} · ${config.fontSize}px · ${config.columns} col`;

/**
 * Recorre las páginas consumiendo el texto de los capítulos en orden. Devuelve
 * los problemas encontrados; lista vacía si la maquetación respeta la regla.
 */
function inspect(book, config) {
  const chapters = book.chapters.map((chapter) =>
    chapter.blocks.map((block) => norm(block.text)).filter(Boolean)
  );

  let pages;
  try {
    pages = paginateChapters({ chapters: book.chapters, ...withFont(config) });
  } catch (error) {
    return [`el paginador lanzó: ${error?.message ?? error}`];
  }

  const problems = [];
  let chapterIndex = 0;
  let blockIndex = 0;
  let offset = 0;

  const advance = () => {
    while (chapterIndex < chapters.length && blockIndex >= chapters[chapterIndex].length) {
      chapterIndex += 1;
      blockIndex = 0;
      offset = 0;
    }
  };

  for (const [pageIdx, page] of pages.entries()) {
    const pageNumber = pageIdx + 1;
    let pageChapter = null;
    let mixedInto = null;

    for (const block of page.blocks) {
      const chunk = norm(block.text);
      if (!chunk) continue;

      advance();
      if (chapterIndex >= chapters.length) {
        problems.push(`página ${pageNumber}: texto que no pertenece a ningún capítulo`);
        return problems;
      }

      if (pageChapter === null) pageChapter = chapterIndex;
      else if (chapterIndex !== pageChapter && mixedInto === null) mixedInto = chapterIndex;

      // El paginador corta por palabras: si el corte cayó antes del espacio, el
      // trozo empieza sin él y hay que saltarlo al comparar.
      const raw = chapters[chapterIndex][blockIndex].slice(offset);
      const lead = raw.startsWith(' ') ? 1 : 0;
      if (!raw.slice(lead).startsWith(chunk)) {
        problems.push(
          `página ${pageNumber}: el texto no continúa el capítulo ${chapterIndex + 1}`
        );
        return problems;
      }

      offset += lead + chunk.length;
      if (offset === chapters[chapterIndex][blockIndex].length) {
        blockIndex += 1;
        offset = 0;
      }
    }

    if (mixedInto !== null) {
      problems.push(
        `página ${pageNumber}: mezcla el capítulo ${pageChapter + 1} con el ${mixedInto + 1}`
      );
    } else if (pageChapter !== null && page.chapterIndex !== pageChapter) {
      problems.push(
        `página ${pageNumber}: etiquetada como capítulo ${page.chapterIndex + 1} pero su texto es del ${pageChapter + 1}`
      );
    }
  }

  advance();
  if (chapterIndex < chapters.length) {
    problems.push(
      `se perdió texto del capítulo ${chapterIndex + 1} (bloque ${blockIndex + 1} en adelante)`
    );
  }

  return problems;
}

/**
 * El flujo entre capítulos es una opción del lector (apagada por defecto). Con
 * la opción activa las páginas sí pueden mezclar capítulos, así que lo que se
 * comprueba no es el reparto sino que no se pierda ni se duplique texto.
 */
function inspectFlow(book, config) {
  const expected = book.chapters
    .flatMap((chapter) => chapter.blocks.map((block) => norm(block.text)))
    .filter(Boolean)
    .join(' ');

  let actual;
  try {
    actual = paginateChapters({ chapters: book.chapters, ...withFont(config), chapterFlow: true })
      .flatMap((page) => page.blocks.map((block) => norm(block.text)))
      .filter(Boolean)
      .join(' ');
  } catch (error) {
    return [`chapterFlow lanzó: ${error?.message ?? error}`];
  }

  return actual === expected ? [] : ['con chapterFlow se perdió o duplicó texto'];
}

/**
 * Prueba negativa del detector: con la página encogida tiene que marcar
 * sobrellenado. Si no lo hiciera, un sobrellenado real también pasaría en
 * silencio, que es justo lo que este verificador debe evitar.
 */
function detectorFlagsOverflow(book) {
  const config = CONFIGS[0];
  const pages = paginateChapters({ chapters: book.chapters, ...withFont(config) });
  const squeezed = measurePageFill(
    withFont({ ...config, containerHeight: Math.round(config.containerHeight * 0.8) }),
    pages
  );
  return squeezed.some((fill) => fill.fill > 1);
}

/**
 * El caso 320×516 con cuerpo 32 ya no se puede vigilar sólo por el total de
 * páginas: el modelo por caracteres que corre sin DOM da el mismo número con y
 * sin el descuento de 1 px (la diferencia aparecía midiendo con canvas). Lo que
 * se fija es el ancho de composición, que es de donde nacía la página de más:
 * 320 px de ancho, 16 de relleno en pantalla chica y la barra de scroll dejan
 * 289 px de texto con la barra de 15 px del escritorio. Con el descuento de
 * vuelta serían 288 y este chequeo fallaría.
 */
const WIDTH_CASE = {
  containerWidth: 320,
  containerHeight: 516,
  fontSize: 32,
  lineHeight: 'normal',
  margins: 'minimal',
  columns: 1,
};
const WIDTH_CASE_TEXT_PX = 289;

function inspectFixedWidth(gutter) {
  const geometry = pageGeometry(withFont(WIDTH_CASE));
  const problems = [];
  if (geometry.textWidth !== geometry.singlePageWidth - gutter) {
    problems.push(
      `320×516 @32px: el ancho de texto no es la columna menos la barra ` +
        `(${geometry.singlePageWidth} - ${gutter} = ${geometry.singlePageWidth - gutter}, ` +
        `y el paginador usa ${geometry.textWidth})`
    );
  } else if (gutter === SCROLLBAR_GUTTER_FALLBACK_PX && geometry.textWidth !== WIDTH_CASE_TEXT_PX) {
    problems.push(
      `320×516 @32px: el texto se compone con ${geometry.textWidth} px y debería ` +
        `usar los ${WIDTH_CASE_TEXT_PX} px de la columna (¿volvió un descuento al ancho?)`
    );
  }
  return problems;
}

const hasCanvas = () =>
  typeof document !== 'undefined' && !!document.createElement('canvas').getContext('2d');

/**
 * Corre la auditoría completa y devuelve el informe. `engine` dice con qué se
 * midió el texto: `canvas` es el que usa el lector; `estimador` es la
 * estimación por caracteres que corre cuando no hay DOM.
 */
export function runPaginationAudit() {
  const books = INITIAL_LIBRARY.filter(
    (book) => Array.isArray(book.chapters) && book.chapters.length > 0
  );
  const gutter = scrollbarGutterPx();
  const failures = [];
  const counts = [];
  let runs = 0;
  let pagesChecked = 0;
  let worstFill = { fill: 0, book: '', geometry: '', page: 0 };

  for (const book of books) {
    for (const config of CONFIGS) {
      runs += 1;
      let pages = [];
      try {
        pages = paginateChapters({ chapters: book.chapters, ...withFont(config) });
      } catch {
        // `inspect` ya reporta el error del paginador con su mensaje.
      }
      pagesChecked += pages.length;
      counts.push({ key: `${book.title} · ${label(config)}`, book: book.title, pages: pages.length });

      for (const problem of inspect(book, config)) {
        failures.push({ book: book.title, geometry: label(config), problem });
      }
      for (const fill of measurePageFill(withFont(config), pages)) {
        if (fill.fill > worstFill.fill) {
          worstFill = {
            fill: fill.fill,
            book: book.title,
            geometry: label(config),
            page: fill.pageNumber,
          };
        }
        if (fill.fill > 1 + 1e-6) {
          failures.push({
            book: book.title,
            geometry: label(config),
            problem:
              `página ${fill.pageNumber}: ocupa ${Math.round(fill.usedPx)} px de ` +
              `${Math.round(fill.usableHeight)} (${Math.round(fill.fill * 100)} %)`,
          });
        }
      }
    }
    // La opción de flujo se prueba en tres geometrías: basta para detectar texto
    // perdido sin duplicar el coste del verificador.
    for (const config of CONFIGS.slice(0, 3)) {
      runs += 1;
      for (const problem of inspectFlow(book, config)) {
        failures.push({ book: book.title, geometry: `${label(config)} · flujo`, problem });
      }
    }
  }

  for (const problem of inspectFixedWidth(gutter)) {
    failures.push({ book: '-', geometry: '320×516 · 32px · 1 col', problem });
  }

  if (!detectorFlagsOverflow(books[0])) {
    failures.push({
      book: '-',
      geometry: '-',
      problem: 'el detector de llenado no marca sobrellenado cuando la página se encoge',
    });
  }

  return {
    engine: hasCanvas() ? 'canvas' : 'estimador',
    fontFamily: FONT_FAMILY,
    gutter,
    runs,
    bookCount: books.length,
    pagesChecked,
    worstFill,
    failures,
    counts,
  };
}

/** Compara los conteos de dos informes por clave; devuelve sólo las diferencias. */
export function compareCounts(base, other) {
  const index = new Map(other.counts.map((entry) => [entry.key, entry.pages]));
  return base.counts
    .filter((entry) => index.has(entry.key) && index.get(entry.key) !== entry.pages)
    .map((entry) => ({
      key: entry.key,
      book: entry.book,
      from: entry.pages,
      to: index.get(entry.key),
    }));
}
