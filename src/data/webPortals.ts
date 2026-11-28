import type {AppLanguage} from '../types/reader';
import {
  EMPTY_PORTAL_COPY,
  type PortalCopyByLanguage,
  type WebPortalCopy,
} from '../i18n/webPortalTranslations';
import {PORTAL_MARKERS} from './portalMarkers';
import {LOCAL_PORTALS} from '#portals-local';

export type {WebPortalCopy};

export interface BrowserShortcut {
  id: string;
  name: string;
  url: string;
  searchUrlTemplate?: string;
  subtitle: string;
  description: string;
  builtIn?: boolean;
  mirrors?: { label: string; url: string }[];
}

/** Los dos accesos precargados. El nombre del slot es el de la copy. */
export type PortalSlot = 'epub' | 'library';

export interface PortalMirror {
  label: string;
  url: string;
}

/**
 * Lo que aporta `src/data/webPortals.local.ts` (ignorado por git).
 *
 * Acá está todo lo que identifica a los portales —dominios, espejos, etiquetas
 * y placeholders—, así el repositorio publica la forma del módulo pero ningún
 * dominio vivo. Sin el archivo local, `#portals-local` resuelve al sustituto
 * vacío (`webPortals.local.empty.ts`) y la app arranca sin accesos precargados.
 */
export interface LocalPortalConfig {
  ids: Record<PortalSlot, string>;
  names: Record<PortalSlot, string>;
  hosts: readonly string[];
  /** Orígenes de cada acceso; `epubCatalog` es el catálogo del primero. */
  origins: Record<PortalSlot | 'epubCatalog', string>;
  /** Texto que se muestra como host de cada acceso (subtítulo y espejos). */
  hostLabels: Record<PortalSlot, string>;
  libraryMirrors: PortalMirror[];
  urlExample: string;
  urlPlaceholder: string;
  searchTemplates: Record<PortalSlot, (origin: string) => string>;
  /** Copy por idioma de los accesos; si falta, se usa el inglés y luego vacío. */
  copy?: PortalCopyByLanguage;
}

export {PORTAL_MARKERS};

export const PORTAL_HOSTS = LOCAL_PORTALS.hosts;

/** Identificadores internos de los accesos precargados. */
export const PORTAL_IDS = LOCAL_PORTALS.ids;

export const PORTAL_NAMES = LOCAL_PORTALS.names;

/** Plantillas de búsqueda, construidas sobre el origen del espejo activo. */
export const PORTAL_SEARCH_TEMPLATES = LOCAL_PORTALS.searchTemplates;

export const DEFAULT_PORTAL_SEARCH_ID: string = LOCAL_PORTALS.ids.epub;
export const PORTAL_URL_EXAMPLE = LOCAL_PORTALS.urlExample;
export const PORTAL_URL_PLACEHOLDER = LOCAL_PORTALS.urlPlaceholder;

export const MIRROR_LIST: PortalMirror[] = LOCAL_PORTALS.libraryMirrors;

/** Copy de los accesos para el idioma pedido; vacía si no hay archivo local. */
export function getWebPortalCopy(language: AppLanguage): WebPortalCopy {
  const copy = LOCAL_PORTALS.copy;
  return copy?.[language] ?? copy?.en ?? EMPTY_PORTAL_COPY;
}

function slotOf(shortcutId: string): PortalSlot | null {
  if (shortcutId === PORTAL_IDS.epub) return 'epub';
  if (shortcutId === PORTAL_IDS.library) return 'library';
  return null;
}

function getEpubLibreMirrors(language: AppLanguage): PortalMirror[] {
  const {origins, hostLabels} = LOCAL_PORTALS;
  if (!origins.epub) return [];
  const mirrors: PortalMirror[] = [{label: hostLabels.epub, url: origins.epub}];
  if (origins.epubCatalog) {
    mirrors.push({
      label: getWebPortalCopy(language).epubCatalogLabel,
      url: origins.epubCatalog,
    });
  }
  return mirrors;
}

export function getPortalSubtitle(
  shortcutId: string,
  host: string,
  language: AppLanguage
): string {
  const slot = slotOf(shortcutId);
  if (!slot) return '';
  return `${host} · ${getWebPortalCopy(language).subtitles[slot]}`;
}

export function getMirrorListLabel(language: AppLanguage): string {
  return getWebPortalCopy(language).mirrorListLabel;
}

export function getWebShortcuts(language: AppLanguage): BrowserShortcut[] {
  const {origins, ids, names, hostLabels, libraryMirrors, searchTemplates} =
    LOCAL_PORTALS;
  const copy = getWebPortalCopy(language);
  const shortcuts: BrowserShortcut[] = [];

  if (origins.epub) {
    shortcuts.push({
      id: ids.epub,
      name: names.epub,
      url: origins.epub,
      searchUrlTemplate: searchTemplates.epub(origins.epub),
      subtitle: getPortalSubtitle(ids.epub, hostLabels.epub, language),
      description: copy.descriptions.epub,
      builtIn: true,
      mirrors: getEpubLibreMirrors(language),
    });
  }

  if (origins.library) {
    shortcuts.push({
      id: ids.library,
      name: names.library,
      url: origins.library,
      searchUrlTemplate: searchTemplates.library(origins.library),
      subtitle: getPortalSubtitle(ids.library, hostLabels.library, language),
      description: copy.descriptions.library,
      builtIn: true,
      mirrors: [...libraryMirrors],
    });
  }

  return shortcuts;
}

/**
 * Buscador de reserva de la web (la build de tienda va a un buscador neutral).
 *
 * Devuelve '' cuando no hay archivo local, es decir cuando no hay ningún origen
 * sobre el que armar la búsqueda. Quien navegue tiene que descartar ese valor:
 * una cadena vacía no es un destino válido.
 */
export const portalFallbackSearch = (term: string): string => {
  const {origins, searchTemplates} = LOCAL_PORTALS;
  if (!origins.epub) return '';
  return searchTemplates
    .epub(origins.epub)
    .replace('{q}', encodeURIComponent(term));
};

/** Dominio de portal: se usa para títulos, espejos y el cambio rápido de host. */
export function isPortalHost(url: string): boolean {
  let host = url;
  try {
    host = new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    // deja el valor original
  }
  const normalized = host.toLowerCase();
  if (PORTAL_HOSTS.some((known) => normalized.includes(known))) return true;
  return PORTAL_MARKERS.some((marker) => normalized.includes(marker));
}
