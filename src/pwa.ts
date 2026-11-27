import { registerSW } from 'virtual:pwa-register';

/**
 * Registra el service worker de la PWA. Vive detrás de `#pwa` para que la build
 * de tienda, que no usa PWA, resuelva a `pwa.empty.ts` y el módulo virtual no
 * entre al grafo: así no se empaquetan `sw.js` ni workbox en el AAB.
 */
export function registerAppServiceWorker(): void {
  registerSW({ immediate: true });
}
