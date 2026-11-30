import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bookmark as BookmarkIcon,
  BookOpenCheck,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Headphones,
  Highlighter,
  List,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  Minus,
  Moon,
  Languages,
  MoveHorizontal,
  MoveVertical,
  Palette,
  Pause,
  Play,
  Plus,
  Search,
  SkipBack,
  SkipForward,
  Square,
  Sun,
  SunMedium,
  Trash2,
  Type,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { DownloadedPackRecord } from '../data/dictionaryCatalog';
import type { DictionaryEntry } from '../data/offlineDictionaries';
import type {
  BookHighlight,
  BookItem,
  Bookmark,
  ContentBlock,
  HighlightColor,
  PaginatedPage,
  ReaderSettings,
} from '../types/reader';
import { useAdaptiveLayout } from '../hooks/useAdaptiveLayout';
import { useBackHandler } from '../hooks/useBackHandler';
import { readerBackAction } from '../utils/readerBack';
import {
  COMIC_MAX_ZOOM,
  FONT_MAX_SIZE,
  FONT_MIN_SIZE,
  pinchFontSize,
  pinchZoom,
} from '../utils/readerZoom';
import {
  openWebTranslatedText,
  processTextWithSystem,
  supportsSystemProcessText,
} from '../utils/systemText';
import { triggerHaptic } from '../utils/haptics';
import { paginateChapters } from '../utils/pagination';
import { captureReadingAnchor, findPageByAnchor, type ReadingAnchor } from '../utils/readingAnchor';
import {
  buildSpeechSegments,
  inferBookSpeechLang,
} from '../utils/speechSegments';
import {
  NATIVE_TTS,
  nativeTtsSpeak,
  nativeTtsStop,
  nativeTtsVoices,
  voiceIndexFromKey,
  webSpeechAvailable,
} from '../utils/nativeTts';
import {
  addSpeechListener,
  appendSpeechSegments,
  nextSpeechSegment,
  pauseSpeechService,
  previousSpeechSegment,
  requestSpeechNotifications,
  resumeSpeechService,
  setSpeechServiceRate,
  speechServiceAvailable,
  startSpeechService,
  stopSpeechService,
  type SpeechServiceState,
} from '../utils/speechService';
import {
  FONT_FAMILY_META,
  LINE_HEIGHT_VALUES,
  LINE_MEASURE_MAX_PX,
  READING_IMAGE,
  MARGIN_CLASSES,
  PARAGRAPH_SPACING_CLASSES,
  READING_HEADING,
  THEME_TOKENS,
  VERTICAL_MARGIN_CLASSES,
} from '../utils/themeTokens';
import { fill, getUIStrings } from '../i18n/translations';
import { BookCoverImage } from './BookCoverImage';
import { DictionaryManagerModal } from './DictionaryManagerModal';
import { DictionaryPopup } from './DictionaryPopup';
import { TableOfContentsDrawer } from './TableOfContentsDrawer';
import { TypographySheet } from './TypographySheet';

interface ReaderViewProps {
  book: BookItem;
  initialPageIndex: number;
  settings: ReaderSettings;
  bookmarks: Bookmark[];
  highlights: BookHighlight[];
  installedPacks: Record<string, DownloadedPackRecord>;
  onInstallPack: (pack: DownloadedPackRecord) => void;
  onUninstallPack: (packId: string) => void;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  onProgressChange: (pageIndex: number, totalPages: number) => void;
  onToggleBookmark: (pageIndex: number, label: string) => void;
  onRemoveBookmark: (bookmarkId: string) => void;
  onAddHighlight: (input: {
    chapterTitle: string;
    pageIndex: number;
    selectedText: string;
    note?: string;
    color: HighlightColor;
  }) => void;
  onUpdateHighlight: (
    highlightId: string,
    patch: { note?: string; color?: HighlightColor }
  ) => void;
  onRemoveHighlight: (highlightId: string) => void;
  onBackToLibrary: () => void;
}

interface DictLookupState {
  word: string;
  uid: string;
  rect: { top: number; bottom: number; left: number; width: number };
}

interface SelectionMenuState {
  text: string;
  rect: { top: number; bottom: number; left: number };
  chapterTitle: string;
  pageIndex: number;
  noteMode: boolean;
  noteDraft: string;
  selectedColor: HighlightColor;
}

interface HighlightPopoverState {
  highlightId: string;
  rect: { top: number; bottom: number; left: number };
  noteDraft: string;
  clickedWord?: string;
  clickedWordRect?: { top: number; bottom: number; left: number; width: number };
}

const HIGHLIGHT_LABEL_KEYS = {
  amber: 'rdrColorAmber',
  sage: 'rdrColorSage',
  sky: 'rdrColorSky',
  rose: 'rdrColorRose',
} as const;

const HIGHLIGHT_COLOR_META: Array<{
  id: HighlightColor;
  swatchClass: string;
  bgClass: string;
  borderClass: string;
}> = [
  {
    id: 'amber',
    swatchClass: 'bg-amber-400',
    bgClass: 'bg-amber-400/35',
    borderClass: 'border-b-2 border-amber-500/80',
  },
  {
    id: 'sage',
    swatchClass: 'bg-emerald-400',
    bgClass: 'bg-emerald-400/30',
    borderClass: 'border-b-2 border-emerald-500/80',
  },
  {
    id: 'sky',
    swatchClass: 'bg-sky-400',
    bgClass: 'bg-sky-400/30',
    borderClass: 'border-b-2 border-sky-500/80',
  },
  {
    id: 'rose',
    swatchClass: 'bg-rose-400',
    bgClass: 'bg-rose-400/30',
    borderClass: 'border-b-2 border-rose-500/80',
  },
];

const HIGHLIGHT_COLOR_MAP = Object.fromEntries(
  HIGHLIGHT_COLOR_META.map((c) => [c.id, c])
) as Record<HighlightColor, (typeof HIGHLIGHT_COLOR_META)[number]>;

const CUSTOM_GLOSSARY_KEY = 'papelvivo_custom_glossary_v1';
/** Ventana del doble toque: dentro de ella el toque no pasa de página. */
const DOUBLE_TAP_WINDOW_MS = 320;

/** Distancia entre los dos dedos de un pellizco. */
function touchDistance(touches: React.TouchList): number {
  const [a, b] = [touches[0], touches[1]];
  if (!a || !b) return 0;
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

export const ReaderView: React.FC<ReaderViewProps> = ({
  book,
  initialPageIndex,
  settings,
  bookmarks,
  highlights,
  installedPacks,
  onInstallPack,
  onUninstallPack,
  onUpdateSettings,
  onProgressChange,
  onToggleBookmark,
  onRemoveBookmark,
  onAddHighlight,
  onUpdateHighlight,
  onRemoveHighlight,
  onBackToLibrary,
}) => {
  const adaptive = useAdaptiveLayout();
  const isComic = Boolean(book.comicPages && book.comicPages.length > 0);
  const isVertical = settings.scrollDirection === 'vertical';
  const focusMode = settings.focusMode ?? false;

  const [hudVisible, setHudVisible] = useState(() => !focusMode);
  const [quickLookupNotice, setQuickLookupNotice] = useState<string | null>(null);
  const [typographyOpen, setTypographyOpen] = useState(false);
  const [quickAaOpen, setQuickAaOpen] = useState(false);
  const [brightnessPopoverOpen, setBrightnessPopoverOpen] = useState(false);
  const [ttsBarOpen, setTtsBarOpen] = useState(false);
  const [searchBarOpen, setSearchBarOpen] = useState(false);
  const [bookSearchQuery, setBookSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [selectionMenu, setSelectionMenu] = useState<SelectionMenuState | null>(null);
  /**
   * Traducción delegada: `confirm` muestra el aviso de privacidad, `result` el
   * texto que devolvió la app (o el motivo por el que no hay nada).
   */
  const [translateDialog, setTranslateDialog] = useState<{
    text: string;
    phase: 'confirm' | 'result';
    translated?: string;
    error?: 'empty' | 'failed';
  } | null>(null);
  const [highlightPopover, setHighlightPopover] = useState<HighlightPopoverState | null>(null);
  const [tocOpen, setTocOpen] = useState(false);
  const [dictManagerOpen, setDictManagerOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [comicZoom, setComicZoom] = useState(1);
  /** Arranque del pellizco: distancia entre dedos, zoom y cuerpo de letra. */
  const pinchRef = useRef<{distance: number; zoom: number; fontSize: number} | null>(null);
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const selectionDebounceRef = useRef<number | null>(null);
  const [brightnessHud, setBrightnessHud] = useState<{
    value: number;
    side: 'left' | 'right';
  } | null>(null);
  const refreshTimerRef = useRef<number | null>(null);
  const mainCanvasRef = useRef<HTMLElement | null>(null);
  const canvasObserverRef = useRef<ResizeObserver | null>(null);
  const brightnessOverlayRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>(() => ({
    width: adaptive.width,
    height: Math.max(240, adaptive.height - 104),
  }));
  const [fontsReady, setFontsReady] = useState(0);

  // Lectura en voz alta: Web Speech API en la web, motor TTS del sistema en
  // las apps nativas (el WebView de Android no tiene speechSynthesis).
  const speechSupported = webSpeechAvailable() || NATIVE_TTS;
  /** Android: la reproducción vive en un servicio en primer plano. */
  const SPEECH_SERVICE = speechServiceAvailable();
  /** Índice global del primer fragmento que tiene el servicio. */
  const speechQueueBaseRef = useRef(0);
  /** Índice global donde termina lo que ya se le entregó al servicio. */
  const speechChunkEndRef = useRef(0);
  const [ttsStatus, setTtsStatus] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [ttsEngineSpeaking, setTtsEngineSpeaking] = useState(false);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const [ttsSegmentIndex, setTtsSegmentIndex] = useState<number>(0);
  const [ttsFinishedNotice, setTtsFinishedNotice] = useState(false);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState<string>('auto');
  const speechRate = settings.speechRate ?? 1;
  const hapticsEnabled = settings.hapticsEnabled ?? true;
  const ttsSessionRef = useRef(0);
  const ttsStatusRef = useRef<'idle' | 'playing' | 'paused'>('idle');
  const ttsSegmentIndexRef = useRef(0);
  const speechRateRef = useRef(speechRate);
  const selectedVoiceRef = useRef(selectedVoiceURI);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const ttsSpeakTimerRef = useRef<number | null>(null);
  const ttsWatchdogRef = useRef<number | null>(null);

  useEffect(() => {
    ttsStatusRef.current = ttsStatus;
  }, [ttsStatus]);

  useEffect(() => {
    ttsSegmentIndexRef.current = ttsSegmentIndex;
  }, [ttsSegmentIndex]);

  useEffect(() => {
    speechRateRef.current = speechRate;
  }, [speechRate]);

  useEffect(() => {
    selectedVoiceRef.current = selectedVoiceURI;
  }, [selectedVoiceURI]);

  const [dictLookup, setDictLookup] = useState<DictLookupState | null>(null);
  const [customGlossary, setCustomGlossary] = useState<Record<string, DictionaryEntry>>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_GLOSSARY_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const verticalScrollRef = useRef<HTMLDivElement | null>(null);
  const lastVerticalScrollTopRef = useRef<number>(0);
  const programmaticScrollUntilRef = useRef<number>(0);
  const focusAutoHideTimerRef = useRef<number | null>(null);
  const quickLookupNoticeTimerRef = useRef<number | null>(null);
  const prevFocusModeRef = useRef<boolean>(focusMode);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const touchStartTime = useRef<number>(0);
  const lastTouchEndTime = useRef<number>(0);
  const lastCenterTap = useRef<{ time: number; x: number; y: number } | null>(null);
  const pendingPageTurnRef = useRef<number | null>(null);

  // Margin vertical brightness swipe state (both left & right edges, touch + mouse)
  const brightnessDragRef = useRef<{
    side: 'left' | 'right';
    startX: number;
    startY: number;
    startTime: number;
    startBrightness: number;
    containerHeight: number;
    active: boolean;
    currentBrightness: number;
  } | null>(null);
  const mouseBrightnessCleanupRef = useRef<(() => void) | null>(null);
  const suppressNextClickRef = useRef<boolean>(false);
  const lastBrightnessTickRef = useRef<number>(settings.brightness);
  const brightnessHudHideTimerRef = useRef<number | null>(null);
  const brightnessRafRef = useRef<number | null>(null);
  const pendingBrightnessCommitRef = useRef<number | null>(null);

  // Long-press word dictionary state
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef<boolean>(false);
  const mouseDownPosRef = useRef<{ x: number; y: number } | null>(null);

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const clearTtsTimers = useCallback(() => {
    if (ttsSpeakTimerRef.current !== null) {
      window.clearTimeout(ttsSpeakTimerRef.current);
      ttsSpeakTimerRef.current = null;
    }
    if (ttsWatchdogRef.current !== null) {
      window.clearTimeout(ttsWatchdogRef.current);
      ttsWatchdogRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearLongPressTimer();
      clearTtsTimers();
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
      if (brightnessHudHideTimerRef.current !== null) {
        window.clearTimeout(brightnessHudHideTimerRef.current);
      }
      if (focusAutoHideTimerRef.current !== null) {
        window.clearTimeout(focusAutoHideTimerRef.current);
      }
      if (selectionDebounceRef.current !== null) {
        window.clearTimeout(selectionDebounceRef.current);
      }
      if (brightnessRafRef.current !== null) {
        window.cancelAnimationFrame(brightnessRafRef.current);
      }
      mouseBrightnessCleanupRef.current?.();
    };
  }, [clearLongPressTimer, clearTtsTimers]);

  /**
   * Ejecuta la traducción ya confirmada: en Android la hace la app elegida en
   * el menú del sistema; en web e iOS se abre un traductor con el texto.
   */
  const runTranslate = useCallback(async () => {
    const text = translateDialog?.text ?? '';
    if (!text) {
      setTranslateDialog(null);
      return;
    }
    if (supportsSystemProcessText()) {
      try {
        const result = await processTextWithSystem(text);
        if (result.status === 'canceled') {
          setTranslateDialog(null);
          return;
        }
        setTranslateDialog(
          result.status === 'ok'
            ? {text, phase: 'result', translated: result.text}
            : {text, phase: 'result', error: 'empty'}
        );
      } catch {
        setTranslateDialog({text, phase: 'result', error: 'failed'});
      }
      return;
    }
    const opened = openWebTranslatedText(text, settings.uiLanguage ?? 'en');
    setTranslateDialog(opened ? null : {text, phase: 'result', error: 'failed'});
  }, [translateDialog, settings.uiLanguage]);

  const anyReaderOverlayOpen =
    typographyOpen ||
    quickAaOpen ||
    tocOpen ||
    brightnessPopoverOpen ||
    ttsBarOpen ||
    searchBarOpen ||
    dictManagerOpen ||
    Boolean(dictLookup) ||
    Boolean(selectionMenu) ||
    Boolean(translateDialog) ||
    Boolean(highlightPopover);

  const hideHudForFocusMode = useCallback(() => {
    if (!focusMode || anyReaderOverlayOpen) return;
    if (focusAutoHideTimerRef.current !== null) {
      window.clearTimeout(focusAutoHideTimerRef.current);
      focusAutoHideTimerRef.current = null;
    }
    setHudVisible(false);
  }, [focusMode, anyReaderOverlayOpen]);

  useEffect(() => {
    if (focusAutoHideTimerRef.current !== null) {
      window.clearTimeout(focusAutoHideTimerRef.current);
      focusAutoHideTimerRef.current = null;
    }
    if (!focusMode) {
      if (prevFocusModeRef.current) {
        setHudVisible(true);
      }
      prevFocusModeRef.current = false;
      return;
    }
    const justEnabled = !prevFocusModeRef.current;
    prevFocusModeRef.current = true;
    if (justEnabled && !anyReaderOverlayOpen) {
      focusAutoHideTimerRef.current = window.setTimeout(() => {
        setHudVisible(false);
        focusAutoHideTimerRef.current = null;
      }, 650);
    }
  }, [focusMode, anyReaderOverlayOpen]);

  // Se mide al montar y en cada cambio de tamaño. Con un efecto de montaje el
  // primer measurement llegaba antes de que el header y el footer tuvieran su
  // alto final, y el paginador trabajaba con una altura de más: la última línea
  // se salía de la página.
  const measureCanvas = useCallback((el: HTMLElement) => {
    const styles = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const w = Math.round(
      rect.width - (parseFloat(styles.paddingLeft) || 0) - (parseFloat(styles.paddingRight) || 0)
    );
    const h = Math.round(
      rect.height - (parseFloat(styles.paddingTop) || 0) - (parseFloat(styles.paddingBottom) || 0)
    );
    if (w <= 0 || h <= 0) return;
    setCanvasSize((prev) =>
      Math.abs(prev.width - w) >= 2 || Math.abs(prev.height - h) >= 2
        ? { width: w, height: h }
        : prev
    );
  }, []);

  const attachCanvas = useCallback(
    (el: HTMLElement | null) => {
      canvasObserverRef.current?.disconnect();
      canvasObserverRef.current = null;
      mainCanvasRef.current = el;
      if (!el) return;
      measureCanvas(el);
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => measureCanvas(el));
      observer.observe(el);
      canvasObserverRef.current = observer;
    },
    [measureCanvas]
  );

  // El observador del canvas no siempre dispara cuando cambia la ventana (por
  // ejemplo al rotar o al cambiar el ancho de la app): se vuelve a medir aquí.
  useEffect(() => {
    const remeasure = () => {
      const el = mainCanvasRef.current;
      if (el) measureCanvas(el);
    };
    window.addEventListener('resize', remeasure);
    window.addEventListener('orientationchange', remeasure);
    return () => {
      window.removeEventListener('resize', remeasure);
      window.removeEventListener('orientationchange', remeasure);
    };
  }, [measureCanvas]);

  // El paginador mide con canvas: si las tipografías todavía no están cargadas
  // mide la de reserva y la página quedaría corta o recortada. Se repagina
  // cuando el navegador termina de cargarlas.
  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts) return;
    let alive = true;
    document.fonts.ready.then(() => {
      if (alive) setFontsReady((value) => value + 1);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const toggleImmersiveFullscreen = useCallback(async () => {
    triggerHaptic('toggle', hapticsEnabled);
    setBrightnessPopoverOpen(false);
    setTtsBarOpen(false);
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        setHudVisible(false);
        return;
      }
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
        setHudVisible(true);
        return;
      }
    } catch {
      // Fallback gracefully when Fullscreen API is blocked by host container
    }
    setHudVisible((v) => !v);
  }, [hapticsEnabled]);

  const applyOrientationLock = useCallback(async (lock: 'auto' | 'portrait' | 'landscape') => {
    const orientation = window.screen.orientation as ScreenOrientation & {
      lock?: (value: 'portrait' | 'landscape') => Promise<void>;
      unlock?: () => void;
    };
    if (!orientation) return;
    try {
      if (lock === 'auto') {
        orientation.unlock?.();
        return;
      }
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen?.();
      }
      await orientation.lock?.(lock);
    } catch {
      // iOS/Safari y algunos escritorios no permiten fijar la orientación.
    }
  }, []);

  useEffect(() => {
    return () => {
      try {
        window.screen.orientation?.unlock?.();
      } catch {
        // El navegador puede no exponer la API de orientación.
      }
    };
  }, []);

  const handleSettingsChange = useCallback(
    (patch: Partial<ReaderSettings>) => {
      onUpdateSettings(patch);
      if (patch.orientationLock) {
        void applyOrientationLock(patch.orientationLock);
      }
    },
    [onUpdateSettings, applyOrientationLock]
  );

  const effectiveColumns: 1 | 2 = useMemo(() => {
    if (isVertical) return 1;
    if (isComic) {
      return settings.comicDoubleSpread && canvasSize.width >= 900 ? 2 : 1;
    }
    if (settings.layoutPreference === 'single') return 1;
    if (settings.layoutPreference === 'spread') return canvasSize.width >= 720 ? 2 : 1;
    // Pliego desde 760 px de ancho en cualquier orientación: un Fold o una
    // tableta abiertos en vertical daban una columna de ~90 caracteres. Sale
    // sólo del canvas medido, no de la orientación de la ventana.
    return canvasSize.width >= 760 ? 2 : 1;
  }, [
    isVertical,
    isComic,
    settings.comicDoubleSpread,
    settings.layoutPreference,
    canvasSize.width,
  ]);

  // La medida de línea recorta el artículo y lo centra; no toca los márgenes,
  // que siguen siendo el relleno de la caja. En el pliego no se aplica.
  const lineMeasureStyle = useMemo(() => {
    const cap = LINE_MEASURE_MAX_PX[settings.lineMeasure ?? 'full'];
    if (cap === null || isComic || effectiveColumns !== 1) return undefined;
    return { maxWidth: `${cap}px`, marginLeft: 'auto', marginRight: 'auto' };
  }, [settings.lineMeasure, isComic, effectiveColumns]);

  const pages: PaginatedPage[] = useMemo(() => {
    if (isComic) return [];
    return paginateChapters({
      chapters: book.chapters ?? [],
      containerWidth: canvasSize.width,
      containerHeight: canvasSize.height,
      // La imagen se topa a 42vh de la ventana, así que el paginador necesita el
      // alto de la ventana y no el de la página para reservarle su alto.
      viewportHeight: adaptive.height,
      fontSize: settings.fontSize,
      lineHeight: settings.lineHeight,
      margins: settings.margins,
      verticalMargins: settings.verticalMargins ?? 'minimal',
      contentWidth: settings.contentWidth ?? 'full',
      lineMeasure: settings.lineMeasure ?? 'full',
      paragraphSpacing: settings.paragraphSpacing ?? 'compact',
      columns: effectiveColumns,
      uiLanguage: settings.uiLanguage ?? 'en',
      // El paginador mide el texto con esta familia: si no coincide con la que
      // pinta el lector, la última línea de la página se recorta.
      fontFamily: FONT_FAMILY_META[settings.fontFamily]?.cssFont,
    });
  }, [
    isComic,
    book.chapters,
    canvasSize.width,
    canvasSize.height,
    adaptive.height,
    fontsReady,
    settings.fontFamily,
    settings.fontSize,
    settings.lineHeight,
    settings.margins,
    settings.verticalMargins,
    settings.contentWidth,
    settings.lineMeasure,
    settings.paragraphSpacing,
    settings.uiLanguage,
    effectiveColumns,
  ]);

  const totalPages = isComic ? book.comicPages!.length : pages.length;

  const [pageIndex, setPageIndex] = useState(() =>
    Math.min(Math.max(0, initialPageIndex), Math.max(0, totalPages - 1))
  );
  const pageIndexRef = useRef(pageIndex);
  const prevTotalPagesRef = useRef(totalPages);
  const readingRatioRef = useRef(
    totalPages > 1 ? Math.min(1, Math.max(0, initialPageIndex / (totalPages - 1))) : 0
  );

  useEffect(() => {
    pageIndexRef.current = pageIndex;
    if (totalPages === prevTotalPagesRef.current && totalPages > 1) {
      readingRatioRef.current = pageIndex / (totalPages - 1);
    }
  }, [pageIndex, totalPages]);

  /**
   * Ancla de lectura: capitulo y primeros caracteres del primer bloque visible
   * (ver `utils/readingAnchor`). Al repaginar se busca ese texto en las paginas
   * nuevas y se cae en la que lo contiene, en vez de mapear por ratio, que
   * corria hasta una pagina al plegar o desplegar.
   */
  const anchorRef = useRef<ReadingAnchor | null>(null);
  const skipAnchorCaptureRef = useRef(false);

  // El ancla se refresca cuando el lector pasa pagina, no al repaginar: al
  // cambiar de geometria la pagina nueva puede empezar antes, y recapturar ahi
  // haria retroceder la posicion en cada plegado.
  useEffect(() => {
    if (totalPages !== prevTotalPagesRef.current) return;
    if (skipAnchorCaptureRef.current) {
      skipAnchorCaptureRef.current = false;
      return;
    }
    anchorRef.current = isComic ? null : captureReadingAnchor(pages, pageIndex);
  }, [isComic, pageIndex, pages, totalPages]);

  // Al repaginar, reubicar por ancla de texto; el ratio queda como respaldo para
  // el caso en que el texto no se encuentre (libro cambiado, pagina sin texto).
  useEffect(() => {
    if (totalPages === prevTotalPagesRef.current) return;
    const anchor = anchorRef.current;
    const byAnchor = !isComic && anchor ? findPageByAnchor(pages, anchor) : -1;
    const mapped =
      byAnchor >= 0
        ? byAnchor
        : Math.round(readingRatioRef.current * Math.max(0, totalPages - 1));
    const clamped = Math.min(Math.max(0, mapped), Math.max(0, totalPages - 1));
    prevTotalPagesRef.current = totalPages;
    if (clamped !== pageIndexRef.current) skipAnchorCaptureRef.current = true;
    setPageIndex(clamped);
  }, [isComic, pages, totalPages]);

  useEffect(() => {
    onProgressChange(pageIndex, totalPages);
  }, [pageIndex, totalPages, onProgressChange]);

  const triggerPageRefresh = useCallback(() => {
    if (settings.einkRefreshFlash && !isVertical) {
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
      setIsRefreshing(false);
      window.requestAnimationFrame(() => {
        setIsRefreshing(true);
        refreshTimerRef.current = window.setTimeout(() => {
          setIsRefreshing(false);
          refreshTimerRef.current = null;
        }, 160);
      });
    }
  }, [settings.einkRefreshFlash, isVertical]);

  const scrollToVerticalPage = useCallback(
    (targetIdx: number) => {
      const container = verticalScrollRef.current;
      if (!container) return;
      const ratio = totalPages > 1 ? targetIdx / (totalPages - 1) : 0;
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      programmaticScrollUntilRef.current = Date.now() + 500;
      container.scrollTo({ top: ratio * maxScroll, behavior: 'smooth' });
    },
    [totalPages]
  );

  const stepSize = effectiveColumns === 2 ? 2 : 1;

  const goNext = useCallback(() => {
    hideHudForFocusMode();
    if (isVertical) {
      const container = verticalScrollRef.current;
      if (container) {
        triggerHaptic('pageTurn', hapticsEnabled);
        programmaticScrollUntilRef.current = Date.now() + 500;
        container.scrollBy({ top: container.clientHeight * 0.85, behavior: 'smooth' });
      }
      return;
    }
    setPageIndex((prev) => {
      const next = Math.min(totalPages - 1, prev + stepSize);
      if (next !== prev) {
        triggerHaptic('pageTurn', hapticsEnabled);
        triggerPageRefresh();
      } else {
        triggerHaptic('boundary', hapticsEnabled);
      }
      return next;
    });
  }, [hideHudForFocusMode, isVertical, totalPages, stepSize, triggerPageRefresh, hapticsEnabled]);

  const goPrev = useCallback(() => {
    hideHudForFocusMode();
    if (isVertical) {
      const container = verticalScrollRef.current;
      if (container) {
        triggerHaptic('pageTurn', hapticsEnabled);
        programmaticScrollUntilRef.current = Date.now() + 500;
        container.scrollBy({ top: -container.clientHeight * 0.85, behavior: 'smooth' });
      }
      return;
    }
    setPageIndex((prev) => {
      const next = Math.max(0, prev - stepSize);
      if (next !== prev) {
        triggerHaptic('pageTurn', hapticsEnabled);
        triggerPageRefresh();
      } else {
        triggerHaptic('boundary', hapticsEnabled);
      }
      return next;
    });
  }, [hideHudForFocusMode, isVertical, stepSize, triggerPageRefresh, hapticsEnabled]);

  const cancelPendingPageTurn = useCallback(() => {
    if (pendingPageTurnRef.current !== null) {
      window.clearTimeout(pendingPageTurnRef.current);
      pendingPageTurnRef.current = null;
    }
  }, []);

  const toggleReadingControls = useCallback(() => {
    triggerHaptic('toggle', hapticsEnabled);
    setBrightnessPopoverOpen(false);
    setHudVisible((v) => !v);
  }, [hapticsEnabled]);

  // Un toque lateral cambia de página, pero espera la ventana del doble toque:
  // si llega el segundo, el gesto era mostrar u ocultar las barras y el cambio
  // no se hace. Antes, el primer toque del doble gesto ya pasaba de página.
  const schedulePageTurn = useCallback(
    (turn: () => void) => {
      cancelPendingPageTurn();
      pendingPageTurnRef.current = window.setTimeout(() => {
        pendingPageTurnRef.current = null;
        lastCenterTap.current = null;
        turn();
      }, DOUBLE_TAP_WINDOW_MS);
    },
    [cancelPendingPageTurn]
  );

  const matchesPreviousTap = useCallback((x: number, y: number) => {
    const prev = lastCenterTap.current;
    return (
      prev !== null &&
      Date.now() - prev.time <= DOUBLE_TAP_WINDOW_MS &&
      Math.hypot(x - prev.x, y - prev.y) <= 48
    );
  }, []);

  useEffect(() => cancelPendingPageTurn, [cancelPendingPageTurn]);

  const normalizedSearchQuery = bookSearchQuery.trim();

  const searchMatches = useMemo(() => {
    if (normalizedSearchQuery.length < 2) return [];
    const q = normalizedSearchQuery.toLowerCase();
    const results: Array<{
      pageIndex: number;
      chapterTitle: string;
    }> = [];

    if (isComic) {
      (book.comicPages ?? []).forEach((cp, idx) => {
        if (results.length >= 400) return;
        const hay = `${cp.title} ${cp.caption ?? ''}`.toLowerCase();
        if (hay.includes(q)) {
          results.push({ pageIndex: idx, chapterTitle: cp.title });
        }
      });
      return results;
    }

    for (let pIdx = 0; pIdx < pages.length; pIdx++) {
      if (results.length >= 400) break;
      const p = pages[pIdx];
      for (const b of p.blocks) {
        const text = b.text;
        if (!text) continue;
        const lower = text.toLowerCase();
        let pos = 0;
        while (results.length < 400) {
          const found = lower.indexOf(q, pos);
          if (found === -1) break;
          results.push({ pageIndex: pIdx, chapterTitle: p.chapterTitle });
          pos = found + q.length;
        }
      }
    }
    return results;
  }, [normalizedSearchQuery, isComic, book.comicPages, pages]);

  const jumpToPage = useCallback(
    (targetIdx: number, searchQ?: string) => {
      const clamped = Math.min(Math.max(0, targetIdx), Math.max(0, totalPages - 1));
      setPageIndex(clamped);
      if (searchQ && searchQ.trim()) {
        setBookSearchQuery(searchQ.trim());
        setSearchBarOpen(true);
        setHudVisible(true);
      }
      if (isVertical) {
        scrollToVerticalPage(clamped);
      }
    },
    [totalPages, isVertical, scrollToVerticalPage]
  );

  const jumpToSearchMatch = useCallback(
    (idx: number) => {
      if (searchMatches.length === 0) return;
      const wrapped = ((idx % searchMatches.length) + searchMatches.length) % searchMatches.length;
      setActiveMatchIdx(wrapped);
      const match = searchMatches[wrapped];
      const clampedPage = Math.min(Math.max(0, match.pageIndex), Math.max(0, totalPages - 1));
      if (!isVertical) {
        jumpToPage(clampedPage);
        return;
      }

      setPageIndex(clampedPage);
      programmaticScrollUntilRef.current = Date.now() + 800;
      window.requestAnimationFrame(() => {
        window.setTimeout(() => {
          const starts = mainCanvasRef.current?.querySelectorAll('[data-search-match-start="true"]');
          const hits =
            starts && starts.length > 0
              ? starts
              : mainCanvasRef.current?.querySelectorAll('[data-search-match="true"]');
          if (hits && hits.length > 0) {
            const targetEl = hits[Math.min(wrapped, hits.length - 1)] as HTMLElement | undefined;
            if (targetEl) {
              programmaticScrollUntilRef.current = Date.now() + 800;
              targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
              return;
            }
          }
          scrollToVerticalPage(clampedPage);
        }, 80);
      });
    },
    [searchMatches, totalPages, isVertical, jumpToPage, scrollToVerticalPage]
  );

  useEffect(() => {
    setActiveMatchIdx(0);
    if (searchBarOpen && searchMatches.length > 0) {
      const firstMatch = searchMatches[0];
      setPageIndex(Math.min(Math.max(0, firstMatch.pageIndex), Math.max(0, totalPages - 1)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedSearchQuery]);

  // Sync scroll position when entering vertical mode
  useEffect(() => {
    if (!isVertical) return;
    const id = window.requestAnimationFrame(() => {
      const container = verticalScrollRef.current;
      if (!container) return;
      const ratio = totalPages > 1 ? pageIndex / (totalPages - 1) : 0;
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      programmaticScrollUntilRef.current = Date.now() + 500;
      container.scrollTop = ratio * maxScroll;
      lastVerticalScrollTopRef.current = container.scrollTop;
    });
    return () => window.cancelAnimationFrame(id);
    // Only sync when toggling into vertical mode
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVertical]);

  const handleVerticalScroll = () => {
    const container = verticalScrollRef.current;
    if (!container || !isVertical) return;
    const currentTop = container.scrollTop;
    if (
      Date.now() > programmaticScrollUntilRef.current &&
      Math.abs(currentTop - lastVerticalScrollTopRef.current) > 16
    ) {
      lastVerticalScrollTopRef.current = currentTop;
      hideHudForFocusMode();
    } else if (Date.now() <= programmaticScrollUntilRef.current) {
      lastVerticalScrollTopRef.current = currentTop;
    }
    const maxScroll = Math.max(1, container.scrollHeight - container.clientHeight);
    const ratio = Math.min(1, Math.max(0, currentTop / maxScroll));
    const estimated = Math.round(ratio * Math.max(0, totalPages - 1));
    if (estimated !== pageIndex) {
      setPageIndex(estimated);
    }
  };

  /** Cierra lo que esté abierto encima de la página; `false` si no había nada. */
  const closeReaderOverlays = useCallback((): boolean => {
    const action = readerBackAction({
      highlightPopover: highlightPopover !== null,
      selectionMenu: selectionMenu !== null,
      dictionary: dictLookup !== null,
      panel:
        typographyOpen ||
        quickAaOpen ||
        tocOpen ||
        brightnessPopoverOpen ||
        ttsBarOpen ||
        searchBarOpen ||
        dictManagerOpen,
    });
    if (action === 'close-highlight') {
      setHighlightPopover(null);
      return true;
    }
    if (action === 'close-selection') {
      setSelectionMenu(null);
      window.getSelection()?.removeAllRanges();
      return true;
    }
    if (action === 'close-dictionary') {
      setDictLookup(null);
      return true;
    }
    if (action === 'close-panels') {
      setTypographyOpen(false);
      setQuickAaOpen(false);
      setTocOpen(false);
      setBrightnessPopoverOpen(false);
      setTtsBarOpen(false);
      setSearchBarOpen(false);
      setDictManagerOpen(false);
      return true;
    }
    return false;
  }, [
    highlightPopover,
    selectionMenu,
    dictLookup,
    typographyOpen,
    quickAaOpen,
    tocOpen,
    brightnessPopoverOpen,
    ttsBarOpen,
    searchBarOpen,
    dictManagerOpen,
  ]);

  // El gesto de volver se atiende desde el lector y no desde App: los efectos
  // del hijo corren antes que los del padre, así que un manejador montado en App
  // quedaría por encima del de las hojas y el gesto saldría a la biblioteca con
  // la hoja abierta. Acá cierra primero la hoja y, sin nada encima, vuelve.
  useBackHandler(() => {
    if (closeReaderOverlays()) return true;
    onBackToLibrary();
    return true;
  });

  // Keyboard navigation + Ctrl/Cmd+F search shortcut
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setBrightnessPopoverOpen(false);
        setTtsBarOpen(false);
        setSearchBarOpen(true);
        setHudVisible(true);
        window.setTimeout(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }, 40);
        return;
      }
      // Lo abierto encima de la página se cierra con Escape o con el gesto de volver.
      if (closeReaderOverlays()) {
        if (e.key === 'Escape') e.preventDefault();
        return;
      }
      const target = e.target as HTMLElement | null;
      const isTextEntry =
        target !== null &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isTextEntry) {
        return;
      }
      // A focused button keeps Enter/Space for activation, but page navigation
      // with the arrow keys must keep working right after clicking a control.
      if (target?.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) {
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'Escape') {
        setHudVisible((v) => !v);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [
    goNext,
    goPrev,
    typographyOpen,
    quickAaOpen,
    tocOpen,
    brightnessPopoverOpen,
    ttsBarOpen,
    searchBarOpen,
    dictManagerOpen,
    dictLookup,
    selectionMenu,
    highlightPopover,
    closeReaderOverlays,
  ]);

  // Load browser Web Speech API voices
  useEffect(() => {
    if (!speechSupported) return;

    if (NATIVE_TTS) {
      // Las voces nativas llegan por el plugin; los cambios del sistema no
      // emiten eventos, así que se leen una vez al montar.
      let active = true;
      void nativeTtsVoices().then((voices) => {
        if (active) setAvailableVoices(voices);
      });
      return () => {
        active = false;
        ttsSessionRef.current += 1;
        clearTtsTimers();
        if (SPEECH_SERVICE) void stopSpeechService();
        else void nativeTtsStop();
      };
    }

    const syncVoices = () => {
      const rawVoices = window.speechSynthesis.getVoices();
      const seen = new Set<string>();
      const uniqueVoices = rawVoices.filter((v) => {
        const sig = `${v.voiceURI}::${v.name}::${v.lang}`;
        if (seen.has(sig)) return false;
        seen.add(sig);
        return true;
      });
      setAvailableVoices(uniqueVoices);
    };
    syncVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', syncVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoices);
      ttsSessionRef.current += 1;
      clearTtsTimers();
      activeUtteranceRef.current = null;
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    };
  }, [speechSupported, clearTtsTimers]);

  const speechSegments = useMemo(
    () => buildSpeechSegments({ book, pages, isComic, isVertical }),
    [book, pages, isComic, isVertical]
  );

  const cancelSpeechEngine = useCallback(() => {
    ttsSessionRef.current += 1;
    clearTtsTimers();
    activeUtteranceRef.current = null;
    setTtsEngineSpeaking(false);
    if (speechSupported) {
      if (NATIVE_TTS) {
        void nativeTtsStop();
      } else if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    }
  }, [speechSupported, clearTtsTimers]);

  // Clamp TTS segment index cleanly if viewport resize or font change re-paginates segments
  useEffect(() => {
    if (speechSegments.length === 0) {
      cancelSpeechEngine();
      setTtsStatus('idle');
      ttsStatusRef.current = 'idle';
      setTtsSegmentIndex(0);
      return;
    }
    setTtsSegmentIndex((prev) => Math.min(prev, speechSegments.length - 1));
  }, [speechSegments.length, cancelSpeechEngine]);

  const inferredSpeechLang = useMemo(
    () => inferBookSpeechLang(book, settings.dictionaryLang, settings.uiLanguage ?? 'en'),
    [book, settings.dictionaryLang, settings.uiLanguage]
  );

  /**
   * Capítulos como rangos de fragmentos: la cola se entrega de a uno, y el
   * servicio pide el siguiente cuando le quedan pocos.
   */
  const chapterRanges = useMemo(() => {
    type Range = {start: number; end: number; title: string};
    if (speechSegments.length === 0) return [] as Range[];
    const chapterIndexOf = (position: number): number | null => {
      const segment = speechSegments[position];
      if (!segment) return null;
      if (isComic) return 0;
      if (isVertical) {
        const match = /^v-ch-(\d+)-/.exec(segment.blockKey);
        return match ? Number(match[1]) : 0;
      }
      return pages[segment.pageIndex]?.chapterIndex ?? 0;
    };
    const titleOf = (chapterIndex: number | null): string => {
      if (chapterIndex === null || isComic) return book.title;
      return book.chapters?.[chapterIndex]?.title || book.title;
    };

    const ranges: Range[] = [];
    let start = 0;
    let current = chapterIndexOf(0);
    for (let position = 1; position < speechSegments.length; position += 1) {
      const next = chapterIndexOf(position);
      if (next !== current) {
        ranges.push({start, end: position, title: titleOf(current)});
        start = position;
        current = next;
      }
    }
    ranges.push({start, end: speechSegments.length, title: titleOf(current)});
    return ranges;
  }, [speechSegments, isComic, isVertical, pages, book]);

  /**
   * Sigue el fragmento que suena: cambia de página o hace scroll hasta él. Lo
   * comparten la cadena de la web y los eventos del servicio.
   */
  const focusSegment = useCallback(
    (index: number) => {
      const segment = speechSegments[index];
      if (!segment) return;
      if (!isVertical) {
        const visiblePageIdx = pageIndexRef.current;
        const isOnVisibleSpread =
          segment.pageIndex === visiblePageIdx ||
          (effectiveColumns === 2 && segment.pageIndex === visiblePageIdx + 1);
        if (!isOnVisibleSpread) {
          const targetPage =
            effectiveColumns === 2
              ? segment.pageIndex - (segment.pageIndex % 2)
              : segment.pageIndex;
          const clampedTarget = Math.max(0, Math.min(totalPages - 1, targetPage));
          pageIndexRef.current = clampedTarget;
          setPageIndex(clampedTarget);
          triggerPageRefresh();
        }
      } else {
        setPageIndex(segment.pageIndex);
        programmaticScrollUntilRef.current = Date.now() + 750;
        window.requestAnimationFrame(() => {
          const el = document.querySelector(`[data-speech-id="${segment.blockKey}"]`);
          if (el) {
            programmaticScrollUntilRef.current = Date.now() + 750;
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        });
      }
    },
    [
      speechSegments,
      isVertical,
      effectiveColumns,
      totalPages,
      triggerPageRefresh,
    ]
  );

  /**
   * Entrega al servicio el capítulo del fragmento pedido. El servicio arranca
   * en `startIndex` dentro de ese bloque y sigue solo.
   */
  const startSpeechAt = useCallback(
    (globalIndex: number) => {
      if (!SPEECH_SERVICE || speechSegments.length === 0) return;
      const clamped = Math.max(
        0,
        Math.min(speechSegments.length - 1, globalIndex)
      );
      const range =
        chapterRanges.find((item) => clamped < item.end) ??
        chapterRanges[chapterRanges.length - 1];
      const base = range ? range.start : 0;
      const end = range ? range.end : speechSegments.length;
      speechQueueBaseRef.current = base;
      speechChunkEndRef.current = end;
      void requestSpeechNotifications();
      void startSpeechService({
        segments: speechSegments.slice(base, end).map((item) => item.text),
        startIndex: clamped - base,
        lang: inferredSpeechLang,
        rate: speechRateRef.current,
        voice: voiceIndexFromKey(selectedVoiceRef.current),
        title: book.title,
        chapter: range?.title ?? '',
      });
    },
    [SPEECH_SERVICE, speechSegments, chapterRanges, inferredSpeechLang, book.title]
  );

  // Eventos del servicio: qué fragmento suena, si sigue o paró, si quiere más
  // texto y si el motor falló.
  useEffect(() => {
    if (!SPEECH_SERVICE) return;
    let disposed = false;
    const handles: {remove: () => Promise<void>}[] = [];
    const track = (handle: {remove: () => Promise<void>}) => {
      if (disposed) void handle.remove();
      else handles.push(handle);
    };
    void (async () => {
      track(
        await addSpeechListener<{index: number}>('segment', ({index}) => {
          const global = speechQueueBaseRef.current + index;
          setTtsSegmentIndex(global);
          ttsSegmentIndexRef.current = global;
          focusSegment(global);
        })
      );
      track(
        await addSpeechListener<SpeechServiceState>('state', ({state}) => {
          if (state === 'playing') {
            setTtsStatus('playing');
            ttsStatusRef.current = 'playing';
            setTtsEngineSpeaking(true);
            setTtsError(null);
            return;
          }
          setTtsEngineSpeaking(false);
          if (state === 'paused') {
            setTtsStatus('paused');
            ttsStatusRef.current = 'paused';
            return;
          }
          setTtsStatus('idle');
          ttsStatusRef.current = 'idle';
          if (state === 'ended') {
            setTtsFinishedNotice(true);
            triggerHaptic('success', hapticsEnabled);
          }
        })
      );
      track(
        await addSpeechListener<{index: number}>('needSegments', () => {
          const from = speechChunkEndRef.current;
          if (from >= speechSegments.length) return;
          const range =
            chapterRanges.find((item) => item.start >= from) ??
            chapterRanges[chapterRanges.length - 1];
          const end = range ? range.end : speechSegments.length;
          speechChunkEndRef.current = end;
          void appendSpeechSegments(
            speechSegments.slice(from, end).map((item) => item.text)
          );
        })
      );
      track(
        await addSpeechListener<{message: string}>('error', () => {
          setTtsEngineSpeaking(false);
          setTtsStatus('idle');
          ttsStatusRef.current = 'idle';
          setTtsError(ui.rdrTtsDeviceError);
        })
      );
    })();
    return () => {
      disposed = true;
      handles.forEach((handle) => void handle.remove());
    };
  }, [SPEECH_SERVICE, focusSegment, speechSegments, chapterRanges, hapticsEnabled]);

  const speakSegmentAt = useCallback(
    (index: number) => {
      if (!speechSupported || speechSegments.length === 0) return;
      if (index < 0 || index >= speechSegments.length) {
        cancelSpeechEngine();
        setTtsStatus('idle');
        ttsStatusRef.current = 'idle';
        setTtsSegmentIndex(0);
        setTtsFinishedNotice(true);
        triggerHaptic('success', hapticsEnabled);
        return;
      }

      const segment = speechSegments[index];
      setTtsFinishedNotice(false);
      setTtsError(null);
      setTtsSegmentIndex(index);
      ttsSegmentIndexRef.current = index;

      // El fragmento que suena manda: página o scroll hasta él.
      focusSegment(index);

      // En nativo no existe speechSynthesis: el motor del sistema se corta solo
      // con el stop() que hace cancelSpeechEngine().
      const hadActiveSpeech = NATIVE_TTS
        ? false
        : window.speechSynthesis.speaking || window.speechSynthesis.pending;
      cancelSpeechEngine();
      const sessionId = ttsSessionRef.current;

      setTtsStatus('playing');
      ttsStatusRef.current = 'playing';
      setTtsEngineSpeaking(false);

      if (SPEECH_SERVICE) {
        // Android: la cola y la reproducción las lleva el servicio.
        startSpeechAt(index);
        return;
      }

      if (NATIVE_TTS) {
        // iOS: el plugin resuelve cuando el motor terminó el fragmento, así que
        // encadenamos el siguiente aquí mismo.
        setTtsEngineSpeaking(true);
        void nativeTtsSpeak({
          text: segment.text,
          lang: inferredSpeechLang,
          rate: speechRateRef.current,
          voiceKey: selectedVoiceRef.current,
        })
          .then(() => {
            if (ttsSessionRef.current !== sessionId || ttsStatusRef.current !== 'playing') return;
            setTtsEngineSpeaking(false);
            speakSegmentAt(index + 1);
          })
          .catch(() => {
            if (ttsSessionRef.current !== sessionId) return;
            setTtsEngineSpeaking(false);
            setTtsStatus('idle');
            ttsStatusRef.current = 'idle';
            setTtsError(
              ui.rdrTtsDeviceError
            );
          });
        return;
      }

      const dispatchUtterance = (forceDefaultVoice: boolean) => {
        if (ttsSessionRef.current !== sessionId || ttsStatusRef.current !== 'playing') {
          return;
        }

        const utterance = new SpeechSynthesisUtterance(segment.text);
        utterance.rate = speechRateRef.current;
        utterance.volume = 1;
        utterance.pitch = 1;

        if (!forceDefaultVoice) {
          if (selectedVoiceRef.current !== 'auto') {
            const chosen = availableVoices.find(
              (v, idx) => `${v.voiceURI}::${v.lang}::${idx}` === selectedVoiceRef.current
            );
            if (chosen) {
              utterance.voice = chosen;
              utterance.lang = chosen.lang || inferredSpeechLang;
            } else {
              utterance.lang = inferredSpeechLang;
            }
          } else {
            const exactTarget = inferredSpeechLang.toLowerCase();
            const langPrefix = exactTarget.split('-')[0];
            const localVoices = availableVoices.filter((v) => v.localService);
            const matchingVoice =
              localVoices.find((v) => v.lang.toLowerCase() === exactTarget) ??
              localVoices.find((v) => v.lang.toLowerCase().startsWith(langPrefix)) ??
              availableVoices.find((v) => v.lang.toLowerCase() === exactTarget) ??
              availableVoices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));
            if (matchingVoice) {
              utterance.voice = matchingVoice;
              utterance.lang = matchingVoice.lang || inferredSpeechLang;
            } else {
              utterance.lang = inferredSpeechLang;
            }
          }
        } else {
          utterance.lang = inferredSpeechLang;
        }

        let started = false;

        utterance.onstart = () => {
          if (ttsSessionRef.current !== sessionId) return;
          started = true;
          if (ttsWatchdogRef.current !== null) {
            window.clearTimeout(ttsWatchdogRef.current);
            ttsWatchdogRef.current = null;
          }
          setTtsEngineSpeaking(true);
          setTtsError(null);
        };

        utterance.onend = () => {
          if (ttsSessionRef.current !== sessionId) return;
          if (ttsWatchdogRef.current !== null) {
            window.clearTimeout(ttsWatchdogRef.current);
            ttsWatchdogRef.current = null;
          }
          activeUtteranceRef.current = null;
          setTtsEngineSpeaking(false);
          if (ttsStatusRef.current !== 'playing') return;
          speakSegmentAt(index + 1);
        };

        utterance.onerror = (event) => {
          if (ttsSessionRef.current !== sessionId) return;
          if (ttsWatchdogRef.current !== null) {
            window.clearTimeout(ttsWatchdogRef.current);
            ttsWatchdogRef.current = null;
          }
          if (event.error === 'interrupted' || event.error === 'canceled') return;
          if (!forceDefaultVoice && utterance.voice) {
            if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
              window.speechSynthesis.cancel();
            }
            ttsSpeakTimerRef.current = window.setTimeout(() => {
              dispatchUtterance(true);
            }, 65);
            return;
          }
          activeUtteranceRef.current = null;
          setTtsEngineSpeaking(false);
          setTtsStatus('idle');
          ttsStatusRef.current = 'idle';
          setTtsError(
            ui.rdrTtsBrowserError
          );
        };

        // Keep strong reference so Chromium does not GC utterance mid-playback
        activeUtteranceRef.current = utterance;
        window.speechSynthesis.speak(utterance);
        try {
          window.speechSynthesis.resume();
        } catch {
          // Ignore resume errors on browsers without queue pause support
        }

        // Watchdog: recover if a remote/cloud voice stalls silently without onstart
        ttsWatchdogRef.current = window.setTimeout(() => {
          if (
            ttsSessionRef.current !== sessionId ||
            ttsStatusRef.current !== 'playing' ||
            started
          ) {
            return;
          }
          if (!window.speechSynthesis.speaking) {
            if (!forceDefaultVoice && utterance.voice) {
              if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
                window.speechSynthesis.cancel();
              }
              ttsSpeakTimerRef.current = window.setTimeout(() => {
                dispatchUtterance(true);
              }, 65);
            } else if (!window.speechSynthesis.pending) {
              setTtsEngineSpeaking(false);
              setTtsStatus('idle');
              ttsStatusRef.current = 'idle';
              setTtsError(
                ui.rdrTtsNoAudio
              );
            }
          }
        }, 1500);
      };

      if (hadActiveSpeech) {
        // Delay 65ms after cancel() so Chromium/Android WebView does not swallow speak()
        ttsSpeakTimerRef.current = window.setTimeout(() => {
          dispatchUtterance(false);
        }, 65);
      } else {
        dispatchUtterance(false);
      }
    },
    [
      speechSupported,
      speechSegments,
      cancelSpeechEngine,
      isVertical,
      effectiveColumns,
      totalPages,
      triggerPageRefresh,
      availableVoices,
      inferredSpeechLang,
      hapticsEnabled,
    ]
  );

  const handleTtsPlayPause = useCallback(() => {
    if (!speechSupported || speechSegments.length === 0) return;
    triggerHaptic('tap', hapticsEnabled);

    if (SPEECH_SERVICE) {
      if (ttsStatus === 'playing') {
        // Pausa: el servicio detiene el motor y recuerda el fragmento.
        void pauseSpeechService();
        setTtsStatus('paused');
        ttsStatusRef.current = 'paused';
        setTtsEngineSpeaking(false);
        return;
      }
      if (ttsStatus === 'paused') {
        // Reanudar repite el fragmento donde se pausó.
        void resumeSpeechService();
        setTtsStatus('playing');
        ttsStatusRef.current = 'playing';
        setTtsEngineSpeaking(true);
        return;
      }
      const startIdx = speechSegments.findIndex((s) => s.pageIndex >= pageIndex);
      const from = startIdx >= 0 ? startIdx : 0;
      setTtsSegmentIndex(from);
      ttsSegmentIndexRef.current = from;
      setTtsFinishedNotice(false);
      setTtsError(null);
      focusSegment(from);
      startSpeechAt(from);
      return;
    }

    if (ttsStatus === 'playing') {
      cancelSpeechEngine();
      setTtsStatus('paused');
      ttsStatusRef.current = 'paused';
      return;
    }

    if (ttsStatus === 'paused') {
      speakSegmentAt(ttsSegmentIndexRef.current);
      return;
    }

    // Starting fresh from current visible page
    const startIdx = speechSegments.findIndex((s) => s.pageIndex >= pageIndex);
    speakSegmentAt(startIdx >= 0 ? startIdx : 0);
  }, [
    speechSupported,
    speechSegments,
    ttsStatus,
    cancelSpeechEngine,
    speakSegmentAt,
    pageIndex,
    hapticsEnabled,
    SPEECH_SERVICE,
    focusSegment,
    startSpeechAt,
  ]);

  const handleTtsStop = useCallback(() => {
    triggerHaptic('tap', hapticsEnabled);
    if (SPEECH_SERVICE) void stopSpeechService();
    cancelSpeechEngine();
    setTtsStatus('idle');
    ttsStatusRef.current = 'idle';
    setTtsSegmentIndex(0);
    setTtsFinishedNotice(false);
    setTtsError(null);
  }, [cancelSpeechEngine, hapticsEnabled, SPEECH_SERVICE]);

  const handleTtsSkip = useCallback(
    (delta: number) => {
      if (speechSegments.length === 0) return;
      triggerHaptic('tap', hapticsEnabled);
      if (SPEECH_SERVICE && ttsStatus !== 'idle') {
        // El servicio mueve el fragmento y avisa cuál quedó.
        if (delta > 0) void nextSpeechSegment();
        else void previousSpeechSegment();
        return;
      }
      const baseIdx =
        ttsStatus === 'idle'
          ? Math.max(
              0,
              speechSegments.findIndex((s) => s.pageIndex >= pageIndex)
            )
          : ttsSegmentIndexRef.current;
      const nextIdx = Math.max(0, Math.min(speechSegments.length - 1, baseIdx + delta));
      if (ttsStatus === 'playing') {
        speakSegmentAt(nextIdx);
      } else {
        setTtsSegmentIndex(nextIdx);
        ttsSegmentIndexRef.current = nextIdx;
        const seg = speechSegments[nextIdx];
        if (seg && !isVertical) {
          setPageIndex(seg.pageIndex);
        }
      }
    },
    [speechSegments, ttsStatus, pageIndex, speakSegmentAt, isVertical, hapticsEnabled]
  );

  const handleSpeechRateChange = useCallback(
    (nextRateRaw: number) => {
      const clamped = Math.max(0.5, Math.min(2.5, Number(nextRateRaw.toFixed(2))));
      triggerHaptic('sliderTick', hapticsEnabled);
      speechRateRef.current = clamped;
      onUpdateSettings({ speechRate: clamped });
      if (ttsStatusRef.current === 'playing') {
        if (SPEECH_SERVICE) void setSpeechServiceRate(clamped);
        else speakSegmentAt(ttsSegmentIndexRef.current);
      }
    },
    [onUpdateSettings, speakSegmentAt, hapticsEnabled, SPEECH_SERVICE]
  );

  const handleVoiceChange = useCallback(
    (uri: string) => {
      triggerHaptic('tap', hapticsEnabled);
      setSelectedVoiceURI(uri);
      selectedVoiceRef.current = uri;
      if (ttsStatusRef.current === 'playing') {
        if (SPEECH_SERVICE) startSpeechAt(ttsSegmentIndexRef.current);
        else speakSegmentAt(ttsSegmentIndexRef.current);
      }
    },
    [speakSegmentAt, hapticsEnabled]
  );

  const openDictionaryForElement = useCallback(
    (el: HTMLElement) => {
      const word = el.getAttribute('data-dict-word');
      const uid = el.getAttribute('data-dict-uid') ?? word ?? '';
      if (!word) return;
      if (ttsStatusRef.current === 'playing') {
        cancelSpeechEngine();
        setTtsStatus('paused');
        ttsStatusRef.current = 'paused';
      }
      const r = el.getBoundingClientRect();
      setDictLookup({
        word,
        uid,
        rect: {
          top: r.top,
          bottom: r.bottom,
          left: r.left,
          width: r.width,
        },
      });
      triggerHaptic('longPress', hapticsEnabled);
    },
    [cancelSpeechEngine, hapticsEnabled]
  );

  const scheduleLongPress = useCallback(
    (target: EventTarget | null) => {
      clearLongPressTimer();
      longPressTriggeredRef.current = false;
      const wordEl = (target as HTMLElement | null)?.closest('[data-dict-word]') as HTMLElement | null;
      if (!wordEl) return;

      longPressTimerRef.current = window.setTimeout(() => {
        const activeSel = window.getSelection()?.toString().trim() ?? '';
        if (activeSel.includes(' ') || activeSel.length > 24) {
          return;
        }
        longPressTriggeredRef.current = true;
        openDictionaryForElement(wordEl);
      }, 420);
    },
    [clearLongPressTimer, openDictionaryForElement]
  );

  const getMarginSide = useCallback(
    (clientX: number, rect: DOMRect): 'left' | 'right' | null => {
      if (rect.width <= 0) return null;
      const edgePx = Math.max(44, Math.min(88, rect.width * 0.14));
      if (clientX - rect.left <= edgePx) return 'left';
      if (rect.right - clientX <= edgePx) return 'right';
      return null;
    },
    []
  );

  const applyFluidBrightness = useCallback(
    (rawValue: number, side: 'left' | 'right') => {
      const clampedFloat = Math.max(20, Math.min(100, rawValue));
      const rounded = Math.round(clampedFloat);

      if (brightnessOverlayRef.current) {
        brightnessOverlayRef.current.style.backgroundColor = `rgba(0, 0, 0, ${Math.max(
          0,
          (100 - clampedFloat) / 115
        )})`;
      }

      if (brightnessHudHideTimerRef.current !== null) {
        window.clearTimeout(brightnessHudHideTimerRef.current);
        brightnessHudHideTimerRef.current = null;
      }

      if (rounded !== lastBrightnessTickRef.current) {
        lastBrightnessTickRef.current = rounded;
        if (rounded === 20 || rounded === 100) {
          triggerHaptic('boundary', hapticsEnabled);
        } else {
          triggerHaptic('sliderTick', hapticsEnabled);
        }
      }

      setBrightnessHud({ value: rounded, side });
      pendingBrightnessCommitRef.current = rounded;

      if (brightnessRafRef.current === null) {
        brightnessRafRef.current = window.requestAnimationFrame(() => {
          brightnessRafRef.current = null;
          if (pendingBrightnessCommitRef.current !== null) {
            const val = pendingBrightnessCommitRef.current;
            pendingBrightnessCommitRef.current = null;
            onUpdateSettings({ brightness: val });
          }
        });
      }
    },
    [hapticsEnabled, onUpdateSettings]
  );

  const scheduleBrightnessHudHide = useCallback(() => {
    if (brightnessHudHideTimerRef.current !== null) {
      window.clearTimeout(brightnessHudHideTimerRef.current);
    }
    brightnessHudHideTimerRef.current = window.setTimeout(() => {
      setBrightnessHud(null);
      brightnessHudHideTimerRef.current = null;
    }, 550);
  }, []);

  const commitFinalBrightness = useCallback(
    (finalRawValue: number) => {
      if (brightnessRafRef.current !== null) {
        window.cancelAnimationFrame(brightnessRafRef.current);
        brightnessRafRef.current = null;
      }
      pendingBrightnessCommitRef.current = null;
      const finalRounded = Math.max(20, Math.min(100, Math.round(finalRawValue)));
      onUpdateSettings({ brightness: finalRounded });
      scheduleBrightnessHudHide();
    },
    [onUpdateSettings, scheduleBrightnessHudHide]
  );

  // Look up underlying word element even through transparent margin rails
  const findWordUnderPoint = useCallback((clientX: number, clientY: number): HTMLElement | null => {
    if (typeof document === 'undefined' || !document.elementsFromPoint) return null;
    const els = document.elementsFromPoint(clientX, clientY);
    for (const node of els) {
      if (!(node instanceof HTMLElement)) continue;
      if (node.dataset.brightnessMargin) continue;
      const wordEl = node.closest('[data-dict-word]') as HTMLElement | null;
      if (wordEl) return wordEl;
    }
    return null;
  }, []);

  const handleMarginTapAt = useCallback(
    (side: 'left' | 'right', clientX: number, clientY: number) => {
      if (selectionMenu || highlightPopover) {
        setSelectionMenu(null);
        setHighlightPopover(null);
        window.getSelection()?.removeAllRanges();
        return;
      }
      if (!isComic && settings.quickLookup) {
        const wordEl = findWordUnderPoint(clientX, clientY);
        if (wordEl) {
          lastCenterTap.current = null;
          openDictionaryForElement(wordEl);
          return;
        }
      }
      const now = Date.now();
      const doubled = matchesPreviousTap(clientX, clientY);
      if (!isVertical && comicZoom <= 1) {
        if (doubled) {
          lastCenterTap.current = null;
          toggleReadingControls();
          return;
        }
        lastCenterTap.current = { time: now, x: clientX, y: clientY };
        schedulePageTurn(() => (side === 'left' ? goPrev() : goNext()));
        return;
      }
      // Vertical mode tap on margin: double-tap toggles reading controls HUD
      if (doubled) {
        lastCenterTap.current = null;
        toggleReadingControls();
      } else {
        lastCenterTap.current = { time: now, x: clientX, y: clientY };
      }
    },
    [
      selectionMenu,
      highlightPopover,
      isComic,
      settings.quickLookup,
      findWordUnderPoint,
      openDictionaryForElement,
      isVertical,
      comicZoom,
      goPrev,
      goNext,
      hapticsEnabled,
      matchesPreviousTap,
      schedulePageTurn,
      toggleReadingControls,
    ]
  );

  const handleMarginTouchStart = (
    side: 'left' | 'right',
    e: React.TouchEvent<HTMLDivElement>
  ) => {
    cancelPendingPageTurn();
    // Un pellizco que empieza en el margen también es del lienzo: no se corta.
    if (e.touches.length !== 1) return;
    e.stopPropagation();
    clearLongPressTimer();
    const x = e.touches[0].clientX;
    const y = e.touches[0].clientY;
    const rect = mainCanvasRef.current?.getBoundingClientRect() ?? e.currentTarget.getBoundingClientRect();
    brightnessDragRef.current = {
      side,
      startX: x,
      startY: y,
      startTime: Date.now(),
      startBrightness: settings.brightness,
      containerHeight: rect.height || window.innerHeight || 640,
      active: false,
      currentBrightness: settings.brightness,
    };
    setSwipeOffsetX(0);
  };

  const handleMarginTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const drag = brightnessDragRef.current;
    if (!drag || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - drag.startX;
    const dy = e.touches[0].clientY - drag.startY;

    if (drag.active || (Math.abs(dy) > 6 && Math.abs(dy) > Math.abs(dx) * 1.15)) {
      drag.active = true;
      setSwipeOffsetX(0);
      const sweepSpanPx = Math.max(180, drag.containerHeight * 0.52);
      const delta = (-dy / sweepSpanPx) * 80;
      const nextRaw = Math.max(20, Math.min(100, drag.startBrightness + delta));
      drag.currentBrightness = nextRaw;
      applyFluidBrightness(nextRaw, drag.side);
      return;
    }

    if (!isVertical && comicZoom <= 1 && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      const clamped = Math.max(-56, Math.min(56, dx * 0.35));
      setSwipeOffsetX(clamped);
    }
  };

  const handleMarginTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const drag = brightnessDragRef.current;
    brightnessDragRef.current = null;
    setSwipeOffsetX(0);
    lastTouchEndTime.current = Date.now();
    if (!drag) return;

    if (drag.active) {
      commitFinalBrightness(drag.currentBrightness);
      return;
    }

    const endX = e.changedTouches[0]?.clientX ?? drag.startX;
    const endY = e.changedTouches[0]?.clientY ?? drag.startY;
    const dx = endX - drag.startX;
    const dy = endY - drag.startY;
    const elapsed = Math.max(1, Date.now() - drag.startTime);

    if (!isVertical && comicZoom <= 1) {
      const velocity = Math.abs(dx) / elapsed;
      const isHorizontalSwipe =
        (Math.abs(dx) > 40 || (Math.abs(dx) > 22 && velocity > 0.35)) &&
        Math.abs(dx) > Math.abs(dy) * 1.25;
      if (isHorizontalSwipe) {
        if (dx < 0) goNext();
        else goPrev();
        lastCenterTap.current = null;
        return;
      }
    }

    if (Math.abs(dx) <= 14 && Math.abs(dy) <= 14) {
      handleMarginTapAt(drag.side, endX, endY);
    }
  };

  const handleMarginTouchCancel = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (brightnessDragRef.current?.active) {
      commitFinalBrightness(brightnessDragRef.current.currentBrightness);
    }
    brightnessDragRef.current = null;
    setSwipeOffsetX(0);
  };

  const handleMarginMouseDown = (
    side: 'left' | 'right',
    e: React.MouseEvent<HTMLDivElement>
  ) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    clearLongPressTimer();
    mouseBrightnessCleanupRef.current?.();

    const rect = mainCanvasRef.current?.getBoundingClientRect() ?? e.currentTarget.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startBrightness = settings.brightness;
    const containerHeight = rect.height || window.innerHeight || 640;
    let active = false;
    let currentBrightness = startBrightness;

    const onWindowMouseMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!active) {
        if (Math.abs(dy) > 6 && Math.abs(dy) > Math.abs(dx) * 1.15) {
          active = true;
          window.getSelection()?.removeAllRanges();
        } else {
          return;
        }
      }
      const sweepSpanPx = Math.max(180, containerHeight * 0.52);
      const delta = (-dy / sweepSpanPx) * 80;
      currentBrightness = Math.max(20, Math.min(100, startBrightness + delta));
      applyFluidBrightness(currentBrightness, side);
    };

    const cleanup = () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
      window.removeEventListener('blur', onWindowMouseUp);
      mouseBrightnessCleanupRef.current = null;
    };

    const onWindowMouseUp = (ev: MouseEvent | FocusEvent) => {
      if (active) {
        commitFinalBrightness(currentBrightness);
        suppressNextClickRef.current = true;
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 140);
      } else if (ev instanceof MouseEvent && Date.now() - lastTouchEndTime.current >= 450) {
        handleMarginTapAt(side, ev.clientX, ev.clientY);
      }
      cleanup();
    };

    mouseBrightnessCleanupRef.current = cleanup;
    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
    window.addEventListener('blur', onWindowMouseUp);
  };

  const handleMarginWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!isVertical || !verticalScrollRef.current) return;
    const container = verticalScrollRef.current;
    const multiplier =
      e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? container.clientHeight : 1;
    container.scrollTop += e.deltaY * multiplier;
    if (e.deltaX !== 0) {
      container.scrollLeft += e.deltaX * multiplier;
    }
  };

  // Prevent native vertical scroll while adjusting brightness along screen margins
  useEffect(() => {
    const el = mainCanvasRef.current;
    if (!el) return;
    const handleNativeTouchMove = (ev: TouchEvent) => {
      const drag = brightnessDragRef.current;
      if (!drag || ev.touches.length !== 1) return;
      if (drag.active) {
        ev.preventDefault();
        return;
      }
      if (touchStartX.current !== null && touchStartY.current !== null) {
        const dx = ev.touches[0].clientX - touchStartX.current;
        const dy = ev.touches[0].clientY - touchStartY.current;
        if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx) * 1.2) {
          drag.active = true;
          ev.preventDefault();
        }
      }
    };
    el.addEventListener('touchmove', handleNativeTouchMove, { passive: false });
    return () => {
      el.removeEventListener('touchmove', handleNativeTouchMove);
    };
  }, []);

  const handleTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    // El segundo toque cancela el cambio de página que esperaba el primero.
    cancelPendingPageTurn();
    if (e.touches.length === 2) {
      clearLongPressTimer();
      brightnessDragRef.current = null;
      touchStartX.current = null;
      touchStartY.current = null;
      setSwipeOffsetX(0);
      pinchRef.current = {
        distance: Math.max(1, touchDistance(e.touches)),
        zoom: comicZoom,
        fontSize: settings.fontSize,
      };
      // Un pellizco no es un toque: no debe abrir menús ni pasar de página.
      suppressNextClickRef.current = true;
      return;
    }
    if (e.touches.length !== 1) return;
    const x = e.touches[0].clientX;
    const y = e.touches[0].clientY;
    touchStartX.current = x;
    touchStartY.current = y;
    touchStartTime.current = Date.now();
    setSwipeOffsetX(0);

    const rect = e.currentTarget.getBoundingClientRect();
    const side = getMarginSide(x, rect);
    // Left & right margin zones reserved for fluid vertical brightness swipe
    if (side) {
      brightnessDragRef.current = {
        side,
        startX: x,
        startY: y,
        startTime: touchStartTime.current,
        startBrightness: settings.brightness,
        containerHeight: rect.height || window.innerHeight || 640,
        active: false,
        currentBrightness: settings.brightness,
      };
    } else {
      brightnessDragRef.current = null;
    }

    scheduleLongPress(e.target);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    if (e.touches.length === 2 && pinchRef.current) {
      const pinch = pinchRef.current;
      const ratio = touchDistance(e.touches) / pinch.distance;
      if (isComic) {
        setComicZoom(pinchZoom(pinch.zoom, ratio));
      } else {
        const next = pinchFontSize(pinch.fontSize, ratio);
        // Sólo se guarda cuando cambia el píxel: el ajuste se persiste.
        if (next !== settings.fontSize) onUpdateSettings({fontSize: next});
      }
      return;
    }
    if (
      e.touches.length !== 1 ||
      touchStartX.current === null ||
      touchStartY.current === null
    ) {
      return;
    }
    const curX = e.touches[0].clientX;
    const curY = e.touches[0].clientY;
    const dx = curX - touchStartX.current;
    const dy = curY - touchStartY.current;

    if (Math.hypot(dx, dy) > 10) {
      clearLongPressTimer();
    }

    // Margin vertical brightness swipe (fluid continuous delta)
    const drag = brightnessDragRef.current;
    if (drag && (drag.active || (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx) * 1.2))) {
      drag.active = true;
      setSwipeOffsetX(0);
      const sweepSpanPx = Math.max(180, drag.containerHeight * 0.52);
      const delta = (-dy / sweepSpanPx) * 80;
      const nextRaw = Math.max(20, Math.min(100, drag.startBrightness + delta));
      drag.currentBrightness = nextRaw;
      applyFluidBrightness(nextRaw, drag.side);
      return;
    }

    if (!isVertical && comicZoom <= 1 && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      const clamped = Math.max(-56, Math.min(56, dx * 0.35));
      setSwipeOffsetX(clamped);
    }
  };

  const handleTouchCancel = () => {
    cancelPendingPageTurn();
    clearLongPressTimer();
    pinchRef.current = null;
    if (brightnessDragRef.current?.active) {
      commitFinalBrightness(brightnessDragRef.current.currentBrightness);
    }
    brightnessDragRef.current = null;
    touchStartX.current = null;
    touchStartY.current = null;
    setSwipeOffsetX(0);
  };

  const getHighlightAtTarget = useCallback(
    (target: EventTarget | null): BookHighlight | null => {
      const hlEl = (target as HTMLElement | null)?.closest('[data-highlight-id]') as HTMLElement | null;
      const hlId = hlEl?.dataset.highlightId;
      if (!hlId) return null;
      return highlights.find((h) => h.id === hlId) ?? null;
    },
    [highlights]
  );

  const openHighlightPopoverForTarget = useCallback(
    (target: EventTarget | null): boolean => {
      const hlEl = (target as HTMLElement | null)?.closest('[data-highlight-id]') as HTMLElement | null;
      const hlId = hlEl?.dataset.highlightId;
      if (!hlId) return false;
      const hl = highlights.find((h) => h.id === hlId);
      if (!hl) return false;
      const r = hlEl!.getBoundingClientRect();
      const wordEl = (target as HTMLElement | null)?.closest('[data-dict-word]') as HTMLElement | null;
      const wr = wordEl?.getBoundingClientRect();
      setDictLookup(null);
      setSelectionMenu(null);
      setHighlightPopover({
        highlightId: hl.id,
        rect: { top: r.top, bottom: r.bottom, left: r.left },
        noteDraft: hl.note ?? '',
        clickedWord: wordEl?.dataset.dictWord,
        clickedWordRect: wr
          ? { top: wr.top, bottom: wr.bottom, left: wr.left, width: wr.width }
          : undefined,
      });
      triggerHaptic('tap', hapticsEnabled);
      return true;
    },
    [highlights, hapticsEnabled]
  );

  const evaluateTextSelection = useCallback(() => {
    if (isComic || anyReaderOverlayOpen && !selectionMenu) return;
    if (typeof window === 'undefined') return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setSelectionMenu((prev) => (prev?.noteMode ? prev : null));
      return;
    }
    const canvas = mainCanvasRef.current;
    if (!canvas) return;
    if (!canvas.contains(sel.anchorNode) || !canvas.contains(sel.focusNode)) {
      return;
    }
    const anchorEl =
      sel.anchorNode instanceof HTMLElement ? sel.anchorNode : sel.anchorNode?.parentElement;
    if (
      anchorEl?.closest('[data-brightness-margin]') ||
      anchorEl?.closest('[data-reader-popover]')
    ) {
      return;
    }
    const rawText = sel.toString().replace(/\s+/g, ' ').trim();
    if (rawText.length < 2 || rawText.length > 600) {
      setSelectionMenu(null);
      return;
    }
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;

    // Índice y capítulo del bloque seleccionado, no de la página que abrió el
    // pliego: en dos columnas la columna derecha es `pageIndex + 1` y puede ser
    // de otro capítulo (un subrayado guardado con el índice de la izquierda
    // saltaba una página antes y se etiquetaba con el capítulo equivocado).
    const pageEl = anchorEl?.closest('[data-page-index]');
    const parsedPage = pageEl ? Number(pageEl.getAttribute('data-page-index')) : NaN;
    const selectedPageIndex =
      Number.isInteger(parsedPage) && parsedPage >= 0 && parsedPage < pages.length
        ? parsedPage
        : pageIndex;
    const sectionChapter = anchorEl?.closest('[data-chapter-title]')?.getAttribute('data-chapter-title');
    const chapterTitle =
      sectionChapter ||
      (!isComic ? pages[selectedPageIndex]?.chapterTitle : undefined) ||
      book.title;

    setDictLookup(null);
    setHighlightPopover(null);
    setSelectionMenu((prev) => ({
      text: rawText,
      rect: { top: rect.top, bottom: rect.bottom, left: rect.left },
      chapterTitle,
      pageIndex: selectedPageIndex,
      noteMode: prev?.text === rawText ? prev.noteMode : false,
      noteDraft: prev?.text === rawText ? prev.noteDraft : '',
      selectedColor: prev?.selectedColor ?? 'amber',
    }));
  }, [isComic, anyReaderOverlayOpen, selectionMenu, pages, pageIndex, book.title]);

  useEffect(() => {
    if (isComic) return;
    const handleSelectionChange = () => {
      if (selectionDebounceRef.current !== null) {
        window.clearTimeout(selectionDebounceRef.current);
      }
      selectionDebounceRef.current = window.setTimeout(() => {
        selectionDebounceRef.current = null;
        evaluateTextSelection();
      }, 180);
    };
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', handleSelectionChange);
      if (selectionDebounceRef.current !== null) {
        window.clearTimeout(selectionDebounceRef.current);
      }
    };
  }, [isComic, evaluateTextSelection]);

  const handleTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    clearLongPressTimer();
    if (pinchRef.current) {
      // Mientras quede un dedo no se decide nada: el pellizco no es un toque.
      if (e.touches.length < 2) {
        pinchRef.current = null;
        lastTouchEndTime.current = Date.now();
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 350);
      }
      return;
    }
    if (brightnessDragRef.current?.active) {
      commitFinalBrightness(brightnessDragRef.current.currentBrightness);
      brightnessDragRef.current = null;
      touchStartX.current = null;
      touchStartY.current = null;
      setSwipeOffsetX(0);
      lastTouchEndTime.current = Date.now();
      return;
    }
    brightnessDragRef.current = null;

    if (touchStartX.current === null || touchStartY.current === null) return;
    const endX = e.changedTouches[0].clientX;
    const endY = e.changedTouches[0].clientY;
    const dx = endX - touchStartX.current;
    const dy = endY - touchStartY.current;
    const elapsed = Math.max(1, Date.now() - touchStartTime.current);

    touchStartX.current = null;
    touchStartY.current = null;
    setSwipeOffsetX(0);
    lastTouchEndTime.current = Date.now();

    if (typeof window !== 'undefined' && window.getSelection()?.toString().trim()) {
      window.setTimeout(evaluateTextSelection, 60);
      return;
    }

    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }

    // 1. Horizontal swipe gesture in horizontal mode
    if (!isVertical && comicZoom <= 1) {
      const velocity = Math.abs(dx) / elapsed;
      const isHorizontalSwipe =
        (Math.abs(dx) > 44 || (Math.abs(dx) > 24 && velocity > 0.35)) &&
        Math.abs(dx) > Math.abs(dy) * 1.25;

      if (isHorizontalSwipe) {
        if (dx < 0) goNext();
        else goPrev();
        lastCenterTap.current = null;
        return;
      }
    }

    // 2. Tap gesture handling (no significant movement)
    if (Math.abs(dx) <= 14 && Math.abs(dy) <= 14) {
      if (selectionMenu || highlightPopover) {
        setSelectionMenu(null);
        setHighlightPopover(null);
        window.getSelection()?.removeAllRanges();
        lastCenterTap.current = null;
        return;
      }
      if (!isComic && getHighlightAtTarget(e.target)) {
        lastCenterTap.current = null;
        openHighlightPopoverForTarget(e.target);
        return;
      }
      if (!isComic && settings.quickLookup) {
        const wordEl = (e.target as HTMLElement | null)?.closest('[data-dict-word]') as HTMLElement | null;
        if (wordEl) {
          lastCenterTap.current = null;
          openDictionaryForElement(wordEl);
          return;
        }
      }

      const rect = e.currentTarget.getBoundingClientRect();
      const xRatio = (endX - rect.left) / rect.width;
      const now = Date.now();
      const doubled = matchesPreviousTap(endX, endY);

      if (!isVertical && comicZoom <= 1 && (xRatio < 0.24 || xRatio > 0.76)) {
        if (doubled) {
          lastCenterTap.current = null;
          toggleReadingControls();
          return;
        }
        lastCenterTap.current = { time: now, x: endX, y: endY };
        schedulePageTurn(() => (xRatio < 0.24 ? goPrev() : goNext()));
        return;
      }

      // Focus Mode: single tap in center toggles UI bars; Standard Mode: double-tap toggles HUD
      if (focusMode) {
        if (xRatio >= 0.2 && xRatio <= 0.8) {
          lastCenterTap.current = null;
          toggleReadingControls();
        }
        return;
      }

      if (doubled) {
        lastCenterTap.current = null;
        toggleReadingControls();
      } else {
        lastCenterTap.current = { time: now, x: endX, y: endY };
      }
    }
  };

  // Mouse long-press + desktop margin brightness drag support
  const handleMouseDown = (e: React.MouseEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    mouseDownPosRef.current = { x: e.clientX, y: e.clientY };
    scheduleLongPress(e.target);

    const rect = e.currentTarget.getBoundingClientRect();
    const side = getMarginSide(e.clientX, rect);
    if (!side) return;

    mouseBrightnessCleanupRef.current?.();
    const startX = e.clientX;
    const startY = e.clientY;
    const startBrightness = settings.brightness;
    const containerHeight = rect.height || window.innerHeight || 640;
    let active = false;
    let currentBrightness = startBrightness;

    const onWindowMouseMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!active) {
        if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx) * 1.25) {
          active = true;
          clearLongPressTimer();
          window.getSelection()?.removeAllRanges();
        } else {
          return;
        }
      }
      const sweepSpanPx = Math.max(180, containerHeight * 0.52);
      const delta = (-dy / sweepSpanPx) * 80;
      currentBrightness = Math.max(20, Math.min(100, startBrightness + delta));
      applyFluidBrightness(currentBrightness, side);
    };

    const cleanup = () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
      window.removeEventListener('blur', onWindowMouseUp);
      mouseBrightnessCleanupRef.current = null;
    };

    const onWindowMouseUp = () => {
      if (active) {
        commitFinalBrightness(currentBrightness);
        suppressNextClickRef.current = true;
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 140);
      }
      cleanup();
    };

    mouseBrightnessCleanupRef.current = cleanup;
    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
    window.addEventListener('blur', onWindowMouseUp);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    if (!mouseDownPosRef.current) return;
    if (
      Math.hypot(
        e.clientX - mouseDownPosRef.current.x,
        e.clientY - mouseDownPosRef.current.y
      ) > 8
    ) {
      clearLongPressTimer();
    }
  };

  const handleMouseUp = () => {
    clearLongPressTimer();
    mouseDownPosRef.current = null;
    window.setTimeout(evaluateTextSelection, 40);
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLElement>) => {
    if (typeof window !== 'undefined' && window.getSelection()?.toString().trim()) {
      return;
    }
    const wordEl = (e.target as HTMLElement | null)?.closest('[data-dict-word]') as HTMLElement | null;
    if (wordEl) {
      e.preventDefault();
      clearLongPressTimer();
      openDictionaryForElement(wordEl);
    }
  };

  const handleCanvasTap = (e: React.MouseEvent<HTMLElement>) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    if (Date.now() - lastTouchEndTime.current < 450) return;
    if (typeof window !== 'undefined' && window.getSelection()?.toString().trim()) return;
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    if (brightnessPopoverOpen) {
      setBrightnessPopoverOpen(false);
    }
    if (selectionMenu || highlightPopover) {
      setSelectionMenu(null);
      setHighlightPopover(null);
      window.getSelection()?.removeAllRanges();
      return;
    }
    if (quickAaOpen) {
      setQuickAaOpen(false);
      return;
    }
    if (!isComic && getHighlightAtTarget(e.target)) {
      openHighlightPopoverForTarget(e.target);
      return;
    }
    if (!isComic && settings.quickLookup) {
      const wordEl = (e.target as HTMLElement | null)?.closest('[data-dict-word]') as HTMLElement | null;
      if (wordEl) {
        openDictionaryForElement(wordEl);
        return;
      }
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const xRatio = (e.clientX - rect.left) / rect.width;

    if (isVertical || comicZoom > 1) {
      if (focusMode && xRatio >= 0.2 && xRatio <= 0.8) {
        triggerHaptic('toggle', hapticsEnabled);
        setBrightnessPopoverOpen(false);
        setHudVisible((v) => !v);
      }
      return;
    }

    if (xRatio < 0.24) {
      schedulePageTurn(goPrev);
    } else if (xRatio > 0.76) {
      schedulePageTurn(goNext);
    } else if (focusMode) {
      triggerHaptic('toggle', hapticsEnabled);
      setBrightnessPopoverOpen(false);
      setHudVisible((v) => !v);
    }
  };

  const handleCanvasDoubleClick = () => {
    if (focusMode) return;
    if (suppressNextClickRef.current) return;
    if (Date.now() - lastTouchEndTime.current < 450) return;
    // El doble clic siempre muestra u oculta las barras; si el primer clic
    // había dejado un cambio de página en espera, se descarta.
    cancelPendingPageTurn();
    toggleReadingControls();
  };

  const handleSaveCustomDefinition = useCallback((key: string, entry: DictionaryEntry) => {
    setCustomGlossary((prev) => {
      const next = { ...prev, [key]: entry };
      try {
        localStorage.setItem(CUSTOM_GLOSSARY_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const themeToken = THEME_TOKENS[settings.theme];
  const ui = getUIStrings(settings.uiLanguage ?? 'en');
  const fontMeta = FONT_FAMILY_META[settings.fontFamily];
  const currentBookmarked = bookmarks.some((b) => b.pageIndex === pageIndex);
  const progressPct = Math.round(((pageIndex + 1) / Math.max(1, totalPages)) * 100);

  const leftPage = !isComic ? pages[pageIndex] : null;
  const rightPage = !isComic && effectiveColumns === 2 ? pages[pageIndex + 1] ?? null : null;

  const leftComic = isComic ? book.comicPages![pageIndex] : null;
  const rightComic =
    isComic && effectiveColumns === 2 ? book.comicPages![pageIndex + 1] ?? null : null;

  // En un pliego que mezcla dos capítulos la cabecera nombra los dos: quedarse
  // con el de la página izquierda dejaba la columna derecha sin identificar.
  const currentChapterLabel = isComic
    ? leftComic?.title ?? book.title
    : rightPage && rightPage.chapterTitle !== leftPage?.chapterTitle
      ? `${leftPage?.chapterTitle ?? book.title} · ${rightPage.chapterTitle}`
      : leftPage?.chapterTitle ?? book.title;

  const readingTimeLabel = useMemo(() => {
    let minutes: number;
    if (isComic) {
      minutes = Math.ceil(Math.max(1, totalPages - pageIndex) * 1.5);
    } else {
      let words = 0;
      for (let p = pageIndex; p < pages.length; p++) {
        for (const block of pages[p].blocks) {
          if (block.text) words += block.text.trim().split(/\s+/).filter(Boolean).length;
        }
      }
      minutes = Math.ceil(Math.max(1, words) / 220);
    }
    if (minutes < 1) return ui.rdrTimeLessThanMinute;
    if (minutes < 60) return fill(ui.rdrTimeMinutes, { count: minutes });
    return fill(ui.rdrTimeHours, {
      hours: Math.floor(minutes / 60),
      minutes: minutes % 60,
    });
  }, [isComic, totalPages, pageIndex, pages, ui]);

  const timeLeftLabel = fill(ui.rdrTimeLeft, { time: readingTimeLabel });

  const cycleQuickTheme = () => {
    triggerHaptic('toggle', hapticsEnabled);
    if (isComic) {
      onUpdateSettings({ theme: settings.theme === 'color' ? 'eink' : 'color' });
    } else {
      onUpdateSettings({ theme: settings.theme === 'night' ? 'eink' : 'night' });
    }
  };

  const renderInteractiveText = (text: string, prefix: string, chapterTitle?: string) => {
    const highlightRanges: Array<{ start: number; end: number; hl: BookHighlight }> = [];
    if (highlights.length > 0 && text.length > 0) {
      const lowerText = text.toLowerCase();
      for (const hl of highlights) {
        if (chapterTitle && hl.chapterTitle && hl.chapterTitle !== chapterTitle) continue;
        const needle = hl.selectedText.trim();
        if (needle.length < 2) continue;
        let idx = text.indexOf(needle);
        if (idx === -1) {
          idx = lowerText.indexOf(needle.toLowerCase());
        }
        if (idx !== -1) {
          const end = idx + needle.length;
          const overlaps = highlightRanges.some((r) => idx < r.end && end > r.start);
          if (!overlaps) {
            highlightRanges.push({ start: idx, end, hl });
          }
        }
      }
    }

    const searchRanges: Array<{ start: number; end: number }> = [];
    if (searchBarOpen && normalizedSearchQuery.length >= 2 && text.length > 0) {
      const lowerText = text.toLowerCase();
      const lowerNeedle = normalizedSearchQuery.toLowerCase();
      let pos = 0;
      while (pos < lowerText.length) {
        const idx = lowerText.indexOf(lowerNeedle, pos);
        if (idx === -1) break;
        searchRanges.push({ start: idx, end: idx + lowerNeedle.length });
        pos = idx + lowerNeedle.length;
      }
    }

    const startedSearchRanges = new Set<number>();
    const tokens = text.split(/(\s+)/);
    let cursor = 0;

    return tokens.map((token, i) => {
      const start = cursor;
      const end = cursor + token.length;
      cursor = end;
      if (!token) return null;

      const matchedHl =
        highlightRanges.find((r) => start < r.end && end > r.start)?.hl ?? null;
      const matchedSearchIdx = searchRanges.findIndex((r) => start < r.end && end > r.start);
      const isSearchHit = matchedSearchIdx !== -1;
      const isSpaceOrPunct = /^\s+$/.test(token) || !/\p{L}/u.test(token);

      if (isSpaceOrPunct) {
        if (!matchedHl && !isSearchHit) {
          return <React.Fragment key={`${prefix}-${i}`}>{token}</React.Fragment>;
        }
        const hlMeta = matchedHl ? HIGHLIGHT_COLOR_MAP[matchedHl.color] : null;
        return (
          <span
            key={`${prefix}-${i}`}
            data-highlight-id={matchedHl?.id}
            className={
              isSearchHit
                ? 'bg-[#B45309]/35'
                : hlMeta
                ? `${hlMeta.bgClass} ${matchedHl?.note ? hlMeta.borderClass : ''}`
                : undefined
            }
          >
            {token}
          </span>
        );
      }

      let isSearchMatchStart = false;
      if (isSearchHit && !startedSearchRanges.has(matchedSearchIdx)) {
        startedSearchRanges.add(matchedSearchIdx);
        isSearchMatchStart = true;
      }

      const uid = `${prefix}-${i}`;
      const isDictHighlighted = dictLookup?.uid === uid;
      const hlMeta = matchedHl ? HIGHLIGHT_COLOR_MAP[matchedHl.color] : null;

      let bgClass = '';
      if (isDictHighlighted) {
        bgClass = `${themeToken.accentBgClass} rounded px-0.5`;
      } else if (isSearchHit) {
        bgClass = 'bg-[#B45309]/35 ring-1 ring-[#B45309] rounded-xs font-medium';
      } else if (hlMeta) {
        bgClass = `${hlMeta.bgClass} ${matchedHl?.note ? hlMeta.borderClass : ''} cursor-pointer`;
      }

      return (
        <span
          key={uid}
          data-dict-word={token}
          data-dict-uid={uid}
          data-highlight-id={matchedHl?.id}
          data-search-match={isSearchHit ? 'true' : undefined}
          data-search-match-start={isSearchMatchStart ? 'true' : undefined}
          className={`transition-colors ${bgClass || 'rounded'} ${
            !isDictHighlighted && !matchedHl && settings.quickLookup
              ? 'cursor-pointer hover:underline decoration-dotted underline-offset-4'
              : ''
          }`}
        >
          {token}
        </span>
      );
    });
  };

  const activeSpeechBlockKey =
    ttsStatus !== 'idle' ? speechSegments[ttsSegmentIndex]?.blockKey ?? null : null;

  const renderBlock = (
    block: ContentBlock,
    bIdx: number,
    prefix: string,
    speechBlockId: string,
    chapterTitle?: string
  ) => {
    const isSpokenBlock = activeSpeechBlockKey === speechBlockId;
    const speechHighlightClass = isSpokenBlock
      ? `${themeToken.surfaceClass} ring-1 ring-[#B45309]/50 rounded-xl px-2 py-1 transition-colors`
      : 'transition-colors';
    // El capítulo sale de la página: una página pertenece a un solo capítulo,
    // tanto en el modo paginado como en el vertical y los cómics.
    const blockChapter = chapterTitle;

    if (block.type === 'heading') {
      return (
        <h2
          key={bIdx}
          data-speech-id={speechBlockId}
          className={`font-bold tracking-tight text-left ${speechHighlightClass}`}
          style={{
            fontSize: `${Math.round(settings.fontSize * READING_HEADING.scale)}px`,
            lineHeight: READING_HEADING.lineHeight,
            marginBottom: `${READING_HEADING.marginBottom}px`,
          }}
        >
          {renderInteractiveText(block.text ?? '', `${prefix}-h-${bIdx}`, blockChapter)}
        </h2>
      );
    }
    if (block.type === 'quote') {
      return (
        <blockquote
          key={bIdx}
          data-speech-id={speechBlockId}
          className={`italic px-4 py-3 rounded-xl ${themeToken.surfaceClass} text-left ${
            isSpokenBlock ? 'ring-1 ring-[#B45309]/60' : ''
          }`}
        >
          {renderInteractiveText(block.text ?? '', `${prefix}-q-${bIdx}`, blockChapter)}
        </blockquote>
      );
    }
    if (block.type === 'image' && block.src) {
      return (
        <figure key={bIdx} data-speech-id={speechBlockId} className={`my-2 space-y-2 text-left ${speechHighlightClass}`}>
          <div className={`rounded-xl overflow-hidden border ${themeToken.borderClass}`}>
            <BookCoverImage
              src={block.src}
              alt={block.caption ?? book.title}
              title={book.title}
              filterStyle={themeToken.imageFilter}
              className="w-full object-contain mx-auto transition-all duration-200"
              // El tope sale de `READING_IMAGE`, que es lo mismo que reserva el
              // paginador: pintar y paginar no pueden discrepar.
              imgStyle={{ maxHeight: `${READING_IMAGE.maxViewportVh}vh` }}
            />
          </div>
          {block.caption && (
            <figcaption className={`text-xs leading-snug ${themeToken.mutedClass}`}>
              {block.caption}
            </figcaption>
          )}
        </figure>
      );
    }
    return (
      <p key={bIdx} data-speech-id={speechBlockId} className={speechHighlightClass}>
        {renderInteractiveText(block.text ?? '', `${prefix}-p-${bIdx}`, blockChapter)}
      </p>
    );
  };

  return (
    <div
      className={`fixed inset-0 flex flex-col select-none overflow-hidden transition-colors duration-200 ${themeToken.bgClass} ${themeToken.inkClass} ${
        settings.theme === 'eink' || settings.theme === 'sepia' ? 'eink-paper-texture' : ''
      }`}
    >
      {/* Software Brightness & Warm Frontlight Overlay */}
      <div
        ref={brightnessOverlayRef}
        className="pointer-events-none fixed inset-0 z-40"
        style={{
          backgroundColor: `rgba(0, 0, 0, ${Math.max(0, (100 - settings.brightness) / 115)})`,
        }}
      />
      {settings.warmth > 0 && (
        <div
          className="pointer-events-none fixed inset-0 z-40 mix-blend-multiply"
          style={{
            backgroundColor: `rgba(245, 166, 35, ${settings.warmth / 190})`,
          }}
        />
      )}

      {/* Floating Margin Brightness Gesture Gauge HUD (Left or Right edge) */}
      {brightnessHud !== null && (
        <div
          aria-live="polite"
          className={`fixed ${
            brightnessHud.side === 'right' ? 'right-4' : 'left-4'
          } top-1/2 -translate-y-1/2 z-50 px-3 py-3 rounded-2xl border ${themeToken.borderClass} ${themeToken.bgClass} shadow-xl flex flex-col items-center gap-2 text-xs font-semibold tabular-nums pointer-events-none`}
        >
          <SunMedium className="w-4 h-4 text-[#B45309]" />
          <div className={`w-2 h-28 rounded-full ${themeToken.surfaceClass} overflow-hidden flex items-end border ${themeToken.borderClass}`}>
            <div
              className="w-full rounded-full bg-[#B45309]"
              style={{
                height: `${Math.max(4, Math.round(((brightnessHud.value - 20) / 80) * 100))}%`,
              }}
            />
          </div>
          <span>{brightnessHud.value}%</span>
        </div>
      )}

      {/* Top Reader HUD */}
      <header
        className={`fixed top-0 left-0 right-0 z-30 pt-safe safe-x border-b ${themeToken.borderClass} ${themeToken.barClass} transition-all duration-200 ${
          hudVisible ? 'translate-y-0 opacity-100' : '-translate-y-full opacity-0 pointer-events-none'
        }`}
      >
        <div className="max-w-7xl mx-auto h-13 px-2 sm:px-6 flex items-center justify-between gap-1.5 sm:gap-2">
          <div className="flex items-center gap-0.5 sm:gap-1 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('tap', hapticsEnabled);
                onBackToLibrary();
              }}
              aria-label={ui.rdrBack}
              className="min-w-[40px] sm:min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-current/5 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('tap', hapticsEnabled);
                setTocOpen(true);
              }}
              aria-label={ui.rdrToc}
              className="min-w-[40px] sm:min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-current/5 cursor-pointer shrink-0"
            >
              <List className="w-5 h-5" />
            </button>
            <span className="text-sm font-medium truncate ml-1">{book.title}</span>
          </div>

          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            {isComic && !isVertical && (
              <div className="hidden sm:flex items-center gap-1 mr-1">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('tap', hapticsEnabled);
                    setComicZoom((z) => Math.max(1, Number((z - 0.3).toFixed(2))));
                  }}
                  aria-label={ui.rdrZoomOut}
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg hover:bg-current/5 cursor-pointer"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="text-xs tabular-nums w-10 text-center">
                  {Math.round(comicZoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('tap', hapticsEnabled);
                    setComicZoom((z) => Math.min(COMIC_MAX_ZOOM, Number((z + 0.3).toFixed(2))));
                  }}
                  aria-label={ui.rdrZoomIn}
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg hover:bg-current/5 cursor-pointer"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Direct Scroll Direction Toggle (Horizontal <-> Vertical) on sm+ (mobile lives in bottom HUD) */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic('toggle', hapticsEnabled);
                if (ttsStatus !== 'idle') handleTtsStop();
                onUpdateSettings({
                  scrollDirection: isVertical ? 'horizontal' : 'vertical',
                });
              }}
              aria-label={
                isVertical ? ui.rdrToHorizontal : ui.rdrToVertical
              }
              title={isVertical ? ui.rdrToHorizontal : ui.rdrToVertical}
              className="hidden sm:flex min-w-[44px] min-h-[44px] px-2 items-center justify-center gap-1 rounded-xl hover:bg-current/5 cursor-pointer text-xs font-medium"
            >
              {/* Muestra el modo al que lleva el toque, no el actual. */}
              {isVertical ? (
                <MoveHorizontal className="w-4 h-4 shrink-0" />
              ) : (
                <MoveVertical className="w-4 h-4 shrink-0" />
              )}
              <span className="hidden lg:inline whitespace-nowrap">
                {isVertical ? ui.rdrHorizontalShort : ui.rdrVerticalShort}
              </span>
            </button>

            {/* In-Book Search Trigger */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic('tap', hapticsEnabled);
                setBrightnessPopoverOpen(false);
                setTtsBarOpen(false);
                setSearchBarOpen((open) => {
                  const next = !open;
                  if (next) {
                    window.setTimeout(() => {
                      searchInputRef.current?.focus();
                    }, 40);
                  }
                  return next;
                });
              }}
              aria-label={ui.rdrSearchInBook}
              aria-expanded={searchBarOpen}
              className={`min-w-[36px] sm:min-w-[44px] min-h-[44px] px-1.5 sm:px-2 flex items-center justify-center gap-1 rounded-xl cursor-pointer text-xs font-medium ${
                searchBarOpen ? themeToken.accentBgClass : 'hover:bg-current/5'
              }`}
            >
              <Search className="w-4 h-4 shrink-0" />
              <span className="hidden xl:inline whitespace-nowrap">{ui.rdrSearch}</span>
            </button>

            {/* Quick Lookup Switch (instant tap-to-define) */}
            {!isComic && (
              <button
                type="button"
                role="switch"
                aria-checked={settings.quickLookup}
                aria-label={ui.rdrQuickLookup}
                title={
                  settings.quickLookup
                    ? ui.rdrQuickLookupOn
                    : ui.rdrQuickLookupOff
                }
                onClick={() => {
                  triggerHaptic('toggle', hapticsEnabled);
                  const next = !settings.quickLookup;
                  if (!next) setDictLookup(null);
                  onUpdateSettings({ quickLookup: next });
                  // En el teléfono no caben la etiqueta ni el interruptor: un
                  // aviso breve dice en qué estado quedó.
                  setQuickLookupNotice(next ? ui.rdrQuickLookupOn : ui.rdrQuickLookupOff);
                  if (quickLookupNoticeTimerRef.current !== null) {
                    window.clearTimeout(quickLookupNoticeTimerRef.current);
                  }
                  quickLookupNoticeTimerRef.current = window.setTimeout(() => {
                    quickLookupNoticeTimerRef.current = null;
                    setQuickLookupNotice(null);
                  }, 2800);
                }}
                className={`min-w-[36px] sm:min-w-[44px] min-h-[44px] px-1.5 sm:px-2 flex items-center justify-center gap-1.5 rounded-xl border cursor-pointer text-xs font-medium transition-colors ${
                  settings.quickLookup
                    ? `${themeToken.accentBgClass} border-transparent`
                    : `${themeToken.borderClass} hover:bg-current/5`
                }`}
              >
                <BookOpenCheck className="w-4 h-4 shrink-0" />
                <span className="hidden md:inline whitespace-nowrap">{ui.rdrQuickLookup}</span>
                <span
                  aria-hidden="true"
                  className={`hidden sm:flex w-7 h-4 rounded-full p-0.5 transition-colors items-center shrink-0 ${
                    settings.quickLookup ? 'bg-black/25 justify-end' : 'bg-current/20 justify-start'
                  }`}
                >
                  <span className="w-3 h-3 rounded-full bg-current shadow-xs" />
                </span>
              </button>
            )}

            {/* Read Aloud (Web Speech API) Trigger */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic('tap', hapticsEnabled);
                setBrightnessPopoverOpen(false);
                setSearchBarOpen(false);
                setTtsBarOpen((o) => !o);
              }}
              aria-label={ui.rdrReadAloud}
              aria-expanded={ttsBarOpen}
              className={`min-w-[36px] sm:min-w-[44px] min-h-[44px] px-1.5 sm:px-2 flex items-center justify-center gap-1 rounded-xl cursor-pointer text-xs font-medium tabular-nums ${
                ttsBarOpen || ttsStatus !== 'idle'
                  ? themeToken.accentBgClass
                  : 'hover:bg-current/5'
              }`}
            >
              <Headphones className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline whitespace-nowrap">
                {ttsStatus === 'playing'
                  ? `${speechRate.toFixed(2).replace(/\.00$/, '')}x`
                  : ui.rdrVoiceShort}
              </span>
            </button>

            {/* Direct Brightness Control Trigger */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic('tap', hapticsEnabled);
                setTtsBarOpen(false);
                setSearchBarOpen(false);
                setBrightnessPopoverOpen((o) => !o);
              }}
              aria-label={ui.rdrBrightnessControl}
              aria-expanded={brightnessPopoverOpen}
              className={`min-w-[36px] sm:min-w-[44px] min-h-[44px] px-1.5 sm:px-2 flex items-center justify-center gap-1 rounded-xl cursor-pointer text-xs font-medium tabular-nums ${
                brightnessPopoverOpen ? themeToken.accentBgClass : 'hover:bg-current/5'
              }`}
            >
              <SunMedium className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{settings.brightness}%</span>
            </button>

            <button
              type="button"
              onClick={cycleQuickTheme}
              aria-label={isComic ? ui.rdrToggleColorInk : ui.rdrToggleDayNight}
              className="min-w-[40px] sm:min-w-[44px] min-h-[44px] px-2 flex items-center justify-center gap-1.5 rounded-xl hover:bg-current/5 cursor-pointer text-xs font-medium"
            >
              {isComic ? (
                <>
                  <Palette className="w-4 h-4" />
                  <span className="hidden sm:inline">
                    {settings.theme === 'color' ? ui.rdrColor : ui.rdrInk}
                  </span>
                </>
              ) : settings.theme === 'night' ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={toggleImmersiveFullscreen}
              aria-label={isFullscreen || !hudVisible ? ui.rdrExitFullscreen : ui.rdrFullscreen}
              title={ui.rdrFullscreenHint}
              className="hidden sm:flex min-w-[44px] min-h-[44px] items-center justify-center rounded-xl hover:bg-current/5 cursor-pointer"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('toggle', hapticsEnabled);
                onToggleBookmark(pageIndex, currentChapterLabel);
              }}
              aria-label={currentBookmarked ? ui.rdrRemoveBookmark : ui.rdrSaveBookmark}
              className="hidden sm:flex min-w-[44px] min-h-[44px] items-center justify-center rounded-xl hover:bg-current/5 cursor-pointer"
            >
              <BookmarkIcon
                className="w-4 h-4"
                fill={currentBookmarked ? 'currentColor' : 'none'}
              />
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('tap', hapticsEnabled);
                setBrightnessPopoverOpen(false);
                setTtsBarOpen(false);
                setTypographyOpen(false);
                setQuickAaOpen((open) => !open);
              }}
              aria-label={ui.rdrTypography}
              aria-expanded={quickAaOpen}
              className={`min-w-[40px] sm:min-w-[44px] min-h-[44px] px-2 sm:px-3 flex items-center justify-center gap-1.5 rounded-xl border ${themeToken.borderClass} hover:bg-current/5 cursor-pointer text-xs font-semibold ${
                quickAaOpen ? themeToken.accentBgClass : ''
              }`}
            >
              <Type className="w-4 h-4" />
              <span className="hidden sm:inline">Aa</span>
            </button>
          </div>
        </div>

        {/* Web Speech API Read Aloud Floating Bar */}
        {ttsBarOpen && hudVisible && (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`border-t ${themeToken.borderClass} ${themeToken.bgClass} px-4 py-3 max-h-[55vh] overflow-y-auto`}
          >
            {!speechSupported ? (
              <div className="max-w-2xl mx-auto flex items-center justify-between gap-3 text-xs">
                <span>
                  {ui.rdrNoSpeechSupport}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('tap', hapticsEnabled);
                    setTtsBarOpen(false);
                  }}
                  aria-label={ui.rdrCloseTtsPanel}
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-current/5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="max-w-2xl mx-auto space-y-3">
                {/* Transport Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleTtsSkip(-1)}
                      disabled={speechSegments.length === 0}
                      aria-label={ui.rdrPrevSegment}
                      className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border ${themeToken.borderClass} hover:bg-current/5 disabled:opacity-35 cursor-pointer`}
                    >
                      <SkipBack className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={handleTtsPlayPause}
                      disabled={speechSegments.length === 0}
                      className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${themeToken.accentBgClass}`}
                    >
                      {ttsStatus === 'playing' ? (
                        <>
                          <Pause className="w-4 h-4 shrink-0" />
                          <span>{ui.rdrPause}</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-4 h-4 shrink-0" />
                          <span>{ttsStatus === 'paused' ? ui.rdrResume : ui.rdrPlayAloud}</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleTtsStop}
                      disabled={ttsStatus === 'idle'}
                      aria-label={ui.rdrStopAloud}
                      className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border ${themeToken.borderClass} hover:bg-current/5 disabled:opacity-35 cursor-pointer`}
                    >
                      <Square className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleTtsSkip(1)}
                      disabled={speechSegments.length === 0}
                      aria-label={ui.rdrNextSegment}
                      className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border ${themeToken.borderClass} hover:bg-current/5 disabled:opacity-35 cursor-pointer`}
                    >
                      <SkipForward className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2 ml-auto">
                    <span className={`text-xs tabular-nums ${themeToken.mutedClass}`}>
                      {speechSegments.length === 0
                        ? ui.rdrNoNarratable
                        : ttsFinishedNotice
                        ? ui.rdrFinished
                        : ttsStatus === 'playing' && !ttsEngineSpeaking
                        ? ui.rdrPreparing
                        : ttsStatus === 'idle'
                        ? fill(ui.rdrReady, { lang: inferredSpeechLang })
                        : fill(ui.rdrSegment, { index: ttsSegmentIndex + 1, total: speechSegments.length })}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('tap', hapticsEnabled);
                        setTtsBarOpen(false);
                      }}
                      aria-label={ui.rdrHideVoice}
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-current/5 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {ttsError && (
                  <div
                    role="alert"
                    className={`px-3 py-2 rounded-xl border ${themeToken.borderClass} ${themeToken.surfaceClass} flex items-center gap-2 text-xs`}
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 text-[#B45309]" />
                    <span>{ttsError}</span>
                  </div>
                )}

                {/* Speed Slider & Quick Speed Presets */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 flex-1">
                    <span className="text-xs font-medium shrink-0">{ui.rdrSpeed}</span>
                    <button
                      type="button"
                      onClick={() => handleSpeechRateChange(speechRate - 0.1)}
                      aria-label={ui.rdrSlower}
                      className={`min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border ${themeToken.borderClass} hover:bg-current/5 cursor-pointer`}
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="range"
                      min={0.5}
                      max={2.5}
                      step={0.05}
                      value={speechRate}
                      onChange={(e) => handleSpeechRateChange(Number(e.target.value))}
                      aria-label={ui.rdrSpeedAria}
                      className="flex-1 h-2 accent-[#B45309] cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() => handleSpeechRateChange(speechRate + 0.1)}
                      aria-label={ui.rdrFaster}
                      className={`min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border ${themeToken.borderClass} hover:bg-current/5 cursor-pointer`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs tabular-nums font-semibold w-12 text-right">
                      {speechRate.toFixed(2).replace(/\.00$/, '')}x
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {[0.75, 1, 1.25, 1.5, 2].map((preset) => {
                      const active = Math.abs(speechRate - preset) < 0.03;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => handleSpeechRateChange(preset)}
                          className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium tabular-nums border cursor-pointer ${
                            active
                              ? `${themeToken.accentBgClass} border-transparent`
                              : `${themeToken.borderClass} opacity-80 hover:opacity-100`
                          }`}
                        >
                          {preset}x
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Voice Selector (when device/browser exposes voices) */}
                {availableVoices.length > 0 ? (
                  <div className="flex items-center gap-2 text-xs">
                    <span className={`shrink-0 ${themeToken.mutedClass}`}>{ui.rdrVoiceLabel}</span>
                    <select
                      value={selectedVoiceURI}
                      onChange={(e) => handleVoiceChange(e.target.value)}
                      aria-label={ui.rdrPickVoice}
                      className={`flex-1 max-w-md min-h-[38px] px-2.5 rounded-lg border ${themeToken.borderClass} ${themeToken.surfaceClass} text-xs focus:outline-none focus:ring-2 focus:ring-[#B45309]`}
                    >
                      <option value="auto">{fill(ui.rdrAutoVoice, { lang: inferredSpeechLang })}</option>
                      {availableVoices.map((v, idx) => {
                        const voiceOptionId = `${v.voiceURI}::${v.lang}::${idx}`;
                        return (
                          <option key={voiceOptionId} value={voiceOptionId}>
                            {v.name} ({v.lang})
                          </option>
                        );
                      })}
                    </select>
                  </div>
                ) : (
                  <p className={`text-[11px] ${themeToken.mutedClass}`}>
                    {fill(ui.rdrDefaultVoiceHint, { lang: inferredSpeechLang })}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* In-Book Search Floating Bar */}
        {searchBarOpen && hudVisible && (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`border-t ${themeToken.borderClass} ${themeToken.bgClass} px-3 sm:px-6 py-2.5`}
          >
            <div className="max-w-2xl mx-auto flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-55 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={bookSearchQuery}
                  onChange={(e) => setBookSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      jumpToSearchMatch(activeMatchIdx + (e.shiftKey ? -1 : 1));
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setSearchBarOpen(false);
                    }
                  }}
                  placeholder={ui.rdrSearchPlaceholder}
                  aria-label={ui.rdrSearchInBook}
                  className={`w-full min-h-[40px] pl-9 pr-3 rounded-xl border ${themeToken.borderClass} ${themeToken.surfaceClass} text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#B45309]`}
                />
              </div>

              {normalizedSearchQuery.length >= 2 && (
                <span className={`text-xs tabular-nums shrink-0 ${themeToken.mutedClass}`}>
                  {searchMatches.length > 0
                    ? `${activeMatchIdx + 1} / ${searchMatches.length}${searchMatches.length >= 400 ? '+' : ''}`
                    : ui.rdrNoResults}
                </span>
              )}

              <button
                type="button"
                disabled={searchMatches.length === 0}
                onClick={() => {
                  triggerHaptic('tap', hapticsEnabled);
                  jumpToSearchMatch(activeMatchIdx - 1);
                }}
                aria-label={ui.rdrPrevResult}
                className={`min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl border ${themeToken.borderClass} hover:bg-current/5 disabled:opacity-35 cursor-pointer`}
              >
                <ChevronUp className="w-4 h-4" />
              </button>

              <button
                type="button"
                disabled={searchMatches.length === 0}
                onClick={() => {
                  triggerHaptic('tap', hapticsEnabled);
                  jumpToSearchMatch(activeMatchIdx + 1);
                }}
                aria-label={ui.rdrNextResult}
                className={`min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl border ${themeToken.borderClass} hover:bg-current/5 disabled:opacity-35 cursor-pointer`}
              >
                <ChevronDown className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('tap', hapticsEnabled);
                  setSearchBarOpen(false);
                  setBookSearchQuery('');
                }}
                aria-label={ui.rdrCloseSearch}
                className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl hover:bg-current/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Direct Brightness & Warmth Floating Bar */}
        {brightnessPopoverOpen && hudVisible && (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`border-t ${themeToken.borderClass} ${themeToken.bgClass} px-4 py-3 max-h-[50vh] overflow-y-auto`}
          >
            <div className="max-w-xl mx-auto space-y-3">
              <div className="flex items-center gap-3">
                <SunMedium className="w-4 h-4 shrink-0 opacity-75" />
                <span className="text-xs font-medium w-14 shrink-0">{ui.rdrBrightness}</span>
                <input
                  type="range"
                  min={20}
                  max={100}
                  value={settings.brightness}
                  onChange={(e) => {
                    triggerHaptic('sliderTick', hapticsEnabled);
                    onUpdateSettings({ brightness: Number(e.target.value) });
                  }}
                  aria-label={ui.rdrBrightnessAria}
                  className="flex-1 h-2 accent-[#B45309] cursor-pointer"
                />
                <span className="text-xs tabular-nums font-semibold w-10 text-right">
                  {settings.brightness}%
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 flex-1">
                  <span className="w-4 shrink-0" />
                  <span className="text-xs font-medium w-14 shrink-0">{ui.rdrWarmth}</span>
                  <input
                    type="range"
                    min={0}
                    max={60}
                    value={settings.warmth}
                    onChange={(e) => {
                      triggerHaptic('sliderTick', hapticsEnabled);
                      onUpdateSettings({ warmth: Number(e.target.value) });
                    }}
                    aria-label={ui.rdrWarmthAria}
                    className="flex-1 h-2 accent-[#B45309] cursor-pointer"
                  />
                  <span className="text-xs tabular-nums font-semibold w-10 text-right">
                    {settings.warmth}%
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <span className={`text-[11px] ${themeToken.mutedClass}`}>
                  {ui.rdrBrightnessHint}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {[35, 70, 100].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        triggerHaptic('tap', hapticsEnabled);
                        onUpdateSettings({ brightness: preset });
                      }}
                      className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium tabular-nums border cursor-pointer ${
                        settings.brightness === preset
                          ? `${themeToken.accentBgClass} border-transparent`
                          : `${themeToken.borderClass} opacity-75`
                      }`}
                    >
                      {preset}%
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Estado de «Consulta rápida» donde no caben etiqueta ni interruptor. */}
      {quickLookupNotice && (
        <div
          role="status"
          aria-live="polite"
          className={`sm:hidden fixed left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-2rem)] px-3 py-2 rounded-xl border ${themeToken.borderClass} ${themeToken.bgClass} shadow-lg text-[11px] leading-snug text-center pointer-events-none`}
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 3.6rem)' }}
        >
          {quickLookupNotice}
        </div>
      )}

      {/* Panel Aa rápido: tamaño de letra y tema sin abrir toda la hoja. */}
      {quickAaOpen && hudVisible && (
        <div
          onClick={(event) => event.stopPropagation()}
          style={{ top: 'calc(env(safe-area-inset-top) + 3.5rem)' }}
          className={`fixed right-3 sm:right-6 z-40 w-[280px] max-w-[calc(100vw-24px)] rounded-2xl border ${themeToken.borderClass} ${themeToken.bgClass} p-3 shadow-2xl space-y-3`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
              <Type className="w-4 h-4" />
              Aa
            </span>
            <button
              type="button"
              onClick={() => setQuickAaOpen(false)}
              aria-label={ui.close}
              className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg hover:bg-current/5 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('tap', hapticsEnabled);
                onUpdateSettings({ fontSize: Math.max(FONT_MIN_SIZE, settings.fontSize - 1) });
              }}
              aria-label={ui.typTextSizeDown}
              className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border ${themeToken.borderClass} hover:bg-current/5 cursor-pointer`}
            >
              <Minus className="w-4 h-4" />
            </button>
            <div className="flex-1 text-center text-sm font-semibold tabular-nums">
              {settings.fontSize} px
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('tap', hapticsEnabled);
                onUpdateSettings({ fontSize: Math.min(FONT_MAX_SIZE, settings.fontSize + 1) });
              }}
              aria-label={ui.typTextSizeUp}
              className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border ${themeToken.borderClass} hover:bg-current/5 cursor-pointer`}
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {([
              { id: 'eink', label: ui.themeEink },
              { id: 'sepia', label: ui.themeSepia },
              { id: 'night', label: ui.themeNight },
              { id: 'color', label: ui.themeColor },
            ] as { id: 'eink' | 'sepia' | 'night' | 'color'; label: string }[]).map(
              (theme) => (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('toggle', hapticsEnabled);
                    onUpdateSettings({ theme: theme.id });
                  }}
                  aria-label={theme.label}
                  aria-pressed={settings.theme === theme.id}
                  className={`min-h-[50px] rounded-xl border flex flex-col items-center justify-center gap-1 cursor-pointer ${
                    settings.theme === theme.id
                      ? 'border-[#B45309] ring-1 ring-[#B45309]'
                      : themeToken.borderClass
                  }`}
                >
                  <span
                    className="w-5 h-5 rounded-full border border-black/15"
                    style={{ backgroundColor: THEME_TOKENS[theme.id].swatchBg }}
                  />
                  <span className="max-w-full break-words px-1 text-center text-[9px] leading-tight">
                    {theme.label}
                  </span>
                </button>
              )
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('tap', hapticsEnabled);
              setQuickAaOpen(false);
              setTypographyOpen(true);
            }}
            className={`w-full min-h-[38px] rounded-xl border ${themeToken.borderClass} px-2 py-2 text-xs font-semibold hover:bg-current/5 cursor-pointer`}
          >
            {ui.typTitle}…
          </button>
        </div>
      )}

      {/* Main Page Canvas */}
      <main
        ref={attachCanvas}
        onClick={handleCanvasTap}
        onDoubleClick={handleCanvasDoubleClick}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onContextMenu={handleContextMenu}
        style={{
          touchAction: isVertical ? 'pan-y' : comicZoom > 1 ? 'auto' : 'pan-y',
          transform:
            !isVertical && swipeOffsetX !== 0
              ? `translate3d(${swipeOffsetX}px, 0, 0)`
              : undefined,
        }}
        className={`relative flex-1 w-full h-full flex items-center justify-center overflow-hidden transition-[padding,transform] duration-150 ease-out ${
          hudVisible ? 'pt-14 pb-40 sm:pb-28' : focusMode ? 'pt-safe pb-safe' : 'pt-safe pb-8'
        } ${isRefreshing ? 'animate-eink-refresh' : ''}`}
      >
        {/* Dedicated Left & Right Margin Brightness Gesture Rails (touch-action: none prevents vertical scroll conflict) */}
        <div
          aria-hidden="true"
          data-brightness-margin="left"
          onTouchStart={(e) => handleMarginTouchStart('left', e)}
          onTouchMove={handleMarginTouchMove}
          onTouchEnd={handleMarginTouchEnd}
          onTouchCancel={handleMarginTouchCancel}
          onMouseDown={(e) => handleMarginMouseDown('left', e)}
          onWheel={handleMarginWheel}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          style={{ touchAction: 'none' }}
          className="absolute inset-y-0 left-0 z-20 w-10 sm:w-14 select-none"
        />
        <div
          aria-hidden="true"
          data-brightness-margin="right"
          onTouchStart={(e) => handleMarginTouchStart('right', e)}
          onTouchMove={handleMarginTouchMove}
          onTouchEnd={handleMarginTouchEnd}
          onTouchCancel={handleMarginTouchCancel}
          onMouseDown={(e) => handleMarginMouseDown('right', e)}
          onWheel={handleMarginWheel}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          style={{ touchAction: 'none' }}
          className={`absolute inset-y-0 z-20 w-10 sm:w-14 select-none ${
            isVertical ? 'right-0 sm:right-3.5' : 'right-0'
          }`}
        />
        {isVertical ? (
          /* Continuous Vertical Scroll Canvas (Books & Webtoon/Vertical Comics) */
          <div
            ref={verticalScrollRef}
            onScroll={handleVerticalScroll}
            className="w-full h-full overflow-y-auto overscroll-y-contain"
          >
            {!isComic ? (
              <div
                className={`select-text ${
                  (settings.contentWidth ?? 'full') === 'editorial'
                    ? 'max-w-3xl mx-auto'
                    : 'w-full'
                } ${MARGIN_CLASSES[settings.margins]} ${
                  VERTICAL_MARGIN_CLASSES[settings.verticalMargins ?? 'minimal']
                } pb-20 space-y-8`}
                style={{
                  fontFamily: fontMeta.cssFont,
                  fontSize: `${settings.fontSize}px`,
                  lineHeight: LINE_HEIGHT_VALUES[settings.lineHeight],
                  textAlign: settings.alignment,
                }}
              >
                {(book.chapters ?? []).map((chapter, chIdx) => (
                  <section
                    key={chapter.id}
                    data-chapter-title={chapter.title}
                    className={PARAGRAPH_SPACING_CLASSES[settings.paragraphSpacing ?? 'compact']}
                  >
                    {chapter.blocks.map((block, bIdx) =>
                      renderBlock(block, bIdx, `v-ch-${chIdx}`, `v-ch-${chIdx}-b-${bIdx}`, chapter.title)
                    )}
                  </section>
                ))}
              </div>
            ) : (
              <div
                className={`${
                  (settings.contentWidth ?? 'full') === 'editorial'
                    ? 'max-w-4xl mx-auto'
                    : 'w-full'
                } ${MARGIN_CLASSES[settings.margins]} ${
                  VERTICAL_MARGIN_CLASSES[settings.verticalMargins ?? 'minimal']
                } pb-20 space-y-4`}
              >
                {(book.comicPages ?? []).map((cp, idx) => (
                  <figure key={cp.id} data-speech-id={`vc-${idx}`} className="flex flex-col items-center">
                    <div
                      className={`w-full rounded-xl overflow-hidden border ${themeToken.borderClass} shadow-sm bg-black/5`}
                    >
                      <BookCoverImage
                        src={cp.imageUrl}
                        alt={cp.title}
                        title={cp.title}
                        filterStyle={themeToken.imageFilter}
                        className="w-full h-auto object-contain transition-all duration-200"
                      />
                    </div>
                    {settings.comicShowCaptions && cp.caption && (
                      <figcaption
                        className={`mt-2 max-w-2xl text-center text-xs sm:text-sm leading-relaxed ${
                          activeSpeechBlockKey === `vc-${idx}`
                            ? 'ring-1 ring-[#B45309]/50 rounded-lg px-2 py-1'
                            : themeToken.mutedClass
                        }`}
                      >
                        {idx + 1}. {cp.caption}
                      </figcaption>
                    )}
                  </figure>
                ))}
              </div>
            )}
          </div>
        ) : !isComic && leftPage ? (
          <div
            key={`spread-${pageIndex}`}
            className={`w-full h-full animate-page-turn ${
              (settings.contentWidth ?? 'full') === 'editorial' ? 'max-w-5xl mx-auto' : ''
            } flex items-stretch justify-center ${MARGIN_CLASSES[settings.margins]} ${
              VERTICAL_MARGIN_CLASSES[settings.verticalMargins ?? 'minimal']
            }`}
          >
            {/* Left / Single Page */}
            <article
              data-chapter-title={leftPage.chapterTitle}
              data-page-index={pageIndex}
              className={`select-text flex-1 h-full flex flex-col justify-start overflow-y-auto ${
                effectiveColumns === 2
                  ? `${settings.margins === 'minimal' ? 'pr-4' : 'pr-7'} border-r ${themeToken.borderClass}`
                  : (settings.contentWidth ?? 'full') === 'editorial'
                  ? 'max-w-3xl mx-auto'
                  : 'w-full'
              }`}
              style={{
                fontFamily: fontMeta.cssFont,
                fontSize: `${settings.fontSize}px`,
                lineHeight: LINE_HEIGHT_VALUES[settings.lineHeight],
                textAlign: settings.alignment,
                ...lineMeasureStyle,
                // Reserva el canal del scroll: el paginador descuenta ese ancho
                // y así la barra no cambia el ancho del texto a mitad de página.
                scrollbarGutter: 'stable',
              }}
            >
              <div className={PARAGRAPH_SPACING_CLASSES[settings.paragraphSpacing ?? 'compact']}>
                {leftPage.blocks.map((block, bIdx) =>
                  renderBlock(
                    block,
                    bIdx,
                    `l-${pageIndex}`,
                    `p-${pageIndex}-b-${bIdx}`,
                    leftPage.chapterTitle
                  )
                )}
              </div>
            </article>

            {/* Right Page on Expanded 2-Column Spread */}
            {effectiveColumns === 2 && (
              <article
                data-chapter-title={rightPage?.chapterTitle ?? leftPage.chapterTitle}
                data-page-index={pageIndex + 1}
                className={`select-text flex-1 h-full ${
                  settings.margins === 'minimal' ? 'pl-4' : 'pl-7'
                } flex flex-col justify-start overflow-y-auto`}
                style={{
                  fontFamily: fontMeta.cssFont,
                  fontSize: `${settings.fontSize}px`,
                  lineHeight: LINE_HEIGHT_VALUES[settings.lineHeight],
                  textAlign: settings.alignment,
                  scrollbarGutter: 'stable',
                }}
              >
                {rightPage ? (
                  <div className={PARAGRAPH_SPACING_CLASSES[settings.paragraphSpacing ?? 'compact']}>
                    {rightPage.blocks.map((block, bIdx) =>
                      renderBlock(
                        block,
                        bIdx,
                        `r-${pageIndex + 1}`,
                        `p-${pageIndex + 1}-b-${bIdx}`,
                        rightPage.chapterTitle
                      )
                    )}
                  </div>
                ) : (
                  <div
                    className={`h-full flex items-center justify-center text-sm italic ${themeToken.mutedClass}`}
                  >
                    {ui.rdrEndOfBook}
                  </div>
                )}
              </article>
            )}
          </div>
        ) : (
          /* Color Comic & Illustrated Plate Viewport (Horizontal Spread) */
          <div
            key={`comic-${pageIndex}`}
            className={`w-full h-full animate-page-turn ${MARGIN_CLASSES[settings.margins]} ${
              VERTICAL_MARGIN_CLASSES[settings.verticalMargins ?? 'minimal']
            } ${
              comicZoom > 1
                ? 'overflow-auto'
                : 'overflow-hidden flex flex-col items-center justify-center'
            }`}
          >
            <div
              className={`mx-auto flex items-center justify-center gap-3 transition-all duration-150 ${
                comicZoom > 1
                  ? 'min-w-full min-h-full w-max'
                  : (settings.contentWidth ?? 'full') === 'editorial'
                  ? 'w-full max-w-6xl'
                  : 'w-full'
              }`}
            >
              {leftComic && (
                <figure className={`flex flex-col items-center max-h-full ${comicZoom > 1 ? 'shrink-0' : 'max-w-full'}`}>
                  <div
                    className={`rounded-xl overflow-hidden border ${themeToken.borderClass} shadow-sm bg-black/5`}
                  >
                    <BookCoverImage
                      src={leftComic.imageUrl}
                      alt={leftComic.title}
                      title={leftComic.title}
                      filterStyle={themeToken.imageFilter}
                      imgStyle={{
                        maxHeight: `${Math.round((hudVisible ? 78 : 88) * comicZoom)}vh`,
                      }}
                      className={`w-auto object-contain transition-all duration-200 ${
                        comicZoom > 1 ? 'max-w-none' : 'max-w-full'
                      }`}
                    />
                  </div>
                  {settings.comicShowCaptions && leftComic.caption && (
                    <figcaption
                      className={`mt-2 max-w-2xl text-center text-xs sm:text-sm leading-relaxed ${
                        activeSpeechBlockKey === `c-${pageIndex}`
                          ? 'ring-1 ring-[#B45309]/50 rounded-lg px-2 py-1'
                          : themeToken.mutedClass
                      }`}
                    >
                      {leftComic.caption}
                    </figcaption>
                  )}
                </figure>
              )}
              {rightComic && (
                <figure className={`flex flex-col items-center max-h-full ${comicZoom > 1 ? 'shrink-0' : 'max-w-full'}`}>
                  <div
                    className={`rounded-xl overflow-hidden border ${themeToken.borderClass} shadow-sm bg-black/5`}
                  >
                    <BookCoverImage
                      src={rightComic.imageUrl}
                      alt={rightComic.title}
                      title={rightComic.title}
                      filterStyle={themeToken.imageFilter}
                      imgStyle={{
                        maxHeight: `${Math.round((hudVisible ? 78 : 88) * comicZoom)}vh`,
                      }}
                      className={`w-auto object-contain transition-all duration-200 ${
                        comicZoom > 1 ? 'max-w-none' : 'max-w-full'
                      }`}
                    />
                  </div>
                  {settings.comicShowCaptions && rightComic.caption && (
                    <figcaption
                      className={`mt-2 max-w-2xl text-center text-xs sm:text-sm leading-relaxed ${
                        activeSpeechBlockKey === `c-${pageIndex + 1}`
                          ? 'ring-1 ring-[#B45309]/50 rounded-lg px-2 py-1'
                          : themeToken.mutedClass
                      }`}
                    >
                      {rightComic.caption}
                    </figcaption>
                  )}
                </figure>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Subtle always-on footer progress line when HUD hidden (hidden completely in Focus Mode) */}
      {!hudVisible && !focusMode && (
        <div
          className={`fixed bottom-[max(0.4rem,env(safe-area-inset-bottom))] left-0 right-0 px-6 safe-x text-[11px] leading-tight tabular-nums ${themeToken.mutedClass} pointer-events-none`}
        >
          <span className="truncate">{currentChapterLabel}</span>
          <span className="flex min-w-0 items-center justify-between gap-x-2 whitespace-nowrap">
            <span className="flex min-w-0 items-center gap-x-1">
              <span>
                {pageIndex + 1} / {totalPages}
              </span>
              <span aria-hidden="true">·</span>
              <span>{progressPct}%</span>
            </span>
            <span className="min-w-0 truncate">{timeLeftLabel}</span>
          </span>
        </div>
      )}

      {/* Bottom Reader HUD */}
      <footer
        className={`fixed bottom-0 left-0 right-0 z-30 pb-safe border-t ${themeToken.borderClass} ${themeToken.barClass} transition-all duration-200 ${
          hudVisible ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0 pointer-events-none'
        }`}
      >
        <div className="h-0.5 w-full bg-current/10" aria-hidden="true">
          <div
            className="h-full bg-[#B45309] transition-[width] duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <div className="max-w-4xl mx-auto px-3 sm:px-6 py-2 space-y-1.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={goPrev}
              disabled={!isVertical && pageIndex === 0}
              aria-label={ui.rdrPrevPage}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-current/5 disabled:opacity-30 cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <input
              type="range"
              min={0}
              max={Math.max(0, totalPages - 1)}
              value={pageIndex}
              onChange={(e) => {
                triggerHaptic('sliderTick', hapticsEnabled);
                jumpToPage(Number(e.target.value));
              }}
              aria-label={ui.rdrPageSlider}
              className="flex-1 h-2 accent-[#B45309] cursor-pointer"
            />

            <button
              type="button"
              onClick={goNext}
              disabled={!isVertical && pageIndex >= totalPages - 1}
              aria-label={ui.rdrNextPage}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-current/5 disabled:opacity-30 cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          <div
            className={`px-1 text-[11px] leading-tight tabular-nums ${themeToken.mutedClass}`}
          >
            <span className="block truncate">{currentChapterLabel}</span>
            <span className="flex min-w-0 items-center justify-between gap-x-2 whitespace-nowrap">
              <span className="flex min-w-0 items-center gap-x-1">
                <span>
                  {fill(ui.rdrPageRange, {
                    from: pageIndex + 1,
                    to:
                      !isVertical && effectiveColumns === 2 && pageIndex + 2 <= totalPages
                        ? pageIndex + 2
                        : pageIndex + 1,
                    total: totalPages,
                  })}
                </span>
                <span aria-hidden="true">·</span>
                <span>{progressPct}%</span>
              </span>
              <span className="min-w-0 truncate">{timeLeftLabel}</span>
            </span>
          </div>

          {/* Mobile Quick-Actions Row (keeps top HUD uncluttered on < sm screens) */}
          <div className={`sm:hidden flex flex-wrap items-center justify-between gap-x-1 gap-y-1 pt-1 border-t ${themeToken.borderClass}`}>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('toggle', hapticsEnabled);
                if (ttsStatus !== 'idle') handleTtsStop();
                onUpdateSettings({
                  scrollDirection: isVertical ? 'horizontal' : 'vertical',
                });
              }}
              aria-label={isVertical ? ui.rdrToHorizontal : ui.rdrToVertical}
              title={isVertical ? ui.rdrToHorizontal : ui.rdrToVertical}
              className="min-h-[38px] px-2.5 rounded-lg hover:bg-current/5 flex items-center gap-1.5 text-[11px] font-medium cursor-pointer whitespace-nowrap"
            >
              {/* Muestra el modo al que lleva el toque, no el actual. */}
              {isVertical ? (
                <MoveHorizontal className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <MoveVertical className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{isVertical ? ui.rdrHorizontalShort : ui.rdrVerticalShort}</span>
            </button>

            {isComic && !isVertical && (
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('tap', hapticsEnabled);
                    setComicZoom((z) => Math.max(1, Number((z - 0.3).toFixed(2))));
                  }}
                  aria-label={ui.rdrZoomOut}
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-current/5 cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] tabular-nums w-9 text-center">
                  {Math.round(comicZoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('tap', hapticsEnabled);
                    setComicZoom((z) => Math.min(COMIC_MAX_ZOOM, Number((z + 0.3).toFixed(2))));
                  }}
                  aria-label={ui.rdrZoomIn}
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-current/5 cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                triggerHaptic('toggle', hapticsEnabled);
                onToggleBookmark(pageIndex, currentChapterLabel);
              }}
              className="min-h-[38px] px-2.5 rounded-lg hover:bg-current/5 flex items-center gap-1.5 text-[11px] font-medium cursor-pointer whitespace-nowrap"
            >
              <BookmarkIcon
                className="w-3.5 h-3.5 shrink-0"
                fill={currentBookmarked ? 'currentColor' : 'none'}
              />
              <span>{currentBookmarked ? ui.rdrBookmarkSaved : ui.rdrBookmarkShort}</span>
            </button>

            <button
              type="button"
              onClick={toggleImmersiveFullscreen}
              className="min-h-[38px] px-2.5 rounded-lg hover:bg-current/5 flex items-center gap-1.5 text-[11px] font-medium cursor-pointer whitespace-nowrap"
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{isFullscreen ? ui.rdrExitFullscreenShort : ui.rdrFullscreenShort}</span>
            </button>
          </div>
        </div>
      </footer>

      <TypographySheet
        isOpen={typographyOpen}
        onClose={() => {
          triggerHaptic('tap', hapticsEnabled);
          setTypographyOpen(false);
        }}
        settings={settings}
        onChange={handleSettingsChange}
        sizeClass={adaptive.sizeClass}
        isComic={isComic}
        onOpenDictionaryManager={() => {
          triggerHaptic('tap', hapticsEnabled);
          setTypographyOpen(false);
          setDictManagerOpen(true);
        }}
      />

      <TableOfContentsDrawer
        isOpen={tocOpen}
        onClose={() => {
          triggerHaptic('tap', hapticsEnabled);
          setTocOpen(false);
        }}
        book={book}
        pages={pages}
        currentPageIndex={pageIndex}
        bookmarks={bookmarks}
        highlights={highlights}
        onJumpToPage={jumpToPage}
        onRemoveBookmark={onRemoveBookmark}
        onUpdateHighlight={onUpdateHighlight}
        onRemoveHighlight={onRemoveHighlight}
        theme={settings.theme}
        ui={ui}
      />

      {/* Aviso de privacidad y resultado de la traducción delegada */}
      {translateDialog && (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="translate-title"
            className={`w-full max-w-md rounded-2xl border ${themeToken.borderClass} ${themeToken.bgClass} shadow-2xl p-4 space-y-3`}
          >
            {translateDialog.phase === 'confirm' ? (
              <>
                <div className="flex items-start gap-2">
                  <Languages className="w-4 h-4 mt-0.5 opacity-70 shrink-0" />
                  <div className="space-y-1">
                    <h2 id="translate-title" className="text-sm font-semibold">
                      {ui.rdrTranslatePrivacy}
                    </h2>
                    <p className="text-xs opacity-70">{ui.rdrTranslatePrivacyBody}</p>
                  </div>
                </div>
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTranslateDialog(null)}
                    className={`min-h-[36px] px-3 rounded-lg text-xs border ${themeToken.borderClass} cursor-pointer`}
                  >
                    {ui.cancel}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('tap', hapticsEnabled);
                      void runTranslate();
                    }}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${themeToken.accentBgClass}`}
                  >
                    {ui.rdrTranslate}
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 id="translate-title" className="text-sm font-semibold">
                  {ui.rdrTranslate}
                </h2>
                <p className="text-sm whitespace-pre-wrap max-h-[40vh] overflow-y-auto">
                  {translateDialog.error
                    ? translateDialog.error === 'empty'
                      ? ui.rdrTranslateEmpty
                      : ui.rdrTranslateFailed
                    : translateDialog.translated}
                </p>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setTranslateDialog(null)}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${themeToken.accentBgClass}`}
                  >
                    {ui.rdrCloseSelection}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Text Selection Floating Highlight & Note Toolbar */}
      {selectionMenu && (
        <div
          data-reader-popover="true"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          style={{
            top: Math.max(
              16,
              Math.min(
                (typeof window !== 'undefined' ? window.innerHeight : 700) -
                  (selectionMenu.noteMode ? 220 : 72),
                selectionMenu.rect.top > 120
                  ? selectionMenu.rect.top - (selectionMenu.noteMode ? 196 : 60)
                  : selectionMenu.rect.bottom + 12
              )
            ),
            left: Math.max(
              12,
              Math.min(
                (typeof window !== 'undefined' ? window.innerWidth : 400) - 316,
                selectionMenu.rect.left
              )
            ),
          }}
          className={`fixed z-50 w-[300px] max-w-[calc(100vw-24px)] rounded-2xl border ${themeToken.borderClass} ${themeToken.bgClass} shadow-2xl p-2.5 space-y-2`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <Highlighter className="w-3.5 h-3.5 opacity-70 ml-1" />
              {HIGHLIGHT_COLOR_META.map((c) => {
                const isSelected = selectionMenu.selectedColor === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-label={fill(ui.rdrHighlightIn, { color: ui[HIGHLIGHT_LABEL_KEYS[c.id]] })}
                    onClick={() => {
                      if (selectionMenu.noteMode) {
                        setSelectionMenu((prev) =>
                          prev ? { ...prev, selectedColor: c.id } : null
                        );
                        return;
                      }
                      triggerHaptic('toggle', hapticsEnabled);
                      onAddHighlight({
                        chapterTitle: selectionMenu.chapterTitle,
                        pageIndex: selectionMenu.pageIndex,
                        selectedText: selectionMenu.text,
                        color: c.id,
                      });
                      setSelectionMenu(null);
                      window.getSelection()?.removeAllRanges();
                    }}
                    className={`w-7 h-7 rounded-full ${c.swatchClass} cursor-pointer flex items-center justify-center transition-transform hover:scale-110 ${
                      isSelected && selectionMenu.noteMode ? 'ring-2 ring-offset-1 ring-[#B45309]' : ''
                    }`}
                  >
                    {isSelected && selectionMenu.noteMode && (
                      <Check className="w-3.5 h-3.5 text-black/80" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1 flex-wrap justify-end">
              <button
                type="button"
                aria-label={ui.rdrTranslate}
                onClick={() => {
                  triggerHaptic('tap', hapticsEnabled);
                  setTranslateDialog({ text: selectionMenu.text, phase: 'confirm' });
                  setSelectionMenu(null);
                  window.getSelection()?.removeAllRanges();
                }}
                className={`min-h-[32px] px-2 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                  themeToken.surfaceClass
                } hover:bg-current/5`}
              >
                <Languages className="w-3.5 h-3.5" />
                <span>{ui.rdrTranslate}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('tap', hapticsEnabled);
                  setSelectionMenu((prev) =>
                    prev ? { ...prev, noteMode: !prev.noteMode } : null
                  );
                }}
                className={`min-h-[32px] px-2 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                  selectionMenu.noteMode
                    ? themeToken.accentBgClass
                    : `${themeToken.surfaceClass} hover:bg-current/5`
                }`}
              >
                <MessageSquarePlus className="w-3.5 h-3.5" />
                <span>{ui.rdrNote}</span>
              </button>

              {selectionMenu.text.split(/\s+/).length <= 3 && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('tap', hapticsEnabled);
                    const firstWord = selectionMenu.text.split(/\s+/)[0] ?? selectionMenu.text;
                    setDictLookup({
                      word: firstWord,
                      uid: `sel-${Date.now()}`,
                      rect: {
                        top: selectionMenu.rect.top,
                        bottom: selectionMenu.rect.bottom,
                        left: selectionMenu.rect.left,
                        width: 80,
                      },
                    });
                    setSelectionMenu(null);
                    window.getSelection()?.removeAllRanges();
                  }}
                  className={`min-h-[32px] px-2 rounded-lg text-xs font-medium cursor-pointer ${themeToken.surfaceClass} hover:bg-current/5`}
                >
                  {ui.rdrDefine}
                </button>
              )}

              <button
                type="button"
                aria-label={ui.rdrCloseSelection}
                onClick={() => {
                  setSelectionMenu(null);
                  window.getSelection()?.removeAllRanges();
                }}
                className="min-w-[28px] min-h-[32px] flex items-center justify-center rounded-lg hover:bg-current/5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {selectionMenu.noteMode && (
            <div className={`pt-1.5 border-t ${themeToken.borderClass} space-y-2`}>
              <textarea
                rows={2}
                value={selectionMenu.noteDraft}
                onChange={(e) =>
                  setSelectionMenu((prev) =>
                    prev ? { ...prev, noteDraft: e.target.value } : null
                  )
                }
                placeholder={ui.rdrNotePlaceholder}
                autoFocus
                className={`w-full rounded-xl border ${themeToken.borderClass} ${themeToken.surfaceClass} px-2.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#B45309]`}
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectionMenu(null);
                    window.getSelection()?.removeAllRanges();
                  }}
                  className={`min-h-[32px] px-2.5 rounded-lg text-xs border ${themeToken.borderClass} cursor-pointer`}
                >
                  {ui.cancel}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('toggle', hapticsEnabled);
                    onAddHighlight({
                      chapterTitle: selectionMenu.chapterTitle,
                      pageIndex: selectionMenu.pageIndex,
                      selectedText: selectionMenu.text,
                      note: selectionMenu.noteDraft.trim() || undefined,
                      color: selectionMenu.selectedColor,
                    });
                    setSelectionMenu(null);
                    window.getSelection()?.removeAllRanges();
                  }}
                  className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${themeToken.accentBgClass}`}
                >
                  {ui.rdrSaveNote}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Active Saved Highlight & Note Editor Popover */}
      {highlightPopover && (() => {
        const activeHl = highlights.find((h) => h.id === highlightPopover.highlightId);
        if (!activeHl) return null;
        const winW = typeof window !== 'undefined' ? window.innerWidth : 400;
        const winH = typeof window !== 'undefined' ? window.innerHeight : 700;
        const placeAbove =
          highlightPopover.rect.bottom + 240 > winH && highlightPopover.rect.top > 240;
        return (
          <div
            data-reader-popover="true"
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            style={{
              top: placeAbove
                ? Math.max(16, highlightPopover.rect.top - 228)
                : Math.max(16, Math.min(winH - 240, highlightPopover.rect.bottom + 10)),
              left: Math.max(12, Math.min(winW - 316, highlightPopover.rect.left)),
            }}
            className={`fixed z-50 w-[300px] max-w-[calc(100vw-24px)] rounded-2xl border ${themeToken.borderClass} ${themeToken.bgClass} shadow-2xl p-3 space-y-2.5`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {HIGHLIGHT_COLOR_META.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-label={fill(ui.rdrChangeColorTo, { color: ui[HIGHLIGHT_LABEL_KEYS[c.id]] })}
                    onClick={() => {
                      triggerHaptic('toggle', hapticsEnabled);
                      onUpdateHighlight(activeHl.id, { color: c.id });
                    }}
                    className={`w-6 h-6 rounded-full ${c.swatchClass} cursor-pointer flex items-center justify-center ${
                      activeHl.color === c.id ? 'ring-2 ring-offset-1 ring-[#B45309]' : ''
                    }`}
                  >
                    {activeHl.color === c.id && <Check className="w-3 h-3 text-black/80" />}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                {highlightPopover.clickedWord && highlightPopover.clickedWordRect && (
                  <button
                    type="button"
                    onClick={() => {
                      setDictLookup({
                        word: highlightPopover.clickedWord!,
                        uid: `hl-word-${Date.now()}`,
                        rect: highlightPopover.clickedWordRect!,
                      });
                      setHighlightPopover(null);
                    }}
                    className={`min-h-[30px] px-2 rounded-lg text-[11px] font-medium cursor-pointer ${themeToken.surfaceClass} hover:bg-current/5`}
                  >
                    {ui.rdrDefine}
                  </button>
                )}
                <button
                  type="button"
                  aria-label={ui.rdrDeleteHighlight}
                  onClick={() => {
                    triggerHaptic('tap', hapticsEnabled);
                    onRemoveHighlight(activeHl.id);
                    setHighlightPopover(null);
                  }}
                  className="min-w-[30px] min-h-[30px] flex items-center justify-center rounded-lg hover:bg-red-500/10 text-red-600 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={ui.rdrCloseNote}
                  onClick={() => setHighlightPopover(null)}
                  className="min-w-[30px] min-h-[30px] flex items-center justify-center rounded-lg hover:bg-current/5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <p className={`text-[11px] italic line-clamp-2 ${themeToken.mutedClass}`}>
              “{activeHl.selectedText}”
            </p>

            <textarea
              rows={2}
              value={highlightPopover.noteDraft}
              onChange={(e) =>
                setHighlightPopover((prev) =>
                  prev ? { ...prev, noteDraft: e.target.value } : null
                )
              }
              placeholder={ui.rdrNoteEditPlaceholder}
              className={`w-full rounded-xl border ${themeToken.borderClass} ${themeToken.surfaceClass} px-2.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#B45309]`}
            />

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('toggle', hapticsEnabled);
                  onUpdateHighlight(activeHl.id, {
                    note: highlightPopover.noteDraft.trim() || undefined,
                  });
                  setHighlightPopover(null);
                }}
                className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${themeToken.accentBgClass}`}
              >
                {ui.save}
              </button>
            </div>
          </div>
        );
      })()}

      <DictionaryPopup
        word={dictLookup?.word ?? null}
        anchorRect={dictLookup?.rect ?? null}
        preferredLang={settings.dictionaryLang}
        customGlossary={customGlossary}
        installedPacks={installedPacks}
        theme={settings.theme}
        hapticsEnabled={hapticsEnabled}
        onChangePreferredLang={(lang) => onUpdateSettings({ dictionaryLang: lang })}
        onSaveCustomDefinition={handleSaveCustomDefinition}
        onOpenDictionaryManager={() => setDictManagerOpen(true)}
        onClose={() => setDictLookup(null)}
        uiLanguage={settings.uiLanguage}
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
