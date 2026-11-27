import { Moon, Palette, Sun, Sunset, type LucideIcon } from 'lucide-react';
import type { UIStrings } from '../i18n/translations';
import type {
  LineMeasurePreset,
  MarginPreset,
  ParagraphSpacingPreset,
  ReaderFontFamily,
  ReadingTheme,
  VerticalMarginPreset,
} from '../types/reader';

/**
 * Claves de texto de las opciones del lector, en un solo lugar.
 *
 * Antes vivían duplicadas en `LibraryView` (ajustes rápidos de la biblioteca) y
 * en `TypographySheet` (hoja de tipografía), con nombres distintos para los
 * mismos valores: agregar un tema o una fuente obligaba a tocar los dos
 * archivos y a mantener las listas en sincronía. Acá cada opción se declara una
 * vez y ambos consumidores leen la misma tabla.
 *
 * Los valores son literales de `keyof UIStrings` a propósito: es lo que permite
 * que `scripts/check-ui-strings.mjs` los siga como uso de la clave.
 */

export const THEME_LABEL_KEYS: Record<ReadingTheme, keyof UIStrings> = {
  eink: 'themeEink',
  sepia: 'themeSepia',
  night: 'themeNight',
  color: 'themeColor',
};

/**
 * Icono de cada tema, como componente de lucide y no como JSX: el consumidor
 * decide tamaño y clases (`const Icon = THEME_ICONS[key]`). Así sumar un tema
 * es agregar una fila acá, sin tocar las dos pantallas que lo muestran.
 */
export const THEME_ICONS: Record<ReadingTheme, LucideIcon> = {
  eink: Sun,
  sepia: Sunset,
  night: Moon,
  color: Palette,
};

/** Descripción larga del tema, para las tarjetas de ajustes. */
export const THEME_DESC_KEYS: Record<ReadingTheme, keyof UIStrings> = {
  eink: 'themeEinkDesc',
  sepia: 'themeSepiaDesc',
  night: 'themeNightDesc',
  color: 'themeColorDesc',
};

/** Etiqueta corta que la hoja de tipografía muestra bajo el nombre del tema. */
export const THEME_SUB_KEYS: Record<ReadingTheme, keyof UIStrings> = {
  eink: 'typThemePaper',
  sepia: 'typThemePaper',
  night: 'typThemeDark',
  color: 'typThemeComic',
};

export const FONT_DESC_KEYS: Record<ReaderFontFamily, keyof UIStrings> = {
  lora: 'fontLoraDesc',
  fraunces: 'fontFrauncesDesc',
  jakarta: 'fontJakartaDesc',
  atkinson: 'fontAtkinsonDesc',
};

export const MARGIN_LABEL_KEYS: Record<MarginPreset, keyof UIStrings> = {
  minimal: 'marginMinimal',
  narrow: 'marginNarrow',
  medium: 'marginMedium',
  wide: 'marginWide',
};

export const LINE_MEASURE_KEYS: Record<LineMeasurePreset, keyof UIStrings> = {
  full: 'lineMeasureFull',
  column: 'lineMeasureColumn',
};

export const VERTICAL_MARGIN_LABEL_KEYS: Record<VerticalMarginPreset, keyof UIStrings> = {
  minimal: 'vmarginMinimal',
  compact: 'vmarginCompact',
  normal: 'vmarginNormal',
};

export const PARAGRAPH_SPACING_KEYS: Record<ParagraphSpacingPreset, keyof UIStrings> = {
  compact: 'spacingCompact',
  normal: 'spacingNormal',
  relaxed: 'spacingRelaxed',
};
