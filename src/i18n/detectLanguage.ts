import type { AppLanguage } from '../types/reader';

export const SUPPORTED_UI_LANGUAGES: AppLanguage[] = ['es', 'en', 'de', 'fr', 'it', 'pt'];

/**
 * Idioma inicial: el del sistema si está entre los seis soportados; si no, 'en'.
 * Se mira la lista completa de preferencias y se aceptan variantes regionales
 * (es-ES, de-AT, pt-BR…). Sin red: sólo `navigator`.
 */
export function detectInitialLanguage(): AppLanguage {
  if (typeof navigator === 'undefined') return 'en';
  const candidates = [navigator.language, ...(navigator.languages ?? [])];
  for (const tag of candidates) {
    if (!tag) continue;
    const base = tag.slice(0, 2).toLowerCase() as AppLanguage;
    if (SUPPORTED_UI_LANGUAGES.includes(base)) return base;
  }
  return 'en';
}

/** Idioma pedido por la URL (`?lang=en`) si es uno de los soportados. */
export function languageFromQuery(search: string): AppLanguage | null {
  const param = new URLSearchParams(search).get('lang');
  if (!param) return null;
  const base = param.slice(0, 2).toLowerCase() as AppLanguage;
  return SUPPORTED_UI_LANGUAGES.includes(base) ? base : null;
}
