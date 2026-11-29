import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BUILTIN_DICTIONARY_PACKS,
  loadInstalledDictionaryPacks,
  saveInstalledDictionaryPacks,
  type DownloadedPackRecord,
} from './data/dictionaryCatalog';
// `#initial-library` es la biblioteca de ejemplo en web y una lista vacía en la
// build de tienda (ver `src/data/library.empty.ts`).
import { INITIAL_LIBRARY } from '#initial-library';
import { localeForLanguage } from './utils/speechSegments';
import { detectInitialLanguage } from './i18n/detectLanguage';
import { LibraryView, type LibrarySection } from './components/LibraryView';
import { ReaderView } from './components/ReaderView';
import { useAndroidBack } from './hooks/useAndroidBack';
import { useBackHandler } from './hooks/useBackHandler';
import { PrivacyView } from './components/PrivacyView';
import {WelcomeFlow} from './components/WelcomeFlow';
import {
  closePrivacyRoute,
  isPrivacyRoute,
  onPrivacyRouteChange,
  openPrivacyRoute,
} from './utils/privacyRoute';
import type {
  AppLanguage,
  BookHighlight,
  BookItem,
  Bookmark,
  HighlightColor,
  LibraryCollectionsState,
  ReaderSettings,
  ReadingProgress,
  ReadingStatsData,
} from './types/reader';
import {
  deleteBookFromIndexedDB,
  loadBookContent,
  loadBooksFromIndexedDB,
  releaseBookContent,
  renameStoredBookIds,
  saveBookToIndexedDB,
  type BookContent,
} from './utils/bookStorage';
import {
  mergeProgress,
  normalizeRenames,
  renameActiveBookId,
  renameBookIdField,
  renameCollections,
  renameIdField,
  renameKeyedMap,
  type BookIdRename,
} from './utils/bookIdMigration';
import {
  adoptNativePagesDir,
  deleteNativeBookPages,
  nativeContentBookId,
  onOpenedBook,
  supportsNativeLibraryFolder,
  sweepOrphanNativePageDirs,
  takeOpenedBook,
  type NativeBookRef,
} from './utils/libraryFolderNative';
import {importOpenedBook} from './utils/openWith';
import {saveImportReport} from './utils/importReport';
// `#default-stats` trae la semana de ejemplo en web y estadísticas vacías en la
// build de tienda (ver `src/data/defaultStats.empty.ts`).
import { buildDefaultStats } from '#default-stats';
import { toLocalDateKey } from './utils/readingStats';
import { THEME_TOKENS } from './utils/themeTokens';
import { APP_INFO } from './config/appInfo';
import { requestPersistentStorage } from './hooks/useStorageStatus';
import {
  applyBackup,
  estimateBackupBytes,
  exportBackup,
  MAX_BACKUP_BYTES,
  parseBackupFile,
  previewBackup,
  type BackupArchive,
  type BackupState,
  type ImportPreview,
} from './utils/libraryBackup';
import { runAutoBackup } from './utils/autoBackup';
import {
  loadCatalogEntries,
  markCatalogEntryImported,
  type CatalogEntry,
} from './utils/libraryCatalog';
import { loadCatalogCover } from './utils/catalogCovers';
import { shelfBooksFromCatalog } from './utils/shelf';
import { fill, getUIStrings } from './i18n/translations';

const STORAGE_SETTINGS_KEY = 'papelvivo_settings_v1';
const STORAGE_PROGRESS_KEY = 'papelvivo_progress_v1';
const STORAGE_BOOKMARKS_KEY = 'papelvivo_bookmarks_v1';
const STORAGE_HIGHLIGHTS_KEY = 'papelvivo_highlights_v1';
const STORAGE_COLLECTIONS_KEY = 'papelvivo_collections_v1';
const STORAGE_STATS_KEY = 'papelvivo_stats_v1';
const STORAGE_ONBOARDING_KEY = 'papelvivo_onboarding_v1';
const STORAGE_ACTIVE_BOOK_KEY = 'papelvivo_active_book_v1';

const DEFAULT_SETTINGS: ReaderSettings = {
  theme: 'eink',
  fontFamily: 'lora',
  fontSize: 18,
  lineHeight: 'normal',
  margins: 'minimal',
  verticalMargins: 'minimal',
  contentWidth: 'full',
  lineMeasure: 'full',
  paragraphSpacing: 'compact',
  alignment: 'justify',
  layoutPreference: 'auto',
  scrollDirection: 'horizontal',
  orientationLock: 'auto',
  brightness: 100,
  warmth: 0,
  einkRefreshFlash: true,
  comicDoubleSpread: true,
  comicShowCaptions: true,
  dictionaryLang: 'auto',
  quickLookup: false,
  focusMode: false,
  hapticsEnabled: true,
  uiLanguage: detectInitialLanguage(),
  uiLanguageExplicit: false,
  speechRate: 1,
};

const DEFAULT_PROGRESS: Record<string, ReadingProgress> = {
  'manual-tipografia-papel': {
    bookId: 'manual-tipografia-papel',
    pageIndex: 0,
    totalPages: 1,
    percentage: 100,
    lastReadAt: Date.now() - 86_400_000,
    completed: true,
    completedAt: Date.now() - 86_400_000,
  },
  'faros-del-sur': {
    bookId: 'faros-del-sur',
    pageIndex: 2,
    totalPages: 10,
    percentage: 30,
    lastReadAt: Date.now() - 3_600_000,
    completed: false,
  },
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) return fallback;
    return { ...fallback, ...parsed };
  } catch {
    return fallback;
  }
}

function loadArrayFromStorage<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}


function readOnboardingDone(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_ONBOARDING_KEY);
    if (!raw) return false;
    const parsed: unknown = JSON.parse(raw);
    return isPlainObject(parsed) && parsed.done === true;
  } catch {
    return false;
  }
}

function readActiveBookId(): string | null {
  try {
    const raw = localStorage.getItem(STORAGE_ACTIVE_BOOK_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed) || typeof parsed.id !== 'string') return null;
    return parsed.id;
  } catch {
    return null;
  }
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
]);

export default function App() {
  const [books, setBooks] = useState<BookItem[]>(INITIAL_LIBRARY);
  const [libraryHydrated, setLibraryHydrated] = useState(false);

  // Contenido del libro abierto. `content: null` es «no tiene contenido
  // guardado»; `null` sin más es «todavía no llegó».
  const [openedContent, setOpenedContent] = useState<{
    bookId: string;
    content: BookContent | null;
  } | null>(null);
  const [activeBookId, setActiveBookId] = useState<string | null>(readActiveBookId);
  const [activeSection, setActiveSection] = useState<LibrarySection>('home');
  // La política de privacidad es una página real de la app (/privacidad).
  const [privacyOpen, setPrivacyOpen] = useState(() => isPrivacyRoute());

  useEffect(
    () => onPrivacyRouteChange(() => setPrivacyOpen(isPrivacyRoute())),
    []
  );

  const activeBookMetadata = books.find((b) => b.id === activeBookId) ?? null;
  const activeBook = useMemo(() => {
    if (!activeBookMetadata) return null;
    // Los libros de ejemplo y los recién importados traen el contenido puesto.
    if (activeBookMetadata.chapters || activeBookMetadata.comicPages) {
      return activeBookMetadata;
    }
    // El catálogo no lo tiene: hasta que llega de IndexedDB no hay libro abierto.
    if (!openedContent || openedContent.bookId !== activeBookMetadata.id) return null;
    return {
      ...activeBookMetadata,
      chapters: openedContent.content?.chapters,
      comicPages: openedContent.content?.comicPages,
    };
  }, [activeBookMetadata, openedContent]);

  // Gesto de volver del teléfono: cierra lo que está encima en vez de cerrar la
  // app. La política vuelve a la app y el lector se atiende en `ReaderView`,
  // que es quien sabe qué hojas tiene abiertas.
  useAndroidBack();
  useBackHandler(() => {
    closePrivacyRoute();
    return true;
  }, privacyOpen);
  // Mientras el libro se abre (catálogo e IndexedDB) todavía no hay `ReaderView`
  // que atienda el gesto, pero el libro ya está abierto: se vuelve desde acá.
  useBackHandler(() => {
    setActiveBookId(null);
    return true;
  }, activeBookId !== null && !activeBook);

  // Estantería del catálogo: lo que está en la carpeta sin importar. Las
  // portadas llegan sólo cuando la tarjeta se dibuja.
  const [catalogEntries, setCatalogEntries] = useState<CatalogEntry[]>([]);
  const [catalogCovers, setCatalogCovers] = useState<Record<string, string>>({});
  const [catalogOpeningId, setCatalogOpeningId] = useState<string | null>(null);
  const [catalogMessage, setCatalogMessage] = useState<string | null>(null);
  const catalogEntriesRef = useRef(catalogEntries);
  catalogEntriesRef.current = catalogEntries;
  const catalogCoverRequests = useRef(new Set<string>());

  const [settings, setSettings] = useState<ReaderSettings>(() => {
    const stored = loadFromStorage(STORAGE_SETTINGS_KEY, DEFAULT_SETTINGS);
    // Ajustes de versiones anteriores: 'en' era el valor por defecto, no una
    // elección. Si nadie eligió idioma, mandan las preferencias del sistema.
    if (stored.uiLanguageExplicit === true) return stored;
    return { ...stored, uiLanguage: detectInitialLanguage() };
  });

  // Idioma vigente para formatear fechas dentro de callbacks estables.
  const uiLanguageRef = useRef(settings.uiLanguage);
  uiLanguageRef.current = settings.uiLanguage;

  // Primera vez que se abre la app: elegir idioma y tutorial breve, ambos
  // omisibles. El flag queda guardado y no vuelve a aparecer.
  const [onboardingDone, setOnboardingDone] = useState(readOnboardingDone);
  const [tutorialReplay, setTutorialReplay] = useState(false);

  const [progressMap, setProgressMap] = useState<Record<string, ReadingProgress>>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PROGRESS_KEY);
      if (!raw) return DEFAULT_PROGRESS;
      const parsed: unknown = JSON.parse(raw);
      return isPlainObject(parsed) ? (parsed as Record<string, ReadingProgress>) : DEFAULT_PROGRESS;
    } catch {
      return DEFAULT_PROGRESS;
    }
  });

  const [bookmarks, setBookmarks] = useState<Bookmark[]>(() =>
    loadArrayFromStorage<Bookmark>(STORAGE_BOOKMARKS_KEY)
  );

  const [highlights, setHighlights] = useState<BookHighlight[]>(() =>
    loadArrayFromStorage<BookHighlight>(STORAGE_HIGHLIGHTS_KEY)
  );

  const [collectionsState, setCollectionsState] = useState<LibraryCollectionsState>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_COLLECTIONS_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isPlainObject(parsed)) {
          return {
            customNames: Array.isArray(parsed.customNames)
              ? parsed.customNames.filter((n): n is string => typeof n === 'string')
              : [],
            assignments: isPlainObject(parsed.assignments)
              ? (parsed.assignments as Record<string, string[]>)
              : {},
          };
        }
      }
    } catch {
      // Ignore storage errors
    }
    return { customNames: [], assignments: {} };
  });

  const [stats, setStats] = useState<ReadingStatsData>(() => {
    const defaults = buildDefaultStats();
    try {
      const raw = localStorage.getItem(STORAGE_STATS_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isPlainObject(parsed)) {
          return {
            dailyGoalMinutes:
              typeof parsed.dailyGoalMinutes === 'number' && parsed.dailyGoalMinutes > 0
                ? parsed.dailyGoalMinutes
                : defaults.dailyGoalMinutes,
            logs: isPlainObject(parsed.logs)
              ? (parsed.logs as ReadingStatsData['logs'])
              : defaults.logs,
            monthlyHistory: Array.isArray(parsed.monthlyHistory)
              ? (parsed.monthlyHistory as ReadingStatsData['monthlyHistory'])
              : defaults.monthlyHistory,
          };
        }
      }
    } catch {
      // Fallback to default stats
    }
    return defaults;
  });

  // Los diccionarios incluidos viajan en el bundle; localStorage sólo guarda
  // los que el usuario agrega por su cuenta.
  const [installedPacks, setInstalledPacks] = useState<Record<string, DownloadedPackRecord>>(() => ({
    ...BUILTIN_DICTIONARY_PACKS,
    ...loadInstalledDictionaryPacks(),
  }));

  // Con un error de lectura no se sabe qué libros hay: el barrido de directorios
  // de páginas no corre en ese caso, para no borrar lo que sí se usa.
  const libraryLoadOkRef = useRef(false);

  // Hydrate persisted user-imported EPUB/CBZ/FB2/PDF books from IndexedDB
  useEffect(() => {
    let active = true;
    void loadBooksFromIndexedDB()
      .then((savedBooks) => {
        if (!active) return;
        libraryLoadOkRef.current = true;
        if (savedBooks.length === 0) return;
        const initialIds = new Set(INITIAL_LIBRARY.map((b) => b.id));
        const uniqueUserBooks = savedBooks.filter((b) => !initialIds.has(b.id));
        setBooks((prev) => {
          const prevIds = new Set(prev.map((b) => b.id));
          const merged = [...uniqueUserBooks.filter((b) => !prevIds.has(b.id)), ...prev];
          return merged;
        });
      })
      .finally(() => {
        if (active) setLibraryHydrated(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Sync Tailwind dark class, document lang, and browser theme-color meta tag with active theme
  useEffect(() => {
    const token = THEME_TOKENS[settings.theme];
    const root = document.documentElement;
    // La política de privacidad fija su propio idioma según `?lang=`; al
    // salir, este efecto vuelve a aplicar el idioma de la app.
    if (!privacyOpen) {
      root.lang = settings.uiLanguage ?? 'en';
    }
    if (token.isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', token.swatchBg);
    }
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota issues
    }
  }, [settings, privacyOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PROGRESS_KEY, JSON.stringify(progressMap));
    } catch {
      // Ignore storage quota issues
    }
  }, [progressMap]);

  // La sesión de lectura sobrevive a recargas y cierres: al reabrir la app se
  // vuelve al libro y a la página guardados, como un libro abierto en Kindle.
  useEffect(() => {
    try {
      if (activeBookId) {
        localStorage.setItem(STORAGE_ACTIVE_BOOK_KEY, JSON.stringify({ id: activeBookId }));
      } else {
        localStorage.removeItem(STORAGE_ACTIVE_BOOK_KEY);
      }
    } catch {
      // Ignore storage quota issues
    }
  }, [activeBookId]);

  const progressMapRef = useRef(progressMap);
  useEffect(() => {
    progressMapRef.current = progressMap;
  }, [progressMap]);

  const booksRef = useRef(books);
  useEffect(() => {
    booksRef.current = books;
  }, [books]);

  // El contenido (capítulos y páginas) ya no viaja con el catálogo: se lee
  // recién al abrir el libro, y al cerrarlo se sueltan sus blobs.
  useEffect(() => {
    if (!activeBookId) {
      setOpenedContent(null);
      return;
    }
    const known = booksRef.current.find((book) => book.id === activeBookId);
    // Los libros de ejemplo y los recién importados ya lo traen en memoria.
    if (known?.chapters || known?.comicPages) return;
    let active = true;
    void loadBookContent(activeBookId).then((content) => {
      if (active) setOpenedContent({ bookId: activeBookId, content });
    });
    return () => {
      active = false;
    };
  }, [activeBookId]);

  useEffect(() => () => releaseBookContent(openedContent?.content ?? null), [openedContent]);

  // Un borrado interrumpido o un respaldo restaurado dejan directorios de CBZ
  // sin dueño. Recién con la biblioteca hidratada se sabe cuáles sobran.
  useEffect(() => {
    if (!libraryHydrated || !libraryLoadOkRef.current) return;
    if (!supportsNativeLibraryFolder()) return;
    void sweepOrphanNativePageDirs(booksRef.current);
  }, [libraryHydrated]);

  // Sin persistencia el sistema puede vaciar la biblioteca cuando necesita
  // espacio; se pide al arrancar, sin bloquear ni pedir nada al usuario.
  useEffect(() => {
    void requestPersistentStorage();
  }, []);

  // El respaldo se arma con el estado de la app y no releyendo localStorage:
  // así no se cuela una escritura a medias ni queda fuera lo recién importado.
  // Sin `includeBooks` el respaldo son sólo datos; con él viajan los libros
  // importados y sus imágenes como binarios dentro del contenedor.
  const handleExportBackup = useCallback(
    async (includeBooks: boolean, onProgress?: (percent: number) => void) => {
      const { fileName, blob, bytes } = await exportBackup(
        {
          progress: progressMap,
          bookmarks,
          highlights,
          collections: collectionsState,
          stats,
          settings,
          appVersion: APP_INFO.version,
        },
        {
          includeBooks,
          onProgress: onProgress
            ? (progress) =>
                onProgress(
                  progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0
                )
            : undefined,
        }
      );
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return { fileName, bytes };
    },
    [progressMap, bookmarks, highlights, collectionsState, stats, settings]
  );

  // Peso estimado del respaldo de datos, para mostrarlo antes de exportar.
  // Mide el manifiesto real; las imágenes no entran acá porque no hay forma de
  // pesarlas sin leerlas, y la vista suma el espacio que informa el navegador.
  const handleEstimateBackup = useCallback(
    () =>
      estimateBackupBytes({
        progress: progressMap,
        bookmarks,
        highlights,
        collections: collectionsState,
        stats,
        settings,
        appVersion: APP_INFO.version,
      }),
    [progressMap, bookmarks, highlights, collectionsState, stats, settings]
  );

  // Lo elegido se parsea y se cuenta, pero no se escribe: primero se muestra qué
  // va a cambiar y se pide confirmación. El archivo queda en memoria hasta esa
  // confirmación, así que no se vuelve a leer ni se parsea dos veces.
  const pendingBackupRef = useRef<{
    archive: BackupArchive;
    options: { applySettings: boolean; applyCollections: boolean };
  } | null>(null);

  const handleInspectBackup = useCallback(
    async (
      file: File,
      applySettings: boolean,
      applyCollections: boolean,
      onProgress?: (percent: number) => void
    ): Promise<ImportPreview> => {
      if (file.size > MAX_BACKUP_BYTES) {
        throw new Error(
          `el archivo pasa de ${Math.round(MAX_BACKUP_BYTES / 1024 / 1024)} MiB`
        );
      }
      // El ZIP se lee en el worker: el archivo le va tal cual y el hilo
      // principal no materializa sus megabytes.
      const validation = await parseBackupFile(
        file,
        onProgress
          ? (progress) =>
              onProgress(
                progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0
              )
          : undefined
      );
      if (!validation.ok) throw new Error(validation.errors.join('; '));
      pendingBackupRef.current = {
        archive: validation.archive,
        options: { applySettings, applyCollections },
      };
      return previewBackup(validation.archive, {
        progress: progressMap,
        bookmarks,
        highlights,
        collections: collectionsState,
        stats,
        settings,
      });
    },
    [progressMap, bookmarks, highlights, collectionsState, stats, settings]
  );

  // Aplicar sí escribe: no borra nada y lo importado gana cuando comparte id con
  // lo que ya estaba.
  const handleApplyBackup = useCallback(async () => {
    const pending = pendingBackupRef.current;
    if (!pending) throw new Error('no hay un respaldo esperando confirmación');
    const applied = await applyBackup(
      pending.archive,
      {
        progress: progressMap,
        bookmarks,
        highlights,
        collections: collectionsState,
        stats,
        settings,
      },
      pending.options
    );
    pendingBackupRef.current = null;
    setProgressMap(applied.progress);
      setBookmarks(applied.bookmarks);
      setHighlights(applied.highlights);
      setCollectionsState(applied.collections);
      setStats(applied.stats);
      setSettings(applied.settings);
      if (applied.books.length > 0) {
        setBooks((prev) => {
          const byId = new Map(prev.map((book) => [book.id, book] as const));
          for (const book of applied.books) byId.set(book.id, book);
          return [...byId.values()];
        });
      }
      return applied.summary;
    },
    [progressMap, bookmarks, highlights, collectionsState, stats, settings]
  );

  // El respaldo parseado puede pesar hasta el tope del archivo: si se cancela
  // o se sale del bloque, no hay razón para seguir reteniéndolo.
  const handleDiscardBackup = useCallback(() => {
    pendingBackupRef.current = null;
  }, []);

  // Estado de la app tal como lo ve el respaldo: una sola forma de armarlo.
  const backupState = useMemo<BackupState>(
    () => ({
      progress: progressMap,
      bookmarks,
      highlights,
      collections: collectionsState,
      stats,
      settings,
      appVersion: APP_INFO.version,
    }),
    [progressMap, bookmarks, highlights, collectionsState, stats, settings]
  );
  const backupStateRef = useRef(backupState);
  backupStateRef.current = backupState;

  const autoBackupNotify = useCallback(() => {
    const strings = getUIStrings(uiLanguageRef.current);
    return {
      title: strings.autoBackupTitle,
      body: (reason: string) => fill(strings.autoBackupFailed, { reason }),
    };
  }, []);

  // Una vez por apertura y sólo si toca por horario: el respaldo automático no
  // puede demorar el arranque de la biblioteca.
  useEffect(() => {
    if (!libraryHydrated) return;
    void runAutoBackup(backupStateRef.current, { notify: autoBackupNotify() });
  }, [libraryHydrated, autoBackupNotify]);

  const handleRunAutoBackup = useCallback(
    () => runAutoBackup(backupState, { force: true, notify: autoBackupNotify() }),
    [backupState, autoBackupNotify]
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_BOOKMARKS_KEY, JSON.stringify(bookmarks));
    } catch {
      // Ignore storage quota issues
    }
  }, [bookmarks]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_HIGHLIGHTS_KEY, JSON.stringify(highlights));
    } catch {
      // Ignore storage quota issues
    }
  }, [highlights]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_COLLECTIONS_KEY, JSON.stringify(collectionsState));
    } catch {
      // Ignore storage quota issues
    }
  }, [collectionsState]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_STATS_KEY, JSON.stringify(stats));
    } catch {
      // Ignore storage quota issues
    }
  }, [stats]);

  // Real-time active reading session timer while a book is open
  useEffect(() => {
    if (!activeBookId) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const todayKey = toLocalDateKey();
      setStats((prev) => {
        const current = prev.logs[todayKey] ?? {
          date: todayKey,
          minutes: 0,
          pagesRead: 0,
        };
        return {
          ...prev,
          logs: {
            ...prev.logs,
            [todayKey]: {
              ...current,
              minutes: Number((current.minutes + 0.25).toFixed(2)),
            },
          },
        };
      });
    }, 15_000);

    return () => window.clearInterval(interval);
  }, [activeBookId]);

  const updateSettings = useCallback((patch: Partial<ReaderSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  // El idioma se guarda al tocarlo, no al terminar: si se cierra la app en el
  // paso 2, al volver arranca en el que eligió y no en el del sistema.
  const handleWelcomeLanguage = useCallback(
    (language: AppLanguage) =>
      updateSettings({ uiLanguage: language, uiLanguageExplicit: true }),
    [updateSettings]
  );

  const handleFinishOnboarding = useCallback(
    (language: AppLanguage) => {
      updateSettings({ uiLanguage: language, uiLanguageExplicit: true });
      try {
        localStorage.setItem(
          STORAGE_ONBOARDING_KEY,
          JSON.stringify({ done: true, version: 1, language })
        );
      } catch {
        // Ignore storage quota issues
      }
      setOnboardingDone(true);
    },
    [updateSettings]
  );

  const handleInstallPack = useCallback((pack: DownloadedPackRecord) => {
    setInstalledPacks((prev) => {
      const next = { ...prev, [pack.id]: pack };
      saveInstalledDictionaryPacks(next);
      return next;
    });
  }, []);

  const handleUninstallPack = useCallback((packId: string) => {
    if (BUILTIN_DICTIONARY_PACKS[packId]) return;
    setInstalledPacks((prev) => {
      const next = { ...prev };
      delete next[packId];
      saveInstalledDictionaryPacks(next);
      return next;
    });
  }, []);

  // El catálogo se relee cuando cambia la biblioteca: al importar, la tarjeta
  // de la carpeta deja de ofrecerse porque el libro ya está adentro.
  useEffect(() => {
    if (!libraryHydrated) return;
    void loadCatalogEntries()
      .then(setCatalogEntries)
      .catch(() => undefined);
  }, [libraryHydrated, books]);

  const handleCatalogChanged = useCallback(() => {
    void loadCatalogEntries()
      .then(setCatalogEntries)
      .catch(() => undefined);
  }, []);

  // Portada de una tarjeta del catálogo: se pide una vez por sesión y sólo
  // cuando la grilla la dibuja.
  const handleCatalogCoverNeeded = useCallback((bookId: string) => {
    if (catalogCoverRequests.current.has(bookId)) return;
    const entry = catalogEntriesRef.current.find((item) => item.id === bookId);
    if (!entry) return;
    catalogCoverRequests.current.add(bookId);
    void loadCatalogCover(entry)
      .then((url) => {
        if (url) setCatalogCovers((prev) => ({ ...prev, [bookId]: url }));
      })
      .catch(() => undefined);
  }, []);

  const handleOpenCatalogBook = useCallback(async (book: BookItem) => {
    const entry = catalogEntriesRef.current.find((item) => item.id === book.id);
    if (!entry) return;
    const strings = getUIStrings(uiLanguageRef.current);
    if (!entry.uri) {
      setCatalogMessage(fill(strings.catalogOpenFailed, { reason: entry.path }));
      return;
    }
    setCatalogOpeningId(entry.id);
    setCatalogMessage(null);
    try {
      const imported = await importOpenedBook(
        {
          name: entry.name,
          path: entry.path,
          size: entry.size,
          modified: entry.modified,
          uri: entry.uri,
        },
        uiLanguageRef.current,
        { contentId: entry.contentId ?? undefined }
      );
      if (!imported) throw new Error('sin archivo');
      setBooks((prev) => [imported, ...prev.filter((item) => item.id !== imported.id)]);
      void saveBookToIndexedDB(imported);
      await markCatalogEntryImported(entry.id, imported);
      setCatalogEntries(await loadCatalogEntries());
      if (imported.category === 'comic') {
        setSettings((prev) =>
          prev.theme === 'eink' || prev.theme === 'sepia' ? { ...prev, theme: 'color' } : prev
        );
      }
      setActiveBookId(imported.id);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      setCatalogMessage(fill(strings.catalogOpenFailed, { reason }));
      saveImportReport({
        kind: 'folder',
        source: entry.name,
        imported: 0,
        unchanged: 0,
        failures: [{ name: entry.name, path: entry.path, reason: 'unknown' }],
      });
    } finally {
      setCatalogOpeningId(null);
    }
  }, []);

  const handleOpenBook = useCallback(
    (book: BookItem) => {
      // Tarjeta del catálogo: se importa ahora y se abre lo importado.
      if (book.catalogPath) {
        void handleOpenCatalogBook(book);
        return;
      }
      if (book.category === 'comic') {
        setSettings((prev) =>
          prev.theme === 'eink' || prev.theme === 'sepia'
            ? { ...prev, theme: 'color' }
            : prev
        );
      }
      setActiveBookId(book.id);
    },
    [handleOpenCatalogBook]
  );

  const shelfBooks = useMemo(
    () =>
      shelfBooksFromCatalog(catalogEntries, books).map((book) => ({
        ...book,
        coverUrl: catalogCovers[book.id] ?? '',
      })),
    [catalogEntries, books, catalogCovers]
  );

  const handleProgressChange = useCallback(
    (bookId: string, pageIndex: number, totalPages: number) => {
      const percentage = Math.min(
        100,
        Math.max(1, Math.round(((pageIndex + 1) / Math.max(1, totalPages)) * 100))
      );
      const currentExisting = progressMapRef.current[bookId];
      if (
        currentExisting &&
        currentExisting.pageIndex === pageIndex &&
        currentExisting.totalPages === totalPages
      ) {
        return;
      }

      // Count page turn toward today's pagesRead outside the setProgressMap updater
      if (currentExisting && pageIndex > currentExisting.pageIndex) {
        const pageDelta = pageIndex - currentExisting.pageIndex;
        const todayKey = toLocalDateKey();
        setStats((prevStats) => {
          const today = prevStats.logs[todayKey] ?? {
            date: todayKey,
            minutes: 0,
            pagesRead: 0,
          };
          return {
            ...prevStats,
            logs: {
              ...prevStats.logs,
              [todayKey]: {
                ...today,
                pagesRead: today.pagesRead + pageDelta,
              },
            },
          };
        });
      }

      setProgressMap((prev) => {
        const existing = prev[bookId];
        if (
          existing &&
          existing.pageIndex === pageIndex &&
          existing.totalPages === totalPages
        ) {
          return prev;
        }
        const reachedEnd = totalPages > 1 && pageIndex + 1 >= totalPages;
        const completed = Boolean(existing?.completed || reachedEnd);

        return {
          ...prev,
          [bookId]: {
            bookId,
            pageIndex,
            totalPages,
            percentage: completed ? 100 : percentage,
            lastReadAt: Date.now(),
            completed,
            completedAt: completed ? existing?.completedAt ?? Date.now() : undefined,
          },
        };
      });
    },
    []
  );

  const handleToggleBookmark = useCallback(
    (bookId: string, pageIndex: number, label: string) => {
      setBookmarks((prev) => {
        const exists = prev.find(
          (b) => b.bookId === bookId && b.pageIndex === pageIndex
        );
        if (exists) {
          return prev.filter((b) => b.id !== exists.id);
        }
        const now = new Date().toLocaleDateString(localeForLanguage(uiLanguageRef.current), {
          day: 'numeric',
          month: 'short',
        });
        return [
          {
            id: `bm-${Date.now()}`,
            bookId,
            pageIndex,
            label,
            createdAt: now,
          },
          ...prev,
        ];
      });
    },
    []
  );

  const handleRemoveBookmark = useCallback((bookmarkId: string) => {
    setBookmarks((prev) => prev.filter((b) => b.id !== bookmarkId));
  }, []);

  const handleAddHighlight = useCallback(
    (
      bookId: string,
      input: {
        chapterTitle: string;
        pageIndex: number;
        selectedText: string;
        note?: string;
        color: HighlightColor;
      }
    ) => {
      const cleanText = input.selectedText.trim();
      if (!cleanText) return;
      const now = new Date().toLocaleDateString(localeForLanguage(uiLanguageRef.current), {
        day: 'numeric',
        month: 'short',
      });
      setHighlights((prev) => [
        {
          id: `hl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          bookId,
          chapterTitle: input.chapterTitle,
          pageIndex: input.pageIndex,
          selectedText: cleanText,
          note: input.note?.trim() || undefined,
          color: input.color,
          createdAt: now,
        },
        ...prev,
      ]);
    },
    []
  );

  const handleUpdateHighlight = useCallback(
    (highlightId: string, patch: { note?: string; color?: HighlightColor }) => {
      setHighlights((prev) =>
        prev.map((hl) =>
          hl.id === highlightId
            ? {
                ...hl,
                note: patch.note !== undefined ? patch.note.trim() || undefined : hl.note,
                color: patch.color ?? hl.color,
              }
            : hl
        )
      );
    },
    []
  );

  const handleRemoveHighlight = useCallback((highlightId: string) => {
    setHighlights((prev) => prev.filter((hl) => hl.id !== highlightId));
  }, []);

  const handleCreateCollection = useCallback((name: string) => {
    const clean = name.trim();
    if (!clean) return;
    if (RESERVED_COLLECTION_NAMES.has(clean.toLowerCase())) return;
    setCollectionsState((prev) => {
      if (prev.customNames.some((n) => n.toLowerCase() === clean.toLowerCase())) {
        return prev;
      }
      return { ...prev, customNames: [...prev.customNames, clean] };
    });
  }, []);

  const handleDeleteCollection = useCallback((name: string) => {
    setCollectionsState((prev) => {
      const nextAssignments: Record<string, string[]> = {};
      for (const [bId, list] of Object.entries(prev.assignments)) {
        const filtered = list.filter((c) => c !== name);
        if (filtered.length > 0) nextAssignments[bId] = filtered;
      }
      return {
        customNames: prev.customNames.filter((n) => n !== name),
        assignments: nextAssignments,
      };
    });
  }, []);

  const handleToggleBookCollection = useCallback((bookId: string, collectionName: string) => {
    setCollectionsState((prev) => {
      const current = prev.assignments[bookId] ?? [];
      const exists = current.includes(collectionName);
      const nextForBook = exists
        ? current.filter((c) => c !== collectionName)
        : [...current, collectionName];
      const nextAssignments = { ...prev.assignments };
      if (nextForBook.length > 0) {
        nextAssignments[bookId] = nextForBook;
      } else {
        delete nextAssignments[bookId];
      }
      return {
        ...prev,
        assignments: nextAssignments,
      };
    });
  }, []);

  const handleImportBook = useCallback((book: BookItem) => {
    setBooks((prev) => [book, ...prev.filter((b) => b.id !== book.id)]);
    void saveBookToIndexedDB(book);
  }, []);

  // Abrir con PapelVivo: el libro que llega del gestor de archivos o de otra app
  // se importa y se abre. Si ya estaba en la biblioteca se abre tal cual, sin
  // volver a copiarlo: el id por contenido lo delata sin leer el archivo entero.
  useEffect(() => {
    if (!libraryHydrated || !supportsNativeLibraryFolder()) return;
    let disposed = false;
    let stopListening: (() => void) | null = null;
    // El aviso y la consulta del pendiente pueden traer el mismo libro.
    const seen = new Set<string>();
    const open = async (opened: NativeBookRef | null) => {
      if (!opened || disposed || seen.has(opened.uri)) return;
      seen.add(opened.uri);
      const knownId = await nativeContentBookId(opened.uri).catch(() => null);
      const known = knownId
        ? booksRef.current.find((book) => book.id === knownId)
        : undefined;
      if (known) {
        setActiveBookId(known.id);
        return;
      }
      const book = await importOpenedBook(opened, uiLanguageRef.current, {
        contentId: knownId,
      }).catch(() => null);
      // La pantalla de diagnóstico también muestra lo que llega de otra app.
      saveImportReport({
        kind: 'open-with',
        source: opened.name,
        imported: book ? 1 : 0,
        unchanged: 0,
        failures: book
          ? []
          : [{name: opened.name, path: opened.path, reason: 'unknown'}],
      });
      if (!book || disposed) return;
      handleImportBook(book);
      setActiveBookId(book.id);
    };
    // Primero se escucha y después se pregunta: así no se pierde un libro que
    // llegue justo mientras la app termina de arrancar.
    void (async () => {
      stopListening = await onOpenedBook((opened) => void open(opened));
      if (disposed) {
        stopListening();
        return;
      }
      void takeOpenedBook().then(open);
    })();
    return () => {
      disposed = true;
      stopListening?.();
    };
  }, [libraryHydrated, handleImportBook]);

  /**
   * Un libro de la carpeta pasa del id por ruta al id por contenido: todo lo que
   * cuelga de él —progreso, notas, subrayados, colecciones, libro abierto, las
   * páginas que tenga en disco y el registro de IndexedDB— se muda con él. Si el
   * id nuevo ya existía (mismo archivo en otra carpeta) se fusiona y gana el
   * progreso más avanzado.
   */
  const handleAdoptBookIds = useCallback(async (renames: BookIdRename[]) => {
    const changes = normalizeRenames(renames);
    if (changes.length === 0) return;
    setProgressMap((prev) => renameKeyedMap(prev, changes, mergeProgress));
    setBookmarks((prev) => renameBookIdField(prev, changes));
    setHighlights((prev) => renameBookIdField(prev, changes));
    setCollectionsState((prev) => ({
      ...prev,
      assignments: renameCollections(prev.assignments, changes),
    }));
    setActiveBookId((prev) => renameActiveBookId(prev, changes));

    // Los cómics tienen el CBZ descomprimido en `library-books/<id>`: el
    // directorio se muda antes de escribir el registro nuevo, para que las
    // rutas guardadas apunten a donde de verdad están las páginas.
    const byId = new Map(booksRef.current.map((book) => [book.id, book] as const));
    const adopted = new Map<string, BookItem>();
    for (const {from, to} of changes) {
      const source = byId.get(from);
      // Con el id nuevo ya presente ganó ese libro y sus páginas.
      if (!source || byId.has(to)) continue;
      // El catálogo sólo guarda el directorio de páginas; para reescribir sus
      // rutas hace falta leer el contenido del libro que se muda.
      const content = source.pagesDir ? await loadBookContent(from) : null;
      const moved = await adoptNativePagesDir(content ? { ...source, ...content } : source, to);
      if (content) releaseBookContent(content);
      if (moved) adopted.set(to, {...moved, id: to});
    }

    setBooks((prev) =>
      renameIdField(prev, changes).map((book) => adopted.get(book.id) ?? book)
    );
    await renameStoredBookIds(changes);
    for (const book of adopted.values()) void saveBookToIndexedDB(book);
  }, []);

  const handleDeleteImportedBook = useCallback((bookId: string) => {
    const target = booksRef.current.find((b) => b.id === bookId);
    const urlsToRevoke: string[] = [];
    if (target) {
      if (target.coverUrl?.startsWith('blob:')) {
        urlsToRevoke.push(target.coverUrl);
      }
      target.comicPages?.forEach((p) => {
        if (p.imageUrl?.startsWith('blob:') && !urlsToRevoke.includes(p.imageUrl)) {
          urlsToRevoke.push(p.imageUrl);
        }
      });
    }
    setActiveBookId((curr) => (curr === bookId ? null : curr));
    setBooks((prev) => prev.filter((b) => b.id !== bookId));
    setProgressMap((prev) => {
      if (!(bookId in prev)) return prev;
      const next = { ...prev };
      delete next[bookId];
      return next;
    });
    setBookmarks((prev) => prev.filter((bm) => bm.bookId !== bookId));
    setHighlights((prev) => prev.filter((hl) => hl.bookId !== bookId));
    setCollectionsState((prev) => {
      if (!(bookId in prev.assignments)) return prev;
      const nextAssignments = { ...prev.assignments };
      delete nextAssignments[bookId];
      return { ...prev, assignments: nextAssignments };
    });
    // Primero el registro y después las páginas, sin esperar a que el lector se
    // cierre: al revés, un guardado tardío dejaría el libro apuntando a un
    // directorio que ya no existe. Los cómics importados en Android tienen sus
    // páginas en disco y sin esto quedarían cientos de MB huérfanos.
    void (async () => {
      await deleteBookFromIndexedDB(bookId);
      if (target) await deleteNativeBookPages(target);
    })();
    if (urlsToRevoke.length > 0) {
      window.setTimeout(() => {
        urlsToRevoke.forEach((url) => URL.revokeObjectURL(url));
      }, 150);
    }
  }, []);

  const handleUpdateGoal = useCallback((minutes: number) => {
    setStats((prev) => ({ ...prev, dailyGoalMinutes: minutes }));
  }, []);

  const handleLogSession = useCallback((minutes: number, pages: number = 0) => {
    const todayKey = toLocalDateKey();
    setStats((prev) => {
      const current = prev.logs[todayKey] ?? {
        date: todayKey,
        minutes: 0,
        pagesRead: 0,
      };
      return {
        ...prev,
        logs: {
          ...prev.logs,
          [todayKey]: {
            ...current,
            minutes: current.minutes + minutes,
            pagesRead: current.pagesRead + pages,
          },
        },
      };
    });
  }, []);

  const handleToggleBookCompleted = useCallback((bookId: string) => {
    setProgressMap((prev) => {
      const existing = prev[bookId];
      const wasCompleted = Boolean(
        existing?.completed || (existing?.percentage ?? 0) >= 100
      );

      if (!wasCompleted) {
        return {
          ...prev,
          [bookId]: {
            bookId,
            pageIndex: existing?.pageIndex ?? 0,
            totalPages: existing?.totalPages ?? 1,
            percentage: 100,
            lastReadAt: Date.now(),
            completed: true,
            completedAt: Date.now(),
          },
        };
      }

      // Reopening a finished title must not invent progress: derive it from the
      // real page position, capped at 95% so the book is no longer "finished".
      const totalPages = Math.max(1, existing?.totalPages ?? 1);
      const pageIndex = Math.min(Math.max(0, existing?.pageIndex ?? 0), totalPages - 1);
      const percentage = Math.min(
        95,
        Math.max(1, Math.round(((pageIndex + 1) / totalPages) * 100))
      );

      return {
        ...prev,
        [bookId]: {
          bookId,
          pageIndex,
          totalPages,
          percentage,
          lastReadAt: Date.now(),
          completed: false,
          completedAt: undefined,
        },
      };
    });
  }, []);

  const handleResetStats = useCallback(() => {
    const now = new Date();
    setStats((prev) => {
      const nextLogs = { ...prev.logs };
      for (let i = 0; i < 7; i++) {
        const d = new Date(now);
        d.setDate(now.getDate() - i);
        delete nextLogs[toLocalDateKey(d)];
      }
      return {
        ...prev,
        logs: nextLogs,
      };
    });
  }, []);

  if (privacyOpen) {
    return <PrivacyView onBack={closePrivacyRoute} language={settings.uiLanguage} />;
  }

  // Una sesión activa de un libro importado todavía no está en `books` hasta
  // que termina IndexedDB, y su contenido llega un instante después del
  // catálogo. Esperar evita mostrar la biblioteca durante un instante y volver
  // después al lector.
  if (
    activeBookId &&
    !activeBook &&
    (!libraryHydrated || openedContent?.bookId !== activeBookId)
  ) {
    const token = THEME_TOKENS[settings.theme];
    return (
      <div
        className={`min-h-[100dvh] w-full flex items-center justify-center ${token.bgClass}`}
        aria-busy="true"
        role="status"
      >
        <div
          className={`h-1 w-20 overflow-hidden rounded-full ${token.surfaceClass}`}
          aria-hidden="true"
        >
          <div className="h-full w-1/2 rounded-full bg-[#B45309] animate-pulse" />
        </div>
      </div>
    );
  }

  if (activeBook) {
    const initialPage = progressMap[activeBook.id]?.pageIndex ?? 0;
    const bookBookmarks = bookmarks.filter((b) => b.bookId === activeBook.id);
    const bookHighlights = highlights.filter((h) => h.bookId === activeBook.id);

    return (
      <ReaderView
        key={activeBook.id}
        book={activeBook}
        initialPageIndex={initialPage}
        settings={settings}
        bookmarks={bookBookmarks}
        highlights={bookHighlights}
        installedPacks={installedPacks}
        onInstallPack={handleInstallPack}
        onUninstallPack={handleUninstallPack}
        onUpdateSettings={updateSettings}
        onProgressChange={(pageIndex, totalPages) =>
          handleProgressChange(activeBook.id, pageIndex, totalPages)
        }
        onToggleBookmark={(pageIndex, label) =>
          handleToggleBookmark(activeBook.id, pageIndex, label)
        }
        onRemoveBookmark={handleRemoveBookmark}
        onAddHighlight={(input) => handleAddHighlight(activeBook.id, input)}
        onUpdateHighlight={handleUpdateHighlight}
        onRemoveHighlight={handleRemoveHighlight}
        onBackToLibrary={() => setActiveBookId(null)}
      />
    );
  }

  return (
    <>
      {/* Mientras el onboarding está abierto, el fondo queda inerte: ni teclado
          ni lector de pantalla pueden alcanzar la biblioteca de atrás. */}
      <div
        inert={!onboardingDone || tutorialReplay}
        aria-hidden={!onboardingDone || tutorialReplay ? true : undefined}
      >
        <LibraryView
        books={books}
        progressMap={progressMap}
        stats={stats}
        settings={settings}
        installedPacks={installedPacks}
        collectionsState={collectionsState}
        onCreateCollection={handleCreateCollection}
        onDeleteCollection={handleDeleteCollection}
        onToggleBookCollection={handleToggleBookCollection}
        onInstallPack={handleInstallPack}
        onUninstallPack={handleUninstallPack}
        onUpdateSettings={updateSettings}
        onOpenBook={handleOpenBook}
        onImportBook={handleImportBook}
        onAdoptBookIds={handleAdoptBookIds}
        onDeleteImportedBook={handleDeleteImportedBook}
        onUpdateGoal={handleUpdateGoal}
        onLogSession={handleLogSession}
        onToggleBookCompleted={handleToggleBookCompleted}
        onResetStats={handleResetStats}
        onOpenPrivacy={openPrivacyRoute}
        onReplayTutorial={() => setTutorialReplay(true)}
        onExportBackup={handleExportBackup}
        onInspectBackup={handleInspectBackup}
        onApplyBackup={handleApplyBackup}
        onEstimateBackup={handleEstimateBackup}
        onDiscardBackup={handleDiscardBackup}
        onRunAutoBackup={handleRunAutoBackup}
        shelfBooks={shelfBooks}
        shelfOpeningId={catalogOpeningId}
        shelfMessage={catalogMessage}
        onCatalogCoverNeeded={handleCatalogCoverNeeded}
        onCatalogChanged={handleCatalogChanged}
          activeSection={activeSection}
          onSelectSection={setActiveSection}
        />
      </div>
      {/* El idioma guardado manda: si se cerró a mitad del tutorial, al volver
          sigue en el que eligió y no en el del sistema. */}
      {!onboardingDone && (
        <WelcomeFlow
          initialLanguage={settings.uiLanguage}
          onFinish={handleFinishOnboarding}
          onLanguageChange={handleWelcomeLanguage}
        />
      )}
      {/* Repetir el tutorial desde Ajustes: mismo componente, idioma intacto. */}
      {onboardingDone && tutorialReplay && (
        <WelcomeFlow
          startAtTutorial
          initialLanguage={settings.uiLanguage}
          onFinish={() => setTutorialReplay(false)}
        />
      )}
    </>
  );
}
