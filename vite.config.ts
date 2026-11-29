import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {defineConfig, type Plugin} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';
import {BUILD_INPUTS_FILE, buildInputsOf} from './build/buildInputs';
import {storeBundleGuard} from './build/storeBundleGuard';
import {
  DEMO_IMAGE_FILES,
  STORE_WEB_LEFTOVERS,
  WORKBOX_PATTERN,
  storeDistGuard,
} from './build/storeDistGuard';

// ESM-safe project root (avoids __dirname, which Vite's native config loader drops)
const projectRoot = fileURLToPath(new URL('.', import.meta.url));

/**
 * Deja en `dist/` el recorte de `package.json` con el que se compiló, para que
 * `check:artifacts` compare contenido en vez de fecha: tocar `scripts` no
 * cambia ningún artefacto y no debería obligar a reconstruir los cuatro.
 */
const writeBuildInputs: Plugin = {
  name: 'write-build-inputs',
  apply: 'build',
  closeBundle(): void {
    const dist = path.resolve(projectRoot, 'dist');
    if (!fs.existsSync(dist)) return;
    try {
      const pkg = JSON.parse(fs.readFileSync(path.resolve(projectRoot, 'package.json'), 'utf8'));
      fs.writeFileSync(
        path.join(dist, BUILD_INPUTS_FILE),
        `${JSON.stringify({package: buildInputsOf(pkg)}, null, 2)}\n`
      );
    } catch {
      // Sin registro, el chequeo avisa que no puede comparar esta parte. No se
      // aborta un build entero por un archivo de metadatos.
    }
  },
};

/**
 * La build de tienda es una app nativa: no necesita el fallback de rutas del
 * hosting web ni el service worker de la PWA. Se borran del `dist` para que no
 * viajen en el AAB.
 */
const storeDropWebLeftovers: Plugin = {
  name: 'store-drop-web-leftovers',
  apply: 'build',
  closeBundle(): void {
    const distDir = path.resolve(projectRoot, 'dist');
    if (!fs.existsSync(distDir)) return;
    // Misma lista y mismo patrón que revisa `storeDistGuard`: si acá se agrega
    // un resto, la guarda lo empieza a exigir sin tocar nada más.
    for (const name of STORE_WEB_LEFTOVERS) {
      fs.rmSync(path.join(distDir, name), {force: true});
    }
    for (const entry of fs.readdirSync(distDir)) {
      if (WORKBOX_PATTERN.test(entry)) {
        fs.rmSync(path.join(distDir, entry), {force: true});
      }
    }
  },
};

export default defineConfig(({mode}) => {
  // Única fuente de verdad del modo tienda. `isStoreMode` apaga los portales
  // precargados y activa los guards; `isStoreBundle` agrega el recorte (sin
  // PWA, sin biblioteca de ejemplo y sin restos del hosting web). `PV_DEMO=1`
  // mantiene la demo para trabajar en local (la ficha captura contenido real
  // importado), pero sigue siendo tienda.
  const isStoreMode = mode === 'store';
  const isStoreBundle = isStoreMode && !process.env.PV_DEMO;
  const distDir = path.resolve(projectRoot, 'dist');

  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        // En la build de tienda no hay PWA: sin sw.js, sin workbox y sin
        // manifest web. `PV_DEMO=1` la reactiva en las builds locales con la
        // biblioteca de ejemplo.
        disable: isStoreBundle,
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'],
        manifest: {
          id: '/',
          name: 'PapelVivo — Lector de libros y cómics',
          short_name: 'PapelVivo',
          description:
            'Lector adaptativo de libros electrónicos y cómics, con modo papel mate, lectura nocturna y color para ilustraciones.',
          theme_color: '#F3F2EC',
          background_color: '#F3F2EC',
          display: 'standalone',
          orientation: 'any',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: ['**/*.{js,mjs,css,html,ico,png,svg,jpg,json,woff,woff2}'],
          // Los packs de Wikcionario se descargan sólo si el usuario los instala:
          // no entran al precache para no engordar el arranque offline.
          // Sólo se empaquetan los subsets latin/latin-ext: los packs de
          // Wikcionario se descargan aparte y las fuentes no latinas ya no
          // existen en el build (caen al fallback del sistema).
          globIgnores: ['**/dictionaries/**'],
          // Sin runtimeCaching para Google Fonts: las tipografías viven en
          // public/fonts y entran al precache por globPatterns.
        },
        // En desarrollo no se registra service worker: el precache servía el
        // index.html viejo y falseaba las mediciones de red. La PWA se prueba
        // con `vite preview` o el build.
        devOptions: {
          enabled: false,
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const srcAssets = path.resolve(projectRoot, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {
              recursive: true,
              force: true,
              filter: (source) =>
                !(isStoreBundle && DEMO_IMAGE_FILES.has(path.basename(source))),
            });
          }
        },
      },
      // El registro de `package.json` va antes de los guards del modo tienda:
      // tiene que sobrevivir al recorte para llegar al AAB y al IPA.
      writeBuildInputs,
      // Build de tienda: aborta si sobrevive algún portal de descarga o acceso
      // precargado en el bundle. Sólo se activa con `vite build --mode store`.
      ...(isStoreMode ? [storeBundleGuard()] : []),
      // Limpia lo que dejan los plugins anteriores en el `dist` de tienda.
      ...(isStoreBundle ? [storeDropWebLeftovers] : []),
      // Última: revienta si el recorte no se ve en el `dist`.
      ...(isStoreBundle ? [storeDistGuard()] : []),
    ],
    resolve: {
      alias: {
        '@': projectRoot,
        // La build de tienda no carga la lista de portales de descarga: se
        // sustituye por un módulo vacío, así ningún dominio entra al bundle
        // aunque el guard fallara.
        '#web-portals': path.resolve(
          projectRoot,
          isStoreMode ? 'src/data/webPortals.empty.ts' : 'src/data/webPortals.ts'
        ),
        // Dominios, espejos y etiquetas de los portales de descarga: viven en un
        // archivo local ignorado por git. Si no está (clon nuevo, CI), el
        // sustituto vacío deja la app sin accesos precargados y sin dominios en
        // el bundle. La build de tienda no llega acá: `#web-portals` ya apunta
        // al módulo vacío.
        '#portals-local': path.resolve(
          projectRoot,
          fs.existsSync(path.resolve(projectRoot, 'src/data/webPortals.local.ts'))
            ? 'src/data/webPortals.local.ts'
            : 'src/data/webPortals.local.empty.ts'
        ),
        // Biblioteca de ejemplo y registro de la PWA: la build de tienda usa los
        // sustitutos vacíos, para no cargar 5 MB de imágenes demo ni sw.js.
        '#initial-library': path.resolve(
          projectRoot,
          isStoreBundle ? 'src/data/library.empty.ts' : 'src/data/library.ts'
        ),
        '#pwa': path.resolve(
          projectRoot,
          isStoreBundle ? 'src/pwa.empty.ts' : 'src/pwa.ts'
        ),
        // Estadísticas de arranque: la web/personal abre con la semana de
        // ejemplo y la build de tienda sin historial, para no mostrar minutos
        // que nadie leyó.
        '#default-stats': path.resolve(
          projectRoot,
          isStoreBundle ? 'src/data/defaultStats.empty.ts' : 'src/utils/readingStats.ts'
        ),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
