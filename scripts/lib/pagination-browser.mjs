/**
 * Medición con canvas en un navegador real.
 *
 * El verificador mide por defecto con el canvas falso (`fake-canvas.mjs`), que
 * no necesita navegador. Cuando además hay un Chromium a mano, esta sonda mide
 * con el canvas de verdad y compara los conteos: es el control de que el canvas
 * falso no se fue de rango.
 *
 * La página del probe la sirve el propio verificador (`pagination-probe-server.mjs`)
 * en 127.0.0.1 con un puerto libre; no hace falta tener levantado el servidor de
 * desarrollo. `PAGINATION_PROBE_URL` permite apuntar a otra página si hiciera
 * falta.
 *
 * Busca el navegador en `PAGINATION_BROWSER`, en el PATH o en el que deja
 * Playwright al instalarse (`~/.cache/ms-playwright`), igual que
 * `check-onboarding-height.mjs`. Si no hay navegador, el verificador lo avisa y
 * sigue con el canvas falso.
 */
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { startProbeServer } from './pagination-probe-server.mjs';

const BROWSERS = [
  'chromium',
  'chromium-browser',
  'google-chrome',
  'google-chrome-stable',
  'microsoft-edge',
  'brave-browser',
];

/** Dónde queda el binario dentro de cada carpeta `chromium-<n>` de Playwright. */
const PLAYWRIGHT_BINARIES = [
  'chrome-linux64/chrome',
  'chrome-linux/chrome',
  'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
  'chrome-win64/chrome.exe',
  'chrome-win/chrome.exe',
];

/** El Chromium más nuevo de la caché de Playwright, o null si no hay caché. */
function playwrightBrowser() {
  try {
    const cache = join(homedir(), '.cache', 'ms-playwright');
    const builds = readdirSync(cache)
      .filter((name) => /^chromium-\d+$/.test(name))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const build of builds) {
      for (const binary of PLAYWRIGHT_BINARIES) {
        const path = join(cache, build, binary);
        if (existsSync(path)) return { path };
      }
    }
  } catch {
    // Sin caché de Playwright: se sigue con el mensaje de «no hay navegador».
  }
  return null;
}

export function findBrowser() {
  const override = process.env.PAGINATION_BROWSER;
  if (override) {
    return existsSync(override)
      ? { path: override }
      : { error: `PAGINATION_BROWSER=${override} no existe` };
  }
  for (const name of BROWSERS) {
    const path = Bun.which(name);
    if (path) return { path };
  }
  const playwright = playwrightBrowser();
  if (playwright) return playwright;
  return {
    error: 'no hay Chromium, Chrome, Edge ni Brave en el PATH ni en ~/.cache/ms-playwright',
  };
}

/**
 * Deja lista la página del probe. Por defecto la sirve el verificador; con
 * `PAGINATION_PROBE_URL` se usa la que indique el entorno (por ejemplo, el
 * servidor de desarrollo, para comparar contra la app).
 */
export async function openProbe() {
  const explicit = process.env.PAGINATION_PROBE_URL;
  if (explicit) return { url: explicit, mode: 'página de PAGINATION_PROBE_URL', stop() {} };

  const server = await startProbeServer();
  return {
    url: server.url,
    mode: `servidor propio en 127.0.0.1:${server.port}`,
    stop: () => server.stop(),
  };
}

const decodeEntities = (html) =>
  html
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

function parseReport(dom) {
  const match = /<pre[^>]*id="pagination-report"[^>]*>([\s\S]*?)<\/pre>/.exec(dom);
  if (!match) return { error: 'la página del probe no publicó el informe' };
  const text = decodeEntities(match[1]).trim();
  if (!text || text.startsWith('midiendo')) return { error: 'el informe quedó vacío' };
  try {
    return { report: JSON.parse(text) };
  } catch (error) {
    return { error: `informe ilegible: ${error?.message ?? error}` };
  }
}

async function dumpDom(binary, headlessFlag, url) {
  const proc = Bun.spawn(
    [
      binary,
      headlessFlag,
      '--disable-gpu',
      // Sin `--no-sandbox` Chromium no arranca donde los namespaces de usuario
      // están restringidos (Ubuntu 23.10+, y los runners de CI): muere con
      // «No usable sandbox!» sin escribir DOM y el probe nunca publica el
      // informe. Ojo con `--hide-scrollbars`: cambia la barra de 15 px que mide
      // el paginador, así que acá no va.
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--virtual-time-budget=20000',
      '--dump-dom',
      url,
    ],
    { stdout: 'pipe', stderr: 'pipe' }
  );
  const timer = setTimeout(() => proc.kill(), 60000);
  const [dom, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  const code = await proc.exited;
  clearTimeout(timer);
  return { dom, stderr, code };
}

export async function measureInBrowser(binary, url) {
  let last = { error: 'el navegador no devolvió el informe' };
  for (const flag of ['--headless=new', '--headless']) {
    const { dom, stderr } = await dumpDom(binary, flag, url);
    const parsed = parseReport(dom);
    if (parsed.report) return { report: parsed.report, flag };
    last = { error: parsed.error, detail: stderr.trim().split('\n').slice(-3).join(' ') };
    // Si la bandera de headless no existe, el navegador ni siquiera arranca:
    // se prueba la otra. Si sí arrancó y no publicó informe, no vale reintentar.
    if (dom.trim().length > 0) break;
  }
  return last;
}
