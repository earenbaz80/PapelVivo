#!/usr/bin/env bun
/**
 * Regla de maquetación por defecto: cada capítulo abre en página nueva, así que
 * una página nunca lleva bloques de dos capítulos. Se comprueba ejecutando el paginador
 * real (`paginateChapters`) con la biblioteca de ejemplo en varias geometrías y
 * siguiendo el texto palabra a palabra: si una página continúa el texto de otro
 * capítulo, si la etiqueta de capítulo no coincide con su contenido o si se
 * pierde texto, falla. Un paginador que encadene capítulos en la misma hoja
 * rompe la cabecera, el índice y la etiqueta de los resaltados.
 */
import { paginateChapters } from '../src/utils/pagination.ts';
import { INITIAL_LIBRARY } from '../src/data/library.ts';

const norm = (text) => (text ?? '').trim().split(/\s+/).join(' ');
const MAX_REPORTED = 6;

/** Geometrías y ajustes que cubren móvil, tableta, escritorio y casos extremos. */
const CONFIGS = [
  { containerWidth: 390, containerHeight: 732, fontSize: 16, lineHeight: 'normal', margins: 'minimal', columns: 1 },
  { containerWidth: 390, containerHeight: 732, fontSize: 22, lineHeight: 'relaxed', margins: 'wide', columns: 1 },
  { containerWidth: 390, containerHeight: 520, fontSize: 18, lineHeight: 'compact', margins: 'medium', columns: 1, paragraphSpacing: 'relaxed' },
  { containerWidth: 320, containerHeight: 300, fontSize: 16, lineHeight: 'normal', margins: 'narrow', columns: 1 },
  { containerWidth: 375, containerHeight: 240, fontSize: 32, lineHeight: 'relaxed', margins: 'minimal', columns: 1 },
  { containerWidth: 768, containerHeight: 1024, fontSize: 18, lineHeight: 'normal', margins: 'medium', columns: 1 },
  { containerWidth: 768, containerHeight: 480, fontSize: 16, lineHeight: 'compact', margins: 'wide', columns: 2, verticalMargins: 'compact' },
  { containerWidth: 1024, containerHeight: 768, fontSize: 20, lineHeight: 'relaxed', margins: 'medium', columns: 2, contentWidth: 'editorial' },
  { containerWidth: 1200, containerHeight: 1000, fontSize: 18, lineHeight: 'normal', margins: 'medium', columns: 1, contentWidth: 'editorial' },
  { containerWidth: 1280, containerHeight: 800, fontSize: 22, lineHeight: 'compact', margins: 'wide', columns: 2, paragraphSpacing: 'relaxed' },
  { containerWidth: 1440, containerHeight: 900, fontSize: 16, lineHeight: 'normal', margins: 'minimal', columns: 2 },
  { containerWidth: 1920, containerHeight: 1080, fontSize: 24, lineHeight: 'relaxed', margins: 'wide', columns: 2, contentWidth: 'editorial', verticalMargins: 'normal' },
];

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
    pages = paginateChapters({ chapters: book.chapters, ...config });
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
    actual = paginateChapters({ chapters: book.chapters, ...config, chapterFlow: true })
      .flatMap((page) => page.blocks.map((block) => norm(block.text)))
      .filter(Boolean)
      .join(' ');
  } catch (error) {
    return [`chapterFlow lanzó: ${error?.message ?? error}`];
  }

  return actual === expected ? [] : ['con chapterFlow se perdió o duplicó texto'];
}

const books = INITIAL_LIBRARY.filter(
  (book) => Array.isArray(book.chapters) && book.chapters.length > 0
);
const failures = [];
let runs = 0;
let pagesChecked = 0;

const label = (config) =>
  `${config.containerWidth}×${config.containerHeight} · ${config.fontSize}px · ${config.columns} col`;

for (const book of books) {
  for (const config of CONFIGS) {
    runs += 1;
    pagesChecked += paginateChapters({ chapters: book.chapters, ...config }).length;
    for (const problem of inspect(book, config)) {
      failures.push({ book: book.title, geometry: label(config), problem });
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

if (failures.length === 0) {
  console.log(
    `Paginado: ${runs} maquetaciones sobre ${books.length} libros (${pagesChecked} páginas), ` +
      'ninguna página mezcla capítulos.'
  );
  process.exit(0);
}

console.error(
  `Paginado: ${failures.length} problema(s) en ${runs} maquetaciones. ` +
    'Cada capítulo debe abrir en página nueva.'
);
for (const failure of failures.slice(0, MAX_REPORTED)) {
  console.error(`✗ ${failure.book} [${failure.geometry}]: ${failure.problem}`);
}
if (failures.length > MAX_REPORTED) {
  console.error(`  (+${failures.length - MAX_REPORTED} más)`);
}
process.exit(1);
