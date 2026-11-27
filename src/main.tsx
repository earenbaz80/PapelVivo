import {createRoot} from 'react-dom/client';
// `#pwa` apunta al registro real de la PWA; en la build de tienda resuelve a un
// módulo vacío, para que sw.js y workbox no entren al AAB.
import {registerAppServiceWorker} from '#pwa';
import App from './App.tsx';
import './index.css';

// En las apps nativas (Capacitor) los assets ya vienen dentro del binario: un
// service worker sólo agregaría caché vieja entre actualizaciones.
const isNativeApp = Boolean(
  (window as unknown as {Capacitor?: {isNativePlatform?: () => boolean}}).Capacitor?.isNativePlatform?.()
);

/**
 * En desarrollo no debe quedar ningún service worker: un precache viejo sirve
 * el `index.html` anterior y falsea las mediciones de red. Si quedó uno de
 * cuando `devOptions.enabled` estaba activo, se desregistra, se vacía la caché
 * y se recarga una sola vez para que el HTML venga del servidor.
 */
async function clearDevServiceWorker(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations.map((registration) => registration.unregister()));
  if ('caches' in window) {
    const names = await caches.keys();
    await Promise.all(names.map((name) => caches.delete(name)));
  }
  if (registrations.length > 0 && !sessionStorage.getItem('pv-dev-sw-cleared')) {
    sessionStorage.setItem('pv-dev-sw-cleared', '1');
    location.reload();
  }
}

if (import.meta.env.DEV) {
  if (!isNativeApp) clearDevServiceWorker().catch(() => undefined);
} else if (!isNativeApp) {
  registerAppServiceWorker();
}

createRoot(document.getElementById('root')!).render(<App />);
