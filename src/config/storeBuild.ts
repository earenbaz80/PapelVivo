/**
 * Marca de build para las tiendas (Google Play / App Store).
 *
 * Se activa con `vite build --mode store` (ver `.env.store`) y desactiva el
 * contenido precargado que puede incumplir la política de propiedad intelectual
 * de las tiendas: los accesos directos a portales de descarga, sus espejos y el
 * buscador que los usaba por defecto. Los marcadores que vigila el guard viven en
 * `src/data/portalMarkers.ts`; los dominios, en `src/data/webPortals.local.ts`
 * (ignorado por git).
 *
 * La build web normal (`vite build`) mantiene el comportamiento de siempre.
 */
export const IS_STORE_BUILD = import.meta.env.VITE_STORE_BUILD === 'true';
