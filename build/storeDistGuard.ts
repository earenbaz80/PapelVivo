import fs from 'node:fs';
import path from 'node:path';
import type {Plugin} from 'vite';

/**
 * Tercera red de la build de tienda: comprobar que el recorte llegó al `dist`.
 *
 * Los sustitutos de `#initial-library` y `#pwa`, el filtro de las imágenes demo
 * y `storeDropWebLeftovers` son estructurales, pero un alias cambiado, la PWA
 * reactivada o un copiado manual de `public/` volverían a meter megas en el AAB
 * sin que nada avise. Este guard recorre el `dist` ya escrito y aborta.
 */

/** Archivos del hosting web y de la PWA que una app nativa no usa. */
export const STORE_WEB_LEFTOVERS = ['sw.js', '_redirects', 'manifest.webmanifest'];

/** Imágenes que sólo sostienen la biblioteca de ejemplo (portadas y páginas). */
export const DEMO_IMAGE_FILES = new Set([
  'cover_faros_sur_cropped.jpg',
  'cover_atlas_flora_cropped.jpg',
  'cover_atlas_flora_1795500479525.jpg',
  'comic_pagina_puerto_cropped.jpg',
  'comic_pagina_puerto_1795500480832.jpg',
  'comic_pagina_observatorio_1795500480543.jpg',
  'plate_botanica_austral_1795500481093.jpg',
]);

const DEMO_IMAGE_DIR = path.join('src', 'assets', 'images');

/** Workbox deja prefijos con hash; el patrón lo comparten el borrado y la guarda. */
export const WORKBOX_PATTERN = /^workbox-.*\.js$/;

/** Lista de problemas del `dist` de tienda; vacía si está limpio. */
export function findStoreDistProblems(distDir: string): string[] {
  if (!fs.existsSync(distDir)) {
    return [`no existe ${distDir}`];
  }

  const problems: string[] = [];

  for (const name of STORE_WEB_LEFTOVERS) {
    if (fs.existsSync(path.join(distDir, name))) {
      problems.push(`${name} volvió al dist`);
    }
  }

  for (const entry of fs.readdirSync(distDir)) {
    if (WORKBOX_PATTERN.test(entry)) {
      problems.push(`${entry} volvió al dist`);
    }
  }

  const imagesDir = path.join(distDir, DEMO_IMAGE_DIR);
  if (fs.existsSync(imagesDir)) {
    for (const entry of fs.readdirSync(imagesDir)) {
      if (DEMO_IMAGE_FILES.has(entry)) {
        problems.push(`imagen de la biblioteca de ejemplo: ${DEMO_IMAGE_DIR}/${entry}`);
      }
    }
  }

  const indexHtml = path.join(distDir, 'index.html');
  if (
    fs.existsSync(indexHtml) &&
    fs.readFileSync(indexHtml, 'utf8').includes('manifest.webmanifest')
  ) {
    problems.push('index.html sigue enlazando manifest.webmanifest');
  }

  return problems;
}

/** Plugin de Vite: se agrega al final de la build de tienda, después de limpiar. */
export function storeDistGuard(): Plugin {
  let distDir = 'dist';
  let buildFailed = false;
  let log: (message: string) => void = (message) => console.log(message);

  return {
    name: 'papelvivo-store-dist-guard',
    buildEnd(error) {
      // Si la compilación falló, el `dist` es de una build anterior: no se
      // revisa ni se declara limpio.
      buildFailed = Boolean(error);
    },
    configResolved(config) {
      distDir = path.resolve(config.root, config.build.outDir);
      log = (message) => config.logger.info(message);
    },
    closeBundle() {
      if (buildFailed) return;
      const problems = findStoreDistProblems(distDir);
      if (problems.length > 0) {
        throw new Error(
          [
            '✖ La build de tienda volvió a incluir restos web o la biblioteca de ejemplo; se abortó la compilación.',
            ...problems.map((problem) => `  · ${problem}`),
            '  Revisá los alias #initial-library y #pwa, el `disable` de VitePWA y el filtro de DEMO_IMAGE_FILES en vite.config.ts.',
          ].join('\n')
        );
      }
      log('✔ Build de tienda sin restos web ni biblioteca de ejemplo.');
    },
  };
}
