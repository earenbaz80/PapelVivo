#!/usr/bin/env bun
/**
 * Ficha del libro y pie del lector, medidos en el teléfono de verdad.
 *
 *   bun scripts/measure-device-ui.mjs [--serial RFCY40GZM6X] [--lang de]
 *   bun scripts/measure-device-ui.mjs --help
 *
 * Qué hace, en orden:
 *
 *  1. comprueba que hay un teléfono y compila el APK del arnés (release con
 *     `-PpvHarnessDebuggable=true`, misma firma, así `install -r` conserva los
 *     datos del usuario);
 *  2. abre la app y se cuelga del WebView por el protocolo DevTools;
 *  3. limpia lo que haya dejado una corrida cortada —archivos de prueba en la
 *     carpeta, sus registros de IndexedDB y sus entradas del índice— y recarga
 *     la app, para que no arrastre tarjetas ni cuente los mismos archivos como
 *     «sin cambios»;
 *  4. deja en la carpeta elegida un CBZ y un EPUB de prueba y toca «Releer
 *     carpeta» en la propia interfaz: así hay un libro importado que abrir;
 *  5. mide la ficha (tamaño, scroll, título, estantes, si ofrece quitar) que se
 *     abre con el chip «…» de la tapa, igual que se recorre la cuadrícula;
 *  6. abre el EPUB y mide el pie del lector: ancho disponible del bloque de
 *     datos, cuánto ocupa y si algún texto quedó recortado con puntos;
 *  7. limpia: borra los archivos de prueba del teléfono, sus registros de
 *     IndexedDB y sus entradas del índice, y relee para que la pantalla no los
 *     muestre;
 *  8. vuelve a compilar e instalar el APK de tienda (sin el flag) y confirma
 *     que no quedó ninguna marca `debuggable`.
 *
 * Una corrida interrumpida no rompe la siguiente: la limpieza previa del paso 3
 * deja la carpeta y el almacenamiento como estaban. Si aun así la relectura
 * responde que ya estaban los dos libros (mismo tamaño y fecha), no es un fallo:
 * los archivos siguen en la carpeta y se miden igual.
 *
 * Sale 0 si las medidas salieron, 1 si alguna comprobación falló y 2 si falta
 * el entorno (sin teléfono, sin carpeta elegida). La última línea es el informe
 * en JSON, para poder comparar dos corridas sin leer la salida a ojo.
 */
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { getUIStrings } from '../src/i18n/translations.ts';
import {
  APP_ID,
  DEVTOOLS_PORT,
  EPUB_TITLE,
  FIXTURE_DIR,
  HARNESS_FLAG,
  RELEASE_APK,
  devicePathFromTree,
  fixtureCbz,
  fixtureEpub,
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

/** El índice de la carpeta: una entrada por ruta, con fallos y portadas. */
const INDEX_KEY = 'papelvivo_library_index_v1';
const DB_NAME = 'papelvivo_library_db';
const SHEET_SELECTOR = '[role="dialog"][aria-labelledby="book-sheet-title"]';
const FIXTURE_CBZ = 'harness-medicion.cbz';
const FIXTURE_EPUB = 'harness-medicion.epub';
const PROJECT_ROOT = path.join(import.meta.dir, '..');

/** Falta el entorno (teléfono, carpeta): no es un fallo de la app. */
class EnvError extends Error {}

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(`Ficha y pie medidos en el teléfono.

  bun scripts/measure-device-ui.mjs [opciones]

Opciones:
  --serial <id>   dispositivo de adb (por defecto, el único conectado)
  --port <n>      puerto local para DevTools (por defecto ${DEVTOOLS_PORT})
  --lang <código> idioma de la interfaz para encontrar los textos
                  (por defecto, el que declara la app en el teléfono)`);
  process.exit(0);
}
const argValue = (name) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 && args[at + 1] ? args[at + 1] : null;
};
const WANTED_SERIAL = argValue('serial');
const PORT = Number(argValue('port') ?? DEVTOOLS_PORT);
const WANTED_LANG = argValue('lang');

const round = (value) => Math.round(value);
const width = (measured) =>
  measured ? `${measured.ancho}${measured.recortado ? ` (recortado de ${measured.contenido})` : ''}` : '—';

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

/** El JDK y el SDK que el repo deja en `.tools`, como el resto de los guiones. */
async function toolchain() {
  const jdk = process.env.JAVA_HOME || (await sh('bash', ['-lc', 'ls -d .tools/jdk-* 2>/dev/null | sort -V | tail -1'])).stdout.trim();
  const sdk = process.env.ANDROID_HOME || path.join(PROJECT_ROOT, '.tools/android-sdk');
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
  const buildTools = path.join(PROJECT_ROOT, '.tools/android-sdk/build-tools');
  if (!existsSync(buildTools)) return null;
  const versions = readdirSync(buildTools).sort((a, b) => Number(b) - Number(a));
  const aapt2 = path.join(buildTools, versions[0] ?? '', 'aapt2');
  if (!existsSync(aapt2) || !existsSync(path.join(PROJECT_ROOT, RELEASE_APK))) return null;
  const { stdout } = await sh(aapt2, ['dump', 'xmltree', path.join(PROJECT_ROOT, RELEASE_APK), 'AndroidManifest.xml']);
  return stdout.split('\n').filter((line) => line.includes('debuggable')).length;
}

async function tap(client, x, y) {
  const point = { x: round(x), y: round(y), id: 1, radiusX: 8, radiusY: 8, force: 1 };
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await Bun.sleep(60);
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

// ---------------------------------------------------------------------------
// Lo que se mide dentro de la app
// ---------------------------------------------------------------------------

/** Pasa a la cuadrícula: la ficha se abre igual desde las dos vistas. */
function gridExpression(ui) {
  const wanted = ui.libraryGridView;
  return `(() => {
    const buttons = [...document.querySelectorAll('button')];
    const button =
      buttons.find((node) => (node.getAttribute('aria-label') || '') === ${JSON.stringify(wanted)}) ??
      buttons.find((node) => (node.getAttribute('aria-label') || '').startsWith(${JSON.stringify(wanted)}));
    if (!button) return { cambiado: false };
    button.click();
    return { cambiado: true };
  })()`;
}

/** Toca el chip «…» de la primera tapa, con la tapa a la vista. */
function openSheetExpression(ui) {
  const prefix = ui.bookOptions.split('{title}')[0];
  return `(() => {
    const chips = [...document.querySelectorAll('button')].filter((node) =>
      (node.getAttribute('aria-label') || '').startsWith(${JSON.stringify(prefix)})
    );
    if (chips.length === 0) return { abierto: false, chips: 0 };
    const chip = chips[0];
    chip.scrollIntoView({ block: 'center' });
    chip.click();
    return { abierto: true, chips: chips.length };
  })()`;
}

function sheetExpression(ui) {
  return `(() => {
    const dialog = document.querySelector(${JSON.stringify(SHEET_SELECTOR)});
    if (!dialog) return { abierta: false };
    const panel = dialog.firstElementChild;
    const box = panel.getBoundingClientRect();
    const labels = [...panel.querySelectorAll('button')].map((node) => (node.textContent || '').trim());
    // Los estantes son los botones que siguen al rótulo «Estanterías»; no llevan
    // aria-pressed: el elegido se marca con el icono de check.
    const shelvesLabel = [...panel.querySelectorAll('p')].find(
      (node) => (node.textContent || '').trim() === ${JSON.stringify(ui.shelves)}
    );
    return {
      abierta: true,
      tamano: [Math.round(box.width), Math.round(box.height)],
      ventana: [innerWidth, innerHeight],
      contenido: Math.round(panel.scrollHeight),
      visible: Math.round(panel.clientHeight),
      desborda: panel.scrollHeight > panel.clientHeight + 1,
      titulo: (document.getElementById('book-sheet-title')?.textContent || '').trim(),
      estantes: shelvesLabel?.parentElement
        ? shelvesLabel.parentElement.querySelectorAll(':scope > button').length
        : 0,
      quitar: labels.includes(${JSON.stringify(ui.removeBookAction)}),
      cerrar: [...panel.querySelectorAll('button[aria-label]')].some(
        (node) => (node.getAttribute('aria-label') || '').includes(${JSON.stringify(ui.close)})
      ),
    };
  })()`;
}

const closeSheet = `(() => {
  const dialog = document.querySelector(${JSON.stringify(SHEET_SELECTOR)});
  if (!dialog) return { cerrada: true };
  dialog.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  return { cerrada: !document.querySelector(${JSON.stringify(SHEET_SELECTOR)}) };
})()`;

/** Abre un libro desde la biblioteca por su título. */
function openBookExpression(title) {
  return `(() => {
    const button = [...document.querySelectorAll('button')].find((node) =>
      (node.getAttribute('aria-label') || '').includes(${JSON.stringify(title)})
    );
    if (!button) return { abierto: false };
    button.scrollIntoView({ block: 'center' });
    button.click();
    return { abierto: true };
  })()`;
}

/**
 * El pie del lector: el bloque que va debajo del control de página, con el
 * capítulo en una línea y «páginas · % · tiempo» en la otra.
 */
function footerExpression(ui) {
  const selector = `input[aria-label="${ui.rdrPageSlider}"]`;
  return `(() => {
    const slider = document.querySelector(${JSON.stringify(selector)});
    if (!slider) return { pie: false };
    const block = slider.closest('div')?.nextElementSibling;
    if (!block) return { pie: false };
    const row = block.lastElementChild;
    const measure = (node) => ({
      ancho: Math.round(node.clientWidth),
      contenido: Math.round(node.scrollWidth),
      recortado: node.scrollWidth > node.clientWidth + 1,
    });
    const style = getComputedStyle(block);
    const spans = [...block.querySelectorAll('span')];
    return {
      pie: true,
      fuente: style.fontSize,
      interlineado: style.lineHeight,
      alto: Math.round(block.getBoundingClientRect().height),
      bloque: measure(block),
      fila: measure(row),
      capitulo: (block.firstElementChild?.textContent || '').trim(),
      textos: [...row.children].map((node) => (node.textContent || '').trim()).filter(Boolean),
      recortados: spans.filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => (node.textContent || '').trim()),
    };
  })()`;
}

// ---------------------------------------------------------------------------
// Cuenta de IndexedDB y del índice de la carpeta
// ---------------------------------------------------------------------------

/** Registros de prueba: se buscan por nombre, nunca se borra otra cosa. */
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
  const matches = (value) => /harness/i.test(JSON.stringify(value) || '');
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
      if (/harness/i.test(key) || matches(index[key])) { delete index[key]; changed = true; touched.claves.push(key); }
    }
    if (changed) localStorage.setItem(${JSON.stringify(INDEX_KEY)}, JSON.stringify(index));
  }
  touched.ids = [...new Set(touched.ids)];
  return touched;
})()`;

/** Lo que quedó a la vista y en el almacenamiento con la marca de prueba. */
const LEFTOVERS = `(() => ({
  dom: [...document.querySelectorAll('main article, main [role="listitem"]')].filter((node) => /harness/i.test(node.textContent || '')).length,
  storage: Object.keys(localStorage).filter((key) => /harness/i.test(localStorage.getItem(key) || '')).length
}))()`;

const readReport = `(() => {
  try { return JSON.parse(localStorage.getItem(${JSON.stringify(REPORT_KEY)}) || 'null'); } catch { return null; }
})()`;

// ---------------------------------------------------------------------------

const results = { medidas: null, residuos: null, comprobaciones: [], limpieza: null, apk: null };
const problems = [];

const check = (name, ok, detail = '') => {
  results.comprobaciones.push({ name, ok, detail });
  if (!ok) problems.push(`${name}${detail ? ` — ${detail}` : ''}`);
};

async function main() {
  if (!existsSync(path.join(PROJECT_ROOT, 'android/app/src/main/AndroidManifest.xml'))) {
    throw new EnvError('corré el guion desde la raíz del repo');
  }
  const adb = resolveAdb();
  const serial = await findDevice(adb);
  if (!serial) throw new EnvError('no hay teléfono conectado (mira `adb devices`)');
  console.log(`→ teléfono ${serial}`);
  const env = await toolchain();
  const dev = (command) => sh(adb, ['-s', serial, ...command]);

  let client = null;
  let fixturePath = null;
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
      async () => {
        const unix = await dev(['shell', 'cat', '/proc/net/unix']);
        return parseDevtoolsPids(unix.stdout).find((pid) => appPids.includes(pid)) ?? null;
      },
      { timeoutMs: 30_000 }
    );
    await dev(['forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${socketPid}`]);
    client = await Devtools.open(PORT);

    const shelf = `(() => ({ shelf: Boolean(document.querySelector('nav [aria-current]')), reader: Boolean(document.querySelector('[data-brightness-margin="left"]')) }))()`;
    await waitFor('la app', async () => {
      const state = await client.evaluate(shelf);
      return state?.shelf || state?.reader ? state : null;
    }, { timeoutMs: 30_000 });
    /** Sale del lector si la app volvió abriéndolo; deja la biblioteca a la vista. */
    const settleShelf = async (tries = 6) => {
      for (let attempt = 0; attempt < tries; attempt += 1) {
        if ((await client.evaluate(shelf))?.shelf) return true;
        await dev(['shell', 'input', 'keyevent', '4']);
        await Bun.sleep(1200);
      }
      return false;
    };
    await settleShelf();

    const lang = WANTED_LANG ?? (await client.evaluate('document.documentElement.lang || "es"'));
    const ui = getUIStrings(String(lang).slice(0, 2).toLowerCase());

    const folder = await client.evaluate(`(() => {
      try { return JSON.parse(localStorage.getItem(${JSON.stringify(FOLDER_KEY)}) || 'null'); } catch { return null; }
    })()`);
    const devicePath = devicePathFromTree(folder?.uri);
    if (!devicePath) {
      throw new EnvError('la app no tiene una carpeta elegida: elegila en Ajustes y volvé a correr');
    }
    fixturePath = `${devicePath}/${FIXTURE_DIR}-medicion`;

    // Una corrida cortada deja los libros de prueba, sus registros y sus
    // entradas de índice. Se limpian antes de empujar: si no, los mismos
    // archivos vuelven como «sin cambios» y la pantalla arrastra tarjetas.
    console.log('→ limpieza previa de lo que haya dejado una corrida cortada…');
    await dev(['shell', 'rm', '-rf', fixturePath]);
    const stale = await client.evaluate(PURGE);
    results.residuos = { registros: stale.ids.length, claves: stale.claves.length };
    if (stale.ids.length > 0 || stale.claves.length > 0) {
      console.log(`  quedaban ${stale.ids.length} registros y ${stale.claves.length} entradas de índice`);
      await client.evaluate('setTimeout(() => location.reload(), 200); true');
      await Bun.sleep(4000);
      await waitFor('la app tras la limpieza previa', async () => {
        const state = await client.evaluate(shelf);
        return state?.shelf || state?.reader ? state : null;
      }, { timeoutMs: 30_000 });
      await settleShelf(4);
    }

    // Un CBZ y un EPUB de prueba en la carpeta real del usuario.
    const tmp = `${process.env.TMPDIR ?? '/tmp'}/pv-medicion`;
    await dev(['shell', 'mkdir', '-p', fixturePath]);
    for (const [name, bytes] of [
      [FIXTURE_CBZ, await fixtureCbz()],
      [FIXTURE_EPUB, await fixtureEpub()],
    ]) {
      await Bun.write(`${tmp}/${name}`, bytes);
      await runStep([adb, '-s', serial, 'push', `${tmp}/${name}`, `${fixturePath}/${name}`]);
    }

    await client.evaluate(clickExpression(ui.navSettings));
    await Bun.sleep(1000);
    const before = await client.evaluate(readReport);
    console.log('→ relectura de la carpeta con los dos libros de prueba…');
    await client.evaluate(clickExpression(ui.libraryFolderRefresh));
    const report = await waitFor('la relectura', async () => {
      const current = await client.evaluate(readReport);
      return (current?.at ?? 0) > (before?.at ?? 0) ? current : null;
    }, { timeoutMs: 240_000, intervalMs: 1500 }).catch(() => null);
    const imported = report?.imported ?? 0;
    const unchanged = report?.unchanged ?? 0;
    const failures = (report?.failures ?? []).length;
    results.importacion = report ? { importados: imported, sinCambios: unchanged, fallos: failures } : null;
    // Si quedó una copia a medias, los dos archivos pueden volver como «sin
    // cambios» (mismo tamaño y fecha): siguen en la carpeta y se miden igual.
    if (report && imported === 0 && unchanged >= 2 && failures === 0) {
      console.log('  los dos libros ya estaban con el mismo tamaño y fecha: siguen en la carpeta');
    }
    check('los dos libros de prueba están en la carpeta', failures === 0 && imported + unchanged >= 2,
      report ? `${imported} importados · ${unchanged} sin cambios · ${failures} fallos` : 'sin informe');

    // Ficha: se abre con el chip de la tapa, como lo haría una persona.
    await client.evaluate(clickExpression(ui.navLibrary));
    await Bun.sleep(1200);
    await client.evaluate(gridExpression(ui));
    await Bun.sleep(800);
    const opened = await client.evaluate(openSheetExpression(ui));
    check('la cuadrícula ofrece el chip de la ficha', Boolean(opened?.abierto), `${opened?.chips ?? 0} chips`);
    const sheet = await waitFor('la ficha', async () => {
      const state = await client.evaluate(sheetExpression(ui));
      return state?.abierta ? state : null;
    }, { timeoutMs: 15_000 });
    await Bun.sleep(300);
    const sheetFinal = await client.evaluate(sheetExpression(ui));
    results.medidas = { ficha: sheetFinal };
    check('la ficha entra sin scroll', !sheetFinal.desborda,
      `${sheetFinal.contenido} de ${sheetFinal.visible} px`);
    check('la ficha dice el título y los estantes', Boolean(sheetFinal.titulo) && sheetFinal.estantes > 0,
      `«${sheetFinal.titulo}» · ${sheetFinal.estantes} estantes`);
    await client.evaluate(closeSheet);
    await Bun.sleep(500);

    // Pie del lector: se abre el EPUB de prueba y se despierta el HUD. En la
    // cuadrícula la tarjeta abre la ficha, así que se confirma con su botón.
    const bookOpened = await client.evaluate(openBookExpression(EPUB_TITLE));
    check('el libro de prueba se abre', Boolean(bookOpened?.abierto));
    const readerShown = () =>
      waitFor('el lector', async () => Boolean((await client.evaluate(shelf))?.reader), {
        timeoutMs: 8_000,
        intervalMs: 700,
      }).catch(() => false);
    if (!(await readerShown())) {
      const confirmed = await client.evaluate(clickExpression(ui.openBook));
      check('la ficha del libro deja abrirlo', Boolean(confirmed?.clicked),
        (confirmed?.labels ?? []).slice(0, 6).join(' | '));
      await waitFor('el lector', async () => (await client.evaluate(shelf))?.reader ?? false, { timeoutMs: 40_000 });
    }
    await Bun.sleep(1200);
    const size = await client.evaluate('({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio })');
    let footer = await client.evaluate(footerExpression(ui));
    if (!footer?.pie) {
      // El HUD se esconde solo: un toque en el centro lo devuelve.
      await tap(client, size.width / 2, size.height / 2);
      await Bun.sleep(900);
      footer = await client.evaluate(footerExpression(ui));
    }
    check('el pie del lector está a la vista', Boolean(footer?.pie));
    results.medidas.pie = footer;
    results.medidas.pantalla = size;
    if (footer?.pie) {
      check('el pie no recorta ningún texto', footer.recortados.length === 0,
        footer.recortados.join(' · ') || `${footer.fila.ancho} px de ${footer.bloque.ancho}`);
    }

    // Limpieza: primero se sale del lector, si no el reload vuelve a abrirlo.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (!(await client.evaluate(shelf))?.reader) break;
      await dev(['shell', 'input', 'keyevent', '4']);
      await Bun.sleep(1200);
    }
    console.log('→ limpieza de los libros de prueba…');
    await dev(['shell', 'rm', '-rf', fixturePath]);
    const purged = await client.evaluate(PURGE);
    await client.evaluate('setTimeout(() => location.reload(), 200); true');
    await Bun.sleep(4000);
    results.limpieza = { ...purged, ...(await client.evaluate(LEFTOVERS)) };
    check('no queda nada de prueba en pantalla', results.limpieza.dom === 0, `${results.limpieza.dom} tarjetas`);
    check('no queda nada de prueba en el almacenamiento', results.limpieza.storage === 0, `${results.limpieza.storage} claves`);

    client.close();
    client = null;
    await dev(['forward', '--remove', `tcp:${PORT}`]);

    // El teléfono vuelve a quedar como estaba: APK de tienda, sin DevTools.
    await buildAndInstall(adb, serial, env, false);
    const marks = await debuggableMarks();
    results.apk = { tienda: true, debuggable: marks };
    check('el APK instalado ya no es debuggable', marks === 0, marks === null ? 'no pude contar las marcas' : `${marks} marcas`);
    restored = true;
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
  const m = results.medidas ?? {};
  const ficha = m.ficha;
  const pie = m.pie;
  console.log('\nMedido en el teléfono');
  if (m.pantalla) console.log(`  pantalla: ${m.pantalla.width}×${m.pantalla.height} px, dpr ${m.pantalla.dpr}`);
  if (results.importacion) {
    console.log(
      `  importación: ${results.importacion.importados} libros · ` +
        `${results.importacion.sinCambios} sin cambios · ${results.importacion.fallos} fallos`
    );
  }
  if (ficha) {
    console.log(
      `  ficha: ${ficha.tamano[0]}×${ficha.tamano[1]} px de ${ficha.ventana[0]}×${ficha.ventana[1]} · ` +
        `contenido ${ficha.contenido} px en ${ficha.visible} px · ${ficha.desborda ? 'DESBORDA' : 'sin scroll'}`
    );
    console.log(`    «${ficha.titulo}» · ${ficha.estantes} estantes · quitar ${ficha.quitar ? 'sí' : 'no'} · cerrar ${ficha.cerrar ? 'sí' : 'no'}`);
  }
  if (pie?.pie) {
    console.log(`  pie: bloque ${pie.bloque.ancho} px · fila ${width(pie.fila)} · fuente ${pie.fuente} · alto ${pie.alto} px`);
    console.log(`    capítulo «${pie.capitulo}»`);
    console.log(`    datos ${pie.textos.join(' ')}`);
    console.log(`    recortados: ${pie.recortados.length > 0 ? pie.recortados.join(' · ') : 'ninguno'}`);
  }
  if (results.residuos) {
    console.log(`  corrida cortada: ${results.residuos.registros} registros · ${results.residuos.claves} entradas de índice`);
  }
  if (results.limpieza) {
    console.log(`  limpieza: ${results.limpieza.ids.length} registros · ${results.limpieza.claves.length} entradas de índice · en pantalla ${results.limpieza.dom}`);
  }
  if (results.apk) console.log(`  APK: tienda reinstalado · marcas debuggable ${results.apk.debuggable ?? '—'}`);
  for (const item of results.comprobaciones) {
    console.log(`  ${item.ok ? '✔' : '✖'} ${item.name}${item.detail ? ` (${item.detail})` : ''}`);
  }
};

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

printSummary();
console.log(JSON.stringify(results));
if (problems.length > 0) process.exit(1);
