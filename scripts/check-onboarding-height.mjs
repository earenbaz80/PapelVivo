#!/usr/bin/env bun
/**
 * Onboarding sin scroll en teléfonos.
 *
 *   bun scripts/check-onboarding-height.mjs
 *
 * El contenido del onboarding ya se desbordó sin que nadie lo notara: el bug de
 * alturas se arregló midiendo a mano, y nada impedía que volviera. Este chequeo
 * abre la app real en cuatro tamaños de teléfono —tres verticales y uno
 * apaisado— y falla si en algún paso el diálogo necesita desplazarse.
 *
 * Cómo: sirve `dist/` (el mismo paquete que va al APK) desde 127.0.0.1 y abre
 * una página de sonda con un iframe por tamaño (verticales 360×640, 360×720 y
 * 393×852; apaisado 568×320, el teléfono apaisado más apretado que entra en las
 * dos columnas). Dentro de un iframe, `dvh` y las media queries valen lo que
 * mide el iframe, así que cada uno es un teléfono de verdad sin tocar la ventana
 * del navegador. La sonda recorre el paso de idioma y los cuatro del tutorial,
 * mide `scrollHeight - clientHeight` del diálogo y deja el informe en el DOM.
 *
 * Los tres verticales no se solapan: cambian el ancho útil (360 y 393) y el alto
 * (640, 720 y 852). Del lado apaisado hay una sola media query
 * (`min-width: 480px and max-height: 480px`, en `src/index.css`), así que no hay
 * un corte que 640×360 o 720×400 estiren y 568×320 no: el más angosto —más
 * renglones— y el más bajo es el que primero se desborda.
 *
 * Sin servidor de desarrollo: el navegador es el que haya en el PATH o el que
 * deja Playwright al instalarse (`~/.cache/ms-playwright`), siempre en modo
 * headless y con un perfil temporal. Si no hay navegador, el chequeo falla con
 * el motivo: pasar en silencio es justo lo que se quiere evitar.
 * `ONBOARDING_BROWSER` permite indicar un binario concreto.
 */
import {existsSync, mkdtempSync, readdirSync, rmSync, statSync} from 'node:fs';
import {homedir, tmpdir} from 'node:os';
import {extname, join, normalize} from 'node:path';

const PROJECT_ROOT = join(import.meta.dir, '..');
const DIST = join(PROJECT_ROOT, 'dist');
const REPORT_ID = 'onboarding-height-report';
const PROBE_PATH = '/__onboarding_probe';
/** Tolerancia de subpíxel: 1 px de más es redondeo, no scroll. */
const TOLERANCE = 1;

/** Tamaños de teléfono que se comprueban, en píxeles CSS. */
const VIEWPORTS = [
  // Verticales: el layout de una columna.
  {width: 360, height: 640},
  {width: 360, height: 720},
  {width: 393, height: 852},
  // Apaisado: el layout de dos columnas en su peor caso. Con una sola media
  // query para todo el rango, 640×360 y 720×400 son más anchos y más altos que
  // este, así que no agregarían ningún fallo que este no encuentre.
  {width: 568, height: 320},
];

const BROWSERS = [
  'chromium',
  'chromium-browser',
  'google-chrome',
  'google-chrome-stable',
  'microsoft-edge',
  'brave-browser',
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** Página de la sonda: un teléfono por tamaño y un informe en el DOM. */
function probeHtml() {
  return `<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><title>sonda onboarding</title>
<style>html,body{margin:0;background:#fff}iframe{border:0;display:block}#frames{display:flex;flex-wrap:wrap}</style>
</head>
<body>
<div id="frames"></div>
<pre id="${REPORT_ID}">midiendo</pre>
<script>
const VIEWPORTS = ${JSON.stringify(VIEWPORTS)};
const report = document.getElementById('${REPORT_ID}');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function waitFor(check, timeout = 25000) {
  const start = Date.now();
  return new Promise((resolve) => {
    const tick = () => {
      let value = null;
      try { value = check(); } catch { value = null; }
      if (value) resolve(value);
      else if (Date.now() - start > timeout) resolve(null);
      else setTimeout(tick, 50);
    };
    tick();
  });
}

function measure(dialog, label, size) {
  const box = dialog.querySelector('.onb-copy') || dialog.querySelector('.onb-langs-section');
  return {
    label,
    overflow: dialog.scrollHeight - dialog.clientHeight,
    contentBottom: box ? Math.round(box.getBoundingClientRect().bottom) : null,
    viewportHeight: size.height,
  };
}

async function run(size) {
  const name = size.width + 'x' + size.height;
  const frame = document.createElement('iframe');
  frame.width = size.width;
  frame.height = size.height;
  frame.src = '/';
  document.getElementById('frames').appendChild(frame);

  const doc = await waitFor(() => {
    const inner = frame.contentDocument;
    return inner && inner.querySelector('[role="dialog"]') ? inner : null;
  });
  if (!doc) return {size: name, error: 'el onboarding no se abrió'};

  // Con la tipografía de reserva el texto ocupa otra cosa: se mide con las
  // fuentes ya cargadas, que son las que ve la persona.
  try { await frame.contentWindow.document.fonts.ready; } catch {}
  await pause(200);

  const dialog = doc.querySelector('[role="dialog"]');
  const states = [measure(dialog, 'idioma', size)];

  doc.querySelector('.onb-langs-section > button')?.click();
  await pause(250);
  states.push(measure(dialog, 'paso 1', size));

  for (let step = 2; step <= 4; step += 1) {
    const buttons = doc.querySelectorAll('.onb-copy > div:last-child > button');
    buttons[buttons.length - 1]?.click();
    await pause(250);
    states.push(measure(dialog, 'paso ' + step, size));
  }

  return {size: name, states};
}

(async () => {
  const viewports = [];
  for (const size of VIEWPORTS) viewports.push(await run(size));
  report.textContent = JSON.stringify({probe: 'onboarding-height', viewports});
})();
</script>
</body>
</html>`;
}

function startServer() {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === PROBE_PATH) {
        return new Response(probeHtml(), {headers: {'content-type': MIME['.html']}});
      }
      // El prefijo se comprueba abajo: nada de servir fuera de dist.
      const relative = normalize(decodeURIComponent(url.pathname)).replace(/^\/+/, '');
      const file = join(DIST, relative);
      if (file.startsWith(DIST) && existsSync(file) && statSync(file).isFile()) {
        return new Response(Bun.file(file), {
          headers: {'content-type': MIME[extname(file)] ?? 'application/octet-stream'},
        });
      }
      // La app es de una sola página: cualquier ruta vuelve al índice.
      return new Response(Bun.file(join(DIST, 'index.html')), {
        headers: {'content-type': MIME['.html']},
      });
    },
  });
  return {url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true)};
}

/** Un Chromium en el PATH o el que haya descargado Playwright. */
function findBrowser() {
  const override = process.env.ONBOARDING_BROWSER;
  if (override) {
    return existsSync(override)
      ? {path: override}
      : {error: `ONBOARDING_BROWSER=${override} no existe`};
  }
  for (const name of BROWSERS) {
    const path = Bun.which(name);
    if (path) return {path};
  }
  try {
    const cache = join(homedir(), '.cache', 'ms-playwright');
    const builds = readdirSync(cache)
      .filter((name) => /^chromium-\d+$/.test(name))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const build of builds) {
      for (const binary of [
        'chrome-linux64/chrome',
        'chrome-linux/chrome',
        'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
        'chrome-win64/chrome.exe',
        'chrome-win/chrome.exe',
      ]) {
        const path = join(cache, build, binary);
        if (existsSync(path)) return {path, found: 'navegador de Playwright'};
      }
    }
  } catch {
    // Sin caché de Playwright: se sigue con el mensaje de «no hay navegador».
  }
  return {
    error:
      'no hay Chromium, Chrome, Edge ni Brave en el PATH ni en ~/.cache/ms-playwright',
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
  const match = new RegExp(`<pre[^>]*id="${REPORT_ID}"[^>]*>([\\s\\S]*?)</pre>`).exec(dom);
  if (!match) return {error: 'la sonda no publicó el informe'};
  const text = decodeEntities(match[1]).trim();
  if (!text || text === 'midiendo') return {error: 'la sonda no terminó a tiempo'};
  try {
    return {report: JSON.parse(text)};
  } catch (error) {
    return {error: `informe ilegible: ${error?.message ?? error}`};
  }
}

async function dumpProbe(binary, url) {
  const profile = mkdtempSync(join(tmpdir(), 'papelvivo-onboarding-'));
  let last = {error: 'el navegador no devolvió el informe'};
  try {
    for (const flag of ['--headless=new', '--headless']) {
      const proc = Bun.spawn(
        [
          binary,
          flag,
          '--no-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-background-networking',
          '--hide-scrollbars',
          `--user-data-dir=${profile}`,
          '--virtual-time-budget=45000',
          '--dump-dom',
          url,
        ],
        {stdout: 'pipe', stderr: 'pipe'}
      );
      const timer = setTimeout(() => proc.kill(), 120000);
      const [dom, stderr] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
      ]);
      await proc.exited;
      clearTimeout(timer);
      const parsed = parseReport(dom);
      if (parsed.report) return parsed.report;
      last = {error: parsed.error, detail: stderr.trim().split('\n').slice(-3).join(' ')};
      // Si el navegador ni arrancó (bandera desconocida) se prueba la otra.
      if (dom.trim().length > 0) break;
    }
  } finally {
    rmSync(profile, {recursive: true, force: true});
  }
  return last;
}

if (!existsSync(join(DIST, 'index.html'))) {
  console.error(
    'Onboarding sin scroll: no hay `dist/` con la app compilada. ' +
      'Corré `bun run --bun apk` (o `bun run --bun build:store`) antes de verificar.'
  );
  process.exit(1);
}

const browser = findBrowser();
if (!browser.path) {
  console.error(
    `Onboarding sin scroll: ${browser.error}. Sin navegador no se puede comprobar la ` +
      'altura; instalá uno (`bunx playwright install chromium`) o indicá el binario ' +
      'con ONBOARDING_BROWSER=/ruta/al/chrome.'
  );
  process.exit(1);
}

const server = startServer();
let report;
try {
  report = await dumpProbe(browser.path, `${server.url}${PROBE_PATH}`);
} finally {
  server.stop();
}

if (!report || report.error) {
  console.error(
    `Onboarding sin scroll: no se pudo medir (${report?.error ?? 'sin informe'}` +
      `${report?.detail ? `: ${report.detail}` : ''}).`
  );
  process.exit(1);
}

const failures = [];
for (const viewport of report.viewports) {
  if (viewport.error) {
    failures.push(`${viewport.size}: ${viewport.error}`);
    continue;
  }
  const states = viewport.states ?? [];
  if (states.length !== 5) {
    failures.push(`${viewport.size}: se midieron ${states.length} estados en vez de 5`);
  }
  for (const state of states) {
    if (state.overflow > TOLERANCE) {
      failures.push(
        `${viewport.size} · ${state.label}: el contenido pide ${state.overflow} px más ` +
          `que el alto de la pantalla (llega hasta ${state.contentBottom} de ${state.viewportHeight})`
      );
    }
  }
}

if (failures.length > 0) {
  console.error(
    `Onboarding sin scroll: ${failures.length} problema(s) en ${VIEWPORTS.length} tamaños ` +
      '(paso de idioma y cuatro pasos del tutorial).'
  );
  for (const failure of failures) console.error(`✗ ${failure}`);
  process.exit(1);
}

const measured = report.viewports
  .map((viewport) => {
    const worst = Math.max(...viewport.states.map((state) => state.overflow));
    const lowest = Math.max(...viewport.states.map((state) => state.contentBottom ?? 0));
    return `${viewport.size} (hasta ${lowest} px, ${Math.max(0, worst)} px de sobra)`;
  })
  .join(' · ');

console.log(
  `Onboarding sin scroll: ${VIEWPORTS.length} tamaños × 5 pasos, ninguno necesita ` +
    `desplazarse — ${measured}.`
);
console.log(`medición: Chromium headless${browser.found ? ` (${browser.found})` : ''}, dist/ servido en 127.0.0.1`);
