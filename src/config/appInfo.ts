import { version } from '../../package.json';
import type { AppLanguage } from '../types/reader';

/**
 * Metadatos que muestra el modal «Acerca de» de Ajustes. La versión sale de
 * `package.json`, que es el mismo número que se sube en `versionName` al
 * empaquetar, así no hay dos valores que puedan quedar desfasados.
 */
export const APP_INFO = {
  name: 'PapelVivo',
  developer: 'Edel Arencibia Baez',
  /** Mes de creación: se muestra formateado según el idioma de la interfaz. */
  createdAt: { year: 2026, month: 11 },
  version,
} as const;

const LOCALES: Record<AppLanguage, string> = {
  es: 'es-ES',
  en: 'en-US',
  de: 'de-DE',
  fr: 'fr-FR',
  it: 'it-IT',
  pt: 'pt-PT',
};

/** «Noviembre de 2026», «November 2026», «Novembre 2026»… */
export function formatCreatedAt(lang: AppLanguage): string {
  const { year, month } = APP_INFO.createdAt;
  const date = new Date(Date.UTC(year, month - 1, 1));
  const formatted = new Intl.DateTimeFormat(LOCALES[lang] ?? LOCALES.en, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}
