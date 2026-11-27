/**
 * Ruta de la política de privacidad.
 *
 * La página se sirve en `/privacidad` (y también acepta `#/privacidad`), así que
 * la misma URL publicada con la versión web sirve para la ficha de Google Play.
 * Es una SPA: los hosts estáticos necesitan reescribir a `index.html`
 * (`public/_redirects` ya lo hace en Netlify y Cloudflare Pages).
 */

export const PRIVACY_PATH = '/privacidad';

const ROUTE_EVENT = 'papelvivo:route';

function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

export function isPrivacyRoute(location: Location = window.location): boolean {
  return (
    normalizePath(location.pathname) === PRIVACY_PATH ||
    location.hash === `#${PRIVACY_PATH}` ||
    location.hash === '#privacidad'
  );
}

/** URL pública de la política (la que se pega en Play Console). */
export function privacyUrl(location: Location = window.location): string {
  return `${location.origin}${PRIVACY_PATH}`;
}

/**
 * ¿Estamos dentro del WebView de Capacitor? Ahí no hay servidor que resuelva
 * rutas, así que la navegación usa hash para no recargar `index.html`.
 */
export function isNativeShell(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

function emitRouteChange(): void {
  window.dispatchEvent(new Event(ROUTE_EVENT));
}

export function openPrivacyRoute(): void {
  if (!isPrivacyRoute()) {
    window.history.pushState(
      { papelvivoView: 'privacy' },
      '',
      isNativeShell() ? `#${PRIVACY_PATH}` : PRIVACY_PATH
    );
  }
  emitRouteChange();
}

export function closePrivacyRoute(): void {
  if (window.history.state?.papelvivoView === 'privacy') {
    // Veníamos de la app: deshacemos la entrada en vez de acumular historial.
    window.history.back();
    return;
  }
  // Entrada directa (enlace compartido o Play Console): volvemos a la raíz.
  window.history.replaceState({}, '', '/');
  emitRouteChange();
}

export function onPrivacyRouteChange(listener: () => void): () => void {
  const handler = () => listener();
  window.addEventListener('popstate', handler);
  window.addEventListener('hashchange', handler);
  window.addEventListener(ROUTE_EVENT, handler);
  return () => {
    window.removeEventListener('popstate', handler);
    window.removeEventListener('hashchange', handler);
    window.removeEventListener(ROUTE_EVENT, handler);
  };
}
