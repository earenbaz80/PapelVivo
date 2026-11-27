/**
 * Build de tienda: la app nativa no registra service worker (los assets ya
 * viajan en el binario y un precache sólo agregaría caché vieja entre
 * actualizaciones). Vite resuelve `#pwa` a este módulo con `--mode store`.
 */
export function registerAppServiceWorker(): void {}
