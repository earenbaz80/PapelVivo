import type {LocalPortalConfig} from './webPortals';

/**
 * Sustituto vacío de `src/data/webPortals.local.ts`.
 *
 * El archivo real está ignorado por git porque lleva los dominios y espejos de
 * los portales de descarga. Este sustituto versionado tiene la misma forma, así
 * un clon sin ese archivo compila y funciona: `vite.config.ts` resuelve
 * `#portals-local` a este archivo cuando el local no existe, y `tsconfig.json`
 * lo deja como segundo candidato de `paths` para que `tsc` haga lo mismo.
 *
 * Para tener los accesos precargados en la build personal:
 *
 *   cp src/data/webPortals.local.empty.ts src/data/webPortals.local.ts
 *
 * y completá `origins`, `hosts`, `hostLabels`, `libraryMirrors`, `urlExample` y
 * `urlPlaceholder` con los valores reales. No se versiona: ver «Portales de
 * descarga» en el README.
 */
export const LOCAL_PORTALS: LocalPortalConfig = {
  ids: {epub: '', library: ''},
  names: {epub: '', library: ''},
  hosts: [],
  origins: {epub: '', epubCatalog: '', library: ''},
  hostLabels: {epub: '', library: ''},
  libraryMirrors: [],
  urlExample: '',
  urlPlaceholder: '',
  searchTemplates: {
    epub: () => '',
    library: () => '',
  },
};
