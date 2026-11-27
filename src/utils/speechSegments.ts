import type {
  AppLanguage,
  BookItem,
  DictionaryLanguage,
  PaginatedPage,
} from '../types/reader';

export interface SpeechSegment {
  id: string;
  pageIndex: number;
  blockKey: string;
  text: string;
}

/**
 * Corta el texto en frases justo después de un signo de puntuación seguido de
 * espacio. Se recorre con `exec` en lugar de usar lookbehind, porque Safari
 * < 16.4 no lo soporta y un lookbehind en el código hace fallar el parseo del
 * bundle completo.
 */
function splitSentences(text: string): string[] {
  const boundary = /([.!?…;:])\s+/g;
  const sentences: string[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = boundary.exec(text)) !== null) {
    const end = match.index + match[1].length;
    sentences.push(text.slice(cursor, end));
    cursor = match.index + match[0].length;
  }

  if (cursor < text.length) {
    sentences.push(text.slice(cursor));
  }

  return sentences;
}

/**
 * Splits long text blocks into natural sentence-sized chunks so
 * Web Speech API engines (especially Chrome / Android TTS) never stall
 * silently on overly long utterances.
 */
export function splitIntoSpeechChunks(rawText: string, maxLength = 210): string[] {
  const normalized = rawText.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  if (normalized.length <= maxLength) return [normalized];

  const sentences = splitSentences(normalized);
  const chunks: string[] = [];
  let buffer = '';

  for (const sentence of sentences) {
    if (!sentence) continue;
    if (sentence.length > maxLength) {
      if (buffer) {
        chunks.push(buffer.trim());
        buffer = '';
      }
      // Split oversized sentence on word boundaries
      const words = sentence.split(' ');
      let wordLine = '';
      for (const word of words) {
        if ((wordLine + ' ' + word).trim().length > maxLength && wordLine) {
          chunks.push(wordLine.trim());
          wordLine = word;
        } else {
          wordLine = wordLine ? `${wordLine} ${word}` : word;
        }
      }
      if (wordLine) chunks.push(wordLine.trim());
      continue;
    }

    if ((buffer + ' ' + sentence).trim().length > maxLength && buffer) {
      chunks.push(buffer.trim());
      buffer = sentence;
    } else {
      buffer = buffer ? `${buffer} ${sentence}` : sentence;
    }
  }

  if (buffer.trim()) {
    chunks.push(buffer.trim());
  }
  return chunks;
}

export function buildSpeechSegments(params: {
  book: BookItem;
  pages: PaginatedPage[];
  isComic: boolean;
  isVertical: boolean;
}): SpeechSegment[] {
  const { book, pages, isComic, isVertical } = params;
  const segments: SpeechSegment[] = [];

  if (isComic) {
    (book.comicPages ?? []).forEach((cp, cpIdx) => {
      const parts = [cp.title, cp.caption].filter(
        (v): v is string => Boolean(v && v.trim())
      );
      const combined = parts.join('. ');
      const chunks = splitIntoSpeechChunks(combined);
      const blockKey = isVertical ? `vc-${cpIdx}` : `c-${cpIdx}`;
      chunks.forEach((text, chunkIdx) => {
        segments.push({
          id: `${blockKey}-${chunkIdx}`,
          pageIndex: cpIdx,
          blockKey,
          text,
        });
      });
    });
    return segments;
  }

  if (isVertical) {
    (book.chapters ?? []).forEach((chapter, chIdx) => {
      const approxPageIndex = Math.max(
        0,
        pages.findIndex((p) => p.chapterIndex >= chIdx)
      );
      chapter.blocks.forEach((block, bIdx) => {
        const rawText =
          block.type === 'image' ? block.caption ?? '' : block.text ?? '';
        const blockKey = `v-ch-${chIdx}-b-${bIdx}`;
        const chunks = splitIntoSpeechChunks(rawText);
        chunks.forEach((text, chunkIdx) => {
          segments.push({
            id: `${blockKey}-${chunkIdx}`,
            pageIndex: approxPageIndex,
            blockKey,
            text,
          });
        });
      });
    });
    return segments;
  }

  // Horizontal paginated text mode
  pages.forEach((page, pIdx) => {
    page.blocks.forEach((block, bIdx) => {
      const rawText =
        block.type === 'image' ? block.caption ?? '' : block.text ?? '';
      const blockKey = `p-${pIdx}-b-${bIdx}`;
      const chunks = splitIntoSpeechChunks(rawText);
      chunks.forEach((text, chunkIdx) => {
        segments.push({
          id: `${blockKey}-${chunkIdx}`,
          pageIndex: pIdx,
          blockKey,
          text,
        });
      });
    });
  });

  return segments;
}

export const LANG_TO_BCP47: Record<string, string> = {
  es: 'es-ES',
  en: 'en-US',
  de: 'de-DE',
  fr: 'fr-FR',
  it: 'it-IT',
  pt: 'pt-PT',
  ca: 'ca-ES',
  la: 'it-IT',
  ja: 'ja-JP',
  ru: 'ru-RU',
};

/** Locale BCP-47 para fechas y números según el idioma de la interfaz. */
export function localeForLanguage(language: string): string {
  return LANG_TO_BCP47[language] ?? 'en-US';
}

export function inferBookSpeechLang(
  book: BookItem,
  dictionaryLang: DictionaryLanguage,
  uiLanguage: AppLanguage
): string {
  const hint = `${book.formatLabel} ${book.id}`.toLowerCase();
  const codes = ['es', 'en', 'de', 'fr', 'it', 'pt', 'ca', 'ja', 'ru'];
  for (const code of codes) {
    if (
      hint.includes(`· ${code}`) ||
      hint.endsWith(`-${code}`) ||
      hint.includes(`(${code})`)
    ) {
      return LANG_TO_BCP47[code];
    }
  }
  if (dictionaryLang !== 'auto' && LANG_TO_BCP47[dictionaryLang]) {
    return LANG_TO_BCP47[dictionaryLang];
  }
  return LANG_TO_BCP47[uiLanguage] ?? 'es-ES';
}
