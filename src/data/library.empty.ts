import type { BookItem } from '../types/reader';

/**
 * Biblioteca inicial de la build de tienda: vacía.
 *
 * Los libros de ejemplo viven en `library.ts` con sus portadas (5 MB de
 * imágenes) y sólo entran al build web/personal. Vite resuelve
 * `#initial-library` a este módulo con `--mode store`, así ni los textos ni las
 * imágenes de demostración viajan en el AAB. La app arranca con la estantería
 * vacía y el usuario importa sus propios archivos.
 */
export const INITIAL_LIBRARY: BookItem[] = [];
