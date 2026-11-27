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
import { FONT_FAMILY_META, READING_IMAGE } from '../../src/utils/themeTokens.ts';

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

/**
 * El lector mide el canvas como la ventana menos la cabecera y la barra: en el
 * modo paginado son ~104 px (`adaptive.height - 104`). Sin ese dato la reserva
 * de imagen quedaría calculada sobre una ventana igual a la página y el 42vh
 * saldría chico.
 */
const VIEWPORT_CHROME_PX = 104;

const withFont = (
  config,
  viewportHeight = config.containerHeight + VIEWPORT_CHROME_PX
) => ({
  ...config,
  fontFamily: FONT_FAMILY,
  viewportHeight,
});

export const label = (config) =>
  `${config.containerWidth}×${config.containerHeight} · ${config.fontSize}px · ${config.columns} col`;

/**
 * Comprobaciones de la reserva de imagen.
 *
 * El paginador llegó a reservar 0,68 del alto útil por imagen, un número que no
 * correspondía a nada de lo que se pinta: el lector topa la imagen a 42vh de la
 * ventana y le suma el marco y las líneas del pie de foto. El desfase no se veía
 * ni en el total de páginas ni en el llenado —las páginas seguían llegando al
 * 100 % porque el texto ocupaba el hueco—, así que hay que mirar la reserva
 * misma y el texto que entra a su lado.
 */

/** Alto que pinta el lector para la imagen: el marco más el tope de 42vh de ventana. */
function paintedImagePx(viewportHeight) {
  return (
    READING_IMAGE.borderPx + Math.round((viewportHeight * READING_IMAGE.maxViewportVh) / 100)
  );
}

/** `my-2` de la figura: sólo suma lo que excede el `space-y` del contenedor. */
const figureExtraPx = (geometry) =>
  2 * Math.max(0, READING_IMAGE.figureMarginPx - geometry.gapPx);

/**
 * Pie de prueba, largo a propósito: tiene que envolver a dos líneas incluso en la
 * columna más ancha que se audita, o la comprobación no mediría el pie real.
 */
const IMAGE_PROBE_CAPTION =
  'Una lámpara de queroseno sobre la mesa del fondo, junto al cuaderno abierto y la taza que se ' +
  'enfrió la tarde anterior. Al pie, una nota manuscrita recuerda el invierno en que la casa se ' +
  'quedó sin luz durante tres días y hubo que leer a la ventana, con el frío entrando por las ' +
  'juntas de la puerta y el reloj de pared parado a las cuatro de la tarde.';

/** Párrafo largo para la prueba de llenado; cuánto entra lo decide el paginador. */
const IMAGE_PROBE_TEXT = Array.from(
  { length: 300 },
  (_, index) => `palabra${index % 7}`
).join(' ');

/** Alto que el verificador atribuye a una página de prueba con esos bloques. */
function probePagePx(config, blocks) {
  const [fill] = measurePageFill(withFont(config), [
    { chapterIndex: 0, chapterTitle: 'probe', blocks },
  ]);
  return fill.usedPx;
}

/** Líneas que se reservan para el pie de prueba en esta geometría. */
function captionReservedLines(config) {
  const bare = probePagePx(config, [{ type: 'image' }]);
  const paid = probePagePx(config, [{ type: 'image', caption: IMAGE_PROBE_CAPTION }]) - bare;
  return (paid - READING_IMAGE.captionGapPx) / READING_IMAGE.captionLinePx;
}

/**
 * (1) La reserva sale de la ventana, no del alto útil: 2 px de marco más el 42 %
 * de la ventana. Si volviera a ser una fracción del alto útil, cambiaría al
 * cambiar la página con la misma ventana y no sumaría 42 px cada 100 px de
 * ventana.
 */
function inspectImageReserve(config) {
  const problems = [];
  const viewport = config.containerHeight + VIEWPORT_CHROME_PX;
  const geometry = pageGeometry(withFont(config));
  const painted = paintedImagePx(viewport);

  if (geometry.imagePx !== painted) {
    problems.push(
      `el paginador reserva ${geometry.imagePx} px por imagen y el lector pinta ${painted} px ` +
        `(${READING_IMAGE.borderPx} px de marco + ${READING_IMAGE.maxViewportVh} % de ${viewport} px de ventana)`
    );
  }

  const shorter = pageGeometry(
    withFont({ ...config, containerHeight: Math.round(config.containerHeight * 0.7) }, viewport)
  );
  if (shorter.imagePx !== geometry.imagePx) {
    problems.push(
      `la reserva de imagen cambia con el alto de la página (${geometry.imagePx} → ${shorter.imagePx} px ` +
        `con la misma ventana de ${viewport} px): es una fracción del alto útil (0,68) y no lo que se pinta`
    );
  }

  const growth = pageGeometry(withFont(config, viewport + 100)).imagePx - geometry.imagePx;
  const expectedGrowth = Math.round((100 * READING_IMAGE.maxViewportVh) / 100);
  if (growth !== expectedGrowth) {
    problems.push(
      `100 px más de ventana suman ${growth} px de reserva de imagen y deberían sumar ` +
        `${expectedGrowth} (${READING_IMAGE.maxViewportVh} % de la ventana)`
    );
  }

  return problems;
}

/**
 * (2) El pie de foto se reserva por líneas medidas, igual que el texto: cada
 * línea cuesta `captionLinePx` y las separa `captionGapPx` del marco. Un pie de
 * una línea no prueba nada, así que se exige que el de prueba envuelva y que
 * envuelva más cuanto más angosta es la columna.
 */
function inspectImageCaption(config) {
  const problems = [];
  const geometry = pageGeometry(withFont(config));
  const frameExtra = figureExtraPx(geometry);
  const bare = probePagePx(config, [{ type: 'image' }]);

  if (Math.abs(bare - (geometry.imagePx + frameExtra)) > 0.5) {
    problems.push(
      `una imagen sin pie ocupa ${bare} px y debería ocupar ${geometry.imagePx + frameExtra} ` +
        `(reserva ${geometry.imagePx} + ${frameExtra} del my-2 que no cubre el space-y)`
    );
  }

  const paid = probePagePx(config, [{ type: 'image', caption: IMAGE_PROBE_CAPTION }]) - bare;
  const lines = (paid - READING_IMAGE.captionGapPx) / READING_IMAGE.captionLinePx;
  const rounded = Math.round(lines);
  if (Math.abs(lines - rounded) > 1e-6 || rounded < 1) {
    problems.push(
      `un pie de foto suma ${Math.round(paid * 100) / 100} px, que no son ` +
        `${READING_IMAGE.captionGapPx} px de separación más un número entero de líneas de ` +
        `${READING_IMAGE.captionLinePx} px`
    );
  } else if (rounded < 2) {
    problems.push(
      `el pie de prueba se reserva en ${rounded} línea con ${geometry.textWidth} px de columna: ` +
        'o el paginador no mide el pie por líneas o el texto de prueba dejó de envolver'
    );
  }

  const short = probePagePx(config, [{ type: 'image', caption: 'Figura 1.' }]) - bare;
  const oneLine = READING_IMAGE.captionGapPx + READING_IMAGE.captionLinePx;
  if (Math.abs(short - oneLine) > 0.5) {
    problems.push(
      `un pie de una línea suma ${Math.round(short * 100) / 100} px y debería sumar ${oneLine} ` +
        `(${READING_IMAGE.captionGapPx} de separación + ${READING_IMAGE.captionLinePx} de línea)`
    );
  }

  return problems;
}

/**
 * (3) Que la página con imagen se llene de verdad: el paginador tiene que poner
 * al lado de la imagen todas las líneas que caben. Con una reserva de 0,68 del
 * alto útil la página se cerraba antes y acá faltarían líneas, aunque el llenado
 * del resto siguiera pareciendo correcto.
 */
function inspectImageFill(config) {
  const problems = [];
  const geometry = pageGeometry(withFont(config));
  const viewport = config.containerHeight + VIEWPORT_CHROME_PX;
  const painted = paintedImagePx(viewport) + figureExtraPx(geometry);
  const expected = Math.floor((geometry.usableHeight - painted - geometry.gapPx) / geometry.linePx);
  // Geometrías donde no cabe texto al lado de la imagen: nada que comprobar.
  if (expected < 3) return problems;

  const pages = paginateChapters({
    chapters: [
      {
        title: 'probe',
        blocks: [{ type: 'image' }, { type: 'paragraph', text: IMAGE_PROBE_TEXT }],
      },
    ],
    ...withFont(config),
  });
  const used = probePagePx(config, pages[0].blocks);
  const lines = Math.round((used - painted - geometry.gapPx) / geometry.linePx);

  if (lines < expected) {
    const reachable = painted + geometry.gapPx + expected * geometry.linePx;
    problems.push(
      `la página con imagen lleva ${lines} línea(s) de texto al lado y caben ${expected}: ` +
        `ocupa ${Math.round((used / geometry.usableHeight) * 100)} % del alto útil y debería llegar a ` +
        `${Math.round((reachable / geometry.usableHeight) * 100)} %`
    );
  }

  return problems;
}

/** El mismo pie tiene que reservar más líneas en la columna más angosta. */
function inspectCaptionWrapping() {
  const widths = CONFIGS.map((config) => ({
    config,
    textWidth: pageGeometry(withFont(config)).textWidth,
  }));
  const narrow = widths.reduce((min, item) => (item.textWidth < min.textWidth ? item : min));
  const wide = widths.reduce((max, item) => (item.textWidth > max.textWidth ? item : max));
  const narrowLines = captionReservedLines(narrow.config);
  const wideLines = captionReservedLines(wide.config);
  if (narrowLines > wideLines) return [];
  return [
    `el pie de prueba reserva ${narrowLines} línea(s) en la columna de ${narrow.textWidth} px y ` +
      `${wideLines} en la de ${wide.textWidth} px: el pie no se mide por el ancho de la columna`,
  ];
}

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
  }

  for (const config of CONFIGS) {
    for (const problem of inspectImageReserve(config)) {
      failures.push({ book: '-', geometry: label(config), problem });
    }
    for (const problem of inspectImageCaption(config)) {
      failures.push({ book: '-', geometry: label(config), problem });
    }
    for (const problem of inspectImageFill(config)) {
      failures.push({ book: '-', geometry: label(config), problem });
    }
  }

  for (const problem of inspectCaptionWrapping()) {
    failures.push({ book: '-', geometry: 'pie de foto', problem });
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

  // Reserva de imagen que queda en pie, en px y como fracción del alto útil.
  const reserves = CONFIGS.map((config) => {
    const geometry = pageGeometry(withFont(config));
    return {
      px: geometry.imagePx,
      pct: (geometry.imagePx / geometry.usableHeight) * 100,
    };
  });
  const plural = (values) => values.slice().sort((a, b) => a - b);
  const pxValues = plural(reserves.map((reserve) => reserve.px));
  const pctValues = plural(reserves.map((reserve) => reserve.pct));

  return {
    engine: hasCanvas() ? 'canvas' : 'estimador',
    fontFamily: FONT_FAMILY,
    gutter,
    runs,
    bookCount: books.length,
    pagesChecked,
    worstFill,
    imageReserve: {
      minPx: pxValues[0],
      maxPx: pxValues[pxValues.length - 1],
      minPct: Math.round(pctValues[0]),
      maxPct: Math.round(pctValues[pctValues.length - 1]),
    },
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
