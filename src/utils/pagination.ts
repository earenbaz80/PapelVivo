import type {
  AppLanguage,
  BookChapter,
  ContentBlock,
  ContentWidthMode,
  LineHeightPreset,
  LineMeasurePreset,
  MarginPreset,
  PaginatedPage,
  ParagraphSpacingPreset,
  VerticalMarginPreset,
} from '../types/reader';
import { getUIStrings } from '../i18n/translations';
import { LINE_MEASURE_MAX_PX, READING_HEADING, READING_IMAGE } from './themeTokens';

export interface PaginationOptions {
  chapters: BookChapter[];
  containerWidth: number;
  containerHeight: number;
  /** Alto de la ventana; ver `PageGeometryOptions`. */
  viewportHeight?: number;
  fontSize: number;
  lineHeight: LineHeightPreset;
  margins: MarginPreset;
  verticalMargins?: VerticalMarginPreset;
  contentWidth?: ContentWidthMode;
  /** Tope del ancho de texto, centrado; sólo aplica a una columna. */
  lineMeasure?: LineMeasurePreset;
  paragraphSpacing?: ParagraphSpacingPreset;
  columns: 1 | 2;
  uiLanguage?: AppLanguage;
  /** `fontMeta.cssFont`; admite `var(--font-…)`, que se resuelve en el DOM. */
  fontFamily?: string;
}

const LINE_HEIGHT_MULTIPLIER: Record<LineHeightPreset, number> = {
  compact: 1.38,
  normal: 1.62,
  relaxed: 1.88,
};

/** Relleno horizontal de `MARGIN_CLASSES`, en px por lado. */
const HORIZONTAL_PADDING: Record<MarginPreset, { mobile: number; desktop: number }> = {
  minimal: { mobile: 8, desktop: 12 },
  narrow: { mobile: 16, desktop: 24 },
  medium: { mobile: 24, desktop: 40 },
  wide: { mobile: 32, desktop: 64 },
};

/** Relleno vertical de `VERTICAL_MARGIN_CLASSES`, en px por lado. */
const VERTICAL_PADDING: Record<VerticalMarginPreset, { mobile: number; desktop: number }> = {
  minimal: { mobile: 4, desktop: 6 },
  compact: { mobile: 10, desktop: 16 },
  normal: { mobile: 20, desktop: 28 },
};

/** Separación entre bloques de `PARAGRAPH_SPACING_CLASSES`, en px. */
const PARAGRAPH_GAP_PX: Record<ParagraphSpacingPreset, number> = {
  compact: 6,
  normal: 14,
  relaxed: 20,
};

/** Breakpoint `sm` de Tailwind: por debajo cambian los rellenos. */
const SM_BREAKPOINT = 640;

/**
 * Alto de un título, derivado del estilo real del `h2` (`READING_HEADING`) y no
 * de un número de líneas fijo: un título de una línea costaba 3,2 líneas cuando
 * se estimaba a ojo.
 */
const HEADING_SCALE = READING_HEADING.scale;
const HEADING_LINE_HEIGHT = READING_HEADING.lineHeight;
const HEADING_MARGIN_PX = READING_HEADING.marginBottom;

/** `blockquote`: `px-4` (32 en total) y `py-3` (24 en total). */
const QUOTE_INSET_PX = 32;
const QUOTE_PADDING_PX = 24;

/** Líneas de texto que deben acompañar a un título para no dejarlo huérfano. */
const LINES_AFTER_HEADING = 2;

/** Margen para redondeos de subpíxel: nunca se apunta al 100 % exacto. */
const SAFETY_PX = 4;

/** `text-xs` del pie de foto, fijo: no escala con el cuerpo del texto. */
const CAPTION_FONT_PX = 12;

export interface PageGeometryOptions {
  containerWidth: number;
  containerHeight: number;
  /**
   * Alto de la ventana. La imagen se topa a 42vh, así que la reserva se calcula
   * sobre la ventana y no sobre la página; sin dato, se usa el de la página.
   */
  viewportHeight?: number;
  fontSize: number;
  lineHeight: LineHeightPreset;
  margins: MarginPreset;
  verticalMargins?: VerticalMarginPreset;
  contentWidth?: ContentWidthMode;
  /** Tope del ancho de texto, centrado; sólo aplica a una columna. */
  lineMeasure?: LineMeasurePreset;
  paragraphSpacing?: ParagraphSpacingPreset;
  columns: 1 | 2;
}

export interface PageGeometry {
  hPad: number;
  vPad: number;
  singlePageWidth: number;
  usableHeight: number;
  /** Ancho de composición: el que mide el texto, ya sin la barra de scroll. */
  textWidth: number;
  linePx: number;
  headingFontPx: number;
  headingLinePx: number;
  gapPx: number;
  imagePx: number;
}

/**
 * Anchos y rellenos de una página. Una sola fuente de verdad: la usan el
 * paginador y el verificador de llenado, así que no hay copias de los rellenos
 * que puedan desfasarse del lector. El medidor de canvas da el mismo corte que
 * el DOM con las cuatro familias, por eso el ancho de composición es el ancho
 * real de la columna y no lleva descuentos de más.
 */
export function pageGeometry(options: PageGeometryOptions): PageGeometry {
  const {
    containerWidth,
    containerHeight,
    fontSize,
    lineHeight,
    margins,
    verticalMargins = 'minimal',
    contentWidth = 'full',
    lineMeasure = 'full',
    paragraphSpacing = 'compact',
    columns,
  } = options;

  const isSmallScreen = containerWidth < SM_BREAKPOINT;
  const horizontal = HORIZONTAL_PADDING[margins];
  const vertical = VERTICAL_PADDING[verticalMargins];
  const hPad = 2 * (isSmallScreen ? horizontal.mobile : horizontal.desktop);
  const vPad = 2 * (isSmallScreen ? vertical.mobile : vertical.desktop);

  // Hueco del pliego: `pr-4` + `pl-4` con márgenes minimales (32) y `pr-7` +
  // `pl-7` en el resto (56).
  const spreadGap = margins === 'minimal' ? 32 : 56;
  const maxContentCap =
    contentWidth === 'editorial'
      ? columns === 2
        ? Math.min(containerWidth, 1024)
        : // `max-w-3xl` del artículo cuando hay una sola columna.
          Math.min(containerWidth, 768)
      : containerWidth;

  const singlePageWidthRaw =
    columns === 2
      ? Math.max(240, (maxContentCap - hPad - spreadGap) / 2)
      : Math.max(240, maxContentCap - hPad);

  // La medida de línea es un tope del propio artículo (`max-width` centrado en
  // el lector), no de los márgenes: en una columna recorta la página; en el
  // pliego no se aplica, porque cada columna ya es más angosta que el tope.
  const measureCap = lineMeasure === 'column' ? LINE_MEASURE_MAX_PX.column : null;
  const singlePageWidth =
    columns === 1 && measureCap !== null
      ? Math.max(240, Math.min(singlePageWidthRaw, measureCap))
      : singlePageWidthRaw;

  const usableHeight = Math.max(180, containerHeight - vPad - SAFETY_PX);
  const headingFontPx = Math.round(fontSize * HEADING_SCALE);

  // Cada página del pliego lleva un relleno interior propio: la izquierda
  // `pr-4`/`pr-7` y la derecha `pl-4`/`pl-7`. Si no se descuenta, el estimador
  // compone 16 px (o 28) más ancho de lo que el texto tiene y la página se
  // desborda una línea.
  const pageInset = columns === 2 ? (margins === 'minimal' ? 16 : 28) : 0;

  return {
    hPad,
    vPad,
    singlePageWidth,
    usableHeight,
    textWidth: Math.max(180, singlePageWidth - scrollbarGutterPx() - pageInset),
    linePx: fontSize * LINE_HEIGHT_MULTIPLIER[lineHeight],
    headingFontPx,
    headingLinePx: headingFontPx * HEADING_LINE_HEIGHT,
    gapPx: PARAGRAPH_GAP_PX[paragraphSpacing],
    // Marco (borde) más la imagen topada a 42vh, que es lo que pinta el lector.
    imagePx:
      READING_IMAGE.borderPx +
      Math.round(((options.viewportHeight ?? containerHeight) * READING_IMAGE.maxViewportVh) / 100),
  };
}

/**
 * Alto pintado de un bloque `image`: marco, imagen y pie de foto. El pie se mide
 * con el mismo canvas que el texto —igual que los títulos— porque envuelve según
 * el ancho de la columna; suponerlo de una línea dejaba la figura corta.
 *
 * La figura lleva `my-2` y el contenedor de bloques `space-y-*`: los márgenes
 * colapsan al mayor, así que el paginador sólo tiene que sumar lo que el
 * `space-y` no cubre.
 */
function imageBlockPx(
  block: ContentBlock,
  geometry: PageGeometry,
  measurer: ReturnType<typeof createMeasurer>,
  captionFont: string
): number {
  const frameExtra = 2 * Math.max(0, READING_IMAGE.figureMarginPx - geometry.gapPx);
  const caption = (block.caption ?? '').trim();
  const captionPx = caption
    ? READING_IMAGE.captionGapPx +
      Math.max(
        1,
        measurer.wrap(caption.split(/\s+/), 0, captionFont, geometry.textWidth, 99).lines
      ) *
        READING_IMAGE.captionLinePx
    : 0;
  return geometry.imagePx + frameExtra + captionPx;
}

/**
 * Ancho medido de la barra en Chromium con `scrollbar-gutter: stable`. Sin DOM
 * (verificadores, SSR) se usa este valor en vez de 0: componer con una columna
 * 15 px más ancha que la real estima menos líneas y deja pasar un sobrellenado.
 */
export const SCROLLBAR_GUTTER_FALLBACK_PX = 15;

/**
 * Ancho que ocupa la barra de scroll vertical. La página lo reserva con
 * `scrollbar-gutter: stable`, así que hay que descontarlo del ancho de texto: si
 * no, la barra aparece, roba ancho y el texto necesita más líneas de las
 * previstas.
 */
export function scrollbarGutterPx(): number {
  if (typeof document === 'undefined') return SCROLLBAR_GUTTER_FALLBACK_PX;
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:absolute;top:-9999px;left:-9999px;width:100px;height:100px;overflow-y:scroll';
  document.body.appendChild(probe);
  const gutter = probe.offsetWidth - probe.clientWidth;
  probe.remove();
  return Math.max(0, gutter);
}

/**
 * Reparte palabras en líneas con el ancho real del texto. Sin DOM (tests,
 * SSR) cae a una estimación por caracteres, que sólo sirve para no romper.
 */
interface Measurer {
  wrap(
    words: string[],
    from: number,
    font: string,
    width: number,
    maxLines: number
  ): { lines: number; words: number };
}

function resolveFontFamily(cssFont?: string): string {
  if (!cssFont) return 'serif';
  if (typeof document === 'undefined' || !cssFont.startsWith('var(')) return cssFont;
  const name = cssFont.slice(4, cssFont.lastIndexOf(')')).trim();
  const resolved = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return resolved || 'serif';
}

function createMeasurer(): Measurer {
  let ctx: CanvasRenderingContext2D | null = null;
  if (typeof document !== 'undefined') {
    ctx = document.createElement('canvas').getContext('2d');
  }

  const widths = new Map<string, number>();
  const widthOf = (font: string, text: string): number => {
    const key = `${font}\u0000${text}`;
    const cached = widths.get(key);
    if (cached !== undefined) return cached;
    if (!ctx) return 0;
    ctx.font = font;
    const measured = ctx.measureText(text).width;
    widths.set(key, measured);
    return measured;
  };

  const avgCharWidth = (font: string): number => {
    const match = /(\d+(?:\.\d+)?)px/.exec(font);
    const size = match ? Number(match[1]) : 16;
    return size * 0.54;
  };

  return {
    wrap(words, from, font, width, maxLines) {
      if (from >= words.length || maxLines < 1) return { lines: 0, words: 0 };

      const hasCanvas = ctx !== null && widthOf(font, 'mmm') > 0;
      const space = hasCanvas ? widthOf(font, ' ') : 0;
      const perLine = Math.max(8, Math.floor(width / avgCharWidth(font)));

      let lines = 1;
      let used = 0;
      let count = 0;
      let chars = 0;

      for (let i = from; i < words.length; i += 1) {
        const word = words[i];
        if (hasCanvas) {
          const wordWidth = widthOf(font, word);
          if (count === 0) {
            used = wordWidth;
            count = 1;
            continue;
          }
          if (used + space + wordWidth <= width) {
            used += space + wordWidth;
            count += 1;
            continue;
          }
          if (lines >= maxLines) break;
          lines += 1;
          used = wordWidth;
          count += 1;
          continue;
        }

        const nextChars = count === 0 ? word.length : chars + 1 + word.length;
        if (count > 0 && nextChars > perLine) {
          if (lines >= maxLines) break;
          lines += 1;
          chars = word.length;
          count += 1;
          continue;
        }
        chars = nextChars;
        count += 1;
      }

      return { lines, words: count };
    },
  };
}

/**
 * Estima las páginas de un libro midiendo el texto real. Cada bloque se corta
 * por líneas que caben de verdad en el alto útil, de modo que la última línea
 * nunca queda recortada; el corte de párrafo se cobra una sola vez y sólo
 * cuando el nuevo bloque abre página o sigue a otro bloque del mismo tipo.
 */
export function paginateChapters(options: PaginationOptions): PaginatedPage[] {
  const {
    chapters,
    containerWidth,
    containerHeight,
    fontSize,
    lineHeight,
    margins,
    verticalMargins = 'minimal',
    contentWidth = 'full',
    lineMeasure = 'full',
    paragraphSpacing = 'compact',
    columns,
    uiLanguage = 'en',
    fontFamily,
    viewportHeight,
  } = options;
  const ui = getUIStrings(uiLanguage);

  const geometry = pageGeometry({
    containerWidth,
    containerHeight,
    viewportHeight,
    fontSize,
    lineHeight,
    margins,
    verticalMargins,
    contentWidth,
    lineMeasure,
    paragraphSpacing,
    columns,
  });
  const { usableHeight, textWidth, linePx, headingFontPx, headingLinePx, gapPx } = geometry;

  const family = resolveFontFamily(fontFamily);
  const bodyFont = `${fontSize}px ${family}`;
  const headingFont = `700 ${headingFontPx}px ${family}`;
  const quoteFont = `italic ${fontSize}px ${family}`;
  const captionFont = `${CAPTION_FONT_PX}px ${family}`;
  const measurer = createMeasurer();

  const pages: PaginatedPage[] = [];

  // Estado de la página en curso. Se vacía al empezar cada capítulo, así que
  // una página nunca lleva bloques de dos capítulos distintos.
  let currentBlocks: ContentBlock[] = [];
  let usedPx = 0;
  let lastType: ContentBlock['type'] | null = null;
  let pageChapterIndex = 0;
  let pageChapterTitle = '';
  let activeChapterIndex = 0;
  let activeChapterTitle = '';

  const flushPage = () => {
    if (currentBlocks.length === 0) return;
    pages.push({
      chapterIndex: pageChapterIndex,
      chapterTitle: pageChapterTitle,
      blocks: currentBlocks,
    });
    currentBlocks = [];
    usedPx = 0;
    lastType = null;
  };

  /**
   * La página pertenece al capítulo con el que abrió. Nada de mezclar dos
   * capítulos en una hoja: de eso dependen el índice, el ancla de lectura, los
   * subrayados y la lectura en voz alta, que leen el capítulo de la página.
   */
  const pushBlock = (block: ContentBlock) => {
    if (currentBlocks.length === 0) {
      pageChapterIndex = activeChapterIndex;
      pageChapterTitle = activeChapterTitle;
    }
    currentBlocks.push(block);
    lastType = block.type;
  };

  /** Separación que aporta `space-y` y el `mb-3` del título (márgenes colapsados). */
  const gapBefore = (): number => {
    if (currentBlocks.length === 0) return 0;
    if (lastType === 'heading') return Math.max(HEADING_MARGIN_PX, gapPx);
    return gapPx;
  };

  chapters.forEach((chapter, chapterIndex) => {
    activeChapterIndex = chapterIndex;
    activeChapterTitle = chapter.title;

    // Cada capítulo abre en página nueva: es la convención del libro impreso y
    // lo que asumen el índice, el ancla de lectura, los subrayados y la voz.
    if (currentBlocks.length > 0) {
      flushPage();
    }

    for (const block of chapter.blocks) {
      if (block.type === 'image') {
        const imagePx = imageBlockPx(block, geometry, measurer, captionFont);
        if (currentBlocks.length > 0 && usedPx + gapBefore() + imagePx > usableHeight) {
          flushPage();
        }
        const imageGap = gapBefore();
        pushBlock(block);
        usedPx += imageGap + imagePx;
        continue;
      }

      if (block.type === 'heading') {
        const text = block.text ?? '';
        if (!text.trim()) continue;
        const width = textWidth;
        const lines = Math.max(1, measurer.wrap(text.split(/\s+/), 0, headingFont, width, 99).lines);
        const height = lines * headingLinePx;
        // Un título al pie sin sus primeras líneas queda huérfano: se pasa entero.
        const orphanGuard = height + LINES_AFTER_HEADING * linePx;
        if (currentBlocks.length > 0 && usedPx + gapBefore() + orphanGuard > usableHeight) {
          flushPage();
        }
        const headingGap = gapBefore();
        pushBlock(block);
        usedPx += headingGap + height;
        continue;
      }

      const text = block.text ?? '';
      if (!text.trim()) continue;

      const words = text.split(/\s+/).filter(Boolean);
      const isQuote = block.type === 'quote';
      const font = isQuote ? quoteFont : bodyFont;
      const width = isQuote ? Math.max(120, textWidth - QUOTE_INSET_PX) : textWidth;
      const paddingPx = isQuote ? QUOTE_PADDING_PX : 0;
      let cursor = 0;

      while (cursor < words.length) {
        // Un trozo que continúa el mismo bloque no separa párrafos: cobrar el
        // `space-y` otra vez dejaba la página corta sin motivo.
        const continuation = cursor > 0;
        const gap = continuation ? 0 : gapBefore();
        const available = usableHeight - usedPx - gap - paddingPx;
        let budget = Math.floor(available / linePx);

        if (budget < 1) {
          if (currentBlocks.length > 0) {
            flushPage();
            continue;
          }
          // Página más baja que una línea: se fuerza una para no repetir el bucle.
          budget = 1;
        }

        const fitted = measurer.wrap(words, cursor, font, width, budget);
        const take = fitted.words > 0 ? fitted.words : 1;
        const lines = fitted.words > 0 ? fitted.lines : 1;

        pushBlock({ type: block.type, text: words.slice(cursor, cursor + take).join(' ') });
        // El relleno de la cita (py-3) sí se cobra por trozo: cada página pinta
        // su propio `blockquote`.
        usedPx += gap + lines * linePx + paddingPx;
        cursor += take;

        if (cursor < words.length) flushPage();
      }
    }
  });

  flushPage();

  if (pages.length === 0) {
    pages.push({
      chapterIndex: 0,
      chapterTitle: chapters[0]?.title ?? ui.pageFallbackTitle,
      blocks: [
        {
          type: 'paragraph',
          text: ui.pageNoContent,
        },
      ],
    });
  }

  return pages;
}

export interface PageFill {
  pageNumber: number;
  usedPx: number;
  usableHeight: number;
  /** 0-1; por encima de 1 la pagina no entra en el alto util. */
  fill: number;
}

/**
 * Recalcula el alto de cada pagina desde sus bloques, sin mirar el cursor del
 * empaquetado: si el paginador cobra de menos (un gap que no suma, un relleno
 * olvidado), este repaso lo delata. Comparte con el lector los mismos anchos y
 * rellenos (`pageGeometry`), asi que sin DOM compone con la columna real y no
 * con una mas ancha, que es lo que dejaba pasar un sobrellenado.
 */
export function measurePageFill(
  options: Omit<PaginationOptions, 'chapters'>,
  pages: PaginatedPage[]
): PageFill[] {
  const geometry = pageGeometry(options);
  const family = resolveFontFamily(options.fontFamily);
  const bodyFont = `${options.fontSize}px ${family}`;
  const headingFont = `700 ${geometry.headingFontPx}px ${family}`;
  const quoteFont = `italic ${options.fontSize}px ${family}`;
  const captionFont = `${CAPTION_FONT_PX}px ${family}`;
  const measurer = createMeasurer();

  const lines = (text: string, font: string, width: number): number => {
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length === 0) return 0;
    return Math.max(1, measurer.wrap(words, 0, font, width, Number.MAX_SAFE_INTEGER).lines);
  };

  return pages.map((page, index) => {
    let usedPx = 0;
    let previous: ContentBlock['type'] | null = null;
    for (const block of page.blocks) {
      if (previous !== null) {
        usedPx +=
          previous === 'heading' ? Math.max(HEADING_MARGIN_PX, geometry.gapPx) : geometry.gapPx;
      }
      if (block.type === 'image') {
        usedPx += imageBlockPx(block, geometry, measurer, captionFont);
      } else if (block.type === 'heading') {
        usedPx += lines(block.text ?? '', headingFont, geometry.textWidth) * geometry.headingLinePx;
      } else if (block.type === 'quote') {
        const width = Math.max(120, geometry.textWidth - QUOTE_INSET_PX);
        usedPx += lines(block.text ?? '', quoteFont, width) * geometry.linePx + QUOTE_PADDING_PX;
      } else {
        usedPx += lines(block.text ?? '', bodyFont, geometry.textWidth) * geometry.linePx;
      }
      previous = block.type;
    }
    return {
      pageNumber: index + 1,
      usedPx: Math.round(usedPx * 100) / 100,
      usableHeight: geometry.usableHeight,
      fill: usedPx / geometry.usableHeight,
    };
  });
}
