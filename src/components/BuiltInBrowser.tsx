import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  ExternalLink,
  FolderPlus,
  Globe,
  Home,
  Pencil,
  Plus,
  RotateCw,
  Search,
  ShieldAlert,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { IS_STORE_BUILD } from '../config/storeBuild';
import { fill, getUIStrings } from '../i18n/translations';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import type { AppLanguage, ReaderSettings } from '../types/reader';
import { triggerHaptic } from '../utils/haptics';
import { THEME_TOKENS } from '../utils/themeTokens';
import {
  DEFAULT_PORTAL_SEARCH_ID,
  getMirrorListLabel,
  getPortalSubtitle,
  getWebShortcuts,
  isPortalHost,
  portalFallbackSearch,
  PORTAL_IDS,
  PORTAL_NAMES,
  PORTAL_SEARCH_TEMPLATES,
  PORTAL_URL_EXAMPLE,
  PORTAL_URL_PLACEHOLDER,
  MIRROR_LIST,
  type BrowserShortcut,
} from '#web-portals';

interface BrowserTab {
  id: string;
  title: string;
  history: (string | null)[];
  historyIndex: number;
  reloadNonce: number;
}

interface BuiltInBrowserProps {
  settings: ReaderSettings;
  onTriggerLocalImport: () => void;
}

const STORAGE_SHORTCUTS_KEY = 'papelvivo_browser_shortcuts_v2';
const LEGACY_SHORTCUTS_KEY = 'papelvivo_browser_shortcuts_v1';

/**
 * Sandbox restrictivo para el contenido externo: solo se habilitan las
 * capacidades imprescindibles para navegar, iniciar sesión y descargar el
 * archivo que después se importa (scripts, formularios, popups y descargas).
 * Quedan bloqueados la navegación del marco superior, los modales nativos,
 * el pointer lock, los plugins y el almacenamiento de terceros.
 */
const FRAME_SANDBOX = [
  'allow-scripts',
  'allow-same-origin',
  'allow-forms',
  'allow-popups',
  'allow-popups-to-escape-sandbox',
  'allow-downloads',
].join(' ');

function sanitizeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function looksLikeAddress(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  if (/^https?:\/\//i.test(trimmed)) return true;
  return /^[a-z0-9.-]+\.[a-z]{2,}(?:[/:?#].*)?$/i.test(trimmed);
}

function extractHostLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return url;
  }
}

function loadSavedShortcuts(language: AppLanguage): BrowserShortcut[] {
  const defaults = getWebShortcuts(language);
  try {
    localStorage.removeItem(LEGACY_SHORTCUTS_KEY);
    const raw = localStorage.getItem(STORAGE_SHORTCUTS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as BrowserShortcut[];
    if (!Array.isArray(parsed) || parsed.length === 0) return defaults;

    const validCustom = parsed
      .filter(
        (item) =>
          item &&
          typeof item.id === 'string' &&
          item.id !== 'gutenberg' &&
          !item.builtIn &&
          typeof item.name === 'string' &&
          typeof item.url === 'string' &&
          sanitizeHttpUrl(item.url) !== null
      )
      .map((item) => ({
        ...item,
        url: sanitizeHttpUrl(item.url)!,
        searchUrlTemplate:
          typeof item.searchUrlTemplate === 'string' &&
          /^https?:\/\//i.test(item.searchUrlTemplate.trim())
            ? item.searchUrlTemplate.trim()
            : undefined,
      }));

    const savedBuiltIns = new Map(
      parsed
        .filter((item) => item && item.builtIn && item.id !== 'gutenberg')
        .map((item) => [item.id, item])
    );

    const mergedBuiltIns = defaults.map((def) => {
      const saved = savedBuiltIns.get(def.id);
      const safeSavedUrl = saved ? sanitizeHttpUrl(saved.url) : null;
      if (!saved || !safeSavedUrl) return def;
      const safeSearchTemplate =
        typeof saved.searchUrlTemplate === 'string' &&
        /^https?:\/\//i.test(saved.searchUrlTemplate.trim())
          ? saved.searchUrlTemplate.trim()
          : def.searchUrlTemplate;
      return {
        ...def,
        url: safeSavedUrl,
        searchUrlTemplate: safeSearchTemplate,
        subtitle:
          getPortalSubtitle(def.id, extractHostLabel(safeSavedUrl), language) || def.subtitle,
      };
    });

    return [...mergedBuiltIns, ...validCustom];
  } catch {
    return defaults;
  }
}

function createTab(initialUrl: string | null, title: string): BrowserTab {
  return {
    id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    history: [initialUrl],
    historyIndex: 0,
    reloadNonce: 0,
  };
}

export const BuiltInBrowser: React.FC<BuiltInBrowserProps> = ({
  settings,
  onTriggerLocalImport,
}) => {
  const t = THEME_TOKENS[settings.theme];
  const uiLanguage = settings.uiLanguage ?? 'en';
  const ui = getUIStrings(uiLanguage);
  const hapticsEnabled = settings.hapticsEnabled ?? true;
  const isOnline = useOnlineStatus();

  const [shortcuts, setShortcuts] = useState<BrowserShortcut[]>(() =>
    loadSavedShortcuts(uiLanguage)
  );
  const [tabs, setTabs] = useState<BrowserTab[]>(() => [createTab(null, ui.brwHomeTab)]);
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0].id);
  const [addressInput, setAddressInput] = useState('');
  const [searchEngineId, setSearchEngineId] = useState<string>(DEFAULT_PORTAL_SEARCH_ID);
  const [isFrameLoading, setIsFrameLoading] = useState(false);
  const [frameIssue, setFrameIssue] = useState<'timeout' | 'blank' | 'manual' | null>(null);

  // Add / Edit shortcut state
  const [editingShortcutId, setEditingShortcutId] = useState<string | null>(null);
  const [editUrlInput, setEditUrlInput] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [addFormOpen, setAddFormOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newFormError, setNewFormError] = useState<string | null>(null);

  const loadTimerRef = useRef<number | null>(null);
  const frameStallTimerRef = useRef<number | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const frameLoadedRef = useRef(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SHORTCUTS_KEY, JSON.stringify(shortcuts));
    } catch {
      // Ignore storage quota errors
    }
  }, [shortcuts]);

  // Los accesos precargados cambian de idioma sin perder la URL o el espejo
  // que la persona haya elegido.
  useEffect(() => {
    const localizedDefaults = new Map(
      getWebShortcuts(uiLanguage).map((shortcut) => [shortcut.id, shortcut])
    );
    setShortcuts((prev) =>
      prev.map((shortcut) => {
        const localized = localizedDefaults.get(shortcut.id);
        if (!shortcut.builtIn || !localized) return shortcut;
        return {
          ...shortcut,
          description: localized.description,
          mirrors: localized.mirrors,
          subtitle:
            getPortalSubtitle(shortcut.id, extractHostLabel(shortcut.url), uiLanguage) ||
            localized.subtitle,
        };
      })
    );
  }, [uiLanguage]);

  useEffect(() => {
    return () => {
      if (loadTimerRef.current !== null) {
        window.clearTimeout(loadTimerRef.current);
      }
      if (frameStallTimerRef.current !== null) {
        window.clearTimeout(frameStallTimerRef.current);
      }
    };
  }, []);

  const activeTab = useMemo(
    () => tabs.find((tab) => tab.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  );

  const rawCurrentUrl = activeTab.history[activeTab.historyIndex] ?? null;
  const currentUrl = rawCurrentUrl ? sanitizeHttpUrl(rawCurrentUrl) : null;

  useEffect(() => {
    setAddressInput(currentUrl ?? '');
  }, [currentUrl, activeTab.id]);

  const clearFrameTimers = () => {
    if (loadTimerRef.current !== null) {
      window.clearTimeout(loadTimerRef.current);
      loadTimerRef.current = null;
    }
    if (frameStallTimerRef.current !== null) {
      window.clearTimeout(frameStallTimerRef.current);
      frameStallTimerRef.current = null;
    }
  };

  const startFrameLoadingIndicator = () => {
    setIsFrameLoading(true);
    setFrameIssue(null);
    frameLoadedRef.current = false;
    clearFrameTimers();
    loadTimerRef.current = window.setTimeout(() => {
      setIsFrameLoading(false);
      loadTimerRef.current = null;
    }, 3500);
    // Si el iframe no dispara `load`, el sitio probablemente rechaza el marco
    // (X-Frame-Options, CSP o Cloudflare). Se avisa sin tapar la vista.
    frameStallTimerRef.current = window.setTimeout(() => {
      frameStallTimerRef.current = null;
      if (!frameLoadedRef.current) setFrameIssue('timeout');
    }, 7000);
  };

  const handleFrameLoad = () => {
    setIsFrameLoading(false);
    if (loadTimerRef.current !== null) {
      window.clearTimeout(loadTimerRef.current);
      loadTimerRef.current = null;
    }

    let frameDoc: Document | null = null;
    try {
      frameDoc = frameRef.current?.contentDocument ?? null;
    } catch {
      // Contenido de otro origen: no es inspeccionable, se asume que renderizó.
      frameDoc = null;
    }

    // Ignora la carga inicial del propio iframe antes de navegar.
    if (frameDoc && frameDoc.URL === 'about:blank') {
      return;
    }

    frameLoadedRef.current = true;
    if (frameStallTimerRef.current !== null) {
      window.clearTimeout(frameStallTimerRef.current);
      frameStallTimerRef.current = null;
    }

    // Algunos bloqueos dejan un documento accesible pero sin contenido.
    if (frameDoc) {
      const body = frameDoc.body;
      if (body && body.childElementCount === 0 && !body.textContent?.trim()) {
        setFrameIssue('blank');
      }
    }
  };

  const resolveTitleForUrl = (url: string | null): string => {
    if (!url) return ui.brwHomeTab;
    if (isPortalHost(url)) return PORTAL_NAMES.library;
    const matched = shortcuts.find((s) => {
      const cleanS = s.url.replace(/\/+$/, '');
      const cleanU = url.replace(/\/+$/, '');
      return cleanU === cleanS || extractHostLabel(cleanU) === extractHostLabel(cleanS);
    });
    return matched ? matched.name : extractHostLabel(url);
  };

  const navigateActiveTab = (incomingUrl: string | null, explicitTitle?: string) => {
    // Sin `src/data/webPortals.local.ts` —un clon recién descargado— las
    // plantillas de búsqueda y `portalFallbackSearch` devuelven '' porque no hay
    // orígenes configurados. Una cadena vacía no es un destino: navegarla dejaba
    // el iframe en blanco y una entrada de historial sin título, así que el
    // camino se corta acá, antes de tocar pestañas o historial.
    if (incomingUrl !== null && !incomingUrl.trim()) return;
    const nextUrl = incomingUrl === null ? null : incomingUrl.trim();
    triggerHaptic('tap', hapticsEnabled);
    if (nextUrl) {
      startFrameLoadingIndicator();
    } else {
      clearFrameTimers();
      setIsFrameLoading(false);
      setFrameIssue(null);
    }

    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== activeTab.id) return tab;
        const current = tab.history[tab.historyIndex] ?? null;
        if (current === nextUrl) {
          return { ...tab, reloadNonce: tab.reloadNonce + 1 };
        }
        const trimmedHistory = tab.history.slice(0, tab.historyIndex + 1);
        const nextHistory = [...trimmedHistory, nextUrl];
        return {
          ...tab,
          title: explicitTitle ?? resolveTitleForUrl(nextUrl),
          history: nextHistory,
          historyIndex: nextHistory.length - 1,
          reloadNonce: tab.reloadNonce + 1,
        };
      })
    );
  };

  const handleSelectMirror = (shortcutId: string, mirrorUrl: string, openInFrame: boolean) => {
    triggerHaptic('tap', hapticsEnabled);
    const host = extractHostLabel(mirrorUrl);
    setShortcuts((prev) =>
      prev.map((s) => {
        if (s.id !== shortcutId) return s;
        const origin = new URL(mirrorUrl).origin;
        const updatedSearch =
          shortcutId === PORTAL_IDS.library
            ? PORTAL_SEARCH_TEMPLATES.library(origin)
            : shortcutId === PORTAL_IDS.epub
            ? PORTAL_SEARCH_TEMPLATES.epub(origin)
            : s.searchUrlTemplate;
        return {
          ...s,
          url: mirrorUrl,
          searchUrlTemplate: updatedSearch,
          subtitle: getPortalSubtitle(shortcutId, host, uiLanguage) || s.subtitle,
        };
      })
    );
    if (openInFrame) {
      navigateActiveTab(
        mirrorUrl,
        shortcutId === PORTAL_IDS.library ? PORTAL_NAMES.library : PORTAL_NAMES.epub
      );
    }
  };

  const handleBack = () => {
    if (activeTab.historyIndex <= 0) return;
    triggerHaptic('tap', hapticsEnabled);
    const targetUrl = activeTab.history[activeTab.historyIndex - 1] ?? null;
    if (targetUrl) startFrameLoadingIndicator();
    else setIsFrameLoading(false);
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === activeTab.id
          ? {
              ...tab,
              historyIndex: tab.historyIndex - 1,
              title: resolveTitleForUrl(targetUrl),
            }
          : tab
      )
    );
  };

  const handleForward = () => {
    if (activeTab.historyIndex >= activeTab.history.length - 1) return;
    triggerHaptic('tap', hapticsEnabled);
    const targetUrl = activeTab.history[activeTab.historyIndex + 1] ?? null;
    if (targetUrl) startFrameLoadingIndicator();
    else setIsFrameLoading(false);
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === activeTab.id
          ? {
              ...tab,
              historyIndex: tab.historyIndex + 1,
              title: resolveTitleForUrl(targetUrl),
            }
          : tab
      )
    );
  };

  const handleReload = () => {
    if (!currentUrl) return;
    triggerHaptic('tap', hapticsEnabled);
    startFrameLoadingIndicator();
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === activeTab.id ? { ...tab, reloadNonce: tab.reloadNonce + 1 } : tab
      )
    );
  };

  const handleHome = () => {
    navigateActiveTab(null, ui.brwHomeTab);
  };

  const handleNewTab = () => {
    if (tabs.length >= 6) return;
    triggerHaptic('tap', hapticsEnabled);
    const created = createTab(null, ui.brwHomeTab);
    setTabs((prev) => [...prev, created]);
    setActiveTabId(created.id);
    setIsFrameLoading(false);
  };

  const handleCloseTab = (tabId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (tabs.length <= 1) {
      navigateActiveTab(null, ui.brwHomeTab);
      return;
    }
    triggerHaptic('tap', hapticsEnabled);
    const idx = tabs.findIndex((tb) => tb.id === tabId);
    const remaining = tabs.filter((tb) => tb.id !== tabId);
    setTabs(remaining);
    if (tabId === activeTab.id) {
      const nextTab = remaining[Math.max(0, idx - 1)] ?? remaining[0];
      setActiveTabId(nextTab.id);
    }
  };

  const handleAddressSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = addressInput.trim();
    if (!trimmed) {
      handleHome();
      return;
    }
    if (looksLikeAddress(trimmed)) {
      const safe = sanitizeHttpUrl(trimmed);
      if (safe) {
        navigateActiveTab(safe);
        return;
      }
    }

    const engine =
      shortcuts.find((s) => s.id === searchEngineId) ??
      shortcuts.find((s) => Boolean(s.searchUrlTemplate)) ??
      shortcuts[0];

    if (engine?.searchUrlTemplate) {
      const searchUrl = engine.searchUrlTemplate.replace('{q}', encodeURIComponent(trimmed));
      navigateActiveTab(searchUrl, `${engine.name}: ${trimmed}`);
      return;
    }

    // En la build de tienda no hay buscador precargado ni fallback de portal.
    if (IS_STORE_BUILD) {
      navigateActiveTab(
        `https://duckduckgo.com/?q=${encodeURIComponent(trimmed)}`,
        fill(ui.brwSearchTabTitle, { query: trimmed })
      );
      return;
    }

    const fallbackSearch = portalFallbackSearch(trimmed);
    // Sin archivo local no queda a dónde buscar: no se navega a una URL vacía.
    if (!fallbackSearch) return;
    navigateActiveTab(fallbackSearch, `${PORTAL_NAMES.epub}: ${trimmed}`);
  };

  const isCurrentBookmarked = useMemo(() => {
    if (!currentUrl) return false;
    const host = extractHostLabel(currentUrl);
    return (
      shortcuts.some((s) => extractHostLabel(s.url) === host) ||
      (!IS_STORE_BUILD && isPortalHost(currentUrl))
    );
  }, [currentUrl, shortcuts]);

  const handleToggleBookmarkCurrent = () => {
    if (!currentUrl) return;
    triggerHaptic('toggle', hapticsEnabled);
    const host = extractHostLabel(currentUrl);
    const existing = shortcuts.find((s) => extractHostLabel(s.url) === host);
    if (existing) {
      if (existing.builtIn) return;
      setShortcuts((prev) => prev.filter((s) => s.id !== existing.id));
      return;
    }
    const label = host.split('.')[0];
    const capitalized = label.charAt(0).toUpperCase() + label.slice(1);
    const created: BrowserShortcut = {
      id: `custom-${Date.now()}`,
      name: capitalized,
      url: currentUrl,
      subtitle: host,
      description: ui.brwShortcutSavedDesc,
      builtIn: false,
    };
    setShortcuts((prev) => [...prev, created]);
  };

  const handleSaveShortcutUrl = (shortcutId: string) => {
    const safe = sanitizeHttpUrl(editUrlInput);
    if (!safe) {
      setEditError(
        fill(ui.brwInvalidUrl, {
          example:
            IS_STORE_BUILD || !PORTAL_URL_EXAMPLE
              ? 'https://standardebooks.org'
              : PORTAL_URL_EXAMPLE,
        })
      );
      return;
    }
    triggerHaptic('success', hapticsEnabled);
    const host = extractHostLabel(safe);
    setShortcuts((prev) =>
      prev.map((s) => {
        if (s.id !== shortcutId) return s;
        const origin = new URL(safe).origin;
        const updatedSearch =
          s.id === PORTAL_IDS.library
            ? PORTAL_SEARCH_TEMPLATES.library(origin)
            : s.id === PORTAL_IDS.epub
            ? PORTAL_SEARCH_TEMPLATES.epub(origin)
            : s.searchUrlTemplate;
        return {
          ...s,
          url: safe,
          searchUrlTemplate: updatedSearch,
          subtitle:
            getPortalSubtitle(s.id, host, uiLanguage) || `${host} · ${ui.brwCustomSubtitle}`,
        };
      })
    );
    setEditingShortcutId(null);
    setEditError(null);
  };

  const handleAddCustomShortcut = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    const safe = sanitizeHttpUrl(newUrl);
    if (!name) {
      setNewFormError(ui.brwNameRequired);
      return;
    }
    if (!safe) {
      setNewFormError(
        fill(ui.brwInvalidUrl, {
          example:
            IS_STORE_BUILD || !PORTAL_URL_EXAMPLE
              ? 'https://standardebooks.org'
              : PORTAL_URL_EXAMPLE,
        })
      );
      return;
    }
    triggerHaptic('success', hapticsEnabled);
    const host = extractHostLabel(safe);
    setShortcuts((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}`,
        name,
        url: safe,
        subtitle: host,
        description: ui.brwShortcutAddedDesc,
        builtIn: false,
      },
    ]);
    setNewName('');
    setNewUrl('');
    setNewFormError(null);
    setAddFormOpen(false);
  };

  const handleRemoveShortcut = (id: string) => {
    triggerHaptic('tap', hapticsEnabled);
    setShortcuts((prev) => prev.filter((s) => s.id !== id));
  };

  const canGoBack = activeTab.historyIndex > 0;
  const canGoForward = activeTab.historyIndex < activeTab.history.length - 1;
  const viewingPortalMirrors =
    !IS_STORE_BUILD && currentUrl !== null && isPortalHost(currentUrl);

  return (
    <div className={`rounded-2xl border ${t.borderClass} ${t.surfaceClass} overflow-hidden flex flex-col`}>
      {/* Browser Tabs Strip */}
      <div
        role="tablist"
        aria-label={ui.brwTabsAria}
        className={`flex items-center gap-1.5 px-2.5 pt-2.5 pb-1.5 border-b ${t.borderClass} ${t.bgClass} overflow-x-auto`}
      >
        {tabs.map((tab) => {
          const isActive = tab.id === activeTab.id;
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              tabIndex={0}
              onClick={() => {
                triggerHaptic('tap', hapticsEnabled);
                setActiveTabId(tab.id);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setActiveTabId(tab.id);
                }
              }}
              className={`min-h-[38px] max-w-[190px] pl-3 pr-1.5 rounded-t-xl border border-b-0 flex items-center gap-2 text-xs font-medium cursor-pointer shrink-0 transition-colors ${
                isActive
                  ? `${t.surfaceClass} ${t.borderClass} font-semibold`
                  : 'border-transparent opacity-70 hover:opacity-100'
              }`}
            >
              <Globe className="w-3.5 h-3.5 shrink-0 opacity-75" />
              <span className="truncate">{tab.title}</span>
              <button
                type="button"
                onClick={(e) => handleCloseTab(tab.id, e)}
                aria-label={fill(ui.brwCloseTab, { title: tab.title })}
                className="min-w-[28px] min-h-[28px] rounded-md flex items-center justify-center hover:bg-current/10 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}

        {tabs.length < 6 && (
          <button
            type="button"
            onClick={handleNewTab}
            aria-label={ui.brwNewTab}
            title={ui.brwNewTab}
            className="min-w-[38px] min-h-[38px] rounded-lg flex items-center justify-center hover:bg-current/10 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Browser Navigation & Omnibox Toolbar */}
      <div className={`px-3 py-2.5 border-b ${t.borderClass} flex flex-wrap lg:flex-nowrap items-center gap-2`}>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleBack}
            disabled={!canGoBack}
            aria-label={ui.brwBack}
            title={ui.brwBack}
            className="min-w-[42px] min-h-[42px] rounded-xl flex items-center justify-center hover:bg-current/5 disabled:opacity-30 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleForward}
            disabled={!canGoForward}
            aria-label={ui.brwForward}
            title={ui.brwForward}
            className="min-w-[42px] min-h-[42px] rounded-xl flex items-center justify-center hover:bg-current/5 disabled:opacity-30 cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleReload}
            disabled={!currentUrl}
            aria-label={ui.brwReload}
            title={ui.brwReload}
            className="min-w-[42px] min-h-[42px] rounded-xl flex items-center justify-center hover:bg-current/5 disabled:opacity-30 cursor-pointer"
          >
            <RotateCw className={`w-4 h-4 ${isFrameLoading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={handleHome}
            aria-label={ui.brwHomeAria}
            title={ui.brwHomeAria}
            className={`min-w-[42px] min-h-[42px] rounded-xl flex items-center justify-center cursor-pointer ${
              currentUrl === null ? t.accentBgClass : 'hover:bg-current/5'
            }`}
          >
            <Home className="w-4 h-4" />
          </button>
        </div>

        {/* Address / Search Omnibox */}
        <form onSubmit={handleAddressSubmit} className="flex-1 min-w-[210px] flex items-center gap-2">
          <div className="relative flex-1">
            <Search className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${t.mutedClass}`} />
            <input
              type="text"
              value={addressInput}
              onChange={(e) => setAddressInput(e.target.value)}
              placeholder={
                // Sin archivo local el ejemplo del portal es '', y el texto
                // quedaba como «URL ( )». En ese caso va el placeholder neutro.
                IS_STORE_BUILD || !PORTAL_URL_PLACEHOLDER.trim()
                  ? ui.brwAddressPlaceholder
                  : fill(ui.brwAddressPlaceholderPortal, { example: PORTAL_URL_PLACEHOLDER })
              }
              aria-label={ui.brwAddressAria}
              className={`w-full min-h-[42px] pl-9 pr-10 rounded-xl border ${t.borderClass} ${t.bgClass} text-sm focus:outline-none focus:ring-2 focus:ring-[#B45309]`}
            />
            {addressInput && (
              <button
                type="button"
                onClick={() => setAddressInput('')}
                aria-label={ui.brwClearAddress}
                className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {shortcuts.some((s) => s.searchUrlTemplate) && (
            <select
              value={searchEngineId}
              onChange={(e) => setSearchEngineId(e.target.value)}
              aria-label={ui.brwSearchSourceAria}
              title={ui.brwSearchSourceTitle}
              className={`hidden sm:block min-h-[42px] px-2.5 rounded-xl border ${t.borderClass} ${t.bgClass} text-xs font-medium cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#B45309]`}
            >
              {shortcuts
                .filter((s) => s.searchUrlTemplate)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {fill(ui.brwSearchIn, { name: s.name })}
                  </option>
                ))}
            </select>
          )}

          <button
            type="submit"
            className={`min-h-[42px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${t.accentBgClass}`}
          >
            {ui.brwGo}
          </button>
        </form>

        {/* Browser Utility Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {currentUrl && (
            <>
              <button
                type="button"
                onClick={handleToggleBookmarkCurrent}
                aria-label={isCurrentBookmarked ? ui.brwBookmarkSaved : ui.brwBookmarkSave}
                title={isCurrentBookmarked ? ui.brwBookmarkSaved : ui.brwBookmarkSave}
                className={`min-w-[42px] min-h-[42px] rounded-xl border ${t.borderClass} flex items-center justify-center hover:bg-current/5 cursor-pointer`}
              >
                <Bookmark
                  className="w-4 h-4"
                  fill={isCurrentBookmarked ? 'currentColor' : 'none'}
                />
              </button>
              <a
                href={currentUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={ui.brwOpenExternalAria}
                title={ui.brwOpenExternalAria}
                className={`min-h-[42px] px-3 rounded-xl border ${t.borderClass} text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-current/5 whitespace-nowrap shrink-0`}
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden md:inline">{ui.brwExternalTab}</span>
              </a>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              triggerHaptic('tap', hapticsEnabled);
              onTriggerLocalImport();
            }}
            className={`min-h-[42px] px-3 rounded-xl border ${t.borderClass} text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-current/5 cursor-pointer whitespace-nowrap shrink-0`}
          >
            <FolderPlus className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">{ui.brwImportFile}</span>
          </button>
        </div>
      </div>

      {/* Quick Shortcuts Strip (no se renderiza en la build de tienda hasta que haya accesos) */}
      {shortcuts.length > 0 && (
      <div
        className={`flex px-3 py-2 border-b ${t.borderClass} ${t.bgClass} items-center gap-2 overflow-x-auto`}
      >
        <span className={`text-[11px] font-medium whitespace-nowrap shrink-0 ${t.mutedClass}`}>
          {ui.brwShortcutsLabel}
        </span>
        {shortcuts.map((sc) => {
          const isCurrent =
            currentUrl !== null &&
            (extractHostLabel(currentUrl) === extractHostLabel(sc.url) ||
              (sc.id === PORTAL_IDS.library && isPortalHost(currentUrl)));
          return (
            <button
              key={sc.id}
              type="button"
              onClick={() => navigateActiveTab(sc.url, sc.name)}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer transition-colors border ${
                isCurrent
                  ? `${t.accentBgClass} border-transparent`
                  : `${t.borderClass} ${t.surfaceClass} hover:bg-current/5`
              }`}
            >
              <Globe className="w-3.5 h-3.5 shrink-0 opacity-75" />
              <span>{sc.name}</span>
            </button>
          );
        })}
      </div>
      )}

      {/* Viewport: Speed Dial Home OR Integrated Web Frame */}
      {currentUrl === null ? (
        <div className="p-5 sm:p-8 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1">
              <h2
                className="text-xl sm:text-2xl font-semibold tracking-tight"
                style={{ fontFamily: 'var(--font-serif-editorial)' }}
              >
                {ui.brwHomeHeading}
              </h2>
              <p className={`text-sm ${t.mutedClass}`}>
                {IS_STORE_BUILD
                  ? ui.brwHomeIntro
                  : fill(ui.brwHomeIntroPortal, {
                      epub: PORTAL_NAMES.epub,
                      library: PORTAL_NAMES.library,
                    })}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('tap', hapticsEnabled);
                setAddFormOpen((v) => !v);
                setNewFormError(null);
              }}
              className={`min-h-[42px] px-4 rounded-xl border ${t.borderClass} text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-current/5 cursor-pointer whitespace-nowrap shrink-0`}
            >
              <Plus className="w-4 h-4" />
              <span>{ui.brwAddShortcut}</span>
            </button>
          </div>

          {addFormOpen && (
            <form
              onSubmit={handleAddCustomShortcut}
              className={`p-4 sm:p-5 rounded-2xl border ${t.borderClass} ${t.bgClass} space-y-3`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">{ui.brwNewShortcutTitle}</span>
                <button
                  type="button"
                  onClick={() => setAddFormOpen(false)}
                  aria-label={ui.brwCloseForm}
                  className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center hover:bg-current/5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={ui.brwNamePlaceholder}
                  className={`min-h-[42px] px-3.5 rounded-xl border ${t.borderClass} ${t.surfaceClass} text-sm focus:outline-none focus:ring-2 focus:ring-[#B45309]`}
                />
                <input
                  type="text"
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder={ui.brwUrlPlaceholder}
                  className={`min-h-[42px] px-3.5 rounded-xl border ${t.borderClass} ${t.surfaceClass} text-sm focus:outline-none focus:ring-2 focus:ring-[#B45309]`}
                />
              </div>
              {newFormError && <p className="text-xs text-red-600 dark:text-red-400">{newFormError}</p>}
              <div className="flex justify-end">
                <button
                  type="submit"
                  className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold cursor-pointer ${t.accentBgClass}`}
                >
                  {ui.brwSaveShortcut}
                </button>
              </div>
            </form>
          )}

          {/* Featured Sites Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {shortcuts.map((sc) => {
              const isEditing = editingShortcutId === sc.id;
              return (
                <article
                  key={sc.id}
                  className={`p-5 rounded-2xl border ${t.borderClass} ${t.bgClass} flex flex-col justify-between gap-4`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className={`text-xs font-medium ${t.mutedClass}`}>{sc.subtitle}</p>
                        <h3 className="text-lg font-semibold leading-snug mt-0.5">{sc.name}</h3>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('tap', hapticsEnabled);
                            if (isEditing) {
                              setEditingShortcutId(null);
                              setEditError(null);
                            } else {
                              setEditingShortcutId(sc.id);
                              setEditUrlInput(sc.url);
                              setEditError(null);
                            }
                          }}
                          aria-label={fill(ui.brwEditUrlAria, { name: sc.name })}
                          title={ui.brwEditUrlTitle}
                          className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center opacity-70 hover:opacity-100 hover:bg-current/5 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {!sc.builtIn && (
                          <button
                            type="button"
                            onClick={() => handleRemoveShortcut(sc.id)}
                            aria-label={fill(ui.brwRemoveShortcut, { name: sc.name })}
                            className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center opacity-70 hover:opacity-100 hover:bg-current/5 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <p className={`text-xs sm:text-sm leading-relaxed ${t.mutedClass}`}>
                      {sc.description}
                    </p>

                    {sc.mirrors && sc.mirrors.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className={`text-[11px] font-medium mr-1 ${t.mutedClass}`}>
                          {ui.brwMirrors}
                        </span>
                        {sc.mirrors.map((mirror) => {
                          const isSelected =
                            sc.url.replace(/\/+$/, '') === mirror.url.replace(/\/+$/, '');
                          return (
                            <button
                              key={mirror.url}
                              type="button"
                              onClick={() => handleSelectMirror(sc.id, mirror.url, false)}
                              className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                                isSelected
                                  ? `${t.accentBgClass} border-transparent`
                                  : `${t.borderClass} hover:bg-current/5`
                              }`}
                            >
                              {mirror.label}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {isEditing && (
                      <div className="pt-1 space-y-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="url"
                            value={editUrlInput}
                            onChange={(e) => setEditUrlInput(e.target.value)}
                            placeholder="https://..."
                            className={`flex-1 min-w-0 min-h-[38px] px-3 rounded-lg border ${t.borderClass} ${t.surfaceClass} text-xs focus:outline-none focus:ring-2 focus:ring-[#B45309]`}
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveShortcutUrl(sc.id)}
                            aria-label={ui.brwSaveUrl}
                            className={`min-w-[38px] min-h-[38px] rounded-lg flex items-center justify-center cursor-pointer ${t.accentBgClass}`}
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        </div>
                        {editError && (
                          <p className="text-[11px] text-red-600 dark:text-red-400">{editError}</p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => navigateActiveTab(sc.url, sc.name)}
                      className={`flex-1 min-h-[42px] px-4 py-2 rounded-xl border ${t.borderClass} text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-current/5 cursor-pointer whitespace-nowrap`}
                    >
                      <Globe className="w-4 h-4 shrink-0" />
                      <span>{ui.brwOpenHere}</span>
                    </button>

                    <a
                      href={sc.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={fill(ui.brwOpenInNewTabAria, { name: sc.name })}
                      className={`flex-1 min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap ${t.accentBgClass}`}
                    >
                      <ExternalLink className="w-4 h-4 shrink-0" />
                      <span>{ui.brwOpenInTab}</span>
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="flex flex-col">
          {/* Barra de espejos cuando se navega un portal (sólo build web) */}
          {viewingPortalMirrors && (
            <div
              className={`px-3 py-2 border-b ${t.borderClass} ${t.bgClass} flex flex-wrap items-center justify-between gap-2 text-xs`}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`font-medium mr-1 ${t.mutedClass}`}>
                  {getMirrorListLabel(uiLanguage)}
                </span>
                {MIRROR_LIST.map((mirror) => {
                  const activeMirror =
                    extractHostLabel(currentUrl) === extractHostLabel(mirror.url);
                  return (
                    <button
                      key={mirror.url}
                      type="button"
                      onClick={() => handleSelectMirror(PORTAL_IDS.library, mirror.url, true)}
                      className={`min-h-[32px] px-2.5 rounded-lg font-medium border cursor-pointer ${
                        activeMirror
                          ? `${t.accentBgClass} border-transparent`
                          : `${t.borderClass} hover:bg-current/5`
                      }`}
                    >
                      {mirror.label}
                    </button>
                  );
                })}
              </div>

              <a
                href={currentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`min-h-[34px] px-3 rounded-lg font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${t.accentBgClass}`}
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span>{ui.brwOpenDirectTab}</span>
              </a>
            </div>
          )}

          {/* Thin loading progress line */}
          {isFrameLoading && (
            <div className="h-1 w-full bg-black/10 dark:bg-white/10 overflow-hidden">
              <div className="h-full w-1/2 bg-[#B45309] animate-pulse" />
            </div>
          )}

          {/* Frame blocked / blank notice */}
          {frameIssue && (
            <div
              role="status"
              className={`px-4 py-2.5 border-b ${t.borderClass} bg-amber-500/10 flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-xs`}
            >
              <div className="flex items-start gap-2 flex-1">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" />
                <p className="leading-relaxed text-amber-900 dark:text-amber-200">
                  <strong className="font-semibold">
                    {frameIssue === 'timeout'
                      ? ui.brwFrameTimeout
                      : frameIssue === 'blank'
                      ? ui.brwFrameBlank
                      : ui.brwFrameManual}
                  </strong>{' '}
                  {ui.brwFrameExplain}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 lg:pl-0 lg:shrink-0">
                <button
                  type="button"
                  onClick={handleReload}
                  className={`min-h-[34px] px-3 rounded-lg border ${t.borderClass} font-semibold inline-flex items-center gap-1.5 hover:bg-current/5 cursor-pointer whitespace-nowrap`}
                >
                  <RotateCw className="w-3.5 h-3.5 shrink-0" />
                  <span>{ui.brwRetry}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('tap', hapticsEnabled);
                    onTriggerLocalImport();
                  }}
                  className={`min-h-[34px] px-3 rounded-lg border ${t.borderClass} font-semibold inline-flex items-center gap-1.5 hover:bg-current/5 cursor-pointer whitespace-nowrap`}
                >
                  <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                  <span>{ui.brwImport}</span>
                </button>
                <a
                  href={currentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`min-h-[34px] px-3 rounded-lg font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${t.accentBgClass}`}
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span>{ui.brwOpenInTab}</span>
                </a>
                <button
                  type="button"
                  onClick={() => setFrameIssue(null)}
                  aria-label={ui.brwDismissNotice}
                  className={`min-w-[34px] min-h-[34px] rounded-lg border ${t.borderClass} flex items-center justify-center hover:bg-current/5 cursor-pointer`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Embedded Website Viewport (or Offline Guard) */}
          {!isOnline ? (
            <div className={`w-full h-[52vh] min-h-[340px] ${t.bgClass} flex items-center justify-center p-6`}>
              <div className={`max-w-md w-full p-6 rounded-2xl border ${t.borderClass} ${t.surfaceClass} text-center space-y-4`}>
                <div className={`w-11 h-11 mx-auto rounded-xl border ${t.borderClass} flex items-center justify-center`}>
                  <WifiOff className="w-5 h-5 opacity-80" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-semibold">{ui.brwOfflineTitle}</h3>
                  <p className={`text-xs sm:text-sm leading-relaxed ${t.mutedClass}`}>
                    {fill(ui.brwOfflineBody, { host: extractHostLabel(currentUrl) ?? '' })}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleHome}
                    className={`min-h-[40px] px-4 rounded-xl border ${t.borderClass} text-xs font-semibold cursor-pointer hover:bg-current/5`}
                  >
                    {ui.brwBackToShortcuts}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('tap', hapticsEnabled);
                      onTriggerLocalImport();
                    }}
                    className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${t.accentBgClass}`}
                  >
                    <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                    <span>{ui.brwImportLocal}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className={`relative w-full h-[64vh] min-h-[440px] lg:h-[70vh] ${t.bgClass}`}>
              <iframe
                key={`${activeTab.id}-${activeTab.reloadNonce}-${currentUrl}`}
                ref={frameRef}
                src={currentUrl}
                title={activeTab.title}
                sandbox={FRAME_SANDBOX}
                referrerPolicy="no-referrer"
                onLoad={handleFrameLoad}
                className="relative z-10 w-full h-full border-0 bg-transparent"
              />
            </div>
          )}

          {/* Honest Compatibility & Direct Open Footer */}
          <div
            className={`px-4 py-3 border-t ${t.borderClass} ${t.bgClass} flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs`}
          >
            <p className={t.mutedClass}>
              {ui.brwViewing} <strong>{extractHostLabel(currentUrl)}</strong> {ui.brwFooterHint}
            </p>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('tap', hapticsEnabled);
                  setFrameIssue('manual');
                }}
                aria-label={ui.brwHelpAria}
                title={ui.brwHelpTitle}
                className={`min-h-[38px] px-3 rounded-xl border ${t.borderClass} font-semibold inline-flex items-center gap-1.5 hover:bg-current/5 cursor-pointer whitespace-nowrap`}
              >
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>{ui.brwHelpButton}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('tap', hapticsEnabled);
                  onTriggerLocalImport();
                }}
                className={`min-h-[38px] px-3 rounded-xl border ${t.borderClass} font-semibold inline-flex items-center gap-1.5 hover:bg-current/5 cursor-pointer whitespace-nowrap`}
              >
                <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                <span>{ui.brwImportBook}</span>
              </button>
              <a
                href={currentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`min-h-[38px] px-3.5 rounded-xl font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${t.accentBgClass}`}
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span>{ui.brwOpenNewTab}</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
