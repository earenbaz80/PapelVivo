import type {BrowserShortcut, WebPortalCopy} from './webPortals';
import {EMPTY_PORTAL_COPY} from '../i18n/webPortalTranslations';
import type {AppLanguage} from '../types/reader';

/**
 * Sustituto vacío para la build de tienda: Vite resuelve `#web-portals` a este
 * archivo con `--mode store`, así que ningún nombre, identificador ni dominio
 * de portal entra al grafo de módulos, aunque falle el guard.
 */
export const PORTAL_MARKERS: readonly string[] = [];
export const PORTAL_HOSTS: readonly string[] = [];
export const PORTAL_IDS = {epub: '', library: ''} as const;
export const PORTAL_NAMES = {epub: '', library: ''} as const;
export const PORTAL_SEARCH_TEMPLATES = {
  epub: (_origin: string) => '',
  library: (_origin: string) => '',
} as const;
export const DEFAULT_PORTAL_SEARCH_ID = '';
export const PORTAL_URL_EXAMPLE = '';
export const PORTAL_URL_PLACEHOLDER = '';
export const MIRROR_LIST: { label: string; url: string }[] = [];
export function getWebShortcuts(_language: AppLanguage): BrowserShortcut[] {
  return [];
}
export function getPortalSubtitle(
  _shortcutId: string,
  _host: string,
  _language: AppLanguage
): string {
  return '';
}
export function getMirrorListLabel(_language: AppLanguage): string {
  return '';
}
export function getWebPortalCopy(_language: AppLanguage): WebPortalCopy {
  return EMPTY_PORTAL_COPY;
}
export const portalFallbackSearch = (_term: string): string => '';
export const isPortalHost = (_url: string): boolean => false;
