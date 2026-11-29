#!/usr/bin/env bun
/**
 * Arranque con una biblioteca grande.
 *
 *   bun scripts/measure-startup.mjs [--books 200] [--runs 3]
 *
 * Sirve `dist/` (el mismo paquete que va al APK), siembra IndexedDB con una
 * biblioteca de N libros con capítulos de texto y cronometra, desde la página
 * de sonda, cuánto tarda la biblioteca en mostrar el primer libro sembrado.
 *
 * Por qué así: el arranque real incluye leer IndexedDB, hidratar los libros en
 * memoria y dibujar la grilla, y eso sólo se mide con la app de verdad. La
 * sonda vive en el mismo origen que la app, así que comparte su IndexedDB y su
 * localStorage: siembra, abre la app en un iframe, espera el primer título
 * sembrado y anota el tiempo. Cada medición usa un iframe nuevo (una app desde
 * cero) y el sembrado previo es siempre el mismo, de modo que «antes» y
 * «después» comparan lo mismo.
 *
 * La primera apertura se informa aparte como `migration`: en la versión que
 * separa catálogo y contenido esa pasada divide los registros viejos, y su
 * costo es de una sola vez. Las mediciones siguientes son el arranque normal.
 *
 * Navegador: el que haya en el PATH o el de Playwright, siempre headless y con
 * un perfil temporal (`STARTUP_BROWSER` permite indicar un binario).
 */
import {existsSync, mkdtempSync, readdirSync, rmSync} from 'node:fs';
import {homedir, tmpdir} from 'node:os';
import {extname, join, normalize} from 'node:path';

const PROJECT_ROOT = join(import.meta.dir, '..');
const DIST = join(PROJECT_ROOT, 'dist');
const PROBE_PATH = '/__startup_probe';

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 && args[at + 1] ? Number(args[at + 1]) : fallback;
};
const BOOKS = argValue('books', 200);
const RUNS = argValue('runs', 3);
const CHAPTERS = 8;
/** Caracteres de texto por capítulo: ~40 KB, como un capítulo de novela. */
const CHAPTER_CHARS = 40000;
const FIRST_TITLE = 'Medición 001';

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
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.mjs': 'text/javascript; charset=utf-8',
};

function findBrowser() {
  if (process.env.STARTUP_BROWSER && existsSync(process.env.STARTUP_BROWSER)) {
    return {path: process.env.STARTUP_BROWSER};
  }
  for (const name of BROWSERS) {
    for (const dir of (process.env.PATH ?? '').split(':')) {
      if (!dir) continue;
      const candidate = join(dir, name);
      if (existsSync(candidate)) return {path: candidate};
    }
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
        if (existsSync(path)) return {path};
      }
    }
  } catch {
    // Sin caché de Playwright: se sigue con el error de «no hay navegador».
  }
  return {error: 'no hay Chromium, Chrome, Edge ni Brave en el PATH ni en ~/.cache/ms-playwright'};
}

function startServer() {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === PROBE_PATH) {
        return new Response(probeHtml(), {
          headers: {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'},
        });
      }
      const relative = normalize(url.pathname).replace(/^([/\\])+/, '');
      const path = join(DIST, relative === '' ? 'index.html' : relative);
      const file = Bun.file(path);
      if (await file.exists()) {
        return new Response(file, {
          headers: {'content-type': MIME[extname(path)] ?? 'application/octet-stream'},
        });
      }
      // SPA: cualquier ruta desconocida sirve el index de la app.
      return new Response(Bun.file(join(DIST, 'index.html')), {
        headers: {'content-type': 'text/html; charset=utf-8'},
      });
    },
  });
  return {url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true)};
}

/** Página de la sonda: siembra, abre la app en un iframe y cronometra. */
function probeHtml() {
  return `<!doctype html>
<meta charset="utf-8">
<title>startup probe</title>
<body style="margin:0;font:14px system-ui">
<script>
const BOOKS = ${BOOKS};
const CHAPTERS = ${CHAPTERS};
const CHAPTER_CHARS = ${CHAPTER_CHARS};
const RUNS = ${RUNS};
const FIRST_TITLE = ${JSON.stringify(FIRST_TITLE)};
const DB_NAME = 'papelvivo_library_db';

const report = {books: BOOKS, chapters: CHAPTERS, chars: CHAPTER_CHARS, runs: RUNS, iterations: []};
window.__startupReport = null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function deleteDb() {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

/** La base en la forma vieja (v2): un registro por libro con todo adentro. */
function seed() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 2);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', {keyPath: 'id'});
      if (!db.objectStoreNames.contains('catalog')) db.createObjectStore('catalog', {keyPath: 'id'});
      if (!db.objectStoreNames.contains('catalog-covers')) db.createObjectStore('catalog-covers', {keyPath: 'id'});
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('books', 'readwrite');
      const store = tx.objectStore('books');
      const paragraph = 'palabra '.repeat(250).trim() + '. ';
      for (let b = 0; b < BOOKS; b += 1) {
        const chapters = [];
        for (let c = 0; c < CHAPTERS; c += 1) {
          const blocks = [];
          let written = 0;
          while (written < CHAPTER_CHARS) {
            blocks.push({type: 'paragraph', text: paragraph});
            written += paragraph.length;
          }
          chapters.push({id: 'ch-' + c, title: 'Capítulo ' + (c + 1), blocks});
        }
        const title = 'Medición ' + String(b + 1).padStart(3, '0');
        const id = 'probe-' + String(b + 1).padStart(3, '0');
        store.put({
          id,
          savedAt: 1700000000000 + b,
          book: {
            id,
            title,
            author: 'Biblioteca de prueba',
            category: b % 5 === 0 ? 'comic' : 'novel',
            formatLabel: b % 5 === 0 ? 'CBZ' : 'EPUB',
            coverUrl: '',
            synopsis: 'Libro sembrado para medir el arranque.',
            chapters,
            isUserImported: true,
          },
          blobs: {},
        });
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

/** Abre la app desde cero en un iframe y espera el primer libro sembrado. */
function openApp() {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const frame = document.createElement('iframe');
    frame.style.cssText = 'width:390px;height:844px;border:0';
    frame.src = '/?probe=1';
    document.body.appendChild(frame);
    let seen = '';
    const deadline = setTimeout(() => {
      let text = '';
      try {
        text = frame.contentDocument ? frame.contentDocument.body.innerText.slice(0, 300) : '(sin documento)';
      } catch (error) {
        text = '(inaccesible) ' + error;
      }
      frame.remove();
      reject(new Error('la biblioteca no mostró el libro sembrado: ' + (seen || text)));
    }, 120000);
    const tick = () => {
      let doc = null;
      try {
        doc = frame.contentDocument;
      } catch {
        doc = null;
      }
      if (doc && doc.body) seen = doc.body.innerText.slice(0, 120);
      if (doc && doc.body && doc.body.innerText.indexOf('Biblioteca de prueba') >= 0) {
        const ms = performance.now() - started;
        const heap = performance.memory ? performance.memory.usedJSHeapSize : null;
        clearTimeout(deadline);
        frame.remove();
        resolve({ms: Math.round(ms), heapMb: heap ? Math.round(heap / 1048576) : null});
        return;
      }
      requestAnimationFrame(tick);
    };
    tick();
  });
}

/** Lo que quedó en IndexedDB: catálogo y contenido, con sus ids. */
function readDb() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 3);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(['books', 'contents'], 'readonly');
      const catalog = tx.objectStore('books').getAll();
      const contents = tx.objectStore('contents').getAll();
      tx.oncomplete = () => {
        db.close();
        resolve({catalog: catalog.result, contents: contents.result});
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

/** Abre el primer libro de la biblioteca y espera el texto de un capítulo. */
function openFirstBook() {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const frame = document.createElement('iframe');
    frame.style.cssText = 'width:390px;height:844px;border:0';
    frame.src = '/?probe=1';
    document.body.appendChild(frame);
    const deadline = setTimeout(() => {
      frame.remove();
      reject(new Error('el lector no mostró el contenido del libro'));
    }, 60000);
    let clicked = false;
    const tick = () => {
      let doc = null;
      try {
        doc = frame.contentDocument;
      } catch {
        doc = null;
      }
      if (doc && doc.body) {
        const text = doc.body.innerText;
        if (!clicked && text.indexOf('Biblioteca de prueba') >= 0) {
          const leaf = [...doc.querySelectorAll('*')].filter(
            (node) => node.children.length === 0 && node.textContent.trim().startsWith('Medición')
          ).pop();
          if (leaf) {
            leaf.click();
            clicked = true;
          }
        }
        if (clicked && text.indexOf('palabra palabra') >= 0) {
          clearTimeout(deadline);
          frame.remove();
          resolve({ok: true, ms: Math.round(performance.now() - started)});
          return;
        }
      }
      requestAnimationFrame(tick);
    };
    tick();
  });
}

async function main() {
  localStorage.setItem('papelvivo_onboarding_v1', JSON.stringify({done: true}));
  localStorage.removeItem('papelvivo_active_book_v1');
  await deleteDb();
  await seed();
  await sleep(100);
  if (window.gc) window.gc();
  report.seedHeapMb = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;

  // Primera apertura: en la versión con contenido separado acá corre la
  // migración de una pasada; ese tiempo no es el arranque normal.
  report.migration = await openApp();
  await sleep(500);
  if (window.gc) window.gc();
  for (let i = 0; i < RUNS; i += 1) {
    report.iterations.push(await openApp());
    await sleep(250);
  }

  // Recién después de cronometrar: leer los 64 MB de contenido para comprobar
  // la migración ensuciaría la memoria de las mediciones.
  const data = await readDb();
  report.migrationCheck = {
    catalog: data.catalog.length,
    contents: data.contents.length,
    idsPreserved: data.contents.every((record) => data.catalog.some((entry) => entry.id === record.id)),
    catalogsWithContent: data.catalog.filter((record) => record.book.chapters || record.book.comicPages).length,
    contentsWithChapters: data.contents.filter((record) => (record.chapters || []).length > 0).length,
    firstTitle: data.catalog[0] ? data.catalog[0].book.title : null,
  };

  // El contenido es perezoso: abrir un libro tiene que seguir mostrándolo.
  report.reader = await openFirstBook();
  window.__startupReport = report;
}

main().catch((error) => {
  window.__startupReport = {error: String((error && error.stack) || error)};
});
</script>
`;
}

/** Cliente CDP mínimo sobre el WebSocket de Bun. */
async function connectCdp(port) {
  const version = await (async () => {
    for (let i = 0; i < 100; i += 1) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/version`);
        if (res.ok) return await res.json();
      } catch {
        // todavía no levantó
      }
      await Bun.sleep(100);
    }
    throw new Error('el navegador no expuso el puerto de depuración');
  })();

  const socket = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('no se pudo abrir el WebSocket de CDP'));
  });

  let nextId = 1;
  const pending = new Map();
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error.message));
    else waiter.resolve(message.result);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, {resolve, reject});
      socket.send(JSON.stringify({id, method, params, sessionId}));
    });

  return {send, close: () => socket.close()};
}

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('Arranque: no hay `dist/` compilado. Corré `bun run --bun build:store` antes.');
  process.exit(1);
}

const browser = findBrowser();
if (!browser.path) {
  console.error(`Arranque: ${browser.error}.`);
  process.exit(1);
}

const server = startServer();
const profile = mkdtempSync(join(tmpdir(), 'papelvivo-startup-'));
const port = 9400 + Math.floor(Math.random() * 400);
const proc = Bun.spawn(
  [
    browser.path,
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--enable-precise-memory-info',
    '--js-flags=--expose-gc',
    '--window-size=420,900',
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${port}`,
    'about:blank',
  ],
  {stdout: 'ignore', stderr: 'pipe'}
);

let report = null;
try {
  const cdp = await connectCdp(port);
  const {targetId} = await cdp.send('Target.createTarget', {url: `${server.url}${PROBE_PATH}`});
  const {sessionId} = await cdp.send('Target.attachToTarget', {targetId, flatten: true});
  const deadline = Date.now() + 15 * 60 * 1000;
  while (Date.now() < deadline) {
    const result = await cdp.send(
      'Runtime.evaluate',
      {expression: 'window.__startupReport', returnByValue: true},
      sessionId
    );
    const value = result?.result?.value;
    if (value) {
      report = value;
      break;
    }
    await Bun.sleep(250);
  }
  cdp.close();
} finally {
  proc.kill();
  await proc.exited.catch(() => {});
  server.stop();
  rmSync(profile, {recursive: true, force: true});
}

if (!report || report.error) {
  console.error(`Arranque: no se pudo medir (${report?.error ?? 'sin informe'}).`);
  process.exit(1);
}

const medians = report.iterations.map((it) => it.ms).sort((a, b) => a - b);
const median = medians[Math.floor(medians.length / 2)] ?? 0;
const heaps = report.iterations.map((it) => it.heapMb).filter((v) => typeof v === 'number');
const heapMedian = heaps.length > 0 ? heaps.sort((a, b) => a - b)[Math.floor(heaps.length / 2)] : null;

console.log(`Arranque con ${report.books} libros × ${report.chapters} capítulos × ${report.chars} caracteres`);
console.log(`  primera apertura (migración incluida): ${report.migration.ms} ms`);
for (const [index, it] of report.iterations.entries()) {
  console.log(`  arranque ${index + 1}: ${it.ms} ms${it.heapMb === null ? '' : ` · heap ${it.heapMb} MB`}`);
}
console.log(`  mediana: ${median} ms${heapMedian === null ? '' : ` · heap ${heapMedian} MB`}`);
const migrated = report.migrationCheck;
if (migrated) {
  console.log(
    `  migración: catálogo ${migrated.catalog} · contenido ${migrated.contents} · ` +
      `ids conservados ${migrated.idsPreserved ? 'sí' : 'NO'} · ` +
      `catálogo con contenido ${migrated.catalogsWithContent}`
  );
}
if (report.reader) console.log(`  abrir libro: ${report.reader.ok ? 'contenido visible' : 'sin contenido'} en ${report.reader.ms} ms`);
console.log(JSON.stringify({median, heapMedian, migration: report.migration.ms, runs: report.iterations}));
