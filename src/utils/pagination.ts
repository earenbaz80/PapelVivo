import type {
  AppLanguage,
  BookChapter,
  ContentBlock,
  ContentWidthMode,
  LineHeightPreset,
  MarginPreset,
  PaginatedPage,
  ParagraphSpacingPreset,
  VerticalMarginPreset,
} from '../types/reader';
import { getUIStrings } from '../i18n/translations';

interface PaginationOptions {
  chapters: BookChapter[];
  containerWidth: number;
  containerHeight: number;
  fontSize: number;
  lineHeight: LineHeightPreset;
  margins: MarginPreset;
  verticalMargins?: VerticalMarginPreset;
  contentWidth?: ContentWidthMode;
  paragraphSpacing?: ParagraphSpacingPreset;
  columns: 1 | 2;
  uiLanguage?: AppLanguage;
}

const LINE_HEIGHT_MULTIPLIER: Record<LineHeightPreset, number> = {
  compact: 1.38,
  normal: 1.62,
  relaxed: 1.88,
};

const MARGIN_HORIZONTAL_PX: Record<MarginPreset, number> = {
  minimal: 24,
  narrow: 48,
  medium: 80,
  wide: 128,
};

const MARGIN_VERTICAL_PX: Record<VerticalMarginPreset, number> = {
  minimal: 16,
  compact: 36,
  normal: 60,
};

const PARAGRAPH_GAP_LINES: Record<ParagraphSpacingPreset, number> = {
  compact: 0.35,
  normal: 0.65,
  relaxed: 0.95,
};

/** Alto estimado de un título de capítulo, en líneas de texto. */
const HEADING_LINES = 3.2;

/** Líneas de texto que deben acompañar a un título de capítulo en la misma página. */
const LINES_AFTER_HEADING = 4;

/** Líneas mínimas para abrir un capítulo sin título en la página en curso. */
const MIN_LINES_FOR_CHAPTER_START = 4;

/**
 * Estimates real readable lines per page from the live canvas container
 * so book content dynamically fills the entire available screen area.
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
    paragraphSpacing = 'compact',
    columns,
    uiLanguage = 'en',
  } = options;
  const ui = getUIStrings(uiLanguage);

  const isSmallScreen = containerWidth < 600;
  const hPad = isSmallScreen
    ? Math.min(MARGIN_HORIZONTAL_PX[margins], margins === 'minimal' ? 16 : 40)
    : MARGIN_HORIZONTAL_PX[margins];

  const spreadGap = margins === 'minimal' ? 32 : 64;
  const maxContentCap =
    contentWidth === 'editorial'
      ? columns === 2
        ? Math.min(containerWidth, 1024)
        : Math.min(containerWidth, 740)
      : containerWidth;

  const singlePageWidth =
    columns === 2
      ? Math.max(240, (maxContentCap - hPad - spreadGap) / 2)
      : Math.max(240, maxContentCap - hPad);

  const vPad = MARGIN_VERTICAL_PX[verticalMargins] + 16;
  const usableHeight = Math.max(180, containerHeight - vPad);
  const linePx = fontSize * LINE_HEIGHT_MULTIPLIER[lineHeight];
  const avgCharWidth = fontSize * 0.52;
  const charsPerLine = Math.max(20, Math.floor(singlePageWidth / avgCharWidth));
  const linesPerPage = Math.max(5, Math.floor(usableHeight / linePx));
  const gapCost = PARAGRAPH_GAP_LINES[paragraphSpacing];

  const pages: PaginatedPage[] = [];
  let pageCounter = 1;

  // Estado de la página en curso. Vive fuera del bucle de capítulos para que el
  // texto siga llenando la misma página cuando un capítulo termina: el salto de
  // capítulo no debe dejar media hoja en blanco.
  let currentBlocks: ContentBlock[] = [];
  let usedLines = 0;
  let pageChapterIndex = 0;
  let pageChapterTitle = '';
  let activeChapterIndex = 0;
  let activeChapterTitle = '';

  const flushPage = () => {
    if (currentBlocks.length === 0) return;
    pages.push({
      pageNumber: pageCounter++,
      chapterIndex: pageChapterIndex,
      chapterTitle: pageChapterTitle,
      blocks: currentBlocks,
    });
    currentBlocks = [];
    usedLines = 0;
  };

  /** La página hereda el capítulo donde empezó, no el que la está llenando. */
  const pushBlock = (block: ContentBlock) => {
    if (currentBlocks.length === 0) {
      pageChapterIndex = activeChapterIndex;
      pageChapterTitle = activeChapterTitle;
    }
    currentBlocks.push(block);
  };

  chapters.forEach((chapter, chapterIndex) => {
    activeChapterIndex = chapterIndex;
    activeChapterTitle = chapter.title;

    // El capítulo abre en la página en curso si tiene sitio real para empezar:
    // un título necesita además sus primeras líneas de texto al lado, o quedaría
    // huérfano al pie. Si no cabe, se pasa a la página siguiente.
    const startsWithHeading = chapter.blocks[0]?.type === 'heading';
    const chapterReserve = startsWithHeading
      ? HEADING_LINES + LINES_AFTER_HEADING
      : MIN_LINES_FOR_CHAPTER_START;
    if (currentBlocks.length > 0 && usedLines > linesPerPage - chapterReserve) {
      flushPage();
    }

    for (const block of chapter.blocks) {
      if (block.type === 'image') {
        const imageLineCost = Math.max(8, Math.round(linesPerPage * 0.68));
        if (usedLines + imageLineCost > linesPerPage && currentBlocks.length > 0) {
          flushPage();
        }
        pushBlock(block);
        usedLines += imageLineCost;
        if (usedLines >= linesPerPage - 2) {
          flushPage();
        }
        continue;
      }

      if (block.type === 'heading') {
        const headingCost = HEADING_LINES;
        if (usedLines + headingCost + LINES_AFTER_HEADING > linesPerPage && currentBlocks.length > 0) {
          flushPage();
        }
        pushBlock(block);
        usedLines += headingCost;
        continue;
      }

      const text = block.text ?? '';
      if (!text.trim()) continue;

      const words = text.split(/\s+/);
      let wordCursor = 0;

      while (wordCursor < words.length) {
        const remainingLines = Math.max(1, Math.floor(linesPerPage - usedLines));
        const maxChars = Math.max(charsPerLine, remainingLines * charsPerLine);

        if (usedLines >= linesPerPage - 1.5 && currentBlocks.length > 0) {
          flushPage();
          continue;
        }

        let chunk = '';
        while (wordCursor < words.length) {
          const nextWord = words[wordCursor];
          const candidate = chunk ? `${chunk} ${nextWord}` : nextWord;
          if (candidate.length > maxChars && chunk.length > 0) {
            break;
          }
          chunk = candidate;
          wordCursor++;
        }

        const chunkLines = Math.max(1, Math.ceil(chunk.length / charsPerLine)) + gapCost;
        pushBlock({
          type: block.type,
          text: chunk,
        });
        usedLines += chunkLines;

        if (wordCursor < words.length || usedLines >= linesPerPage - 0.85) {
          flushPage();
        }
      }
    }
  });

  flushPage();

  if (pages.length === 0) {
    pages.push({
      pageNumber: 1,
      chapterIndex: 0,
      chapterTitle: chapters[0]?.title ?? ui.pageFallbackTitle,
      blocks: [{ type: 'paragraph', text: ui.pageNoContent }],
    });
  }

  return pages;
}
