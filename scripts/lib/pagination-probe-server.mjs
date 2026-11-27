/**
 * Servidor propio del probe de paginado.
 *
 * El verificador necesita medir con el canvas de un navegador de verdad, y para
 * eso hay que servirle una página. Antes dependía de que hubiera un Vite
 * levantado (`bun run dev`) sirviendo `scripts/pagination-probe.html` y
 * compilando el TypeScript al vuelo; sin servidor, el cotejo con el navegador se
 * quedaba sin hacer.
 *
 * Acá el propio verificador arma todo lo que la página necesita y lo sirve en
 * 127.0.0.1 con un puerto libre:
 *
 * - el bundle del probe, compilado con `Bun.build` (el mismo `paginateChapters`
 *   y la misma auditoría, sin Vite);
 * - la página, que es `scripts/pagination-probe.html` con dos cambios: el
 *   bundle servido por este servidor y las variables `--font-*` de
 *   `src/index.css` en vez de la hoja de la app (que la arma Tailwind y acá no
 *   hace falta: el paginador sólo lee esas cuatro variables);
 * - las tipografías paquetadas de `public/fonts`, sin las cuales Chromium mide
 *   la serif de reserva y los conteos no son los del lector.
 *
 * Cada sustitución sobre el HTML se verifica: si la página cambia de forma, el
 * servidor falla con un mensaje claro en vez de servir algo que mida mal.
 */
import { join } from 'node:path';

const PROJECT_ROOT = join(import.meta.dir, '..', '..');
const PROBE_HTML = join(PROJECT_ROOT, 'scripts', 'pagination-probe.html');
const PROBE_ENTRY = join(PROJECT_ROOT, 'scripts', 'pagination-probe.js');
const FONTS_DIR = join(PROJECT_ROOT, 'public', 'fonts');
const INDEX_CSS = join(PROJECT_ROOT, 'src', 'index.css');

/** Variables de tipografía que lee `resolveFontFamily` en el paginador. */
const FONT_VARIABLES = [
  '--font-ui',
  '--font-serif-classic',
  '--font-serif-editorial',
  '--font-dyslexic',
];

async function buildBundle() {
  const result = await Bun.build({
    entrypoints: [PROBE_ENTRY],
    target: 'browser',
    format: 'esm',
  });
  if (!result.success) {
    const detail = result.logs.map((log) => String(log)).join('\n');
    throw new Error(`no se pudo compilar el probe:\n${detail}`);
  }
  return await result.outputs[0].text();
}

/** `:root` con las cuatro variables, copiadas de la hoja real para no desviarse. */
async function fontVariablesCss() {
  const css = await Bun.file(INDEX_CSS).text();
  const lines = FONT_VARIABLES.map((name) => {
    const match = new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(css);
    if (!match) throw new Error(`no encontré ${name} en src/index.css`);
    return `  ${name}: ${match[1].trim()};`;
  });
  return `:root {\n${lines.join('\n')}\n}\n`;
}

function replaceOnce(html, from, to, purpose) {
  if (!html.includes(from)) {
    throw new Error(
      `la página del probe cambió: no encontré ${purpose} (esperaba «${from}» en scripts/pagination-probe.html)`
    );
  }
  return html.replace(from, to);
}

async function pageHtml() {
  const original = await Bun.file(PROBE_HTML).text();
  const vars = await fontVariablesCss();
  const withVars = replaceOnce(
    original,
    '<link rel="stylesheet" href="/src/index.css" />',
    `<style>\n${vars}</style>`,
    'la hoja de la app'
  );
  return replaceOnce(
    withVars,
    '<script type="module" src="./pagination-probe.js"></script>',
    '<script type="module" src="/probe.js"></script>',
    'el script del probe'
  );
}

const contentTypes = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  woff2: 'font/woff2',
};

/**
 * Levanta el servidor. Devuelve la URL para el navegador y cómo cerrarlo; el
 * verificador lo cierra apenas termina de medir.
 */
export async function startProbeServer({ port = 0 } = {}) {
  const [bundle, html, fontsCss] = await Promise.all([
    buildBundle(),
    pageHtml(),
    Bun.file(join(FONTS_DIR, 'fonts.css')).text(),
  ]);

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port,
    fetch(request) {
      const { pathname } = new URL(request.url);

      if (pathname === '/' || pathname === '/probe.html') {
        return new Response(html, { headers: { 'content-type': contentTypes.html } });
      }
      if (pathname === '/probe.js') {
        return new Response(bundle, { headers: { 'content-type': contentTypes.js } });
      }
      if (pathname === '/fonts/fonts.css') {
        return new Response(fontsCss, { headers: { 'content-type': contentTypes.css } });
      }
      if (pathname.startsWith('/fonts/') && pathname.endsWith('.woff2')) {
        // Sólo el nombre del archivo: nada de rutas armadas por el cliente.
        const name = pathname.slice('/fonts/'.length);
        if (name.includes('/') || name.includes('\\') || name.includes('..')) {
          return new Response('no encontrado', { status: 404 });
        }
        const file = Bun.file(join(FONTS_DIR, name));
        return file.size === 0
          ? new Response('no encontrado', { status: 404 })
          : new Response(file, { headers: { 'content-type': contentTypes.woff2 } });
      }
      return new Response('no encontrado', { status: 404 });
    },
  });

  return {
    url: `http://127.0.0.1:${server.port}/`,
    port: server.port,
    bytes: { bundle: bundle.length, html: html.length, fontsCss: fontsCss.length },
    stop() {
      server.stop(true);
    },
  };
}
