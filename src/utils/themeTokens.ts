import type {
  LineHeightPreset,
  LineMeasurePreset,
  MarginPreset,
  ParagraphSpacingPreset,
  ReaderFontFamily,
  ReadingTheme,
  VerticalMarginPreset,
} from '../types/reader';

export interface ThemeStyleTokens {
  id: ReadingTheme;
  label: string;
  shortDesc: string;
  bgClass: string;
  /** Barra de cabecera/pie translúcida: deja ver el contenido con desenfoque. */
  barClass: string;
  surfaceClass: string;
  inkClass: string;
  mutedClass: string;
  borderClass: string;
  accentBgClass: string;
  accentTextClass: string;
  swatchBg: string;
  swatchInk: string;
  imageFilter: string;
  isDark: boolean;
}

export const THEME_TOKENS: Record<ReadingTheme, ThemeStyleTokens> = {
  eink: {
    id: 'eink',
    label: 'Papel Día',
    shortDesc: 'Papel mate monocromo',
    bgClass: 'bg-[#F3F2EC]',
    barClass: 'bg-[#F3F2EC]/85 backdrop-blur-md',
    surfaceClass: 'bg-[#EAE8E0]',
    inkClass: 'text-[#181816]',
    mutedClass: 'text-[#5C5A52]',
    borderClass: 'border-[#D5D2C7]',
    accentBgClass: 'bg-[#181816] text-[#F3F2EC]',
    accentTextClass: 'text-[#181816]',
    swatchBg: '#F3F2EC',
    swatchInk: '#181816',
    imageFilter: 'grayscale(100%) contrast(1.12)',
    isDark: false,
  },
  sepia: {
    id: 'sepia',
    label: 'Cálido',
    shortDesc: 'Luz frontal ámbar suave',
    bgClass: 'bg-[#EFE6D4]',
    barClass: 'bg-[#EFE6D4]/85 backdrop-blur-md',
    surfaceClass: 'bg-[#E5D9C2]',
    inkClass: 'text-[#2D2318]',
    mutedClass: 'text-[#6B5946]',
    borderClass: 'border-[#D2C2A6]',
    accentBgClass: 'bg-[#7C3F16] text-[#FAF5EB]',
    accentTextClass: 'text-[#7C3F16]',
    swatchBg: '#EFE6D4',
    swatchInk: '#2D2318',
    imageFilter: 'sepia(38%) contrast(1.05)',
    isDark: false,
  },
  night: {
    id: 'night',
    label: 'Nocturno',
    shortDesc: 'Oscuro OLED de descanso visual',
    bgClass: 'bg-[#111214]',
    barClass: 'bg-[#111214]/85 backdrop-blur-md',
    surfaceClass: 'bg-[#1A1C1F]',
    inkClass: 'text-[#D8D4CA] tracking-[0.01em]',
    mutedClass: 'text-[#969288]',
    borderClass: 'border-[#2B2E33]',
    accentBgClass: 'bg-[#D97706] text-[#111214]',
    accentTextClass: 'text-[#F59E0B]',
    swatchBg: '#111214',
    swatchInk: '#D8D4CA',
    imageFilter: 'brightness(0.84) contrast(1.06)',
    isDark: true,
  },
  color: {
    id: 'color',
    label: 'Modo Color',
    shortDesc: 'Cómics e ilustraciones fieles',
    bgClass: 'bg-[#FAFAF9]',
    barClass: 'bg-[#FAFAF9]/85 backdrop-blur-md',
    surfaceClass: 'bg-[#F0F0ED]',
    inkClass: 'text-[#141413]',
    mutedClass: 'text-[#575752]',
    borderClass: 'border-[#DCDCD6]',
    accentBgClass: 'bg-[#B45309] text-white',
    accentTextClass: 'text-[#B45309]',
    swatchBg: '#FFFFFF',
    swatchInk: '#B45309',
    imageFilter: 'saturate(1.06) contrast(1.02)',
    isDark: false,
  },
};

export const FONT_FAMILY_META: Record<
  ReaderFontFamily,
  { label: string; sample: string; cssFont: string; description: string }
> = {
  lora: {
    label: 'Lora',
    sample: 'Aa',
    cssFont: 'var(--font-serif-classic)',
    description: 'Serif clásica de libro',
  },
  fraunces: {
    label: 'Fraunces',
    sample: 'Aa',
    cssFont: 'var(--font-serif-editorial)',
    description: 'Editorial literaria',
  },
  jakarta: {
    label: 'Jakarta',
    sample: 'Aa',
    cssFont: 'var(--font-ui)',
    description: 'Sans limpia y moderna',
  },
  atkinson: {
    label: 'Atkinson',
    sample: 'Aa',
    cssFont: 'var(--font-dyslexic)',
    description: 'Alta legibilidad',
  },
};

export const LINE_HEIGHT_VALUES: Record<LineHeightPreset, number> = {
  compact: 1.38,
  normal: 1.62,
  relaxed: 1.88,
};

/**
 * Estilo real del `h2` de un bloque `heading` (`renderBlock` en ReaderView).
 * El paginador deriva de acá el alto de los títulos en vez de repetir los
 * números: si el título cambia de tamaño o de margen, la maquetación lo sigue
 * sin tocar dos archivos.
 */
export const READING_HEADING = {
  /** `fontSize` del título respecto del texto: redondeado, como en el `h2`. */
  scale: 1.32,
  /** `line-height` del `h2`. */
  lineHeight: 1.25,
  /** `mb-3` de Tailwind, en px; colapsa con el `space-y` del contenedor. */
  marginBottom: 12,
  /** `tracking-tight`: −0.025em, que el canvas no sabe medir. */
  trackingEm: -0.025,
} as const;

/**
 * Estilo real del bloque `image` que pinta `renderBlock`: el `BookCoverImage`
 * topado a 42vh, el marco con borde y el pie de foto. El paginador reserva
 * exactamente esto por bloque; antes suponía 0,68 del alto útil, que no
 * correspondía a nada de lo que se pinta y dejaba media página vacía cada vez
 * que entraba una imagen.
 */
export const READING_IMAGE = {
  /** `max-h-[42vh]`: tope de la imagen respecto del alto de la ventana. */
  maxViewportVh: 42,
  /** `border` del marco de la imagen: 1 px arriba y 1 px abajo. */
  borderPx: 2,
  /** `space-y-2` entre la imagen y el pie de foto. */
  captionGapPx: 8,
  /** `text-xs leading-snug` del `figcaption`: 12 px × 1,375. */
  captionLinePx: 16.5,
  /** `my-2` de la figura; colapsa con el `space-y` del contenedor al máximo. */
  figureMarginPx: 8,
} as const;


export const MARGIN_CLASSES: Record<MarginPreset, string> = {  minimal: 'px-2 sm:px-3',
  narrow: 'px-4 sm:px-6',
  medium: 'px-6 sm:px-10',
  wide: 'px-8 sm:px-16',
};

/**
 * Tope del ancho de texto de `LineMeasurePreset`, en px; `null` es sin tope.
 * Lo usan el lector (ancho máximo del artículo, centrado) y el paginador, que
 * recorta la columna al componer para que la línea pintada y la medida
 * coincidan.
 */
export const LINE_MEASURE_MAX_PX: Record<LineMeasurePreset, number | null> = {
  full: null,
  column: 600,
};

export const VERTICAL_MARGIN_CLASSES: Record<VerticalMarginPreset, string> = {
  minimal: 'py-1 sm:py-1.5',
  compact: 'py-2.5 sm:py-4',
  normal: 'py-5 sm:py-7',
};

export const PARAGRAPH_SPACING_CLASSES: Record<ParagraphSpacingPreset, string> = {
  compact: 'space-y-1.5',
  normal: 'space-y-3.5',
  relaxed: 'space-y-5',
};
