#!/usr/bin/env bun
/**
 * Ciclo de plegado con el mismo libro: cerrado -> abierto -> rotado -> cerrado.
 *
 * Simula lo que hace el lector al repaginar: toma una pagina, captura su ancla
 * de texto (`captureReadingAnchor`), cambia de geometria y comprueba que
 * `findPageByAnchor` cae en una pagina que contiene ese texto y que la vuelta a
 * la geometria inicial devuelve la misma pagina. Si el ancla no se encuentra,
 * falla: es el caso que antes resolvia el ratio de paginas y corria al lector
 * hasta una pagina.
 *
 * De paso informa donde habria caido el mapeo por ratio, para ver la diferencia.
 */
import { paginateChapters } from '../src/utils/pagination.ts';
import { captureReadingAnchor, findPageByAnchor } from '../src/utils/readingAnchor.ts';
import { INITIAL_LIBRARY } from '../src/data/library.ts';

const BASE = {
  fontSize: 18,
  lineHeight: 'normal',
  margins: 'minimal',
  verticalMargins: 'minimal',
  contentWidth: 'full',
  paragraphSpacing: 'compact',
  chapterFlow: false,
};

/** Geometrias del ciclo: Fold cerrado, abierto en vertical, rotado y cerrado. */
const CYCLE = [
  { step: 'cerrado', containerWidth: 344, containerHeight: 876, columns: 1 },
  { step: 'abierto', containerWidth: 773, containerHeight: 900, columns: 2 },
  { step: 'rotado', containerWidth: 900, containerHeight: 773, columns: 2 },
  { step: 'cerrado', containerWidth: 344, containerHeight: 876, columns: 1 },
];

const norm = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
const pageText = (page) => norm(page.blocks.map((block) => block.text ?? '').join(' '));

const books = INITIAL_LIBRARY.filter(
  (book) => Array.isArray(book.chapters) && book.chapters.length > 0
);

const failures = [];
let steps = 0;

for (const book of books) {
  const layouts = CYCLE.map((geometry) =>
    paginateChapters({ chapters: book.chapters, ...BASE, ...geometry })
  );

  // Se arranca en una pagina con texto, a mitad del libro.
  const start = Math.min(
    layouts[0].length - 1,
    Math.max(1, Math.round(layouts[0].length * 0.45))
  );
  // El ancla se captura una vez y se mantiene mientras dura el ciclo: es la
  // posicion de lectura, no el principio de la pagina que toque en cada
  // geometria (recapturar ahi haria retroceder al volver al punto de partida).
  const anchor = captureReadingAnchor(layouts[0], start);
  let page = start;
  const trace = [`${CYCLE[0].step} p${page + 1}/${layouts[0].length}`];

  if (!anchor) {
    failures.push(`${book.title}: la pagina ${start + 1} no tiene texto para anclar`);
    continue;
  }
  const startPrefix = anchor.prefix;

  for (let i = 1; i < CYCLE.length; i += 1) {
    steps += 1;
    const next = findPageByAnchor(layouts[i], anchor);
    const geometry = `${CYCLE[i].step} ${CYCLE[i].containerWidth}x${CYCLE[i].containerHeight}`;

    if (next < 0) {
      failures.push(
        `${book.title} [${geometry}]: el ancla de la pagina ${page + 1} no aparece en ninguna pagina`
      );
      break;
    }

    const landed = layouts[i][next];
    const contains = pageText(landed).includes(anchor.prefix);
    if (!contains) {
      failures.push(
        `${book.title} [${geometry}]: la pagina ${next + 1} no contiene el ancla que se estaba leyendo`
      );
    }

    // Donde caeria el mapeo por ratio que se usaba antes.
    const ratioPage = Math.round((page / Math.max(1, layouts[i - 1].length - 1)) * Math.max(0, layouts[i].length - 1));
    const ratioText = layouts[i][ratioPage] ? pageText(layouts[i][ratioPage]) : '';

    trace.push(
      `${CYCLE[i].step} p${next + 1}/${layouts[i].length}` +
        (ratioText.includes(anchor.prefix) ? '' : ` (el ratio caia en p${ratioPage + 1})`)
    );

    page = next;
  }

  // La vuelta al punto de partida tiene que devolver la misma pagina.
  if (layouts[CYCLE.length - 1].length === layouts[0].length) {
    const back = layouts[CYCLE.length - 1][page];
    if (!back || !pageText(back).includes(startPrefix)) {
      failures.push(
        `${book.title}: al volver a la geometria inicial no se recupera el texto de la pagina ${start + 1}`
      );
    } else if (page !== start) {
      failures.push(
        `${book.title}: la vuelta cae en la pagina ${page + 1} en vez de la ${start + 1}`
      );
    }
  }

  console.log(`${book.title}: ${trace.join(' -> ')}`);
}

if (failures.length === 0) {
  console.log(
    `Ancla de lectura: ${steps} saltos de geometria en ${books.length} libros, ` +
      'siempre en la pagina que contiene el texto y con vuelta exacta al punto de partida.'
  );
  process.exit(0);
}

console.error(`Ancla de lectura: ${failures.length} problema(s).`);
for (const failure of failures) console.error(`✗ ${failure}`);
process.exit(1);
