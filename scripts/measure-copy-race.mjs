#!/usr/bin/env bun
/**
 * Quién copia dos veces el mismo libro: instrumentación de `copyToCache` en un
 * teléfono real, con la misma pasada de carpeta que hace la app.
 *
 *   bun scripts/measure-copy-race.mjs [--serial RFCY40GZM6X] [--books 8] [--out /tmp/copias.json]
 *   bun scripts/measure-copy-race.mjs --help
 *
 * Qué hace, en orden:
 *
 *  1. comprueba que hay un teléfono y compila e instala el APK del arnés
 *     (release con `-PpvHarnessDebuggable=true`, misma firma que la de tienda);
 *  2. abre la app y se cuelga del WebView por DevTools; instrumenta el punto por
 *     el que pasan todas las llamadas al plugin —las envolturas de
 *     `registerPlugin` llaman a `Capacitor.nativePromise`, no a
 *     `Capacitor.Plugins`— y, si existe, `Capacitor.Plugins.LibraryFolder`;
 *  3. limpia lo que haya dejado una corrida cortada (archivos de prueba,
 *     registros e índice), empuja N EPUB distintos y toca «Releer carpeta» en la
 *     propia interfaz;
 *  4. vuelca todas las llamadas al plugin con su pila, su inicio y su fin;
 *  5. agrupa las copias por disparador: las que comparten la pila de la pasada
 *     (`listBooks` → `readNativeBooks`) son de la relectura; las demás, de la
 *     portada bajo demanda del catálogo. Cuenta pares del mismo libro que
 *     estuvieron en vuelo a la vez y su solape en milisegundos;
 *  6. limpia los libros de prueba y devuelve el APK de tienda, sin marcas
 *     `debuggable`.
 *
 * La pila del bundle está minificada: el disparador no se adivina por nombres
 * ni por números de línea, se compara la trama más externa de cada copia con la
 * de la llamada a `listBooks` de esa misma pasada. Si no se puede, se agrupa por
 * trama y se avisa cuál es cuál.
 *
 * Sale 0 si la medición salió, 1 si alguna comprobación falló y 2 si falta el
 * entorno (sin teléfono, sin carpeta elegida). Deja el volcado en `--out`
 * (por defecto `/tmp/pv-copy-race.json`) y termina con el resumen legible.
 */
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  APP_ID,
  DEVTOOLS_PORT,
  HARNESS_FLAG,
  RELEASE_APK,
  devicePathFromTree,
} from './harness-device-gestures.mjs';
import {
  Devtools,
  FOLDER_KEY,
  REPORT_KEY,
  clickExpression,
  parseDevtoolsPids,
  resolveAdb,
  runStep,
  sh,
  waitFor,
} from './harness-device-folder.mjs';
import { getUIStrings } from '../src/i18n/translations.ts';

const ROOT = path.join(import.meta.dir, '..');
const JSZip = (await import(pathToFileURL(path.join(ROOT, 'node_modules/jszip/lib/index.js')).href)).default;

const INDEX_KEY = 'papelvivo_library_index_v1';
const DB_NAME = 'papelvivo_library_db';
const FIXTURE_DIR = '_harness-carrera';
const DEFAULT_BOOKS = 8;
const DEFAULT_OUT = '/tmp/pv-copy-race.json';

/** Falta el entorno (teléfono, carpeta): no es un fallo de la app. */
class EnvError extends Error {}

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(`Copias de copyToCache por disparador, medidas en el teléfono.

  bun scripts/measure-copy-race.mjs [opciones]

Opciones:
  --serial <id>   dispositivo de adb (por defecto, el único conectado)
  --books <n>     libros de prueba que se empujan (por defecto ${DEFAULT_BOOKS})
  --out <ruta>    volcado JSON de las llamadas (por defecto ${DEFAULT_OUT})`);
  process.exit(0);
}
const argValue = (name) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 && args[at + 1] ? args[at + 1] : null;
};
const WANTED_SERIAL = argValue('serial');
const BOOK_COUNT = Math.max(1, Math.min(24, Number(argValue('books') ?? DEFAULT_BOOKS) || DEFAULT_BOOKS));
const OUT = argValue('out') ?? DEFAULT_OUT;
const PORT = DEVTOOLS_PORT;
const TITLES = Array.from({ length: BOOK_COUNT }, (_, index) => `Carrera Medición ${index + 1}`);

// ---------------------------------------------------------------------------
// Teléfono
// ---------------------------------------------------------------------------

async function findDevice(adb) {
  const { stdout } = await sh(adb, ['devices']);
  const serials = stdout
    .split('\n')
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter(([serial, state]) => Boolean(serial) && state === 'device')
    .map(([serial]) => serial);
  if (WANTED_SERIAL) return serials.includes(WANTED_SERIAL) ? WANTED_SERIAL : null;
  return serials[0] ?? null;
}

async function toolchain() {
  const jdk = process.env.JAVA_HOME || (await sh('bash', ['-lc', 'ls -d .tools/jdk-* 2>/dev/null | sort -V | tail -1'])).stdout.trim();
  const sdk = process.env.ANDROID_HOME || path.join(ROOT, '.tools/android-sdk');
  return {
    JAVA_HOME: jdk ? path.resolve(jdk) : '',
    ANDROID_HOME: sdk,
    ANDROID_SDK_ROOT: sdk,
  };
}

async function buildAndInstall(adb, serial, env, harness) {
  const command = ['./gradlew', ':app:assembleRelease', '--console=plain'];
  if (harness) command.push(`-P${HARNESS_FLAG}=true`);
  console.log(harness ? '→ APK del arnés (debuggable, misma firma)…' : '→ APK de tienda…');
  await runStep(command, { cwd: 'android', env });
  await runStep([adb, '-s', serial, 'install', '-r', RELEASE_APK]);
}

/** Cuántas marcas `debuggable` tiene el APK instalable del paquete. */
async function debuggableMarks() {
  const buildTools = path.join(ROOT, '.tools/android-sdk/build-tools');
  if (!existsSync(buildTools)) return null;
  const versions = readdirSync(buildTools).sort((a, b) => Number(b) - Number(a));
  const aapt2 = path.join(buildTools, versions[0] ?? '', 'aapt2');
  if (!existsSync(aapt2) || !existsSync(path.join(ROOT, RELEASE_APK))) return null;
  const { stdout } = await sh(aapt2, ['dump', 'xmltree', path.join(ROOT, RELEASE_APK), 'AndroidManifest.xml']);
  return stdout.split('\n').filter((line) => line.includes('debuggable')).length;
}

// ---------------------------------------------------------------------------
// Instrumentación
// ---------------------------------------------------------------------------

/** Se serializa y corre en el WebView: envuelve el puente, no la app. */
function probe() {
  const cap = window.Capacitor;
  if (!cap) return { ok: false, reason: 'sin Capacitor' };
  const plugged = cap.Plugins && cap.Plugins.LibraryFolder;
  const info = {
    ok: true,
    pluginsObject: Boolean(cap.Plugins),
    pluginMethods: plugged ? Object.keys(plugged) : [],
    nativePromise: typeof cap.nativePromise,
  };
  if (window.__pvProbe) return { ...info, already: true };

  const calls = [];
  window.__pvProbe = { info, calls };
  const now = () => Math.round(performance.now() * 10) / 10;
  const capture = (source, method, options) => {
    const entry = {
      source,
      method,
      start: now(),
      end: null,
      ok: null,
      relativePath: options && options.relativePath ? String(options.relativePath) : null,
      path: options && options.path ? String(options.path) : null,
      stack: (new Error().stack || '').split('\n').slice(2, 18).join('\n'),
    };
    calls.push(entry);
    return entry;
  };
  const settle = (entry, promise) =>
    promise.then(
      (value) => {
        entry.end = now();
        entry.ok = true;
        return value;
      },
      (error) => {
        entry.end = now();
        entry.ok = false;
        entry.error = String((error && (error.message || error)) || error);
        throw error;
      }
    );

  // Con implementación nativa `Plugins` llega vacío; se envuelve igual por si
  // alguna versión lo usa.
  if (plugged && typeof plugged.copyToCache === 'function' && !plugged.__pvWrapped) {
    const original = plugged.copyToCache.bind(plugged);
    plugged.copyToCache = (options) => settle(capture('Plugins.copyToCache', 'copyToCache', options), original(options));
    plugged.__pvWrapped = true;
  }

  if (typeof cap.nativePromise === 'function') {
    const native = cap.nativePromise.bind(cap);
    cap.nativePromise = function (pluginName, methodName, options) {
      if (pluginName !== 'LibraryFolder') return native(pluginName, methodName, options);
      return settle(capture('nativePromise', methodName, options), native(pluginName, methodName, options));
    };
  }
  return info;
}

const probeExpr = `(${probe.toString()})()`;
const markAndClick = (label) => `(() => {
  window.__pvProbe.calls.push({ source: 'marca', method: ${JSON.stringify(label)}, start: Math.round(performance.now() * 10) / 10, end: null, stack: '' });
  return ${clickExpression(label)};
})()`;

// ---------------------------------------------------------------------------
// Libros de prueba
// ---------------------------------------------------------------------------

/** EPUB mínimo con texto distinto por libro (el id sale del contenido). */
async function epub(index) {
  const title = TITLES[index];
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0" encoding="utf-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  );
  const filler = `Carrera ${index + 1}. ${'Texto de prueba para que la copia y el parseo tengan trabajo. '.repeat(1600)}`;
  zip.file(
    'OPS/content.opf',
    `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:carrera-${index + 1}</dc:identifier><dc:title>${title}</dc:title><dc:creator>PapelVivo</dc:creator><dc:language>es</dc:language></metadata><manifest><item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="ch1"/></spine></package>`
  );
  zip.file(
    'OPS/ch1.xhtml',
    `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="es"><head><title>${title}</title></head><body><h1>${title}</h1><p>${filler}</p></body></html>`
  );
  return await zip.generateAsync({ type: 'uint8array' });
}

// ---------------------------------------------------------------------------
// Limpieza dentro de la app
// ---------------------------------------------------------------------------

/** Registros e índice de los libros de prueba; nunca toca otra cosa. */
const PURGE = `(async () => {
  const touched = { ids: [], claves: [] };
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(${JSON.stringify(DB_NAME)}, 3);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const all = (store) => new Promise((resolve, reject) => {
    const request = db.transaction(store, 'readonly').objectStore(store).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const remove = (store, id) => new Promise((resolve) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
  });
  const matches = (value) => /harness|carrera medici/i.test(JSON.stringify(value) || '');
  for (const store of ['books', 'catalog', 'contents']) {
    for (const record of await all(store)) {
      if (!matches(record)) continue;
      touched.ids.push(record.id);
      await remove(store, record.id);
    }
  }
  db.close();
  let index = null;
  try { index = JSON.parse(localStorage.getItem(${JSON.stringify(INDEX_KEY)}) || 'null'); } catch { index = null; }
  if (index && typeof index === 'object') {
    let changed = false;
    for (const key of Object.keys(index)) {
      if (/harness|carrera medici/i.test(key) || matches(index[key])) {
        delete index[key];
        changed = true;
        touched.claves.push(key);
      }
    }
    if (changed) localStorage.setItem(${JSON.stringify(INDEX_KEY)}, JSON.stringify(index));
  }
  touched.ids = [...new Set(touched.ids)];
  return touched;
})()`;

const LEFTOVERS = `(() => ({
  dom: [...document.querySelectorAll('main article, main [role="listitem"]')].filter((node) => /harness|carrera/i.test(node.textContent || '')).length,
  storage: Object.keys(localStorage).filter((key) => /harness|carrera/i.test(localStorage.getItem(key) || '')).length
}))()`;

const readReport = `(() => {
  try { return JSON.parse(localStorage.getItem(${JSON.stringify(REPORT_KEY)}) || 'null'); } catch { return null; }
})()`;

// ---------------------------------------------------------------------------
// Análisis del volcado
// ---------------------------------------------------------------------------

/** Tramas del bundle de la app, de la más interna a la más externa. */
const appFrames = (stack) =>
  (stack || '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.includes('/assets/'));

/** La trama más externa: quien pidió la lectura. */
const outerFrame = (call) => appFrames(call?.stack).at(-1) ?? '';

function analyze(calls) {
  const copies = calls.filter((call) => call.method === 'copyToCache');
  const listBooks = calls.filter((call) => call.method === 'listBooks');
  const passFrame = outerFrame(listBooks[0]);
  const groups = new Map();
  for (const copy of copies) {
    const key = outerFrame(copy) || 'sin pila';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(copy);
  }

  // La pasada es el grupo cuya trama coincide con la del `listBooks`; si no se
  // puede comparar, se ordena por arranque: la pasada lee en serie (mayor
  // dispersión) y la portada dispara en ráfaga (menor dispersión).
  let passKey = passFrame && groups.has(passFrame) ? passFrame : null;
  if (!passKey && groups.size > 1) {
    const spread = (list) => Math.max(...list.map((c) => c.start)) - Math.min(...list.map((c) => c.start));
    passKey = [...groups.entries()].sort((a, b) => spread(b[1]) - spread(a[1]))[0][0];
  }
  if (!passKey && groups.size === 1) passKey = [...groups.keys()][0];

  const triggerOf = (call) => (outerFrame(call) === passKey ? 'relectura' : 'portada');
  const rows = [];
  const paths = [...new Set(copies.map((call) => call.relativePath ?? '?'))].sort();
  for (const relativePath of paths) {
    const mine = copies.filter((call) => (call.relativePath ?? '?') === relativePath);
    const pass = mine.find((call) => triggerOf(call) === 'relectura') ?? null;
    const cover = mine.find((call) => triggerOf(call) === 'portada') ?? null;
    const overlap =
      pass?.end != null && cover?.end != null
        ? Math.max(0, Math.min(pass.end, cover.end) - Math.max(pass.start, cover.start))
        : 0;
    rows.push({ relativePath, pass, cover, overlap: Math.round(overlap * 10) / 10 });
  }

  const groupsSummary = [...groups.entries()].map(([frame, list]) => ({
    trigger: frame === passKey ? 'relectura' : 'portada',
    copies: list.length,
    frame,
  }));

  return {
    copies: copies.length,
    relectura: copies.filter((call) => triggerOf(call) === 'relectura').length,
    portada: copies.filter((call) => triggerOf(call) === 'portada').length,
    viaPlugins: copies.filter((call) => call.source === 'Plugins.copyToCache').length,
    listBooks: listBooks.length,
    groups: groupsSummary,
    overlapPairs: rows.filter((row) => row.pass && row.cover && row.overlap > 0).length,
    rows,
  };
}

// ---------------------------------------------------------------------------

const results = { serial: null, info: null, residuos: null, importacion: null, analysis: null, limpieza: null, leftovers: null, apk: null, calls: [] };
const problems = [];
const check = (name, ok, detail = '') => {
  if (!ok) problems.push(`${name}${detail ? ` — ${detail}` : ''}`);
  console.log(`  ${ok ? '✔' : '✖'} ${name}${detail ? ` (${detail})` : ''}`);
};

async function main() {
  if (!existsSync(path.join(ROOT, 'android/app/src/main/AndroidManifest.xml'))) {
    throw new EnvError('corré el guion desde la raíz del repo');
  }
  const adb = resolveAdb();
  const serial = await findDevice(adb);
  if (!serial) throw new EnvError('no hay teléfono conectado (mira `adb devices`)');
  console.log(`→ teléfono ${serial}`);
  const env = await toolchain();
  const dev = (command) => sh(adb, ['-s', serial, ...command]);

  results.serial = serial;
  let client = null;
  let restored = false;

  try {
    await buildAndInstall(adb, serial, env, true);

    await dev(['shell', 'input', 'keyevent', 'KEYCODE_WAKEUP']);
    await dev(['shell', 'am', 'start', '-n', `${APP_ID}/.MainActivity`]);
    await Bun.sleep(2500);

    const appPids = (await dev(['shell', 'ps', '-A'])).stdout
      .split('\n')
      .filter((line) => line.includes(APP_ID))
      .map((line) => Number(line.trim().split(/\s+/)[1]));
    const socketPid = await waitFor(
      'el socket DevTools',
      async () => parseDevtoolsPids((await dev(['shell', 'cat', '/proc/net/unix'])).stdout).find((pid) => appPids.includes(pid)) ?? null,
      { timeoutMs: 30_000 }
    );
    await dev(['forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${socketPid}`]);
    client = await Devtools.open(PORT);

    const shelf = `(() => ({ shelf: Boolean(document.querySelector('nav [aria-current]')), reader: Boolean(document.querySelector('[data-brightness-margin="left"]')) }))()`;
    await waitFor('la app', async () => {
      const state = await client.evaluate(shelf);
      return state?.shelf || state?.reader ? state : null;
    }, { timeoutMs: 30_000 });
    for (let attempt = 0; attempt < 6; attempt += 1) {
      if ((await client.evaluate(shelf))?.shelf) break;
      await dev(['shell', 'input', 'keyevent', '4']);
      await Bun.sleep(1200);
    }

    const lang = await client.evaluate('document.documentElement.lang || "es"');
    const ui = getUIStrings(String(lang).slice(0, 2).toLowerCase());

    const folder = await client.evaluate(`(() => {
      try { return JSON.parse(localStorage.getItem(${JSON.stringify(FOLDER_KEY)}) || 'null'); } catch { return null; }
    })()`);
    const devicePath = devicePathFromTree(folder?.uri);
    if (!devicePath) throw new EnvError('la app no tiene una carpeta elegida: elegila en Ajustes y volvé a correr');
    const fixturePath = `${devicePath}/${FIXTURE_DIR}`;

    // Una corrida cortada deja libros, registros e índice: se limpian antes.
    console.log('→ limpieza previa…');
    await dev(['shell', 'rm', '-rf', fixturePath]);
    results.residuos = await client.evaluate(PURGE);
    if (results.residuos.ids.length > 0 || results.residuos.claves.length > 0) {
      console.log(`  quedaban ${results.residuos.ids.length} registros y ${results.residuos.claves.length} entradas de índice`);
      await client.evaluate('setTimeout(() => location.reload(), 200); true');
      await Bun.sleep(4000);
      await waitFor('la app tras limpiar', async () => (await client.evaluate(shelf))?.shelf || null, { timeoutMs: 30_000 });
    }

    results.info = await client.evaluate(probeExpr);
    console.log(`→ instrumentación: ${JSON.stringify(results.info)}`);

    const tmp = `${process.env.TMPDIR ?? '/tmp'}/pv-carrera`;
    await dev(['shell', 'mkdir', '-p', fixturePath]);
    for (let index = 0; index < BOOK_COUNT; index += 1) {
      const name = `harness-carrera-${index + 1}.epub`;
      await Bun.write(`${tmp}/${name}`, await epub(index));
      await dev(['push', `${tmp}/${name}`, `${fixturePath}/${name}`]);
    }
    console.log(`→ ${BOOK_COUNT} libros de prueba en ${fixturePath}`);

    await client.evaluate(clickExpression(ui.navSettings));
    await Bun.sleep(1000);
    const before = await client.evaluate(readReport);
    console.log(`→ «${ui.libraryFolderRefresh}»…`);
    await client.evaluate(markAndClick(ui.libraryFolderRefresh));

    const report = await waitFor('la relectura', async () => {
      const current = await client.evaluate(readReport);
      return (current?.at ?? 0) > (before?.at ?? 0) ? current : null;
    }, { timeoutMs: 300_000, intervalMs: 1000 });
    results.importacion = {
      importados: report.imported ?? null,
      sinCambios: report.unchanged ?? null,
      fallos: (report.failures ?? []).length,
    };
    console.log(`→ relectura: ${JSON.stringify(results.importacion)}`);

    // Las portadas del catálogo pueden seguir después de la relectura.
    await Bun.sleep(5000);
    const dump = JSON.parse(await client.evaluate('JSON.stringify(window.__pvProbe)'));
    results.calls = dump.calls;
    results.analysis = analyze(dump.calls);

    // Limpieza: fuera del lector (por si quedó abierto), archivos y registros.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const state = await client.evaluate(shelf);
      if (!state?.reader) break;
      await dev(['shell', 'input', 'keyevent', '4']);
      await Bun.sleep(1200);
    }
    console.log('→ limpieza…');
    await dev(['shell', 'rm', '-rf', fixturePath]);
    const purged = await client.evaluate(PURGE);
    results.limpieza = { ids: purged.ids.length, claves: purged.claves.length };
    await client.evaluate('setTimeout(() => location.reload(), 200); true');
    await Bun.sleep(4000);
    results.leftovers = await client.evaluate(LEFTOVERS);

    client.close();
    client = null;
    await dev(['forward', '--remove', `tcp:${PORT}`]);

    await buildAndInstall(adb, serial, env, false);
    const marks = await debuggableMarks();
    results.apk = { tienda: true, debuggable: marks };
    restored = true;

    check('la relectura importó los libros', (results.importacion.importados ?? 0) === BOOK_COUNT && results.importacion.fallos === 0,
      `${results.importacion.importados} importados · ${results.importacion.fallos} fallos`);
    check('hubo una sola pasada de la carpeta', results.analysis.listBooks === 1, `${results.analysis.listBooks} listBooks`);
    check('se capturaron las copias', results.analysis.copies > 0, `${results.analysis.copies} copias`);
    check('los libros de prueba no quedaron en pantalla', results.leftovers.dom === 0, `${results.leftovers.dom} tarjetas`);
    check('los libros de prueba no quedaron en el almacenamiento', results.leftovers.storage === 0, `${results.leftovers.storage} claves`);
    check('el APK instalado ya no es debuggable', marks === 0, marks === null ? 'no pude contar las marcas' : `${marks} marcas`);
  } finally {
    client?.close();
    await dev(['forward', '--remove', `tcp:${PORT}`]).catch(() => null);
    if (!restored) {
      console.log('→ el teléfono quedó con el APK del arnés; lo devuelvo a tienda…');
      await buildAndInstall(adb, serial, env, false).catch((error) => {
        console.error(`✖ no se pudo reinstalar el APK de tienda: ${error instanceof Error ? error.message : error}`);
      });
    }
  }
}

const printSummary = () => {
  const a = results.analysis;
  console.log('\nCopias del mismo libro, medidas en el teléfono');
  if (results.importacion) {
    console.log(
      `  relectura: ${results.importacion.importados} importados · ` +
        `${results.importacion.sinCambios} sin cambios · ${results.importacion.fallos} fallos`
    );
  }
  if (a) {
    console.log(`  copias: ${a.copies} · relectura ${a.relectura} · portada ${a.portada} · por Plugins ${a.viaPlugins}`);
    console.log(`  pasadas de la carpeta: ${a.listBooks}`);
    for (const group of a.groups) console.log(`    ${group.trigger}: ${group.copies} copias`);
    if (a.rows.some((row) => row.pass && row.cover)) {
      console.log('  libro                          relectura            portada              solape');
      for (const row of a.rows) {
        const span = (call) => (call ? `${call.start}→${call.end ?? '?'}` : '—');
        console.log(
          `  ${path.basename(row.relativePath).padEnd(30)} ${span(row.pass).padEnd(20)} ${span(row.cover).padEnd(20)} ${row.overlap} ms`
        );
      }
      console.log(`  pares en vuelo a la vez: ${a.overlapPairs} de ${a.rows.length}`);
    } else {
      console.log('  cada libro se copió una sola vez');
    }
  }
  if (results.limpieza) console.log(`  limpieza: ${results.limpieza.ids} registros · ${results.limpieza.claves} entradas de índice`);
  if (results.apk) console.log(`  APK: tienda reinstalado · marcas debuggable ${results.apk.debuggable ?? '—'}`);
  for (const problem of problems) console.log(`  ✖ ${problem}`);
};

let exitCode = 0;
try {
  await main();
} catch (error) {
  if (error instanceof EnvError) {
    console.error(`Medición: ${error.message}.`);
    process.exit(2);
  }
  console.error(`✖ ${error instanceof Error ? error.message : error}`);
  printSummary();
  process.exit(1);
}

const report = {
  medida: 'copyToCache',
  serial: results.serial,
  libros: BOOK_COUNT,
  info: results.info,
  importacion: results.importacion,
  analysis: results.analysis,
  limpieza: results.limpieza,
  leftovers: results.leftovers,
  apk: results.apk,
  llamadas: results.calls,
};
await Bun.write(OUT, JSON.stringify(report, null, 2));
printSummary();
console.log(`\nVolcado: ${OUT}`);
if (problems.length > 0) exitCode = 1;
process.exit(exitCode);
