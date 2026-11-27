export type ReadingTheme = 'eink' | 'sepia' | 'night' | 'color';

export type ReaderFontFamily = 'lora' | 'fraunces' | 'jakarta' | 'atkinson';

export type LineHeightPreset = 'compact' | 'normal' | 'relaxed';

export type MarginPreset = 'minimal' | 'narrow' | 'medium' | 'wide';

export type VerticalMarginPreset = 'minimal' | 'compact' | 'normal';

export type ContentWidthMode = 'full' | 'editorial';

/**
 * Medida de línea: tope del ancho de texto, centrado, independiente de los
 * márgenes. `column` deja ~600 px de columna en pantallas anchas; en el pliego
 * no aplica, porque cada columna ya es angosta.
 */
export type LineMeasurePreset = 'full' | 'column';

export type ParagraphSpacingPreset = 'compact' | 'normal' | 'relaxed';

export type TextAlignment = 'justify' | 'left';

export type LayoutPreference = 'auto' | 'single' | 'spread';

export type BookCategory = 'novel' | 'illustrated' | 'comic' | 'essay';

export type WindowSizeClass = 'compact' | 'medium' | 'expanded';

export interface ContentBlock {
  type: 'heading' | 'paragraph' | 'quote' | 'image';
  text?: string;
  src?: string;
  caption?: string;
  /**
   * Capítulo del bloque, fijado al paginar. Un bloque hereda el capítulo del
   * que sale, no el de la página que lo contiene: en una página que mezcla dos
   * capítulos los bloques de cada mitad tienen que conservar su etiqueta.
   */
  chapterIndex?: number;
  chapterTitle?: string;
}

export interface BookChapter {
  id: string;
  title: string;
  blocks: ContentBlock[];
}

export interface ComicPage {
  id: string;
  imageUrl: string;
  title: string;
  caption?: string;
}

export interface BookItem {
  id: string;
  title: string;
  author: string;
  category: BookCategory;
  formatLabel: string;
  coverUrl: string;
  synopsis: string;
  chapters?: BookChapter[];
  comicPages?: ComicPage[];
  preferredTheme?: ReadingTheme;
  isUserImported?: boolean;
}

export interface Bookmark {
  id: string;
  bookId: string;
  pageIndex: number;
  label: string;
  createdAt: string;
}

export type HighlightColor = 'amber' | 'sage' | 'sky' | 'rose';

export interface BookHighlight {
  id: string;
  bookId: string;
  chapterTitle: string;
  pageIndex: number;
  selectedText: string;
  note?: string;
  color: HighlightColor;
  createdAt: string;
}

export interface LibraryCollectionsState {
  customNames: string[];
  assignments: Record<string, string[]>;
}

export interface ReadingProgress {
  bookId: string;
  pageIndex: number;
  totalPages: number;
  percentage: number;
  lastReadAt: number;
  completed?: boolean;
  completedAt?: number;
}

export interface DailyReadingLog {
  date: string; // YYYY-MM-DD
  minutes: number;
  pagesRead: number;
}

export interface MonthlyCompletion {
  monthKey: string; // YYYY-MM
  label: string;
  completedCount: number;
}

export interface ReadingStatsData {
  dailyGoalMinutes: number;
  logs: Record<string, DailyReadingLog>;
  monthlyHistory: MonthlyCompletion[];
}

export type AppLanguage = 'es' | 'en' | 'de' | 'fr' | 'it' | 'pt';
export type DictionaryCode = 'es' | 'en' | 'de' | 'fr' | 'it' | 'pt' | 'ca' | 'la' | 'ja' | 'ru';
export type DictionaryLanguage = 'auto' | DictionaryCode;
export type ScrollDirection = 'horizontal' | 'vertical';
export type OrientationLock = 'auto' | 'portrait' | 'landscape';

export interface ReaderSettings {
  uiLanguage: AppLanguage;
  /**
   * `true` cuando la persona eligió idioma (selector, bienvenida o tutorial).
   * Si falta o es `false`, el idioma sigue al sistema entre los seis soportados.
   */
  uiLanguageExplicit?: boolean;
  theme: ReadingTheme;
  fontFamily: ReaderFontFamily;
  fontSize: number; // 14 - 30 px
  lineHeight: LineHeightPreset;
  margins: MarginPreset;
  verticalMargins: VerticalMarginPreset;
  contentWidth: ContentWidthMode;
  /** Tope de ancho de texto, separado de los márgenes. Por defecto, sin tope. */
  lineMeasure?: LineMeasurePreset;
  paragraphSpacing: ParagraphSpacingPreset;
  /**
   * Flujo entre capítulos: el texto del capítulo siguiente sigue en la misma
   * página en vez de abrir una nueva. Apagado, cada capítulo abre página.
   */
  chapterFlow?: boolean;
  alignment: TextAlignment;
  layoutPreference: LayoutPreference;
  scrollDirection: ScrollDirection;
  orientationLock?: OrientationLock;
  brightness: number; // 45 - 100 %
  warmth: number; // 0 - 60 %
  einkRefreshFlash: boolean;
  comicDoubleSpread: boolean;
  comicShowCaptions: boolean;
  dictionaryLang: DictionaryLanguage;
  quickLookup: boolean;
  focusMode: boolean;
  hapticsEnabled: boolean;
  speechRate: number; // 0.5 - 2.5 x
  /** Última carpeta usada para importar libros; puede quedar vacía. */
  libraryFolderName?: string;
}

export interface PaginatedPage {
  chapterIndex: number;
  chapterTitle: string;
  blocks: ContentBlock[];
}
