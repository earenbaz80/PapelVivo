/**
 * Marcadores de los portales de descarga que el guard de la build de tienda
 * busca en el `dist` (`build/storeBundleGuard.ts`) y que `isPortalHost` usa
 * para reconocer un portal por su dominio.
 *
 * Este archivo no tiene dependencias a propósito: `vite.config.ts` lo importa al
 * cargar la configuración, antes de que existan los alias de Vite, así que no
 * puede tirar de módulos resueltos por `resolve.alias`.
 *
 * Los dominios reales no están acá ni en ningún archivo versionado: viven en
 * `src/data/webPortals.local.ts`, que git ignora. Ver «Portales de descarga» en
 * el README.
 */
export const PORTAL_MARKERS = [
  'epublibre',
  'z-library',
  'zlibrary',
  'z-lib',
  'singlelogin',
  '1lib',
] as const;
