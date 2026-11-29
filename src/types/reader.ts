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
  /** Peso de la página en bytes, para estimar el respaldo sin leerla. */
  bytes?: number;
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
  /**
   * Directorio de páginas en disco (CBZ nativo), cuando ya están extraídas.
   * Va en el catálogo para poder borrarlas o barrerlas sin abrir el libro.
   */
  pagesDir?: string;
  preferredTheme?: ReadingTheme;
  isUserImported?: boolean;
  /**
   * Archivo de la carpeta que todavía no se importó: la tarjeta se dibuja
   * desde el catálogo y al abrirla se importa en ese momento.
   */
  catalogPath?: string;
  catalogUri?: string;
  catalogFolderUri?: string;
  /** Ese contenido ya está con este id (biblioteca u otra ruta). */
  duplicateOfId?: string;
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
