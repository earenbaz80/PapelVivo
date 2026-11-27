import type {AppLanguage} from '../types/reader';

export interface WebPortalCopy {
  subtitles: {epub: string; library: string};
  descriptions: {epub: string; library: string};
  mirrorListLabel: string;
  epubCatalogLabel: string;
}

/**
 * Copy de los accesos precargados cuando no hay archivo local.
 *
 * Los textos reales —que nombran los portales, sus espejos y su catálogo— viven
 * en `src/data/webPortals.local.ts`, ignorado por git: este módulo versionado
 * sólo conserva la forma del tipo y un sustituto vacío, así un clon sin el
 * archivo local compila y el bundle público no menciona ningún portal.
 *
 * No importar estas cadenas desde componentes ni desde `translations.ts`: las
 * consume únicamente `webPortals.ts`, que en la build de tienda se sustituye por
 * `webPortals.empty.ts`.
 */
export const EMPTY_PORTAL_COPY: WebPortalCopy = {
  subtitles: {epub: '', library: ''},
  descriptions: {epub: '', library: ''},
  mirrorListLabel: '',
  epubCatalogLabel: '',
};

export type PortalCopyByLanguage = Partial<Record<AppLanguage, WebPortalCopy>>;
