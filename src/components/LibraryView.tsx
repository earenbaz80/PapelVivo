import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  Download,
  EllipsisVertical,
  EyeOff,
  FolderHeart,
  FolderOpen,
  FolderPlus,
  GalleryHorizontal,
  Globe,
  House,
  Info,
  LayoutGrid,
  Languages,
  Library,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  Vibrate,
  WifiOff,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { DownloadedPackRecord } from '../data/dictionaryCatalog';
import { useBackHandler } from '../hooks/useBackHandler';
import { ImportError, type ImportErrorCode } from '../utils/importErrors';
import { SHELF_SECTION, leavesSection } from '../utils/libraryBack';
import {
  fill,
  getUIStrings,
  UI_LANGUAGE_LABELS,
  type UIStrings,
} from '../i18n/translations';
import type {
  AppLanguage,
  BookItem,
  ContentWidthMode,
  LibraryCollectionsState,
  MarginPreset,
  ParagraphSpacingPreset,
  ReaderSettings,
  ReadingProgress,
  ReadingStatsData,
  ReadingTheme,
  VerticalMarginPreset,
} from '../types/reader';
import { useAdaptiveLayout } from '../hooks/useAdaptiveLayout';
import { formatBytes, useStorageStatus } from '../hooks/useStorageStatus';
import { BackupTooLargeError } from '../utils/libraryBackup';
import type { ImportPreview, ImportSummary } from '../utils/libraryBackup';
import { useHorizontalSwipe } from '../hooks/useHorizontalSwipe';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { extractBookCover, importFilesToLibrary } from '../utils/bookImporter';
import { contentBookIdFromFile } from '../utils/bookIdentity';
import { saveImportReport } from '../utils/importReport';
import type { BookIdRename } from '../utils/bookIdMigration';
import {
  clearLibraryDirectoryHandle,
  collectLibraryBookFiles,
  ensureLibraryDirectoryPermission,
  bookIdFor,
  folderBookId,
  isLibraryBook,
  loadLibraryDirectoryHandle,
  pickLibraryDirectory,
  saveLibraryDirectoryHandle,
  supportsLibraryDirectoryPicker,
  writeLibraryBookFile,
} from '../utils/libraryFolder';
import { triggerHaptic } from '../utils/haptics';
import { useModalA11y } from '../utils/useModalA11y';
import { FONT_FAMILY_META, THEME_TOKENS } from '../utils/themeTokens';
import {
  FONT_DESC_KEYS,
  MARGIN_LABEL_KEYS,
  PARAGRAPH_SPACING_KEYS,
  THEME_DESC_KEYS,
  THEME_ICONS,
  THEME_LABEL_KEYS,
  VERTICAL_MARGIN_LABEL_KEYS,
} from '../utils/readerOptionKeys';
import type { ThemeStyleTokens } from '../utils/themeTokens';
import { isNativeShell } from '../utils/privacyRoute';
import {
  listNativeLibraryBooks,
  loadNativeLibraryFolder,
  pickNativeDeviceBooks,
  pickNativeLibraryFolder,
  nativeContentBookId,
  importFailureDetail,
  importFailureReason,
  needsDiskPages,
  readNativeBooks,
  restoreNativeCbzPages,
  saveNativeLibraryFolder,
  supportsNativeLibraryFolder,
  type ImportFailure,
  type ImportFailureReason,
  type NativeBookRef,
  type NativeFolderRef,
} from '../utils/libraryFolderNative';
import {
  adoptContentIds,
  duplicateImportOf,
  fingerprintOf,
  forgetBooks,
  indexKey,
  isImportBlocked,
  isUnchanged,
  loadFolderIndex,
  pendingBooks,
  recordImportFailure,
  rememberBooks,
  saveFolderIndex,
  type BookFingerprint,
} from '../utils/libraryIndex';
import { syncCatalogFolder } from '../utils/libraryCatalog';
import {
  loadAutoBackupSettings,
  saveAutoBackupSettings,
  type AutoBackupResult,
  type AutoBackupSettings,
} from '../utils/autoBackup';
import { pickBackupFolder, supportsAutoBackupFolder } from '../utils/backupFolderNative';
import { APP_INFO } from '../config/appInfo';
import { AboutModal } from './AboutModal';
import { DiagnosticsView } from './DiagnosticsView';
import { ModalPortal } from './ModalPortal';
import { BookCoverImage } from './BookCoverImage';
import { CatalogView } from './CatalogView';
import { DictionaryManagerModal } from './DictionaryManagerModal';
import { PWAInstallButton } from './PWAInstallButton';
import { StatsView } from './StatsView';

export type LibrarySection = 'home' | 'all' | 'catalog' | 'stats' | 'settings';

interface LibraryViewProps {
  books: BookItem[];
  progressMap: Record<string, ReadingProgress>;
  stats: ReadingStatsData;
  settings: ReaderSettings;
  installedPacks: Record<string, DownloadedPackRecord>;
  collectionsState: LibraryCollectionsState;
  onCreateCollection: (name: string) => void;
  onDeleteCollection: (name: string) => void;
  onToggleBookCollection: (bookId: string, collectionName: string) => void;
  onInstallPack: (pack: DownloadedPackRecord) => void;
  onUninstallPack: (packId: string) => void;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  onOpenBook: (book: BookItem) => void;
  onImportBook: (book: BookItem) => void;
  /** Renombra lo que cuelga de un libro al adoptar su id por contenido. */
  onAdoptBookIds: (renames: BookIdRename[]) => Promise<void>;
  onDeleteImportedBook: (bookId: string) => void;
  onUpdateGoal: (minutes: number) => void;
  onLogSession: (minutes: number, pages?: number) => void;
  onToggleBookCompleted: (bookId: string) => void;
  onResetStats: () => void;
  onOpenPrivacy: () => void;
  onReplayTutorial: () => void;
  onExportBackup: (
    includeBooks: boolean,
    onProgress?: (percent: number) => void
  ) => Promise<{ fileName: string; bytes: number }>;
  /** Peso del respaldo de sólo datos, medido sobre el estado actual. */
  onEstimateBackup: () => number;
  /** Lee el archivo y cuenta lo que va a cambiar, sin escribir nada. */
  onInspectBackup: (
    file: File,
    applySettings: boolean,
    applyCollections: boolean,
    onProgress?: (percent: number) => void
  ) => Promise<ImportPreview>;
  /** Aplica el respaldo que quedó esperando confirmación. */
  onApplyBackup: () => Promise<ImportSummary>;
  /** Suelta el respaldo parseado que espera confirmación. */
  onDiscardBackup: () => void;
  /** Respaldo automático en la carpeta elegida, con el estado de la app. */
  onRunAutoBackup: () => Promise<AutoBackupResult>;
  /** Libros de la carpeta que todavía no se importaron (fase 2). */
  shelfBooks: BookItem[];
  /** Id del libro de la carpeta que se está importando ahora. */
  shelfOpeningId: string | null;
  /** Motivo del último fallo al abrir una tarjeta de la carpeta. */
  shelfMessage: string | null;
  onCatalogCoverNeeded: (bookId: string) => void;
  /** El catálogo cambió (importar, releer carpeta): la app lo vuelve a leer. */
  onCatalogChanged: () => void;
  activeSection: LibrarySection;
  onSelectSection: (section: LibrarySection) => void;
}

const BUILTIN_COLLECTIONS = ['all', 'reading', 'wishlist', 'completed', 'favorites'] as const;

/**
 * Cómics que se pasan a disco por pasada. Un CBZ grande tarda y no hay razón
 * para descomprimir la biblioteca entera de una vez: lo que sobra queda para
 * las relecturas siguientes, sin frenar la importación de libros nuevos.
 */
const MAX_PAGE_RESTORES_PER_PASS = 3;

interface NavItem {
  id: LibrarySection;
  labelKey: keyof UIStrings;
  shortLabelKey?: keyof UIStrings;
  icon: LucideIcon;
}

type PendingDeletion =
  | { kind: 'book'; bookId: string; title: string }
  | { kind: 'collection'; name: string };

const NAV_ITEMS: readonly NavItem[] = [
  { id: 'home', labelKey: 'navHome', icon: House },
  { id: 'all', labelKey: 'navLibrary', shortLabelKey: 'navLibraryShort', icon: Library },
  { id: 'catalog', labelKey: 'navCatalog', shortLabelKey: 'navCatalogShort', icon: Globe },
  { id: 'stats', labelKey: 'navStats', shortLabelKey: 'navStatsShort', icon: BarChart3 },
  {
    id: 'settings',
    labelKey: 'navSettings',
    shortLabelKey: 'navSettingsShort',
    icon: Settings,
  },
];

const IMPORT_ERROR_KEYS: Record<ImportErrorCode, keyof UIStrings> = {
  'too-large': 'importErrTooLarge',
  'not-zip': 'importErrNotZip',
  'not-epub': 'importErrNotEpub',
  drm: 'importErrDrm',
  corrupt: 'importErrCorrupt',
  empty: 'importErrEmpty',
  'no-text': 'importErrNoText',
  memory: 'importErrMemory',
  unsupported: 'importErrUnsupported',
};

const COLLECTION_LABEL_KEYS: Record<(typeof BUILTIN_COLLECTIONS)[number], keyof UIStrings> = {
  all: 'collectionAll',
  reading: 'collectionReading',
  wishlist: 'collectionWishlist',
  completed: 'collectionCompleted',
  favorites: 'collectionFavorites',
};

/**
 * Libros que no entraron, con su motivo, un reintento por libro, otro para
 * todos y un atajo para volver a elegirlos sueltos con el selector del sistema.
 */
function FolderFailures({
  failures,
  labels,
  onPick,
  onRetry,
  onRetryAll,
  busy = false,
  mutedClass,
  borderClass,
}: {
  failures: ImportFailure[];
  labels: {title: string; pick: string; retry: string; retryAll: string} & Record<
    ImportFailureReason,
    string
  >;
  onPick?: () => void;
  onRetry?: (failure: ImportFailure) => void;
  onRetryAll?: () => void;
  busy?: boolean;
  mutedClass: string;
  borderClass: string;
}) {
  if (failures.length === 0) return null;
  return (
    <div className={`mt-2 rounded-xl border ${borderClass} px-3 py-2`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold">{labels.title}</p>
        {onRetryAll && (
          <button
            type="button"
            onClick={onRetryAll}
            disabled={busy}
            className={`shrink-0 min-h-[32px] px-2 rounded-lg border ${borderClass} text-xs font-medium cursor-pointer disabled:opacity-60 disabled:cursor-wait`}
          >
            {labels.retryAll}
          </button>
        )}
      </div>
      <ul className="mt-1 space-y-0.5">
        {failures.map((failure) => (
          <li
            key={`${failure.path}:${failure.reason}`}
            className={`text-xs ${mutedClass} flex items-center justify-between gap-2`}
          >
            <span className="min-w-0 truncate">
              {failure.name} — {labels[failure.reason]}
              {failure.detail ? (
                <span className="ml-1 text-[10px] tabular-nums opacity-60">
                  {failure.detail}
                </span>
              ) : null}
            </span>
            {onRetry && (
              <button
                type="button"
                onClick={() => onRetry(failure)}
                disabled={busy}
                className={`shrink-0 min-h-[32px] px-2 rounded-lg border ${borderClass} text-xs font-medium cursor-pointer disabled:opacity-60 disabled:cursor-wait`}
              >
                {labels.retry}
              </button>
            )}
          </li>
        ))}
      </ul>
      {onPick && (
        <button
          type="button"
          onClick={onPick}
          className={`mt-2 min-h-[36px] px-3 rounded-lg border ${borderClass} text-xs font-medium cursor-pointer`}
        >
          {labels.pick}
        </button>
      )}
    </div>
  );
}

const RESERVED_COLLECTION_NAMES = new Set([
  'all',
  'reading',
  'wishlist',
  'completed',
  'favorites',
  'todos',
  'leyendo',
  'pendientes',
  'terminados',
  'favoritos',
  'comics',
  'cómics',
]);

interface SettingsDisclosureProps {
  title: string;
  description?: string;
  icon: React.ReactNode;
  t: ThemeStyleTokens;
  children: React.ReactNode;
  /** Avisa al plegar para soltar lo que el bloque tuviera cargado. */
  onOpenChange?: (open: boolean) => void;
}

/** Fila de ajustes plegable: usa <details> nativo, sin estado adicional. */
const SettingsDisclosure: React.FC<SettingsDisclosureProps> = ({
  title,
  description,
  icon,
  t,
  children,
  onOpenChange,
}) => (
  <details
    onToggle={(event) => onOpenChange?.(event.currentTarget.open)}
    className={`settings-disclosure rounded-2xl border ${t.borderClass} ${t.surfaceClass} overflow-hidden`}
  >
    <summary className="min-h-[56px] px-4 py-3 flex items-center gap-3 cursor-pointer select-none list-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current/30">
      <span
        className={`w-9 h-9 rounded-xl border ${t.borderClass} ${t.bgClass} flex items-center justify-center shrink-0`}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{title}</span>
        {description ? (
          <span className={`block text-xs truncate ${t.mutedClass}`}>{description}</span>
        ) : null}
      </span>
      <span className="settings-disclosure-chevron w-4 h-4 shrink-0 opacity-60 inline-flex items-center justify-center transition-transform">
        <ChevronDown className="w-4 h-4" />
      </span>
    </summary>
    <div className={`px-4 pb-4 pt-1 border-t ${t.borderClass}`}>{children}</div>
  </details>
);

const COVER_CHIP_CORNER = {
  'top-left': 'top-2 left-2',
  'top-right': 'top-2 right-2',
  'bottom-left': 'bottom-2 left-2',
} as const;

type CoverChipCorner = keyof typeof COVER_CHIP_CORNER;

interface CoverChipProps {
  t: ThemeStyleTokens;
  corner: CoverChipCorner;
  children: React.ReactNode;
  /** Con acción se vuelve un botón táctil de 36 px; sin ella es una etiqueta. */
  action?: {
    label: string;
    onClick: () => void;
    title?: string;
    accent?: boolean;
    popover?: boolean;
  };
}

/**
 * Única superficie que se apoya sobre una portada. Etiqueta y acciones comparten
 * fondo, borde y posición, pero no forma: la etiqueta de progreso es un `span`
 * compacto con su `shadow-sm`, y las acciones son botones de 36 px que no fijan
 * sombra porque el tema ya les da `--button-shadow` en reposo y al presionar.
 */
const CoverChip: React.FC<CoverChipProps> = ({ t, corner, children, action }) => {
  const position = `absolute ${COVER_CHIP_CORNER[corner]} border`;
  const surface = `${t.bgClass} ${t.borderClass}`;

  if (!action) {
    return (
      <span
        className={`${position} ${surface} ${t.inkClass} whitespace-nowrap rounded-md px-2 py-1 text-[10px] font-semibold tabular-nums shadow-sm`}
      >
        {children}
      </span>
    );
  }

  const tone = action.accent
    ? `${t.accentBgClass} border-transparent`
    : `${surface} opacity-85 hover:opacity-100`;

  return (
    <button
      type="button"
      data-collection-popover={action.popover ? 'true' : undefined}
      onClick={action.onClick}
      aria-label={action.label}
      title={action.title}
      className={`${position} ${tone} min-w-9 min-h-9 rounded-lg flex items-center justify-center cursor-pointer transition-opacity`}
    >
      {children}
    </button>
  );
};

interface LibraryCarouselProps {
  books: BookItem[];
  progressMap: Record<string, ReadingProgress>;
  collectionsState: LibraryCollectionsState;
  settings: ReaderSettings;
  t: ThemeStyleTokens;
  ui: UIStrings;
  compact: boolean;
  hapticsEnabled: boolean;
  assigningBookId: string | null;
  onAssigningBookId: (bookId: string | null) => void;
  onOpenBook: (book: BookItem) => void;
  onToggleBookCollection: (bookId: string, collectionName: string) => void;
  onRequestDeleteBook: (book: BookItem) => void;
}

/** Vista coverflow: portadas en perspectiva, con la portada activa al frente. */
const LibraryCarousel: React.FC<LibraryCarouselProps> = ({
  books,
  progressMap,
  collectionsState,
  settings,
  t,
  ui,
  compact,
  hapticsEnabled,
  assigningBookId,
  onAssigningBookId,
  onOpenBook,
  onToggleBookCollection,
  onRequestDeleteBook,
}) => {
  const [index, setIndex] = useState(0);
  const currentIndex = Math.min(index, Math.max(0, books.length - 1));
  const current = books[currentIndex];
  const coverRefs = useRef(new Map<string, HTMLButtonElement>());
  const pendingFocusBookIdRef = useRef<string | null>(null);

  const move = (direction: number) => {
    if (books.length < 2) return;
    setIndex((value) => {
      const base = Math.min(value, Math.max(0, books.length - 1));
      return (base + direction + books.length) % books.length;
    });
  };

  const handleCarouselKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const direction =
      event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (!direction) return;

    event.preventDefault();
    if (books.length < 2) return;

    const fromCover =
      event.target instanceof HTMLElement &&
      Boolean(event.target.closest('[data-carousel-cover="true"]'));
    if (fromCover) {
      const nextBook = books[(currentIndex + direction + books.length) % books.length];
      if (nextBook) pendingFocusBookIdRef.current = nextBook.id;
    }

    move(direction);
  };

  const {
    offset: dragOffset,
    handlers: swipeHandlers,
    isClickSuppressed,
  } = useHorizontalSwipe({
    canMove: books.length > 1,
    onSwipe: (direction) => move(direction),
  });

  useEffect(() => {
    setIndex((value) => Math.min(value, Math.max(0, books.length - 1)));
  }, [books.length]);

  useEffect(() => {
    const targetId = pendingFocusBookIdRef.current;
    if (!targetId) return;
    pendingFocusBookIdRef.current = null;
    coverRefs.current.get(targetId)?.focus();
  }, [currentIndex, books.length]);

  if (!current) return null;

  const step = compact ? 128 : 200;
  const depth = compact ? 110 : 170;
  const currentProgress = progressMap[current.id];
  const currentCollections = collectionsState.assignments[current.id] ?? [];
  const collectionOptions = [
    { id: 'favorites', label: ui.collectionFavorites },
    { id: 'wishlist', label: ui.collectionWishlist },
    { id: 'reading', label: ui.collectionReading },
    { id: 'completed', label: ui.collectionCompleted },
    ...collectionsState.customNames.map((name) => ({ id: name, label: name })),
  ];

  return (
    <div className="mx-auto w-full max-w-7xl lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-center lg:gap-x-8 lg:gap-y-3">
      <div
        role="region"
        aria-roledescription="carousel"
        aria-label={ui.libraryCarouselView}
        tabIndex={0}
        onKeyDown={handleCarouselKeyDown}
        {...swipeHandlers}
        className="relative flex h-[46svh] max-h-[26rem] min-h-[16rem] items-center justify-center overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B45309] sm:h-[52svh] sm:max-h-[30rem] lg:col-start-1 lg:row-start-1 lg:h-[calc(100svh-20rem)] lg:max-h-[34rem] lg:min-h-[18rem] xl:h-[calc(100svh-17rem)] sm:rounded-2xl"
        style={{ perspective: '1400px', touchAction: 'pan-y pinch-zoom' }}
      >
        <div
          className={`relative size-full ${
            dragOffset === 0 ? 'transition-transform duration-300 ease-out' : ''
          }`}
          style={{
            transformStyle: 'preserve-3d',
            transform: `translate3d(${dragOffset}px, 0, 0)`,
          }}
        >
          {books.map((book, bookIndex) => {
            let offset = bookIndex - currentIndex;
            if (books.length > 1) {
              if (offset > books.length / 2) offset -= books.length;
              if (offset < -books.length / 2) offset += books.length;
            }
            const distance = Math.abs(offset);
            if (distance > 2) return null;
            const progress = progressMap[book.id];
            const showColor =
              book.category === 'comic' || settings.theme === 'color';
            const isCurrent = offset === 0;
            return (
              <div
                key={book.id}
                className="absolute left-1/2 top-1/2 h-[calc(100%-2.5rem)] w-auto aspect-[3/4] transition-all duration-500 ease-out"
                style={{
                  transform: `translate(-50%, -50%) translateX(${offset * step}px) translateZ(${-distance * depth}px) rotateY(${offset * -30}deg) scale(${1 - distance * 0.055})`,
                  opacity: isCurrent ? 1 : distance === 1 ? 0.78 : 0.38,
                  zIndex: 20 - distance,
                  transformStyle: 'preserve-3d',
                }}
              >
                <button
                  type="button"
                  data-carousel-cover="true"
                  ref={(node) => {
                    if (node) coverRefs.current.set(book.id, node);
                    else coverRefs.current.delete(book.id);
                  }}
                  onClick={() => {
                    if (isClickSuppressed()) return;
                    if (isCurrent) {
                      onOpenBook(book);
                    } else {
                      triggerHaptic('tap', hapticsEnabled);
                      setIndex(bookIndex);
                    }
                  }}
                  aria-label={isCurrent ? `${ui.openBook}: ${book.title}` : book.title}
                  aria-current={isCurrent ? 'true' : undefined}
                  tabIndex={isCurrent ? 0 : -1}
                  className="size-full overflow-hidden rounded-2xl bg-current/5 pv-float cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B45309]"
                >
                  <BookCoverImage
                    src={book.coverUrl}
                    alt={book.title}
                    title={book.title}
                    filterStyle={
                      showColor ? THEME_TOKENS.color.imageFilter : t.imageFilter
                    }
                    className="size-full object-contain"
                  />
                  {progress && (
                    <CoverChip t={t} corner="bottom-left">
                      {progress.percentage}%
                    </CoverChip>
                  )}
                </button>

                {/* La tapa activa lleva las mismas acciones que en la grilla:
                    estanterias y, si el libro es importado, borrar. Las vecinas
                    solo navegan, asi que no se pintan chips sobre ellas. */}
                {isCurrent && (
                  <CoverChip
                    t={t}
                    corner="top-left"
                    action={{
                      label: fill(ui.organizeBook, { title: book.title }),
                      title: ui.addToCollection,
                      accent: currentCollections.length > 0,
                      popover: true,
                      onClick: () => {
                        triggerHaptic('tap', hapticsEnabled);
                        onAssigningBookId(assigningBookId === book.id ? null : book.id);
                      },
                    }}
                  >
                    <FolderHeart className="w-4 h-4" />
                  </CoverChip>
                )}

                {isCurrent && book.isUserImported && (
                  <CoverChip
                    t={t}
                    corner="top-right"
                    action={{
                      label: fill(ui.removeBook, { title: book.title }),
                      onClick: () => onRequestDeleteBook(book),
                    }}
                  >
                    <Trash2 className="w-4 h-4" />
                  </CoverChip>
                )}

                {isCurrent && assigningBookId === current.id && (
                  <div
                    data-collection-popover="true"
                    onClick={(event) => event.stopPropagation()}
                    className={`absolute top-12 left-2 right-2 z-20 rounded-xl border ${t.borderClass} ${t.bgClass} p-2.5 text-left shadow-xl space-y-1.5`}
                  >
                    <div className="flex items-center justify-between gap-1 pb-1 border-b border-current/10">
                      <span className="text-[11px] font-semibold">{ui.shelves}</span>
                      <button
                        type="button"
                        onClick={() => onAssigningBookId(null)}
                        aria-label={ui.closeSelector}
                        className="p-0.5 rounded hover:bg-current/10 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {collectionOptions.map((option) => {
                      const checked = currentCollections.includes(option.id);
                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => {
                            triggerHaptic('toggle', hapticsEnabled);
                            onToggleBookCollection(current.id, option.id);
                          }}
                          className={`w-full min-h-[32px] px-2 rounded-lg text-xs flex items-center justify-between gap-2 cursor-pointer ${
                            checked ? t.accentBgClass : 'hover:bg-current/5'
                          }`}
                        >
                          <span className="truncate">{option.label}</span>
                          {checked && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div
        className="mt-3 flex items-center justify-center gap-2 lg:col-start-1 lg:row-start-2 lg:mt-0"
        role="group"
        aria-label={ui.libraryCarouselView}
      >
        <button
          type="button"
          onClick={() => {
            if (isClickSuppressed()) return;
            move(-1);
          }}
          disabled={books.length < 2}
          aria-label={ui.previousBook}
          className={`min-h-[44px] min-w-[44px] rounded-full border ${t.borderClass} ${t.surfaceClass} inline-flex items-center justify-center cursor-pointer disabled:opacity-25 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B45309]`}
        >
          <ChevronLeft className="w-5 h-5" aria-hidden="true" />
        </button>
        <span
          className={`min-w-[84px] rounded-full border ${t.borderClass} ${t.surfaceClass} px-3 py-2 text-center text-xs font-semibold tabular-nums`}
          aria-live="polite"
          aria-atomic="true"
        >
          {currentIndex + 1} / {books.length}
        </span>
        <button
          type="button"
          onClick={() => {
            if (isClickSuppressed()) return;
            move(1);
          }}
          disabled={books.length < 2}
          aria-label={ui.nextBook}
          className={`min-h-[44px] min-w-[44px] rounded-full border ${t.borderClass} ${t.surfaceClass} inline-flex items-center justify-center cursor-pointer disabled:opacity-25 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B45309]`}
        >
          <ChevronRight className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      <div className="mx-auto mt-4 max-w-3xl lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mx-0 lg:mt-0 lg:max-w-none lg:self-center">
        <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 lg:flex-col lg:items-start lg:gap-5">
          <div className="min-w-0 text-center sm:text-left">
            <h3 className="text-2xl sm:text-3xl lg:text-2xl font-semibold leading-tight text-balance">
              {current.title}
            </h3>
            <p className={`mt-1 text-sm truncate ${t.mutedClass}`}>{current.author}</p>
            <p className={`mt-0.5 text-xs tabular-nums ${t.mutedClass}`}>
              {current.formatLabel}
              {currentProgress ? ` · ${currentProgress.percentage}%` : ''}
            </p>
          </div>

          {/* En tactil la portada central ya abre el libro; el boton queda para
              punteros finos, donde el clic sobre la tapa no es obvio. */}
          <button
            type="button"
            onClick={() => onOpenBook(current)}
            className={`min-h-[48px] w-full max-w-xs px-5 rounded-xl text-sm font-semibold cursor-pointer pointer-coarse:hidden sm:w-auto sm:max-w-none sm:flex-none ${t.accentBgClass}`}
          >
            {ui.openBook}
          </button>
        </div>
      </div>
    </div>
  );
};

interface HomeBookRailProps {
  id: string;
  title: string;
  books: BookItem[];
  progressMap: Record<string, ReadingProgress>;
  settings: ReaderSettings;
  t: ThemeStyleTokens;
  ui: UIStrings;
  onOpenBook: (book: BookItem) => void;
}

/** Fila horizontal de Inicio: portadas compactas con progreso cuando existe. */
const HomeBookRail: React.FC<HomeBookRailProps> = ({
  id,
  title,
  books,
  progressMap,
  settings,
  t,
  ui,
  onOpenBook,
}) => {
  if (books.length === 0) return null;

  return (
    <section aria-labelledby={id} className="space-y-4">
      <h2 id={id} className="text-xl sm:text-2xl font-semibold tracking-tight">
        {title}
      </h2>
      <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:gap-4 sm:px-0">
        {books.map((book) => {
          const progress = progressMap[book.id];
          const showColorPreview =
            book.category === 'comic' || settings.theme === 'color';
          const showProgress = Boolean(
            progress && (progress.completed || progress.percentage > 0)
          );

          return (
            <button
              key={book.id}
              type="button"
              onClick={() => onOpenBook(book)}
              aria-label={`${ui.openBook}: ${book.title}`}
              className="group flex w-36 shrink-0 snap-start flex-col items-start justify-start rounded-xl bg-transparent text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current/30 sm:w-40 lg:w-44"
            >
              <span className="relative block aspect-[3/4] overflow-hidden rounded-xl bg-current/5 pv-float transition-transform duration-200 group-hover:-translate-y-0.5">
                <BookCoverImage
                  src={book.coverUrl}
                  alt={book.title}
                  title={book.title}
                  filterStyle={
                    showColorPreview ? THEME_TOKENS.color.imageFilter : t.imageFilter
                  }
                  className="size-full object-contain"
                />
                {showProgress && progress ? (
                  <CoverChip t={t} corner="bottom-left">
                    {progress.percentage}%
                  </CoverChip>
                ) : null}
              </span>
              {/* Con carátula el nombre ya se lee en la lámina: la etiqueta
                  queda sólo para los libros que no traen imagen. */}
              {!book.coverUrl && (
                <span className="mt-2 block min-h-10 text-sm font-semibold leading-snug line-clamp-2 group-hover:underline">
                  {book.title}
                </span>
              )}
              <span className={`mt-0.5 block truncate text-xs ${t.mutedClass}`}>
                {book.author}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};

export const LibraryView: React.FC<LibraryViewProps> = ({
  books,
  progressMap,
  stats,
  settings,
  installedPacks,
  collectionsState,
  onCreateCollection,
  onDeleteCollection,
  onToggleBookCollection,
  onInstallPack,
  onUninstallPack,
  onUpdateSettings,
  onOpenBook,
  onImportBook,
  onAdoptBookIds,
  onDeleteImportedBook,
  onUpdateGoal,
  onLogSession,
  onToggleBookCompleted,
  onResetStats,
  onOpenPrivacy,
  onReplayTutorial,
  onExportBackup,
  onInspectBackup,
  onApplyBackup,
  onEstimateBackup,
  onDiscardBackup,
  onRunAutoBackup,
  shelfBooks,
  shelfOpeningId,
  shelfMessage,
  onCatalogCoverNeeded,
  onCatalogChanged,
  activeSection,
  onSelectSection,
}) => {
  // Alias del prop: en las funciones de carpeta hay locales llamados `books`.
  const libraryBooks = books;
  const libraryIdSet = () => new Set(libraryBooks.map((item) => item.id));
  const adaptive = useAdaptiveLayout();
  const isOnline = useOnlineStatus();
  const {
    isInstallable: isPwaInstallable,
    isInstalled: isPwaInstalled,
    isIOS: isPwaIOS,
    install: installPwa,
  } = usePWAInstall();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const libraryBookInputRef = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [isImportingFolder, setIsImportingFolder] = useState(false);
  const [isImportingLibraryBook, setIsImportingLibraryBook] = useState(false);
  const [libraryDirectory, setLibraryDirectory] =
    useState<FileSystemDirectoryHandle | null>(null);
  const [folderMessage, setFolderMessage] = useState<string | null>(null);
  const [folderFailures, setFolderFailures] = useState<ImportFailure[]>([]);
  const [addBooksOpen, setAddBooksOpen] = useState(false);
  // Libro cuyo detalle se está mirando desde el menú de su tapa.
  const [bookSheetId, setBookSheetId] = useState<string | null>(null);
  const [dictManagerOpen, setDictManagerOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  // Respaldo: exportar el archivo y recuperarlo después.
  const [backupBusy, setBackupBusy] = useState<'export' | 'import' | null>(null);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  // Las dos cosas van desmarcadas: el respaldo normal son sólo datos, y no
  // cambia el tema, la letra, el idioma ni las colecciones salvo que se pida.
  const [backupIncludeBooks, setBackupIncludeBooks] = useState(false);
  const [backupApplyExtras, setBackupApplyExtras] = useState(false);
  // Lo que va a cambiar el archivo elegido, a la espera de confirmación.
  const [backupPreview, setBackupPreview] = useState<ImportPreview | null>(null);
  // Porcentaje del worker mientras arma o lee el ZIP; sin dato, texto solo.
  const [backupPercent, setBackupPercent] = useState<number | null>(null);
  const backupFileRef = useRef<HTMLInputElement | null>(null);

  // Respaldo automático: la carpeta vive en sus propios ajustes porque la
  // configuración del lector no tiene por qué viajar con un permiso del SAF.
  const [autoBackup, setAutoBackup] = useState<AutoBackupSettings>(() =>
    loadAutoBackupSettings()
  );
  const [autoBackupBusy, setAutoBackupBusy] = useState(false);
  const [autoBackupMessage, setAutoBackupMessage] = useState<string | null>(null);

  const handleAutoBackupFolder = async () => {
    if (autoBackupBusy) return;
    const folder = await pickBackupFolder();
    if (!folder) return;
    setAutoBackupMessage(null);
    setAutoBackup(saveAutoBackupSettings({ folder, enabled: true, lastError: null }));
  };

  const handleAutoBackupRemove = () => {
    setAutoBackupMessage(null);
    setAutoBackup(
      saveAutoBackupSettings({ folder: null, enabled: false, lastFileName: '', lastError: null })
    );
  };

  const handleAutoBackupToggle = (enabled: boolean) => {
    setAutoBackup(saveAutoBackupSettings({ enabled }));
  };

  const handleAutoBackupNow = async () => {
    if (autoBackupBusy) return;
    setAutoBackupBusy(true);
    try {
      const result = await onRunAutoBackup();
      setAutoBackup(loadAutoBackupSettings());
      if (result.status === 'done') {
        setAutoBackupMessage(fill(ui.autoBackupLastRun, { file: result.fileName ?? '—' }));
      } else if (result.status === 'failed') {
        setAutoBackupMessage(fill(ui.autoBackupFailed, { reason: result.reason ?? '—' }));
      } else {
        setAutoBackupMessage(ui.autoBackupNativeOnly);
      }
    } finally {
      setAutoBackupBusy(false);
    }
  };
  const storage = useStorageStatus();
  const storageLine =
    storage.usage !== null && storage.quota !== null
      ? `${formatBytes(storage.usage, settings.uiLanguage)} / ${formatBytes(
          storage.quota,
          settings.uiLanguage
        )}`
      : null;

  const handleExportBackup = async () => {
    if (backupBusy) return;
    triggerHaptic('tap', hapticsEnabled);
    setBackupBusy('export');
    setBackupMessage(null);
    try {
      setBackupPercent(0);
      const { fileName, bytes } = await onExportBackup(backupIncludeBooks, setBackupPercent);
      setBackupMessage(
        fill(ui.backupExportDone, {
          name: fileName,
          size: formatBytes(bytes, settings.uiLanguage) ?? '—',
        })
      );
      void storage.refresh();
    } catch (error) {
      // El tope se explica con el peso real en vez del mensaje interno.
      setBackupMessage(
        error instanceof BackupTooLargeError
          ? fill(ui.backupExportTooLarge, {
              size: formatBytes(error.bytes, settings.uiLanguage) ?? '—',
              limit: formatBytes(error.limit, settings.uiLanguage) ?? '—',
            })
          : error instanceof Error
          ? error.message
          : '—'
      );
    } finally {
      setBackupBusy(null);
      setBackupPercent(null);
    }
  };

  // Elegir el archivo no escribe nada: se parsea, se cuenta el cambio y se pide
  // confirmación. El archivo queda en memoria en App hasta ese momento.
  const handleBackupFileChosen = async (file: File | null | undefined) => {
    if (!file || backupBusy) return;
    triggerHaptic('tap', hapticsEnabled);
    setBackupBusy('import');
    setBackupMessage(null);
    setBackupPreview(null);
    try {
      setBackupPercent(0);
      const preview = await onInspectBackup(
        file,
        backupApplyExtras,
        backupApplyExtras,
        setBackupPercent
      );
      setBackupPreview(preview);
    } catch (error) {
      setBackupMessage(
        fill(ui.backupImportInvalid, { reason: error instanceof Error ? error.message : '—' })
      );
    } finally {
      setBackupBusy(null);
      setBackupPercent(null);
      if (backupFileRef.current) backupFileRef.current.value = '';
    }
  };

  // Cancelar suelta el respaldo parseado: sin confirmación no hay nada que
  // aplicar y puede ocupar lo mismo que el archivo hasta el tope.
  const handleCancelBackup = () => {
    if (backupBusy) return;
    triggerHaptic('tap', hapticsEnabled);
    setBackupPreview(null);
    onDiscardBackup();
  };

  // El bloque de respaldo plegado, o el cambio de sección, dejan la vista
  // previa sin respaldo detrás: se suelta todo para no retener megabytes.
  const handleBackupBlockOpenChange = (open: boolean) => {
    if (open || backupBusy) return;
    setBackupPreview(null);
    onDiscardBackup();
  };

  React.useEffect(() => {
    if (activeSection === 'settings' || backupBusy) return;
    setBackupPreview(null);
    onDiscardBackup();
  }, [activeSection, backupBusy, onDiscardBackup]);

  const handleConfirmBackup = async () => {
    if (backupBusy || !backupPreview) return;
    triggerHaptic('tap', hapticsEnabled);
    setBackupBusy('import');
    setBackupMessage(null);
    try {
      const summary = await onApplyBackup();
      setBackupMessage(
        fill(ui.backupImportDone, {
          books: summary.books,
          progress: summary.progress,
          notes: summary.notes,
        })
      );
      setBackupPreview(null);
      void storage.refresh();
    } catch (error) {
      setBackupMessage(
        fill(ui.backupImportInvalid, { reason: error instanceof Error ? error.message : '—' })
      );
    } finally {
      setBackupBusy(null);
    }
  };

  // Peso estimado antes de exportar: el manifiesto se mide de verdad y, con
  // libros marcados, se le suma lo que el navegador dice que ocupa la
  // biblioteca (no se leen las imágenes sólo para pesarlas).
  const backupEstimate = React.useMemo(() => {
    const manifestBytes = onEstimateBackup();
    if (!backupIncludeBooks) return { kind: 'data' as const, bytes: manifestBytes };
    if (storage.usage === null) return { kind: 'unknown' as const, bytes: manifestBytes };
    return { kind: 'books' as const, bytes: manifestBytes + storage.usage };
  }, [onEstimateBackup, backupIncludeBooks, storage.usage]);
  const [pendingDeletion, setPendingDeletion] = useState<PendingDeletion | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [shelfTypeFilter, setShelfTypeFilter] = useState<'all' | 'illustrated'>('all');
  const [activeCollection, setActiveCollection] = useState<string>('all');
  const [creatingCollection, setCreatingCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [assigningBookId, setAssigningBookId] = useState<string | null>(null);
  const [shelvesMenuOpen, setShelvesMenuOpen] = useState(false);
  const shelvesTriggerRef = useRef<HTMLButtonElement | null>(null);
  const shelvesMenuRef = useRef<HTMLDivElement | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'carousel'>(() => {
    try {
      return localStorage.getItem('papelvivo_library_view_v1') === 'carousel'
        ? 'carousel'
        : 'grid';
    } catch {
      return 'grid';
    }
  });
  const lastLightThemeRef = useRef<ReadingTheme>(
    settings.theme === 'night' ? 'eink' : settings.theme
  );
  // Carpeta elegida en Android (SAF): el WebView no tiene File System Access.
  const [nativeFolder, setNativeFolder] = useState<NativeFolderRef | null>(null);

  const t = THEME_TOKENS[settings.theme];
  const isNightTheme = settings.theme === 'night';
  const canPersistLibraryFolder = supportsLibraryDirectoryPicker();
  const canPickNativeFolder = supportsNativeLibraryFolder();
  const needsFolderForImport = !libraryDirectory && canPersistLibraryFolder;
  const addBooksDialogRef = useModalA11y(addBooksOpen, () => setAddBooksOpen(false));
  const deleteDialogRef = useModalA11y(pendingDeletion !== null, () =>
    setPendingDeletion(null)
  );
  const bookSheetRef = useModalA11y(bookSheetId !== null, () => setBookSheetId(null));
  const ui = getUIStrings(settings.uiLanguage ?? 'en');

  // Mientras el worker trabaja se muestra el porcentaje; sin dato, sólo el texto.
  const backupWorkingLabel =
    backupPercent !== null ? `${ui.backupWorking} ${backupPercent}%` : ui.backupWorking;
  const nativeShell = isNativeShell();
  const installedPackCount = Object.keys(installedPacks).length;
  const hapticsEnabled = settings.hapticsEnabled ?? true;
  const deletionCopy = !pendingDeletion
    ? null
    : pendingDeletion.kind === 'book'
    ? {
        title: ui.confirmDeleteBookTitle,
        body: fill(ui.confirmDeleteBookBody, { title: pendingDeletion.title }),
        action: ui.removeBookAction,
      }
    : {
        title: ui.confirmDeleteCollectionTitle,
        body: fill(ui.confirmDeleteCollectionBody, { name: pendingDeletion.name }),
        action: ui.deleteCollectionAction,
      };

  useEffect(() => {
    if (!assigningBookId) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-collection-popover="true"]')) {
        setAssigningBookId(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAssigningBookId(null);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [assigningBookId]);

  useEffect(() => {
    try {
      localStorage.setItem('papelvivo_library_view_v1', viewMode);
    } catch {
      // El modo de vista es una preferencia; si el almacenamiento falla, no bloquea la app.
    }
  }, [viewMode]);

  // El atributo no está en los tipos de React, así que se aplica al montar.
  useEffect(() => {
    const input = folderInputRef.current;
    if (!input) return;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
  }, []);

  useEffect(() => {
    let active = true;
    setNativeFolder(loadNativeLibraryFolder());
    void loadLibraryDirectoryHandle().then((handle) => {
      if (active && handle) setLibraryDirectory(handle);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (settings.theme !== 'night') {
      lastLightThemeRef.current = settings.theme;
    }
  }, [settings.theme]);

  const selectSectionWithHaptic = (section: LibrarySection) => {
    triggerHaptic('tap', hapticsEnabled);
    onSelectSection(section);
  };

  // Gesto de volver del teléfono: desde una sección vuelve a la estantería, no a
  // segundo plano. En la estantería no atiende y el gesto sigue su curso.
  useBackHandler(() => {
    if (!leavesSection(activeSection)) return false;
    selectSectionWithHaptic(SHELF_SECTION);
    return true;
  });

  // El detalle abierto se cierra con el gesto antes que la sección.
  useBackHandler(() => {
    setBookSheetId(null);
    return true;
  }, bookSheetId !== null);

  const openBookWithHaptic = (book: BookItem) => {
    triggerHaptic('tap', hapticsEnabled);
    onOpenBook(book);
  };

  const requestDeleteBook = (book: BookItem) => {
    triggerHaptic('tap', hapticsEnabled);
    setAssigningBookId(null);
    setPendingDeletion({ kind: 'book', bookId: book.id, title: book.title });
  };

  const requestDeleteCollection = (name: string) => {
    triggerHaptic('tap', hapticsEnabled);
    setPendingDeletion({ kind: 'collection', name });
  };

  const confirmPendingDeletion = () => {
    if (!pendingDeletion) return;
    triggerHaptic('boundary', hapticsEnabled);
    if (pendingDeletion.kind === 'book') {
      onDeleteImportedBook(pendingDeletion.bookId);
      // Quitarlo de la biblioteca también lo olvida: la relectura lo trae de nuevo.
      saveFolderIndex(forgetBooks(loadFolderIndex(), [pendingDeletion.bookId]));
    } else {
      if (activeCollection === pendingDeletion.name) setActiveCollection('all');
      onDeleteCollection(pendingDeletion.name);
    }
    setPendingDeletion(null);
  };

  const toggleLightDark = () => {
    triggerHaptic('toggle', hapticsEnabled);
    onUpdateSettings({
      theme: isNightTheme ? lastLightThemeRef.current : 'night',
    });
  };

  // Libros empezados y todavía sin terminar, del más reciente al más antiguo.
  const inProgressBooks = React.useMemo(
    () =>
      books
        .filter((book) => {
          const progress = progressMap[book.id];
          return Boolean(
            progress &&
              !progress.completed &&
              progress.percentage > 0 &&
              progress.percentage < 100
          );
        })
        .sort(
          (a, b) =>
            (progressMap[b.id]?.lastReadAt ?? 0) -
            (progressMap[a.id]?.lastReadAt ?? 0)
        ),
    [books, progressMap]
  );

  // El destacado es la lectura en curso más reciente; si no hay, el último libro tocado.
  const featuredBook = React.useMemo(() => {
    if (inProgressBooks.length > 0) return inProgressBooks[0];

    let latestBook = books[0];
    let latestTime = -1;
    for (const b of books) {
      const p = progressMap[b.id];
      if (p && p.lastReadAt > latestTime) {
        latestTime = p.lastReadAt;
        latestBook = b;
      }
    }
    return latestBook;
  }, [books, progressMap, inProgressBooks]);

  const otherReadingBooks = React.useMemo(
    () => inProgressBooks.filter((book) => book.id !== featuredBook?.id).slice(0, 6),
    [inProgressBooks, featuredBook]
  );

  // La biblioteca antepone las importaciones, así que el orden actual marca las novedades.
  const recentBooks = React.useMemo(() => {
    const excludedIds = new Set<string>();
    if (featuredBook) excludedIds.add(featuredBook.id);
    for (const book of inProgressBooks) excludedIds.add(book.id);
    return books.filter((book) => !excludedIds.has(book.id)).slice(0, 6);
  }, [books, featuredBook, inProgressBooks]);

  // La estantería suma lo que está en la carpeta sin importar: misma tarjeta,
  // misma búsqueda y mismos filtros, y al abrirlo se importa en ese momento.
  const allBooks = React.useMemo(() => [...books, ...shelfBooks], [books, shelfBooks]);

  // Detalle de un libro: lo abre el menú de la esquina de la tapa.
  const bookSheetBook = allBooks.find((item) => item.id === bookSheetId) ?? null;
  const bookSheetProgress = bookSheetBook ? progressMap[bookSheetBook.id] : undefined;
  const bookSheetCollections = bookSheetBook
    ? collectionsState.assignments[bookSheetBook.id] ?? []
    : [];
  const bookSheetCollectionOptions = [
    { id: 'favorites', label: ui.collectionFavorites },
    { id: 'wishlist', label: ui.collectionWishlist },
    { id: 'reading', label: ui.collectionReading },
    { id: 'completed', label: ui.collectionCompleted },
    ...collectionsState.customNames.map((name) => ({ id: name, label: name })),
  ];

  const filteredBooks = React.useMemo(() => {
    const bySection =
      activeCollection === 'comics'
        ? allBooks.filter((b) => b.category === 'comic')
        : shelfTypeFilter === 'illustrated'
        ? allBooks.filter((b) => b.category === 'illustrated' || b.category === 'comic')
        : allBooks;

    const byCollection =
      activeCollection === 'comics' || activeCollection === 'all'
        ? bySection
        : bySection.filter((book) => {
            const assigned = collectionsState.assignments[book.id] ?? [];
            const prog = progressMap[book.id];
            const isCompleted = Boolean(prog?.completed || (prog?.percentage ?? 0) >= 100);
            const isReading = Boolean(prog && prog.percentage > 0 && !isCompleted);

            if (activeCollection === 'reading') {
              return isReading || assigned.includes('reading');
            }
            if (activeCollection === 'completed') {
              return isCompleted || assigned.includes('completed');
            }
            if (activeCollection === 'wishlist') {
              return (
                assigned.includes('wishlist') ||
                (!prog && !assigned.includes('completed') && !assigned.includes('reading'))
              );
            }
            return assigned.includes(activeCollection);
          });

    const normalizedQuery = searchQuery
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    if (!normalizedQuery) return byCollection;

    return byCollection.filter((book) => {
      const title = book.title
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      const author = book.author
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      return title.includes(normalizedQuery) || author.includes(normalizedQuery);
    });
  }, [
    allBooks,
    shelfTypeFilter,
    activeCollection,
    collectionsState.assignments,
    progressMap,
    searchQuery,
  ]);

  // Portada bajo demanda: sólo de lo que la grilla está dibujando.
  useEffect(() => {
    for (const book of filteredBooks) {
      if (book.catalogPath) onCatalogCoverNeeded(book.id);
    }
  }, [filteredBooks, onCatalogCoverNeeded]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setImportError(null);
    try {
      const imported = await importFilesToLibrary(files, settings.uiLanguage ?? 'en');
      onImportBook(imported);
      onOpenBook(imported);
    } catch (err) {
      setImportError(
        err instanceof ImportError
          ? fill(ui[IMPORT_ERROR_KEYS[err.code]], err.params ?? {})
          : err instanceof Error
          ? err.message
          : ui.importErrorGeneric
      );
    } finally {
      e.target.value = '';
    }
  };

  /** Tamaño y fecha salen del listado de SAF: el File copiado trae la hora de hoy. */
  const nativeFingerprint =
    (books: NativeBookRef[]) =>
    (path: string, file: File): BookFingerprint => {
      const meta =
        books.find((book) => book.path === path) ??
        books.find((book) => book.name === file.name);
      return {path, name: file.name, size: meta?.size, modified: meta?.modified};
    };

  /**
   * Uri nativa de cada archivo de la carpeta, para que el importador no dependa
   * del mapa de fuentes: ese mapa sólo tiene lo que esta pasada copió.
   */
  const nativeUri =
    (books: NativeBookRef[]) =>
    (path: string): string | undefined =>
      books.find((book) => book.path === path)?.uri;

  /**
   * Los libros que no cambiaron tampoco se copian, pero necesitan su id por
   * contenido. El plugin lee las dos ventanas de 64 KB sin copiar el archivo, así
   * que esta pasada —una sola por libro— es barata incluso con un PDF de 300 MB.
   */
  /**
   * Cómics de la carpeta que tienen el id por contenido pero las páginas todavía
   * en memoria. La relectura no copia los libros sin cambios, así que nunca
   * pasan por el importador y sin esto se quedan cargando todo el CBZ: se
   * reparan con la uri del listado y el id del índice como directorio.
   *
   * `booksByPath` se arma antes de adoptar los ids: después del renombre, el
   * prop `books` conserva el libro con el id viejo y no habría cómo encontrarlo.
   */
  const restoreFolderCbzPages = async (
    folderName: string,
    listed: NativeBookRef[],
    booksByPath: Map<string, BookItem>
  ) => {
    const uriOf = new Map(listed.map((book) => [book.path, book.uri] as const));
    let repairedCount = 0;
    let pendingCount = 0;
    for (const entry of Object.values(loadFolderIndex())) {
      if (entry.folder !== folderName || entry.duplicateOf) continue;
      const book = booksByPath.get(entry.path);
      const uri = uriOf.get(entry.path);
      if (!book || !uri || book.category !== 'comic') continue;
      if (!needsDiskPages(book)) continue;
      // El tope es por pasada: lo que no entra se queda con las páginas en
      // memoria y vuelve en la próxima relectura.
      if (repairedCount >= MAX_PAGE_RESTORES_PER_PASS) {
        pendingCount += 1;
        continue;
      }
      const repaired = await restoreNativeCbzPages({...book, id: entry.bookId}, uri);
      if (repaired) {
        onImportBook(repaired);
        repairedCount += 1;
      }
    }
    return {repaired: repairedCount, pending: pendingCount};
  };

  /** Suma al mensaje de la carpeta los cómics que pasaron a disco y los que quedan. */
  const noteRestoredPages = (
    restored: {repaired: number; pending: number},
    base: string
  ) => {
    const notes: string[] = [];
    if (restored.repaired > 0) {
      notes.push(fill(ui.libraryFolderPages, {count: restored.repaired}));
    }
    if (restored.pending > 0) {
      notes.push(fill(ui.libraryFolderPagesPending, {count: restored.pending}));
    }
    setFolderMessage(notes.length > 0 ? `${base} ${notes.join(' ')}` : base);
  };

  /**
   * Los archivos que ya no se reintentan: no se copian, pero la pantalla los
   * sigue diciendo con el motivo que quedó guardado en el índice.
   */
  const blockedImportFailures = (
    folderName: string,
    listed: NativeBookRef[]
  ): ImportFailure[] => {
    const index = loadFolderIndex();
    return listed.flatMap((book) => {
      const entry = index[indexKey(folderName, book.path)];
      const failure = entry?.failure;
      if (!failure || !isImportBlocked(entry, book)) return [];
      return [{name: book.name, path: book.path, reason: failure.reason}];
    });
  };

  /**
   * Anota en el índice los que fallaron al leerse o copiarse —el paso caro—.
   * Sin esto, un PDF de cientos de MB se vuelve a copiar entero en cada
   * relectura para fallar otra vez; con la huella del listado y el motivo, la
   * próxima pasada lo saltea y la pantalla sigue diciendo por qué.
   */
  const rememberReadFailures = (
    folderName: string,
    refs: NativeBookRef[],
    failures: ImportFailure[]
  ): void => {
    if (failures.length === 0) return;
    const refByPath = new Map(refs.map((ref) => [ref.path, ref] as const));
    let index = loadFolderIndex();
    let changed = false;
    for (const failure of failures) {
      const ref = refByPath.get(failure.path);
      if (!ref) continue;
      // El permiso revocado no se anota (el índice lo ignora): se reintenta en
      // la próxima relectura en vez de bloquear el archivo por algo ajeno a él.
      const before = index;
      index = recordImportFailure(index, folderName, ref, failure.reason, failure.detail);
      if (index !== before) changed = true;
    }
    if (changed) saveFolderIndex(index);
  };

  /**
   * Reintenta los fallos de la lista sin recorrer la carpeta: el índice deja
   * esos archivos bloqueados y la relectura normal ya no los toca, así que sólo
   * se leen y copian los elegidos. Con `paths` es uno; sin nada, todos los que
   * están a la vista.
   */
  const retryFolderFailures = async (paths?: string[]) => {
    if (isImportingFolder) return;
    const chosen = paths
      ? folderFailures.filter((failure) => paths.includes(failure.path))
      : folderFailures;
    if (chosen.length === 0) return;
    const wantedPaths = new Set(chosen.map((failure) => failure.path));
    setIsImportingFolder(true);
    setFolderMessage(ui.importing);
    try {
      if (canPickNativeFolder && nativeFolder) {
        const listed = await listNativeLibraryBooks(nativeFolder.uri);
        const refs = listed.filter((book) => wantedPaths.has(book.path));
        const {files, skipped, failures} = await readNativeBooks(refs);
        // El intento se anota como cualquier otro: si vuelve a fallar, queda
        // bloqueado otra vez con su motivo.
        rememberReadFailures(nativeFolder.name, refs, failures);
        // Elección explícita: no se saltea por estar igual que en el índice.
        await importFolderFiles(files, nativeFolder.name, false, skipped, {
          incremental: false,
          fingerprint: nativeFingerprint(refs),
          sourceUri: nativeUri(refs),
          failures,
        });
      } else if (libraryDirectory) {
        const files = await collectLibraryBookFiles(libraryDirectory);
        const picked = files.filter((file) =>
          wantedPaths.has(file.webkitRelativePath || file.name)
        );
        await importFolderFiles(picked, libraryDirectory.name, false, 0, {
          incremental: false,
        });
      }
    } catch {
      setFolderMessage(ui.libraryFolderCopyFailed);
    } finally {
      setIsImportingFolder(false);
    }
  };

  /** Libros de la carpeta como están antes de adoptar ids, indexados por ruta. */
  const libraryBooksByPath = (folderName: string): Map<string, BookItem> => {
    const byPath = new Map<string, BookItem>();
    for (const entry of Object.values(loadFolderIndex())) {
      if (entry.folder !== folderName || entry.duplicateOf) continue;
      const book = libraryBooks.find((item) => item.id === entry.bookId);
      if (book) byPath.set(entry.path, book);
    }
    return byPath;
  };

  const adoptLegacyNativeIds = async (folderName: string, listed: NativeBookRef[]) => {
    const index = loadFolderIndex();
    const found: Array<{path: string; contentId: string}> = [];
    for (const book of listed) {
      const entry = index[indexKey(folderName, book.path)];
      // Lo ya migrado y lo nuevo (que se calcula al importar) no se toca.
      if (!entry || entry.contentId) continue;
      try {
        found.push({path: book.path, contentId: await nativeContentBookId(book.uri)});
      } catch {
        // Sin permiso o proveedor que no deja leer: se reintenta en otra pasada.
      }
    }
    const adopted = adoptContentIds(index, folderName, found, libraryIdSet());
    if (adopted.index !== index) saveFolderIndex(adopted.index);
    if (adopted.renames.length > 0) await onAdoptBookIds(adopted.renames);
  };

  /**
   * Importa una carpeta de libros. En la relectura saltea los que ya están con
   * el mismo tamaño y la misma fecha: no se copian ni se parsean otra vez.
   */
  const importFolderFiles = async (
    files: File[],
    folderName: string,
    rememberFolder = true,
    skipped = 0,
    options: {
      /** `false` para elecciones explícitas, que siempre se importan. */
      incremental?: boolean;
      /** Ya salteados antes de copiarlos (el listado nativo los descartó). */
      unchanged?: number;
      fingerprint?: (path: string, file: File) => BookFingerprint;
      /** Libros que el listado nativo ya descartó, con su motivo. */
      failures?: ImportFailure[];
      /** Uri nativa de cada ruta, cuando quien importa ya la conoce. */
      sourceUri?: (path: string) => string | undefined;
      /**
       * `false` cuando el llamador sigue trabajando (reparar páginas, portadas):
       * el aviso de importación no se apaga hasta que ese trabajo termina.
       */
      closeState?: boolean;
    } = {}
  ) => {
    const supported = files.filter((file) => isLibraryBook(file.name));
    const skippedNote =
      skipped > 0 ? ` ${fill(ui.libraryFolderSkipped, {count: skipped})}` : '';
    const failures: ImportFailure[] = [...(options.failures ?? [])];
    const fingerprint =
      options.fingerprint ??
      ((path: string, file: File): BookFingerprint => ({
        path,
        name: file.name,
        size: file.size,
        modified: file.lastModified,
      }));
    const pathOf = (file: File) => file.webkitRelativePath || file.name;
    const storedIndex = loadFolderIndex();
    let index = storedIndex;

    // Identidad por contenido: las entradas viejas (id por ruta) se mudan sin
    // reimportar el libro. Un archivo que cambió se re-identifica con su
    // contenido nuevo, no con el que tenía en el índice.
    const contentIdOf = new Map<string, string>();
    for (const file of supported) {
      const path = pathOf(file);
      const entry = index[indexKey(folderName, path)];
      if (!entry) continue;
      let contentId = isUnchanged(entry, fingerprint(path, file))
        ? entry.contentId
        : undefined;
      if (!contentId) {
        try {
          contentId = await contentBookIdFromFile(file);
        } catch {
          // Sin ventanas legibles se sigue con el id viejo; se reintenta luego.
          continue;
        }
      }
      contentIdOf.set(path, contentId);
    }
    const adopted = adoptContentIds(
      index,
      folderName,
      [...contentIdOf].map(([path, contentId]) => ({path, contentId})),
      libraryIdSet()
    );
    index = adopted.index;
    if (index !== storedIndex) saveFolderIndex(index);
    if (adopted.renames.length > 0) await onAdoptBookIds(adopted.renames);

    const entryOf = (file: File) =>
      index[indexKey(folderName, pathOf(file))];
    const isBlocked = (file: File) =>
      isImportBlocked(entryOf(file), fingerprint(pathOf(file), file));
    const pending =
      options.incremental === false
        ? supported
        : supported.filter(
            (file) =>
              !isUnchanged(entryOf(file), fingerprint(pathOf(file), file)) &&
              !isBlocked(file)
          );
    // Ya falló las veces justas con esta misma huella: no se copia, pero se
    // sigue diciendo el motivo en pantalla como el primer día.
    const blocked = options.incremental === false ? [] : supported.filter(isBlocked);
    for (const file of blocked) {
      failures.push({
        name: file.name,
        path: pathOf(file),
        reason: entryOf(file)?.failure?.reason ?? 'unknown',
        detail: entryOf(file)?.failure?.detail,
      });
    }
    const unchanged =
      (options.unchanged ?? 0) +
      (supported.length - pending.length - blocked.length);
    let duplicates = 0;
    const unchangedNote =
      unchanged > 0
        ? ` ${fill(ui.libraryFolderUnchanged, {count: unchanged})}`
        : '';
    const duplicatesNote = () =>
      duplicates > 0
        ? ` ${fill(ui.libraryFolderDuplicates, {count: duplicates})}`
        : '';

    if (rememberFolder) onUpdateSettings({ libraryFolderName: folderName });
    setFolderMessage(null);
    if (pending.length === 0) {
      const message =
        supported.length === 0 && unchanged === 0
          ? `${ui.libraryFolderEmpty}${skippedNote}`
          : `${fill(ui.libraryFolderUnchanged, {count: unchanged})}${skippedNote}`;
      setFolderMessage(message);
      setFolderFailures(failures);
      saveImportReport({
        kind: options.incremental === false ? 'files' : 'folder',
        source: folderName,
        imported: 0,
        unchanged,
        failures,
      });
      return {message, imported: 0};
    }

    setIsImportingFolder(true);
    setFolderMessage(ui.importing);
    let importedCount = 0;
    let nextIndex = index;
    const knownIds = libraryIdSet();
    for (const file of pending) {
      const path = pathOf(file);
      try {
        const contentId =
          contentIdOf.get(path) ??
          (await contentBookIdFromFile(file).catch(() => null));
        // Duplicado: otra ruta de esta carpeta ya lo tiene, o la biblioteca ya
        // tiene ese contenido con ese id. Se recuerda como tal para no volver a
        // copiarlo ni a parsearlo en la próxima relectura.
        const duplicate = duplicateImportOf(nextIndex, folderName, {path, contentId}, knownIds);
        if (contentId && duplicate) {
          // El mismo archivo ya está en la biblioteca: no se importa dos veces.
          duplicates += 1;
          knownIds.add(contentId);
          nextIndex = rememberBooks(nextIndex, [
            {
              ...fingerprintOf(folderName, fingerprint(path, file), contentId),
              duplicateOf: contentId,
            },
          ]);
          continue;
        }
        const imported = await importFilesToLibrary(
          [file],
          settings.uiLanguage ?? 'en',
          {
            // El id por contenido también nombra el directorio de páginas.
            pageDirKey: bookIdFor(path, contentId),
            sourceUri: options.sourceUri?.(path),
          }
        );
        imported.id = bookIdFor(path, contentId);
        onImportBook(imported);
        importedCount += 1;
        knownIds.add(imported.id);
        // Sólo se recuerda lo que se importó: un archivo dañado se reintenta.
        nextIndex = rememberBooks(nextIndex, [
          fingerprintOf(folderName, fingerprint(path, file), imported.id),
        ]);
      } catch (error) {
        // Un archivo que falla no debe impedir los demás de la carpeta. El motivo
        // lo decide `importFailureReason`: sólo es «dañado» si el problema es del
        // archivo; la falta de memoria o una lectura cortada no lo son.
        const reason = importFailureReason(error);
        const detail = importFailureDetail(error);
        failures.push({name: file.name, path, reason, detail});
        // Queda anotado para no volver a copiarlo entero en cada relectura.
        nextIndex = recordImportFailure(
          nextIndex,
          folderName,
          fingerprint(path, file),
          reason,
          detail
        );
      }
    }
    saveFolderIndex(nextIndex);
    setFolderFailures(failures);
    // El que sigue trabajando mantiene el estado encendido: si no, la
    // descompresión de un cómic grande corre con la pantalla en reposo.
    if (options.closeState !== false) setIsImportingFolder(false);
    // Lo que el diagnóstico muestra: cuántos entraron y por qué falló el resto.
    saveImportReport({
      kind: options.incremental === false ? 'files' : 'folder',
      source: folderName,
      imported: importedCount,
      unchanged,
      failures,
    });
    const result =
      importedCount > 0
        ? fill(ui.libraryFolderResult, { count: importedCount })
        : ui.importErrorGeneric;
    const message = `${result}${unchangedNote}${duplicatesNote()}${skippedNote}`;
    setFolderMessage(message);
    return {message, imported: importedCount};
  };

  const handleFolderChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files;
    if (!selected || selected.length === 0) {
      e.target.value = '';
      return;
    }

    const allFiles = Array.from(selected);
    e.target.value = '';
    const relativePath = allFiles.find((file) => file.webkitRelativePath)?.webkitRelativePath;
    const folderName = relativePath?.split('/')[0] || allFiles[0].name;
    await importFolderFiles(allFiles, folderName);
  };

  const openFolderPicker = async () => {
    setFolderMessage(null);
    setFolderFailures([]);

    // Android: selector de carpetas del sistema (SAF) a través del plugin.
    if (canPickNativeFolder) {
      setIsImportingFolder(true);
      try {
        const folder = await pickNativeLibraryFolder();
        if (!folder) return;
        setNativeFolder(folder);
        saveNativeLibraryFolder(folder);
        const books = await listNativeLibraryBooks(folder.uri);
        // Catálogo primero: una entrada por archivo, con lo que informa el
        // listado. No abre, no copia y no parsea nada.
        await syncCatalogFolder(folder, books, loadFolderIndex(), libraryBooks);
        onCatalogChanged();
        // Se resuelven por ruta antes del renombre: después el prop queda viejo.
        const booksByPath = libraryBooksByPath(folder.name);
        // Antes de copiar: los que ya estaban pasan al id por contenido.
        await adoptLegacyNativeIds(folder.name, books);
        // Se descarta antes de copiar: un libro sin cambios no toca la caché.
        const index = loadFolderIndex();
        const pending = pendingBooks(folder.name, books, index);
        const blocked = blockedImportFailures(folder.name, books);
        const {files, skipped, failures} = await readNativeBooks(pending);
        rememberReadFailures(folder.name, pending, failures);
        const summary = await importFolderFiles(files, folder.name, true, skipped, {
          unchanged: books.length - pending.length - blocked.length,
          fingerprint: nativeFingerprint(books),
          sourceUri: nativeUri(books),
          failures: [...failures, ...blocked],
          closeState: false,
        });
        // Los cómics grandes se descomprimen con el aviso en pantalla, dentro
        // del mismo estado de importación.
        setFolderMessage(ui.libraryFolderPagesWorking);
        const restored = await restoreFolderCbzPages(folder.name, books, booksByPath);
        noteRestoredPages(restored, summary.message);
      } catch {
        setFolderMessage(ui.libraryFolderCopyFailed);
      } finally {
        setIsImportingFolder(false);
      }
      return;
    }

    if (supportsLibraryDirectoryPicker()) {
      setIsImportingFolder(true);
      try {
        const directory = await pickLibraryDirectory();
        if (!directory) return;
        setLibraryDirectory(directory);
        await saveLibraryDirectoryHandle(directory);
        const files = await collectLibraryBookFiles(directory);
        await importFolderFiles(files, directory.name);
      } catch {
        setFolderMessage(ui.libraryFolderCopyFailed);
      } finally {
        setIsImportingFolder(false);
      }
      return;
    }

    const input = folderInputRef.current;
    if (!input) return;
    input.value = '';
    input.click();
  };

  /**
   * Libros de la carpeta que quedaron con el marcador de portada y que todavía
   * no se reintentaron: mira el índice de la carpeta y la copia de la biblioteca.
   */
  const booksWithMissingCover = <T extends { path: string }>(
    folderName: string,
    candidates: T[],
    index: ReturnType<typeof loadFolderIndex>
  ): T[] =>
    candidates.filter((book) => {
      const entry = index[indexKey(folderName, book.path)];
      if (!entry || entry.coverRetried) return false;
      // El id del índice puede ser el de contenido: es la fuente correcta.
      const libraryBook = books.find((item) => item.id === entry.bookId);
      return Boolean(libraryBook) && !libraryBook?.coverUrl?.startsWith('blob:');
    });

  /**
   * Rehace la portada de los libros que quedaron con el marcador, una vez por
   * libro: la marca queda en el índice de la carpeta. No reimporta el contenido
   * ni toca el progreso de lectura.
   */
  const recoverFolderCovers = async (
    folderName: string,
    files: File[]
  ): Promise<number> => {
    const index = loadFolderIndex();
    let nextIndex = index;
    let recovered = 0;
    for (const file of files) {
      const path = file.webkitRelativePath || file.name;
      const key = indexKey(folderName, path);
      const entry = index[key];
      if (!entry || entry.coverRetried) continue;
      const libraryBook = books.find((item) => item.id === entry.bookId);
      if (!libraryBook || libraryBook.coverUrl?.startsWith('blob:')) continue;
      // Se marca antes de intentar: un libro sin portada no se relee cada vez.
      nextIndex = {...nextIndex, [key]: {...entry, coverRetried: true}};
      const coverUrl = await extractBookCover(file);
      if (!coverUrl) continue;
      onImportBook({...libraryBook, coverUrl});
      recovered += 1;
    }
    if (nextIndex !== index) saveFolderIndex(nextIndex);
    return recovered;
  };

  /** Suma al mensaje de la carpeta las portadas recuperadas en esta pasada. */
  const noteRecoveredCovers = (recovered: number) => {
    if (recovered <= 0) return;
    const note = fill(ui.libraryFolderCovers, {count: recovered});
    setFolderMessage((prev) => (prev ? `${prev} ${note}` : note));
  };

  const refreshLibraryFolder = async () => {
    if (isImportingFolder) return;
    setFolderMessage(null);
    setFolderFailures([]);

    if (canPickNativeFolder) {
      if (!nativeFolder) {
        await openFolderPicker();
        return;
      }
      setIsImportingFolder(true);
      setFolderMessage(ui.importing);
      try {
        const listed = await listNativeLibraryBooks(nativeFolder.uri);
        // El catálogo se refresca con el listado, sin abrir ningún libro.
        await syncCatalogFolder(nativeFolder, listed, loadFolderIndex(), libraryBooks);
        onCatalogChanged();
        // Se resuelven por ruta antes del renombre: después el prop queda viejo.
        const booksByPath = libraryBooksByPath(nativeFolder.name);
        // Los sin cambios no se copian; su id por contenido se lee del archivo.
        await adoptLegacyNativeIds(nativeFolder.name, listed);
        const index = loadFolderIndex();
        const pending = pendingBooks(nativeFolder.name, listed, index);
        const blocked = blockedImportFailures(nativeFolder.name, listed);
        const {files, skipped, failures} = await readNativeBooks(pending);
        rememberReadFailures(nativeFolder.name, pending, failures);
        const summary = await importFolderFiles(files, nativeFolder.name, false, skipped, {
          unchanged: listed.length - pending.length - blocked.length,
          fingerprint: nativeFingerprint(listed),
          sourceUri: nativeUri(listed),
          failures: [...failures, ...blocked],
          closeState: false,
        });
        // Cómics viejos: el id ya es el de contenido, las páginas van a disco.
        // Sigue encendido el estado porque esto tarda y la pantalla no debe
        // apagarse en medio.
        setFolderMessage(ui.libraryFolderPagesWorking);
        const restored = await restoreFolderCbzPages(nativeFolder.name, listed, booksByPath);
        noteRestoredPages(restored, summary.message);
        // Sólo se copian otra vez los libros sin portada que aún no se reintentaron.
        const coverBooks = booksWithMissingCover(nativeFolder.name, listed, index);
        if (coverBooks.length > 0) {
          const read = await readNativeBooks(coverBooks);
          noteRecoveredCovers(
            await recoverFolderCovers(nativeFolder.name, read.files)
          );
        }
      } catch {
        setFolderMessage(ui.libraryFolderCopyFailed);
      } finally {
        setIsImportingFolder(false);
      }
      return;
    }

    if (!settings.libraryFolderName || !libraryDirectory) {
      await openFolderPicker();
      return;
    }

    setIsImportingFolder(true);
    setFolderMessage(ui.importing);
    try {
      const granted = await ensureLibraryDirectoryPermission(
        libraryDirectory,
        'read'
      );
      if (!granted) {
        setIsImportingFolder(false);
        await openFolderPicker();
        return;
      }
      const files = await collectLibraryBookFiles(libraryDirectory);
      await importFolderFiles(files, libraryDirectory.name);
      noteRecoveredCovers(await recoverFolderCovers(libraryDirectory.name, files));
    } catch {
      setFolderMessage(ui.libraryFolderCopyFailed);
    } finally {
      setIsImportingFolder(false);
    }
  };

  const handleLibraryBookChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!libraryDirectory) {
      if (canPersistLibraryFolder) {
        setFolderMessage(ui.libraryFolderNeedFolder);
        return;
      }

      setIsImportingLibraryBook(true);
      setFolderMessage(ui.importing);
      try {
        const imported = await importFilesToLibrary(
          [file],
          settings.uiLanguage ?? 'en'
        );
        imported.id = folderBookId(`imports/${file.name}`);
        onImportBook(imported);
        setFolderMessage(ui.libraryFolderAppOnly);
      } catch {
        setFolderMessage(ui.importErrorGeneric);
      } finally {
        setIsImportingLibraryBook(false);
      }
      return;
    }

    setIsImportingLibraryBook(true);
    setFolderMessage(ui.importing);
    let copied = false;
    try {
      const granted = await ensureLibraryDirectoryPermission(
        libraryDirectory,
        'readwrite'
      );
      if (!granted) throw new Error('permission denied');
      await writeLibraryBookFile(libraryDirectory, file);
      copied = true;
      const imported = await importFilesToLibrary(
        [file],
        settings.uiLanguage ?? 'en'
      );
      imported.id = folderBookId(`imports/${file.name}`);
      onImportBook(imported);
      setFolderMessage(fill(ui.libraryFolderResult, { count: 1 }));
    } catch {
      setFolderMessage(copied ? ui.importErrorGeneric : ui.libraryFolderCopyFailed);
    } finally {
      setIsImportingLibraryBook(false);
    }
  };

  /** Varios libros sueltos desde cualquier parte del almacenamiento. */
  const scanWholeDevice = async () => {
    if (!canPickNativeFolder || isImportingFolder || isImportingLibraryBook) return;
    setFolderFailures([]);
    setIsImportingFolder(true);
    setFolderMessage(ui.importing);
    try {
      const picked = await pickNativeDeviceBooks();
      if (!picked) {
        setFolderMessage(null);
        return;
      }
      const {files, skipped, failures} = await readNativeBooks(picked);
      await importFolderFiles(files, settings.libraryFolderName ?? '', false, skipped, {
        // Elegidos a mano: se importan aunque el índice los tenga iguales.
        incremental: false,
        sourceUri: nativeUri(picked),
        failures,
      });
    } catch {
      setFolderMessage(ui.importErrorGeneric);
    } finally {
      setIsImportingFolder(false);
    }
  };

  const openLibraryBookPicker = () => {
    if (isImportingLibraryBook || isImportingFolder) return;
    setFolderMessage(null);
    if (!libraryDirectory && canPersistLibraryFolder) {
      setFolderMessage(ui.libraryFolderNeedFolder);
      return;
    }
    const input = libraryBookInputRef.current;
    if (!input) return;
    input.value = '';
    input.click();
  };

  const openAddBooks = () => {
    if (isImportingLibraryBook || isImportingFolder) return;
    setFolderMessage(null);
    setAddBooksOpen(true);
  };

  const chooseAddBookFolder = () => {
    triggerHaptic('tap', hapticsEnabled);
    setAddBooksOpen(false);
    void openFolderPicker();
  };

  const chooseAddBookFile = () => {
    if (needsFolderForImport) return;
    triggerHaptic('tap', hapticsEnabled);
    setAddBooksOpen(false);
    openLibraryBookPicker();
  };

  const featuredProgress = featuredBook ? progressMap[featuredBook.id] : undefined;
  const featuredState: 'reading' | 'finished' | 'notStarted' =
    featuredProgress?.completed || (featuredProgress?.percentage ?? 0) >= 100
      ? 'finished'
      : featuredProgress &&
        (featuredProgress.pageIndex > 0 || featuredProgress.percentage > 0)
      ? 'reading'
      : 'notStarted';
  const featuredStatusLabel =
    featuredState === 'reading'
      ? ui.readingInProgress
      : featuredState === 'finished'
      ? ui.finished
      : ui.notStarted;
  const featuredActionLabel =
    featuredState === 'reading'
      ? ui.continueReading
      : featuredState === 'finished'
      ? ui.openBook
      : ui.startReading;
  const isCompact = adaptive.sizeClass === 'compact';

  /**
   * Estanterias del filtro de colecciones, en su orden de siempre: comics, las
   * de fabrica y las propias. La banda y el menu movil comparten esta lista
   * para que no ofrezcan cosas distintas.
   */
  const shelfOptions: { id: string; label: string; custom: boolean }[] = [
    { id: 'comics', label: ui.navComics, custom: false },
    ...BUILTIN_COLLECTIONS.map((colId) => ({
      id: colId as string,
      label: ui[COLLECTION_LABEL_KEYS[colId]],
      custom: false,
    })),
    ...collectionsState.customNames.map((colName) => ({
      id: colName,
      label: colName,
      custom: true,
    })),
  ];
  const activeShelfLabel =
    shelfOptions.find((option) => option.id === activeCollection)?.label ?? ui.collectionAll;

  /** Elegir estanteria; los comics ademas apagan el filtro de tipo, como antes. */
  const selectShelf = (id: string) => {
    triggerHaptic('tap', hapticsEnabled);
    if (id === 'comics') {
      if (activeCollection === 'comics') {
        setActiveCollection('all');
      } else {
        setActiveCollection('comics');
        setShelfTypeFilter('all');
      }
      return;
    }
    setActiveCollection(id);
  };

  // El panel solo existe en la seccion "all": al salir se desmonta y, sin esto,
  // volveria abierto al regresar.
  useEffect(() => {
    if (activeSection !== 'all') setShelvesMenuOpen(false);
  }, [activeSection]);

  // Escape cierra el menu de estanterias y devuelve el foco al disparador; un
  // clic afuera lo cierra sin mover el foco.
  useEffect(() => {
    if (!shelvesMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setShelvesMenuOpen(false);
      shelvesTriggerRef.current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (shelvesMenuRef.current?.contains(target)) return;
      if (shelvesTriggerRef.current?.contains(target)) return;
      setShelvesMenuOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [shelvesMenuOpen]);

  /** Crear estanteria: vive en la banda de escritorio y en el menu movil. */
  const newCollectionControl = () =>
    creatingCollection ? (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const clean = newCollectionName.trim();
          if (clean && !RESERVED_COLLECTION_NAMES.has(clean.toLowerCase())) {
            triggerHaptic('success', hapticsEnabled);
            onCreateCollection(clean);
            setActiveCollection(clean);
          }
          setNewCollectionName('');
          setCreatingCollection(false);
        }}
        className="inline-flex items-center gap-1"
      >
        <input
          type="text"
          value={newCollectionName}
          onChange={(e) => setNewCollectionName(e.target.value)}
          placeholder={ui.shelfNamePlaceholder}
          autoFocus
          className={`min-h-[30px] w-36 px-2.5 rounded-lg border ${t.borderClass} ${t.surfaceClass} text-[11px] focus:outline-none focus:ring-2 focus:ring-[#B45309]`}
        />
        <button
          type="submit"
          aria-label={ui.saveCollection}
          className={`min-w-[30px] min-h-[30px] rounded-lg flex items-center justify-center cursor-pointer ${t.accentBgClass}`}
        >
          <Check className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setCreatingCollection(false);
            setNewCollectionName('');
          }}
          aria-label={ui.cancel}
          className={`min-w-[30px] min-h-[30px] rounded-lg border ${t.borderClass} flex items-center justify-center cursor-pointer`}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </form>
    ) : (
      <button
        type="button"
        onClick={() => {
          triggerHaptic('tap', hapticsEnabled);
          setCreatingCollection(true);
        }}
        className={`min-h-[30px] px-2.5 rounded-lg border border-dashed ${t.borderClass} text-[11px] font-medium inline-flex items-center gap-1 opacity-75 hover:opacity-100 cursor-pointer whitespace-nowrap`}
      >
        <Plus className="w-3.5 h-3.5" />
        <span>{ui.newCollection}</span>
      </button>
    );

  return (
    <div
      className={`min-h-dvh flex flex-col transition-colors duration-200 ${t.bgClass} ${t.inkClass} ${
        settings.theme === 'eink' || settings.theme === 'sepia' ? 'eink-paper-texture' : ''
      }`}
    >
      {/* Hidden local file input for EPUB / CBZ / FB2 / PDF / TXT / Images */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".epub,.cbz,.fb2,.pdf,.txt,.md,image/jpeg,image/png,image/webp,image/gif"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Hidden directory input for bulk library import */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        accept=".epub,.cbz,.fb2,.pdf,.txt,.md"
        onChange={handleFolderChange}
        className="hidden"
      />

      {/* Hidden file input for importing a book into the chosen folder */}
      <input
        ref={libraryBookInputRef}
        type="file"
        accept=".epub,.cbz,.fb2,.pdf,.txt,.md"
        onChange={handleLibraryBookChange}
        className="hidden"
      />

      {/* Top Navigation Bar (Strict 3-Zone Contract on md+, Compact Bar on Mobile) */}
      <header
        className={`sticky top-0 z-30 pt-safe safe-x border-b ${t.borderClass} ${t.bgClass}`}
      >
        <div className="max-w-7xl mx-auto h-13 md:h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 sm:gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => selectSectionWithHaptic('home')}
            title={ui.navHome}
            className="text-xl font-bold tracking-tight whitespace-nowrap shrink-0 cursor-pointer"
            style={{ fontFamily: 'var(--font-serif-editorial)' }}
          >
            PapelVivo
          </button>

          {/* Zone 2: 5 concise single-line nav links (Desktop & Tablet) */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium" aria-label={ui.mainNavLabel}>
            {NAV_ITEMS.map(({ id, labelKey }) => {
              const active = activeSection === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectSectionWithHaptic(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current/40 ${
                    active
                      ? 'border-current font-semibold'
                      : 'border-transparent opacity-70 hover:opacity-100'
                  }`}
                >
                  {ui[labelKey]}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: theme toggle */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={toggleLightDark}
              aria-label={isNightTheme ? ui.themeToggleLight : ui.themeToggleDark}
              aria-pressed={isNightTheme}
              title={isNightTheme ? ui.themeToggleLight : ui.themeToggleDark}
              className={`min-h-[40px] min-w-[40px] md:min-h-[44px] md:min-w-[44px] rounded-lg border ${t.borderClass} ${t.surfaceClass} inline-flex items-center justify-center cursor-pointer hover:bg-current/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current/40`}
            >
              {isNightTheme ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-3 sm:pt-5 pb-24 md:pb-10 space-y-6 sm:space-y-8">
        {!isOnline && (
          <div
            className={`px-4 py-3 rounded-xl border ${t.borderClass} ${t.surfaceClass} flex items-center gap-3 text-xs font-medium`}
          >
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>{ui.offlineBanner}</span>
          </div>
        )}

        {importError && (
          <div
            role="alert"
            className={`px-4 py-3 rounded-xl border border-red-600/45 bg-red-500/10 text-red-800 dark:text-red-300 text-sm flex items-center justify-between gap-4`}
          >
            <span>{importError}</span>
            <button
              type="button"
              onClick={() => setImportError(null)}
              className="text-xs font-semibold underline cursor-pointer shrink-0"
            >
              {ui.close}
            </button>
          </div>
        )}

        {activeSection === 'catalog' ? (
          <CatalogView
            settings={settings}
            onTriggerLocalImport={() => fileInputRef.current?.click()}
          />
        ) : activeSection === 'stats' ? (
          <StatsView
            books={books}
            progressMap={progressMap}
            stats={stats}
            settings={settings}
            onUpdateGoal={onUpdateGoal}
            onLogSession={onLogSession}
            onToggleBookCompleted={onToggleBookCompleted}
            onOpenBook={onOpenBook}
            onResetStats={onResetStats}
          />
        ) : activeSection === 'home' ? (
          <>
            {/* Inicio: lectura en curso, separada de la estantería */}
            {featuredBook ? (
              <section aria-labelledby="continuar-heading">
                <div
                  className={`rounded-2xl border ${t.borderClass} ${t.surfaceClass} p-2.5 sm:p-4 grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-5 items-stretch`}
                >
                  <div className="md:col-span-6 lg:col-span-5 flex justify-center md:justify-start">
                    <button
                      type="button"
                      onClick={() => openBookWithHaptic(featuredBook)}
                      className="w-full max-w-[17rem] sm:max-w-[20rem] md:max-w-none aspect-[3/4] rounded-xl overflow-hidden bg-current/5 pv-float cursor-pointer transition-transform duration-200 hover:-translate-y-0.5"
                    >
                      <BookCoverImage
                        src={featuredBook.coverUrl}
                        alt={featuredBook.title}
                        title={featuredBook.title}
                        filterStyle={
                          featuredBook.category === 'comic' && settings.theme === 'eink'
                            ? THEME_TOKENS.color.imageFilter
                            : t.imageFilter
                        }
                        className="size-full object-contain"
                      />
                    </button>
                  </div>

                  <div className="md:col-span-6 lg:col-span-7 flex flex-col justify-between gap-5 px-1 sm:px-0">
                    <div className="space-y-3">
                      <p className={`text-xs font-medium ${t.mutedClass}`}>
                        {featuredStatusLabel} · {featuredBook.formatLabel}
                      </p>
                      {/* Con portada el título ya está en la lámina, así que va
                          en su tamaño de texto; en grande sólo cuando el libro
                          no trae imagen y la tapa es el marcador de siempre. */}
                      <h1
                        id="continuar-heading"
                        className={
                          featuredBook.coverUrl
                            ? 'text-lg sm:text-xl font-semibold tracking-tight text-balance'
                            : 'text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-balance'
                        }
                        style={
                          featuredBook.coverUrl
                            ? undefined
                            : { fontFamily: 'var(--font-serif-editorial)' }
                        }
                      >
                        {featuredBook.title}
                      </h1>
                      <p className={`text-sm ${t.mutedClass}`}>
                        {featuredBook.author}
                        {featuredState !== 'notStarted' && featuredProgress
                          ? ` · ${fill(ui.readPercent, { percent: featuredProgress.percentage })}`
                          : ''}
                      </p>
                      <p className="text-base leading-relaxed max-w-2xl opacity-90">
                        {featuredBook.synopsis}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => openBookWithHaptic(featuredBook)}
                        className={`min-h-[46px] px-6 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-opacity hover:opacity-90 ${t.accentBgClass}`}
                      >
                        <BookOpen className="w-4 h-4" />
                        <span>{featuredActionLabel}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            ) : (
              <section
                className={`py-14 px-6 rounded-2xl border ${t.borderClass} ${t.surfaceClass} text-center space-y-3`}
              >
                <p className="text-base font-semibold">{ui.homeEmptyTitle}</p>
                <p className={`text-sm ${t.mutedClass}`}>{ui.homeEmptyBody}</p>
                <button
                  type="button"
                  onClick={() => selectSectionWithHaptic('all')}
                  className={`min-h-[44px] px-5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${t.accentBgClass}`}
                >
                  {ui.navLibrary}
                </button>
              </section>
            )}

            {otherReadingBooks.length > 0 && (
              <HomeBookRail
                id="inicio-lecturas"
                title={ui.homeReadingNow}
                books={otherReadingBooks}
                progressMap={progressMap}
                settings={settings}
                t={t}
                ui={ui}
                onOpenBook={openBookWithHaptic}
              />
            )}

            {recentBooks.length > 0 && (
              <HomeBookRail
                id="inicio-novedades"
                title={ui.homeRecentAdditions}
                books={recentBooks}
                progressMap={progressMap}
                settings={settings}
                t={t}
                ui={ui}
                onOpenBook={openBookWithHaptic}
              />
            )}
          </>
        ) : activeSection !== 'settings' ? (
          <>
            {/* Bookshelf Grid */}
            <section aria-labelledby="estanteria-heading" className="space-y-3 sm:space-y-4">
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end justify-between gap-3 sm:gap-4">
                <div className="sm:shrink-0">
                  <h2 id="estanteria-heading" className="text-xl sm:text-2xl font-semibold tracking-tight">
                    {activeCollection === 'comics'
                      ? ui.navComics
                      : shelfTypeFilter === 'illustrated'
                      ? ui.illustratedShelf
                      : ui.yourShelf}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    {activeSection === 'all' && (
                      <div className={`inline-flex p-0.5 rounded-lg border ${t.borderClass} ${t.surfaceClass} text-xs`}>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('tap', hapticsEnabled);
                            if (activeCollection === 'comics') setActiveCollection('all');
                            setShelfTypeFilter('all');
                          }}
                          className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                            shelfTypeFilter === 'all' && activeCollection !== 'comics' ? t.accentBgClass : 'opacity-75'
                          }`}
                        >
                          {ui.filterAll}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('tap', hapticsEnabled);
                            if (activeCollection === 'comics') setActiveCollection('all');
                            setShelfTypeFilter('illustrated');
                          }}
                          className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                            shelfTypeFilter === 'illustrated' && activeCollection !== 'comics' ? t.accentBgClass : 'opacity-75'
                          }`}
                        >
                          {ui.filterIllustrated}
                        </button>
                      </div>
                    )}
                    <div className={`inline-flex p-0.5 rounded-lg border ${t.borderClass} ${t.surfaceClass} text-xs`}>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('tap', hapticsEnabled);
                          setViewMode('grid');
                        }}
                        aria-label={ui.libraryGridView}
                        aria-pressed={viewMode === 'grid'}
                        title={ui.libraryGridView}
                        className={`min-h-[28px] px-2 rounded-md font-medium cursor-pointer ${
                          viewMode === 'grid' ? t.accentBgClass : 'opacity-75'
                        }`}
                      >
                        <LayoutGrid className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('tap', hapticsEnabled);
                          setViewMode('carousel');
                        }}
                        aria-label={ui.libraryCarouselView}
                        aria-pressed={viewMode === 'carousel'}
                        title={ui.libraryCarouselView}
                        className={`min-h-[28px] px-2 rounded-md font-medium cursor-pointer ${
                          viewMode === 'carousel' ? t.accentBgClass : 'opacity-75'
                        }`}
                      >
                        <GalleryHorizontal className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {activeSection === 'all' && (
                      <div className="relative sm:hidden">
                        <button
                          ref={shelvesTriggerRef}
                          type="button"
                          onClick={() => {
                            triggerHaptic('tap', hapticsEnabled);
                            setShelvesMenuOpen((open) => !open);
                          }}
                          aria-expanded={shelvesMenuOpen}
                          aria-controls="shelf-menu"
                          className={`min-h-[30px] max-w-[9rem] px-2 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${t.borderClass} ${t.surfaceClass} opacity-80 hover:opacity-100`}
                        >
                          <Library className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">
                            <span className="sr-only">{ui.shelves}: </span>
                            {activeShelfLabel}
                          </span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 shrink-0 transition-transform ${shelvesMenuOpen ? 'rotate-180' : ''}`}
                            aria-hidden="true"
                          />
                        </button>
                        {shelvesMenuOpen && (
                          <div
                            id="shelf-menu"
                            ref={shelvesMenuRef}
                            role="group"
                            aria-label={ui.shelves}
                            className={`absolute right-0 top-full z-30 mt-1 w-60 rounded-xl border ${t.borderClass} ${t.bgClass} p-1.5 shadow-xl space-y-0.5`}
                          >
                            {shelfOptions.map((option) => {
                              const active = activeCollection === option.id;
                              return (
                                <div key={option.id} className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      selectShelf(option.id);
                                      setShelvesMenuOpen(false);
                                      shelvesTriggerRef.current?.focus();
                                    }}
                                    aria-pressed={active}
                                    className={`min-h-[36px] min-w-0 flex-1 truncate px-2 rounded-lg text-left text-xs cursor-pointer ${
                                      active ? t.accentBgClass : 'hover:bg-current/5'
                                    }`}
                                  >
                                    {option.label}
                                  </button>
                                  {option.custom && (
                                    <button
                                      type="button"
                                      onClick={() => requestDeleteCollection(option.id)}
                                      aria-label={fill(ui.deleteCollection, { name: option.label })}
                                      className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center opacity-70 hover:opacity-100 cursor-pointer hover:bg-current/5"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                            <div className="mt-1 border-t border-current/10 pt-1">
                              {newCollectionControl()}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Colecciones: una fila con scroll y "Nueva coleccion" siempre a la vista */}
                {activeSection === 'all' && (
                  <div className="order-last hidden min-w-0 items-center gap-1.5 sm:flex sm:w-full xl:order-none xl:flex-1">
                    <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      {shelfOptions.map((option) => {
                        const active = activeCollection === option.id;
                        return (
                          <div key={option.id} className="inline-flex shrink-0 items-center">
                            <button
                              type="button"
                              onClick={() => selectShelf(option.id)}
                              aria-pressed={active}
                              className={`min-h-[30px] text-[11px] font-medium border cursor-pointer whitespace-nowrap transition-colors ${
                                active
                                  ? `${t.accentBgClass} border-transparent`
                                  : `${t.borderClass} ${t.surfaceClass} opacity-80 hover:opacity-100`
                              } ${option.custom ? 'pl-2.5 pr-1.5 rounded-l-lg border-r-0' : 'px-2.5 rounded-lg'}`}
                            >
                              {option.label}
                            </button>
                            {option.custom && (
                              <button
                                type="button"
                                onClick={() => requestDeleteCollection(option.id)}
                                aria-label={fill(ui.deleteCollection, { name: option.label })}
                                className={`min-h-[30px] px-1.5 rounded-r-lg border border-l-0 flex items-center justify-center cursor-pointer ${
                                  active
                                    ? `${t.accentBgClass} border-transparent opacity-90 hover:opacity-100`
                                    : `${t.borderClass} ${t.surfaceClass} opacity-65 hover:opacity-100`
                                }`}
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    <div className="shrink-0">{newCollectionControl()}</div>
                  </div>
                )}

                {/* Real-time Title & Author Search Bar + compact add books access */}
                <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap sm:shrink-0">
                  <div className="relative min-w-0 flex-1 sm:flex-none sm:w-60 md:w-72">
                  <Search
                    className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${t.mutedClass}`}
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={ui.searchPlaceholder}
                    aria-label={ui.searchPlaceholder}
                    className={`w-full min-h-[44px] sm:min-h-[40px] pl-9 ${
                      searchQuery ? 'pr-11' : 'pr-3'
                    } rounded-xl border ${t.borderClass} ${t.surfaceClass} text-sm placeholder:opacity-65 focus:outline-none focus:ring-2 focus:ring-[#B45309]`}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label={ui.clearSearch}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg opacity-70 hover:opacity-100 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('tap', hapticsEnabled);
                      openAddBooks();
                    }}
                    disabled={isImportingFolder || isImportingLibraryBook}
                    aria-label={ui.addBooks}
                    aria-haspopup="dialog"
                    aria-busy={isImportingFolder || isImportingLibraryBook}
                    title={ui.addBooks}
                    className={`size-11 shrink-0 rounded-xl border ${t.borderClass} ${t.surfaceClass} inline-flex items-center justify-center cursor-pointer hover:bg-current/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current/40 disabled:opacity-60 disabled:cursor-wait sm:size-10`}
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {folderMessage && (
                <p role="status" className={`text-xs leading-relaxed ${t.mutedClass}`}>
                  {folderMessage}
                </p>
              )}

              <FolderFailures
                failures={folderFailures}
                labels={{
                  title: ui.libraryFolderFailedTitle,
                  pick: ui.libraryFolderPickFailed,
                  retry: ui.libraryFolderRetry,
                  retryAll: ui.libraryFolderRetryAll,
                  memory: ui.libraryFolderFailMemory,
                  unreadable: ui.libraryFolderFailUnreadable,
                  'no-permission': ui.libraryFolderFailNoPermission,
                  damaged: ui.libraryFolderFailDamaged,
                  unknown: ui.libraryFolderFailUnknown,
                }}
                onPick={canPickNativeFolder ? scanWholeDevice : undefined}
                onRetry={(failure) => void retryFolderFailures([failure.path])}
                onRetryAll={() => void retryFolderFailures()}
                busy={isImportingFolder}
                mutedClass={t.mutedClass}
                borderClass={t.borderClass}
              />

              {(shelfOpeningId || shelfMessage) && (
                <p role="status" className="text-xs leading-relaxed">
                  {shelfOpeningId ? ui.catalogOpening : shelfMessage}
                </p>
              )}

              {filteredBooks.length === 0 ? (
                <div
                  className={`py-14 px-6 rounded-2xl border ${t.borderClass} ${t.surfaceClass} text-center space-y-3`}
                >
                  <p className="text-base font-semibold">
                    {searchQuery.trim()
                      ? fill(ui.emptySearchTitle, { query: searchQuery.trim() })
                      : ui.emptyCollectionTitle}
                  </p>
                  <p className={`text-sm ${t.mutedClass}`}>
                    {searchQuery.trim() ? ui.emptySearchBody : ui.emptyCollectionBody}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('tap', hapticsEnabled);
                        openAddBooks();
                      }}
                      aria-haspopup="dialog"
                      className={`min-h-[44px] px-5 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer ${t.accentBgClass}`}
                    >
                      <Plus className="w-4 h-4" aria-hidden="true" />
                      {ui.addBooks}
                    </button>
                    {books.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setActiveCollection('all');
                        }}
                        className={`min-h-[44px] px-5 py-2 rounded-xl border ${t.borderClass} ${t.surfaceClass} text-xs font-semibold cursor-pointer hover:bg-current/5`}
                      >
                        {ui.seeAllBooks}
                      </button>
                    )}
                  </div>
                </div>
              ) : viewMode === 'carousel' ? (
                <LibraryCarousel
                  books={filteredBooks}
                  progressMap={progressMap}
                  collectionsState={collectionsState}
                  settings={settings}
                  t={t}
                  ui={ui}
                  compact={isCompact}
                  hapticsEnabled={hapticsEnabled}
                  assigningBookId={assigningBookId}
                  onAssigningBookId={setAssigningBookId}
                  onOpenBook={openBookWithHaptic}
                  onToggleBookCollection={onToggleBookCollection}
                  onRequestDeleteBook={requestDeleteBook}
                />
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4 lg:gap-5">
                  {filteredBooks.map((book) => {
                    const prog = progressMap[book.id];
                    const showColorPreview =
                      book.category === 'comic' || settings.theme === 'color';
                    return (
                      <article key={book.id} className="group flex flex-col gap-2.5 relative">
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => openBookWithHaptic(book)}
                            className="block w-full aspect-[3/4] rounded-xl overflow-hidden bg-current/5 pv-float cursor-pointer transition-transform duration-200 group-hover:-translate-y-0.5"
                          >
                            <BookCoverImage
                              src={book.coverUrl}
                              alt={book.title}
                              title={book.title}
                              filterStyle={
                                showColorPreview ? THEME_TOKENS.color.imageFilter : t.imageFilter
                              }
                              className="size-full object-contain"
                            />
                          </button>

                          {/* Un menú por tapa, como en un lector dedicado:
                              abre el detalle del libro y sus opciones. Los
                              estantes se marcan en la ficha, no acá: un solo
                              control por cosa. */}
                          <CoverChip
                            t={t}
                            corner="top-right"
                            action={{
                              label: fill(ui.bookOptions, { title: book.title }),
                              title: ui.bookDetails,
                              onClick: () => {
                                triggerHaptic('tap', hapticsEnabled);
                                setBookSheetId(book.id);
                              },
                            }}
                          >
                            <EllipsisVertical className="w-4 h-4" />
                          </CoverChip>

                        </div>

                        <div className="space-y-1">
                          {/* Con portada el nombre ya se lee en la lámina, así
                              que la etiqueta queda para los libros sin imagen. */}
                          {!book.coverUrl && (
                            <button
                              type="button"
                              onClick={() => openBookWithHaptic(book)}
                              className="text-left w-full cursor-pointer"
                            >
                              <h3 className="text-sm sm:text-base font-semibold leading-snug line-clamp-2 group-hover:underline">
                                {book.title}
                              </h3>
                            </button>
                          )}
                          <p className={`text-xs truncate ${t.mutedClass}`}>{book.author}</p>
                          <p className={`text-xs tabular-nums ${t.mutedClass}`}>
                            {book.formatLabel}
                            {prog ? ` · ${prog.percentage}%` : ''}
                          </p>
                          {book.catalogPath && (
                            <p className="text-[11px] font-semibold leading-snug">
                              {book.duplicateOfId ? ui.catalogDuplicate : ui.catalogNotImported}
                            </p>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        ) : (
          /* Ajustes compactos y plegables */
          <section className="max-w-3xl space-y-3" aria-labelledby="ajustes-heading">
            <div>
              <h1
                id="ajustes-heading"
                className="text-2xl sm:text-3xl font-semibold tracking-tight"
                style={{ fontFamily: 'var(--font-serif-editorial)' }}
              >
                {ui.settingsTitle}
              </h1>
            </div>

            {/* Selector de idioma */}
            <SettingsDisclosure
              title={ui.interfaceLanguage}
              description={UI_LANGUAGE_LABELS[settings.uiLanguage ?? 'en']}
              icon={<Languages className="w-4 h-4" />}
              t={t}
            >
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-3">
                {(Object.keys(UI_LANGUAGE_LABELS) as AppLanguage[]).map((langKey) => {
                  const active = (settings.uiLanguage ?? 'en') === langKey;
                  return (
                    <button
                      key={langKey}
                      type="button"
                      onClick={() => {
                        triggerHaptic('tap', hapticsEnabled);
                        onUpdateSettings({ uiLanguage: langKey, uiLanguageExplicit: true });
                      }}
                      className={`min-h-[44px] px-3.5 rounded-xl border text-left flex items-center justify-between text-sm font-medium cursor-pointer ${
                        active ? `${t.accentBgClass} border-transparent` : `${t.borderClass} hover:bg-current/5`
                      }`}
                    >
                      <span>{UI_LANGUAGE_LABELS[langKey]}</span>
                      <span className="text-xs uppercase opacity-75">{langKey}</span>
                    </button>
                  );
                })}
              </div>
            </SettingsDisclosure>

            {/* Respaldo completo y espacio que ocupa. */}
            <SettingsDisclosure
              title={ui.backupTitle}
              description={storageLine ?? ui.backupDescription}
              icon={<Download className="w-4 h-4" />}
              t={t}
              onOpenChange={handleBackupBlockOpenChange}
            >
              <div className="space-y-3 pt-3">
                <p className={`text-sm leading-relaxed ${t.mutedClass}`}>{ui.backupBody}</p>
                {/* La cuota ya se lee en el resumen del bloque; acá sólo se
                    avisa cuando el navegador no la informa. */}
                {storageLine === null && (
                  <p className={`text-xs tabular-nums ${t.mutedClass}`}>{ui.backupStorageUnknown}</p>
                )}
                <p className={`text-xs ${t.mutedClass}`}>
                  {storage.persisted === true
                    ? ui.backupPersisted
                    : storage.persisted === false
                    ? ui.backupNotPersisted
                    : null}
                </p>
                {/* El resultado va arriba de los botones: si quedara debajo, en
                    pantallas chicas aparecería fuera de la parte visible. */}
                {backupMessage && (
                  <p role="status" className="text-xs leading-relaxed">
                    {backupMessage}
                  </p>
                )}
                <label className="flex items-start gap-2.5 min-h-[44px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={backupIncludeBooks}
                    onChange={(event) => setBackupIncludeBooks(event.target.checked)}
                    disabled={backupBusy !== null}
                    className="mt-1 h-4 w-4 shrink-0 accent-current"
                  />
                  <span className={`text-xs leading-relaxed ${t.mutedClass}`}>
                    {ui.backupIncludeBooks}
                  </span>
                </label>
                <label className="flex items-start gap-2.5 min-h-[44px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={backupApplyExtras}
                    onChange={(event) => setBackupApplyExtras(event.target.checked)}
                    disabled={backupBusy !== null}
                    className="mt-1 h-4 w-4 shrink-0 accent-current"
                  />
                  <span className={`text-xs leading-relaxed ${t.mutedClass}`}>
                    {ui.backupApplyExtras}
                  </span>
                </label>

                {/* Peso estimado antes de exportar: la cifra cambia al marcar
                    o desmarcar los libros. */}
                <p role="status" className={`text-xs leading-relaxed tabular-nums ${t.mutedClass}`}>
                  {backupEstimate.kind === 'data'
                    ? fill(ui.backupEstimateData, {
                        size: formatBytes(backupEstimate.bytes, settings.uiLanguage) ?? '—',
                      })
                    : backupEstimate.kind === 'books'
                    ? fill(ui.backupEstimateBooks, {
                        size: formatBytes(backupEstimate.bytes, settings.uiLanguage) ?? '—',
                      })
                    : ui.backupEstimateBooksUnknown}
                </p>

                {/* Lo que va a cambiar el archivo elegido: nada se escribe
                    hasta confirmar acá. */}
                {backupPreview && (
                  <div
                    role="group"
                    aria-label={ui.backupPreviewTitle}
                    className={`rounded-xl border ${t.borderClass} ${t.surfaceClass} p-3 space-y-1.5`}
                  >
                    <p className="text-xs font-semibold">{ui.backupPreviewTitle}</p>
                    <p className={`text-xs leading-relaxed tabular-nums ${t.mutedClass}`}>
                      {fill(ui.backupPreviewProgress, {
                        applied: backupPreview.progress.applied,
                        kept: backupPreview.progress.kept,
                      })}
                    </p>
                    <p className={`text-xs leading-relaxed tabular-nums ${t.mutedClass}`}>
                      {fill(ui.backupPreviewNotes, {
                        added: backupPreview.notes.added,
                        updated: backupPreview.notes.updated,
                        kept: backupPreview.notes.kept,
                      })}
                    </p>
                    {backupPreview.books > 0 && (
                      <p className={`text-xs leading-relaxed tabular-nums ${t.mutedClass}`}>
                        {fill(ui.backupPreviewBooks, { count: backupPreview.books })}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleConfirmBackup()}
                        disabled={backupBusy !== null}
                        aria-busy={backupBusy === 'import'}
                        className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-wait ${t.accentBgClass}`}
                      >
                        <Upload className="w-4 h-4 shrink-0" />
                        <span>
                          {backupBusy === 'import' ? backupWorkingLabel : ui.backupPreviewConfirm}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCancelBackup}
                        disabled={backupBusy !== null}
                        className={`min-h-[44px] px-4 py-2 rounded-xl border ${t.borderClass} text-xs font-semibold inline-flex items-center gap-2 cursor-pointer hover:bg-current/5 disabled:opacity-60`}
                      >
                        <X className="w-4 h-4 shrink-0" />
                        <span>{ui.cancel}</span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleExportBackup()}
                    disabled={backupBusy !== null}
                    aria-busy={backupBusy === 'export'}
                    className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-wait ${t.accentBgClass}`}
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>{backupBusy === 'export' ? backupWorkingLabel : ui.backupExport}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => backupFileRef.current?.click()}
                    disabled={backupBusy !== null}
                    aria-busy={backupBusy === 'import'}
                    className={`min-h-[44px] px-4 py-2 rounded-xl border ${t.borderClass} text-xs font-semibold inline-flex items-center gap-2 cursor-pointer hover:bg-current/5 disabled:opacity-60 disabled:cursor-wait`}
                  >
                    <Upload className="w-4 h-4 shrink-0" />
                    <span>{backupBusy === 'import' ? backupWorkingLabel : ui.backupImport}</span>
                  </button>
                  {storage.persisted === false && (
                    <button
                      type="button"
                      onClick={() => void storage.persist()}
                      className={`min-h-[44px] px-4 py-2 rounded-xl border ${t.borderClass} text-xs font-semibold inline-flex items-center gap-2 cursor-pointer hover:bg-current/5`}
                    >
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>{ui.backupPersistAction}</span>
                    </button>
                  )}
                  <input
                    ref={backupFileRef}
                    type="file"
                    accept=".pvbackup,application/zip"
                    className="hidden"
                    onChange={(event) => void handleBackupFileChosen(event.target.files?.[0])}
                  />
                </div>
              </div>
            </SettingsDisclosure>

            {/* Respaldo automático: un archivo por día en la carpeta elegida. */}
            <div className={`p-4 rounded-2xl border ${t.borderClass} ${t.surfaceClass}`}>
              <div className="flex items-start gap-3">
                <span
                  className={`w-9 h-9 rounded-xl border ${t.borderClass} ${t.bgClass} flex items-center justify-center shrink-0`}
                >
                  <Download className="w-4 h-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold">{ui.autoBackupTitle}</h2>
                  <p className={`text-xs mt-0.5 truncate ${t.mutedClass}`}>
                    {autoBackup.folder?.name ?? ui.libraryFolderNone}
                  </p>
                </div>
              </div>

              <p className={`text-sm mt-3 leading-relaxed ${t.mutedClass}`}>
                {ui.autoBackupBody}
              </p>

              {!supportsAutoBackupFolder() ? (
                <p className={`text-xs mt-2 leading-relaxed ${t.mutedClass}`}>
                  {ui.autoBackupNativeOnly}
                </p>
              ) : (
                <>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleAutoBackupFolder()}
                      disabled={autoBackupBusy}
                      className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 ${t.accentBgClass}`}
                    >
                      <FolderOpen className="w-4 h-4 shrink-0" />
                      <span>
                        {autoBackup.folder ? ui.libraryFolderChange : ui.autoBackupChoose}
                      </span>
                    </button>
                    {autoBackup.folder && (
                      <button
                        type="button"
                        onClick={handleAutoBackupRemove}
                        disabled={autoBackupBusy}
                        className={`min-h-[44px] px-4 py-2 rounded-xl border ${t.borderClass} text-xs font-semibold inline-flex items-center gap-2 cursor-pointer hover:bg-current/5 disabled:opacity-60`}
                      >
                        <Trash2 className="w-4 h-4 shrink-0" />
                        <span>{ui.libraryFolderRemove}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleAutoBackupNow()}
                      disabled={autoBackupBusy || !autoBackup.folder}
                      aria-busy={autoBackupBusy}
                      className={`min-h-[44px] px-4 py-2 rounded-xl border ${t.borderClass} text-xs font-semibold inline-flex items-center gap-2 cursor-pointer hover:bg-current/5 disabled:opacity-60 disabled:cursor-wait`}
                    >
                      <RefreshCw className="w-4 h-4 shrink-0" />
                      <span>{ui.autoBackupNow}</span>
                    </button>
                  </div>

                  <label className="mt-3 flex items-start gap-2.5 min-h-[44px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoBackup.enabled}
                      onChange={(event) => handleAutoBackupToggle(event.target.checked)}
                      disabled={!autoBackup.folder || autoBackupBusy}
                      className="mt-1 h-4 w-4 shrink-0 accent-current"
                    />
                    <span className={`text-xs leading-relaxed ${t.mutedClass}`}>
                      {ui.autoBackupEnable}
                    </span>
                  </label>

                  <p className={`text-xs leading-relaxed tabular-nums ${t.mutedClass}`}>
                    {fill(ui.autoBackupKeep, { count: autoBackup.keep })}
                  </p>

                  {(autoBackupMessage || autoBackup.lastError || autoBackup.lastFileName) && (
                    <p role="status" className="mt-2 text-xs leading-relaxed">
                      {autoBackupMessage ??
                        (autoBackup.lastError
                          ? fill(ui.autoBackupFailed, { reason: autoBackup.lastError })
                          : fill(ui.autoBackupLastRun, { file: autoBackup.lastFileName }))}
                    </p>
                  )}
                </>
              )}
            </div>

            {/* Carpeta de la biblioteca: importación masiva desde el dispositivo. */}
            <div className={`p-4 rounded-2xl border ${t.borderClass} ${t.surfaceClass}`}>
              <div className="flex items-start gap-3">
                <span
                  className={`w-9 h-9 rounded-xl border ${t.borderClass} ${t.bgClass} flex items-center justify-center shrink-0`}
                >
                  <FolderOpen className="w-4 h-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold">{ui.libraryFolderTitle}</h2>
                  <p className={`text-xs mt-0.5 truncate ${t.mutedClass}`}>
                    {settings.libraryFolderName ?? ui.libraryFolderNone}
                  </p>
                </div>
              </div>

              <p className={`text-sm mt-3 leading-relaxed ${t.mutedClass}`}>
                {ui.libraryFolderBody}
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (isImportingFolder) return;
                    triggerHaptic('tap', hapticsEnabled);
                    void openFolderPicker();
                  }}
                  disabled={isImportingFolder}
                  aria-busy={isImportingFolder}
                  className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-wait ${t.accentBgClass}`}
                >
                  <FolderOpen className="w-4 h-4 shrink-0" />
                  <span>
                    {isImportingFolder
                      ? ui.importing
                      : settings.libraryFolderName
                      ? ui.libraryFolderChange
                      : ui.libraryFolderChoose}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('tap', hapticsEnabled);
                    openLibraryBookPicker();
                  }}
                  disabled={isImportingLibraryBook || isImportingFolder}
                  aria-busy={isImportingLibraryBook}
                  className={`min-h-[44px] px-4 py-2 rounded-xl border ${t.borderClass} text-xs font-semibold inline-flex items-center gap-2 cursor-pointer hover:bg-current/5 disabled:opacity-60 disabled:cursor-wait`}
                >
                  <FolderPlus className="w-4 h-4 shrink-0" />
                  <span>{isImportingLibraryBook ? ui.importing : ui.importBook}</span>
                </button>
                {canPickNativeFolder && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('tap', hapticsEnabled);
                      void scanWholeDevice();
                    }}
                    disabled={isImportingFolder || isImportingLibraryBook}
                    aria-busy={isImportingFolder}
                    className={`min-h-[44px] px-4 py-2 rounded-xl border ${t.borderClass} text-xs font-semibold inline-flex items-center gap-2 cursor-pointer hover:bg-current/5 disabled:opacity-60 disabled:cursor-wait`}
                  >
                    <Search className="w-4 h-4 shrink-0" />
                    <span>{ui.libraryFolderScanDevice}</span>
                  </button>
                )}
                {settings.libraryFolderName && (
                  <>
                    {(canPersistLibraryFolder || canPickNativeFolder) && (
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('tap', hapticsEnabled);
                          void refreshLibraryFolder();
                        }}
                        disabled={isImportingFolder || isImportingLibraryBook}
                        aria-busy={isImportingFolder}
                        className={`min-h-[44px] px-4 py-2 rounded-xl border ${t.borderClass} text-xs font-semibold inline-flex items-center gap-2 cursor-pointer hover:bg-current/5 disabled:opacity-60 disabled:cursor-wait`}
                      >
                        <RefreshCw className="w-4 h-4 shrink-0" />
                        <span>{isImportingFolder ? ui.importing : ui.libraryFolderRefresh}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (isImportingFolder) return;
                        triggerHaptic('tap', hapticsEnabled);
                        onUpdateSettings({ libraryFolderName: undefined });
                        setLibraryDirectory(null);
                        setNativeFolder(null);
                        saveNativeLibraryFolder(null);
                        void clearLibraryDirectoryHandle();
                        setFolderMessage(null);
                      }}
                      disabled={isImportingFolder}
                      className={`min-h-[44px] px-4 py-2 rounded-xl border ${t.borderClass} text-xs font-semibold inline-flex items-center gap-2 cursor-pointer hover:bg-current/5 disabled:opacity-60`}
                    >
                      {ui.libraryFolderRemove}
                    </button>
                  </>
                )}
              </div>

              {folderMessage && (
                <p role="status" className={`mt-3 text-xs ${t.mutedClass}`}>
                  {folderMessage}
                </p>
              )}

              <FolderFailures
                failures={folderFailures}
                labels={{
                  title: ui.libraryFolderFailedTitle,
                  pick: ui.libraryFolderPickFailed,
                  retry: ui.libraryFolderRetry,
                  retryAll: ui.libraryFolderRetryAll,
                  memory: ui.libraryFolderFailMemory,
                  unreadable: ui.libraryFolderFailUnreadable,
                  'no-permission': ui.libraryFolderFailNoPermission,
                  damaged: ui.libraryFolderFailDamaged,
                  unknown: ui.libraryFolderFailUnknown,
                }}
                onPick={canPickNativeFolder ? scanWholeDevice : undefined}
                onRetry={(failure) => void retryFolderFailures([failure.path])}
                onRetryAll={() => void retryFolderFailures()}
                busy={isImportingFolder}
                mutedClass={t.mutedClass}
                borderClass={t.borderClass}
              />

              <p className={`mt-3 text-[11px] leading-relaxed ${t.mutedClass}`}>
                {canPersistLibraryFolder
                  ? ui.libraryFolderHint
                  : canPickNativeFolder
                  ? ui.libraryFolderBody
                  : ui.libraryFolderNoCopyHint}
              </p>
            </div>

            {/* Diccionarios: una fila compacta, sin tarjeta grande. */}
            <div className={`p-4 rounded-2xl border ${t.borderClass} ${t.surfaceClass}`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-9 h-9 rounded-xl border ${t.borderClass} ${t.bgClass} flex items-center justify-center shrink-0`}
                  >
                    <Download className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold">{ui.dictionariesTitle}</h2>
                    <p className={`text-xs mt-0.5 ${t.mutedClass}`}>
                      {fill(
                        installedPackCount === 1 ? ui.dictPacksOne : ui.dictPacksMany,
                        { count: installedPackCount }
                      )}{' '}
                      · {ui.dictionaryLanguages}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('tap', hapticsEnabled);
                    setDictManagerOpen(true);
                  }}
                  className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer shrink-0 ${t.accentBgClass}`}
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>{ui.manageDictionaries}</span>
                </button>
              </div>
            </div>

            {/* Tema de lectura */}
            <SettingsDisclosure
              title={ui.readingModeTitle}
              description={ui[THEME_LABEL_KEYS[settings.theme]]}
              icon={<Palette className="w-4 h-4" />}
              t={t}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3">
                {(Object.keys(THEME_TOKENS) as ReadingTheme[]).map((themeKey) => {
                  const item = THEME_TOKENS[themeKey];
                  const active = settings.theme === themeKey;
                  const ThemeIcon = THEME_ICONS[themeKey];
                  return (
                    <button
                      key={themeKey}
                      type="button"
                      onClick={() => {
                        triggerHaptic('toggle', hapticsEnabled);
                        onUpdateSettings({ theme: themeKey });
                      }}
                      className={`min-h-[56px] p-3.5 rounded-xl border text-left flex items-center gap-3 cursor-pointer transition-all ${
                        active
                          ? 'ring-2 ring-[#B45309] border-[#B45309]'
                          : `${t.borderClass} hover:bg-current/5`
                      }`}
                    >
                      <span
                        className="w-9 h-9 rounded-lg border border-black/15 flex items-center justify-center shrink-0"
                        style={{ backgroundColor: item.swatchBg, color: item.swatchInk }}
                      >
                        <ThemeIcon className="w-4 h-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold">
                          {ui[THEME_LABEL_KEYS[themeKey]]}
                        </span>
                        <span className={`block text-xs ${t.mutedClass}`}>
                          {ui[THEME_DESC_KEYS[themeKey]]}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </SettingsDisclosure>

            {/* Tipografía y lectura */}
            <SettingsDisclosure
              title={ui.typographyTitle}
              description={`${FONT_FAMILY_META[settings.fontFamily].label} · ${settings.fontSize} px`}
              icon={<BookOpen className="w-4 h-4" />}
              t={t}
            >
              <div className="space-y-5 pt-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {(Object.keys(FONT_FAMILY_META) as Array<keyof typeof FONT_FAMILY_META>).map((fk) => {
                  const fm = FONT_FAMILY_META[fk];
                  const active = settings.fontFamily === fk;
                  return (
                    <button
                      key={fk}
                      type="button"
                      onClick={() => {
                        triggerHaptic('tap', hapticsEnabled);
                        onUpdateSettings({ fontFamily: fk });
                      }}
                      className={`min-h-[54px] px-3 py-2 rounded-xl border text-left cursor-pointer ${
                        active ? `${t.accentBgClass} border-transparent` : `${t.borderClass} hover:bg-current/5`
                      }`}
                    >
                      <span className="block text-sm font-semibold" style={{ fontFamily: fm.cssFont }}>
                        {fm.label}
                      </span>
                      <span className="block text-[11px] opacity-75">{ui[FONT_DESC_KEYS[fk]]}</span>
                    </button>
                  );
                })}
              </div>

              <div>
                <div className="flex items-center justify-between text-sm mb-2">
                  <span>{ui.fontSizeLabel}</span>
                  <span className="tabular-nums font-semibold">{settings.fontSize} px</span>
                </div>
                <input
                  type="range"
                  min={14}
                  max={30}
                  value={settings.fontSize}
                  onChange={(e) => {
                    triggerHaptic('sliderTick', hapticsEnabled);
                    onUpdateSettings({ fontSize: Number(e.target.value) });
                  }}
                  className="w-full h-2 accent-[#B45309] cursor-pointer"
                />
              </div>

              <div>
                <span className="block text-sm mb-2">{ui.pageColumns}</span>
                <div className={`grid grid-cols-3 p-1 rounded-xl border ${t.borderClass} ${t.bgClass}`}>
                  {(
                    [
                      { id: 'auto', label: ui.layoutAuto },
                      { id: 'single', label: ui.layoutSingle },
                      { id: 'spread', label: ui.layoutSpread },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('tap', hapticsEnabled);
                        onUpdateSettings({ layoutPreference: opt.id });
                      }}
                      className={`min-h-[40px] rounded-lg text-xs font-semibold cursor-pointer ${
                        settings.layoutPreference === opt.id ? t.accentBgClass : 'opacity-75'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-sm mb-2">{ui.screenUsage}</span>
                <div className={`grid grid-cols-2 p-1 rounded-xl border ${t.borderClass} ${t.bgClass}`}>
                  {(
                    [
                      { id: 'full', label: ui.widthFull },
                      { id: 'editorial', label: ui.widthEditorial },
                    ] as { id: ContentWidthMode; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('tap', hapticsEnabled);
                        onUpdateSettings({ contentWidth: opt.id });
                      }}
                      className={`min-h-[40px] rounded-lg text-xs font-semibold cursor-pointer ${
                        (settings.contentWidth ?? 'full') === opt.id ? t.accentBgClass : 'opacity-75'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <span className="block text-sm mb-2">{ui.sideMargins}</span>
                  <div className={`grid grid-cols-4 p-1 rounded-xl border ${t.borderClass} ${t.bgClass}`}>
                    {(['minimal', 'narrow', 'medium', 'wide'] as MarginPreset[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          triggerHaptic('tap', hapticsEnabled);
                          onUpdateSettings({ margins: m });
                        }}
                        className={`min-h-[40px] rounded-lg text-xs font-semibold cursor-pointer ${
                          settings.margins === m ? t.accentBgClass : 'opacity-75'
                        }`}
                      >
                        {ui[MARGIN_LABEL_KEYS[m]]}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-sm mb-2">{ui.verticalMargins}</span>
                  <div className={`grid grid-cols-3 p-1 rounded-xl border ${t.borderClass} ${t.bgClass}`}>
                    {(['minimal', 'compact', 'normal'] as VerticalMarginPreset[]).map((vm) => (
                      <button
                        key={vm}
                        type="button"
                        onClick={() => {
                          triggerHaptic('tap', hapticsEnabled);
                          onUpdateSettings({ verticalMargins: vm });
                        }}
                        className={`min-h-[40px] rounded-lg text-xs font-semibold cursor-pointer ${
                          (settings.verticalMargins ?? 'minimal') === vm
                            ? t.accentBgClass
                            : 'opacity-75'
                        }`}
                      >
                        {ui[VERTICAL_MARGIN_LABEL_KEYS[vm]]}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <span className="block text-sm mb-2">{ui.paragraphSpacing}</span>
                <div className={`grid grid-cols-3 p-1 rounded-xl border ${t.borderClass} ${t.bgClass}`}>
                  {(['compact', 'normal', 'relaxed'] as ParagraphSpacingPreset[]).map((ps) => (
                    <button
                      key={ps}
                      type="button"
                      onClick={() => {
                        triggerHaptic('tap', hapticsEnabled);
                        onUpdateSettings({ paragraphSpacing: ps });
                      }}
                      className={`min-h-[40px] rounded-lg text-xs font-semibold cursor-pointer ${
                        (settings.paragraphSpacing ?? 'compact') === ps
                          ? t.accentBgClass
                          : 'opacity-75'
                      }`}
                    >
                      {ui[PARAGRAPH_SPACING_KEYS[ps]]}
                    </button>
                  ))}
                </div>
              </div>

              <label
                className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border ${t.borderClass} ${t.bgClass} cursor-pointer min-h-[52px]`}
              >
                <div className="flex items-center gap-3">
                  <EyeOff className="w-4 h-4 opacity-80 shrink-0" />
                  <div>
                    <span className="block text-sm font-medium">{ui.focusMode}</span>
                    <span className={`block text-xs ${t.mutedClass}`}>{ui.focusModeDesc}</span>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.focusMode ?? false}
                  onChange={(e) => {
                    triggerHaptic('toggle', hapticsEnabled);
                    onUpdateSettings({ focusMode: e.target.checked });
                  }}
                  className="w-5 h-5 accent-[#B45309] cursor-pointer"
                />
              </label>

              <label
                className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border ${t.borderClass} ${t.bgClass} cursor-pointer min-h-[52px]`}
              >
                <div className="flex items-center gap-3">
                  <Vibrate className="w-4 h-4 opacity-80 shrink-0" />
                  <div>
                    <span className="block text-sm font-medium">{ui.hapticsTitle}</span>
                    <span className={`block text-xs ${t.mutedClass}`}>{ui.hapticsDesc}</span>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={hapticsEnabled}
                  onChange={(e) => {
                    triggerHaptic('toggle', e.target.checked);
                    onUpdateSettings({ hapticsEnabled: e.target.checked });
                  }}
                  className="w-5 h-5 accent-[#B45309] cursor-pointer"
                />
                </label>
              </div>
            </SettingsDisclosure>

            {/* Instalación web: en la app nativa no tiene sentido; tampoco si ya está instalada. */}
            {!nativeShell && !isPwaInstalled && (
              <SettingsDisclosure
                title={ui.pwaInstallApp}
                description={ui.pwaMobile}
                icon={<Download className="w-4 h-4" />}
                t={t}
              >
                <div className="pt-3">
                  <PWAInstallButton
                    uiLanguage={settings.uiLanguage}
                    isInstallable={isPwaInstallable}
                    isInstalled={isPwaInstalled}
                    isIOS={isPwaIOS}
                    install={installPwa}
                  />
                </div>
              </SettingsDisclosure>
            )}

            {/* Privacidad y datos */}
            <SettingsDisclosure
              title={ui.privacySectionTitle}
              description={ui.privacyReadButton}
              icon={<ShieldCheck className="w-4 h-4" />}
              t={t}
            >
              <div className="space-y-3 pt-3">
                <p className={`text-sm leading-relaxed ${t.mutedClass}`}>{ui.privacySectionBody}</p>
                <a
                  href="/privacidad"
                  onClick={(e) => {
                    e.preventDefault();
                    triggerHaptic('tap', hapticsEnabled);
                    onOpenPrivacy();
                  }}
                  className={`min-h-[44px] px-4 py-2 rounded-lg border ${t.borderClass} text-xs font-semibold inline-flex items-center gap-2 hover:bg-current/5 cursor-pointer whitespace-nowrap`}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>{ui.privacyReadButton}</span>
                </a>
              </div>
            </SettingsDisclosure>

            {/* Acerca de */}
            <SettingsDisclosure
              title={ui.aboutTitle}
              description={`v${APP_INFO.version}`}
              icon={<Info className="w-4 h-4" />}
              t={t}
            >
              <div className="space-y-3 pt-3">
                <p className={`text-sm leading-relaxed ${t.mutedClass}`}>{ui.aboutTagline}</p>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('tap', hapticsEnabled);
                      setAboutOpen(true);
                    }}
                    className={`min-h-[44px] px-4 py-2 rounded-lg border ${t.borderClass} text-xs font-semibold inline-flex items-center gap-2 hover:bg-current/5 cursor-pointer whitespace-nowrap`}
                  >
                    <Info className="w-4 h-4 shrink-0" />
                    <span>{ui.aboutOpen}</span>
                    <span className={`tabular-nums ${t.mutedClass}`}>v{APP_INFO.version}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('tap', hapticsEnabled);
                      onReplayTutorial();
                    }}
                    className={`min-h-[44px] px-4 py-2 rounded-lg border ${t.borderClass} text-xs font-semibold inline-flex items-center gap-2 hover:bg-current/5 cursor-pointer whitespace-nowrap`}
                  >
                    <BookOpen className="w-4 h-4 shrink-0" />
                    <span>{ui.aboutReplayTutorial}</span>
                  </button>
                </div>
              </div>
            </SettingsDisclosure>
          </section>
        )}

      </main>

      {/* Mobile Thumb Bottom Navigation Bar (< md, strictly <= 64px height) */}
      {isCompact && (
        <nav
          aria-label={ui.bottomNavLabel}
          className={`fixed bottom-0 left-0 right-0 z-30 safe-x border-t ${t.borderClass} ${t.bgClass} pb-safe`}
        >
          <div
            className="grid h-16 items-center"
            style={{ gridTemplateColumns: `repeat(${NAV_ITEMS.length}, minmax(0, 1fr))` }}
          >
            {NAV_ITEMS.map(({ id, labelKey, shortLabelKey, icon: Icon }) => {
              const active = activeSection === id;
              const visibleLabel = ui[shortLabelKey ?? labelKey];
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectSectionWithHaptic(id)}
                  aria-label={ui[labelKey]}
                  aria-current={active ? 'page' : undefined}
                  className={`min-h-[44px] w-full min-w-0 flex flex-col items-center justify-center gap-1 cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current/40 ${
                    active ? 'font-semibold' : 'font-medium'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-8 w-8 items-center justify-center rounded-xl border ${
                      active ? `${t.surfaceClass} ${t.borderClass}` : 'border-transparent'
                    }`}
                    style={active ? { boxShadow: 'var(--button-shadow)' } : undefined}
                  >
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="max-w-full whitespace-nowrap text-xs leading-tight">
                    {visibleLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {addBooksOpen && (
        <ModalPortal>
          <div
            ref={addBooksDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-books-title"
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-xs p-3 sm:items-center sm:p-4 focus:outline-none"
            onClick={() => setAddBooksOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`w-full max-w-md rounded-2xl border ${t.borderClass} ${t.bgClass} ${t.inkClass} shadow-2xl overflow-hidden`}
            >
              <div className={`px-5 py-4 border-b ${t.borderClass} flex items-center justify-between gap-3`}>
                <div className="flex items-center gap-2.5 min-w-0">
                  <Plus className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <h2 id="add-books-title" className="text-base font-semibold truncate">
                    {ui.addBooks}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setAddBooksOpen(false)}
                  aria-label={ui.close}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-current/5 cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="px-5 py-5 space-y-3">
                <p className={`text-sm leading-relaxed ${t.mutedClass}`}>{ui.addBooksBody}</p>

                <button
                  type="button"
                  onClick={chooseAddBookFolder}
                  disabled={isImportingFolder || isImportingLibraryBook}
                  aria-busy={isImportingFolder}
                  className={`w-full min-h-[58px] px-4 py-3 rounded-xl border ${t.borderClass} ${t.surfaceClass} flex items-center gap-3 text-left cursor-pointer hover:bg-current/5 disabled:opacity-60 disabled:cursor-wait`}
                >
                  <span className={`w-10 h-10 rounded-xl border ${t.borderClass} ${t.bgClass} flex items-center justify-center shrink-0`}>
                    <FolderOpen className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">
                      {settings.libraryFolderName ? ui.libraryFolderChange : ui.libraryFolderChoose}
                    </span>
                    <span className={`block text-xs mt-0.5 truncate ${t.mutedClass}`}>
                      {settings.libraryFolderName ?? ui.libraryFolderNone}
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={chooseAddBookFile}
                  disabled={needsFolderForImport || isImportingFolder || isImportingLibraryBook}
                  aria-busy={isImportingLibraryBook}
                  className={`w-full min-h-[58px] px-4 py-3 rounded-xl border ${t.borderClass} ${t.surfaceClass} flex items-center gap-3 text-left cursor-pointer hover:bg-current/5 disabled:opacity-60 disabled:cursor-not-allowed`}
                >
                  <span className={`w-10 h-10 rounded-xl border ${t.borderClass} ${t.bgClass} flex items-center justify-center shrink-0`}>
                    <BookOpen className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{ui.importBook}</span>
                    {needsFolderForImport && (
                      <span className={`block text-xs mt-0.5 leading-snug ${t.mutedClass}`}>
                        {ui.libraryFolderNeedFolder}
                      </span>
                    )}
                  </span>
                  <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {pendingDeletion && deletionCopy && (
        <ModalPortal>
          <div
            ref={deleteDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-delete-title"
            aria-describedby="confirm-delete-body"
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center sm:p-4 focus:outline-none"
            onClick={() => setPendingDeletion(null)}
          >
            <div
              onClick={(event) => event.stopPropagation()}
              className={`w-full max-w-md rounded-2xl border ${t.borderClass} ${t.bgClass} ${t.inkClass} p-5 sm:p-6 shadow-2xl`}
            >
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-600/35 bg-red-500/10 text-red-700 dark:text-red-300">
                  <Trash2 className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 id="confirm-delete-title" className="text-lg font-semibold text-balance">
                    {deletionCopy.title}
                  </h2>
                  <p
                    id="confirm-delete-body"
                    className={`mt-2 text-sm leading-relaxed ${t.mutedClass}`}
                  >
                    {deletionCopy.body}
                  </p>
                </div>
              </div>

              <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setPendingDeletion(null)}
                  className={`min-h-[44px] px-4 rounded-xl border ${t.borderClass} ${t.surfaceClass} text-sm font-semibold cursor-pointer hover:bg-current/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current/30`}
                >
                  {ui.cancel}
                </button>
                <button
                  type="button"
                  onClick={confirmPendingDeletion}
                  className="min-h-[44px] px-4 rounded-xl bg-red-700 text-white text-sm font-semibold cursor-pointer hover:bg-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/60"
                >
                  {deletionCopy.action}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {bookSheetBook && (
        <ModalPortal>
          <div
            ref={bookSheetRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="book-sheet-title"
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-xs p-3 sm:items-center sm:p-4 focus:outline-none"
            onClick={() => setBookSheetId(null)}
          >
            <div
              onClick={(event) => event.stopPropagation()}
              className={`w-full max-w-md max-h-[calc(100svh-1.5rem)] overflow-y-auto rounded-2xl border ${t.borderClass} ${t.bgClass} ${t.inkClass} shadow-2xl`}
            >
              <div
                className={`px-5 py-4 border-b ${t.borderClass} flex items-center justify-between gap-3`}
              >
                <h2 id="book-sheet-title" className="text-base font-semibold truncate">
                  {ui.bookDetails}
                </h2>
                <button
                  type="button"
                  onClick={() => setBookSheetId(null)}
                  aria-label={ui.close}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-current/5 cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="px-5 py-5 space-y-4">
                <div className="flex items-start gap-4">
                  <span className="w-20 shrink-0 aspect-[3/4] rounded-lg overflow-hidden bg-current/5">
                    <BookCoverImage
                      src={bookSheetBook.coverUrl}
                      alt={bookSheetBook.title}
                      title={bookSheetBook.title}
                      filterStyle={
                        bookSheetBook.category === 'comic' || settings.theme === 'color'
                          ? THEME_TOKENS.color.imageFilter
                          : t.imageFilter
                      }
                      className="size-full object-contain"
                    />
                  </span>
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-lg font-semibold leading-snug text-balance">
                      {bookSheetBook.title}
                    </h3>
                    <p className={`text-sm truncate ${t.mutedClass}`}>
                      {bookSheetBook.author}
                    </p>
                    <p className={`text-xs tabular-nums ${t.mutedClass}`}>
                      {bookSheetBook.formatLabel}
                      {bookSheetProgress ? ` · ${bookSheetProgress.percentage}%` : ''}
                    </p>
                    {bookSheetBook.catalogPath && (
                      <p className="text-[11px] font-semibold leading-snug">
                        {bookSheetBook.duplicateOfId
                          ? ui.catalogDuplicate
                          : ui.catalogNotImported}
                      </p>
                    )}
                  </div>
                </div>

                {bookSheetBook.synopsis && (
                  <p className="text-sm leading-relaxed opacity-90">
                    {bookSheetBook.synopsis}
                  </p>
                )}

                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold">{ui.shelves}</p>
                  {bookSheetCollectionOptions.map((option) => {
                    const checked = bookSheetCollections.includes(option.id);
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic('toggle', hapticsEnabled);
                          onToggleBookCollection(bookSheetBook.id, option.id);
                        }}
                        className={`w-full min-h-[40px] px-2.5 rounded-lg text-xs flex items-center justify-between gap-2 cursor-pointer ${
                          checked ? t.accentBgClass : 'hover:bg-current/5'
                        }`}
                      >
                        <span className="truncate">{option.label}</span>
                        {checked && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className={`px-5 py-4 border-t ${t.borderClass} flex flex-wrap items-center gap-2.5`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setBookSheetId(null);
                    openBookWithHaptic(bookSheetBook);
                  }}
                  className={`min-h-[46px] flex-1 px-5 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer ${t.accentBgClass}`}
                >
                  <BookOpen className="w-4 h-4" />
                  <span>
                    {bookSheetProgress ? ui.continueReading : ui.openBook}
                  </span>
                </button>
                {bookSheetBook.isUserImported && (
                  <button
                    type="button"
                    onClick={() => {
                      setBookSheetId(null);
                      requestDeleteBook(bookSheetBook);
                    }}
                    className={`min-h-[46px] px-4 rounded-xl border ${t.borderClass} text-sm font-semibold inline-flex items-center gap-2 cursor-pointer hover:bg-current/5`}
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{ui.removeBookAction}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      <AboutModal
        isOpen={aboutOpen}
        onClose={() => setAboutOpen(false)}
        theme={settings.theme}
        ui={ui}
        lang={settings.uiLanguage ?? 'en'}
        onOpenDiagnostics={() => {
          setAboutOpen(false);
          setDiagnosticsOpen(true);
        }}
      />

      <DiagnosticsView
        isOpen={diagnosticsOpen}
        onClose={() => setDiagnosticsOpen(false)}
        theme={settings.theme}
        ui={ui}
        lang={settings.uiLanguage ?? 'en'}
        books={libraryBooks}
      />

      <DictionaryManagerModal
        isOpen={dictManagerOpen}
        onClose={() => setDictManagerOpen(false)}
        installedPacks={installedPacks}
        onInstallPack={onInstallPack}
        onUninstallPack={onUninstallPack}
        theme={settings.theme}
        uiLanguage={settings.uiLanguage}
      />
    </div>
  );
};
