#!/usr/bin/env bun
/**
 * Harness del camino de la carpeta en un teléfono Android real, sin repetir la
 * prueba a mano: adb para el dispositivo y el protocolo DevTools del WebView
 * para leer la app por dentro.
 *
 *   bun scripts/harness-device-folder.mjs            # corrida completa
 *   bun scripts/harness-device-folder.mjs --help
 *   bun scripts/harness-device-folder.mjs --check    # sin teléfono, autoprueba
 *
 * Qué hace, en orden:
 *
 *  1. encuentra el teléfono, comprueba que la app está instalada y la abre;
 *  2. espera el socket DevTools del WebView de la app y lo reenvía a 127.0.0.1;
 *  3. con una `Runtime.evaluate` lee la carpeta guardada, el catálogo y la
 *     biblioteca desde IndexedDB, y la última importación;
 *  4. si no hay carpeta elegida, avisa y espera a que la elijas en el teléfono
 *     (el selector del sistema no se puede manejar por adb);
 *  5. toca «Ajustes» y «Releer carpeta» en la propia interfaz (los textos salen
 *     de `translations`, no están escritos en el harness) y espera el final;
 *  6. vuelve a leer el catálogo y comprueba: ids por contenido o provisorios
 *     estables, sin repetidos, lo importado presente en la biblioteca, los
 *     duplicados señalados por id y las portadas que se dibujaron;
 *  7. si algo falla, muestra las últimas líneas de `Capacitor/Console` del
 *     logcat. Sale 0 si todo pasa, 1 si algo falla, 2 si el entorno no está.
 *
 * No instala nada ni escribe archivos en el teléfono: abre la app y relee la
 * carpeta, que es justo lo que se quiere probar (si hay libros nuevos, se
 * importan, como al tocar el botón a mano).
 */
import path from 'node:path';
import { getUIStrings } from '../src/i18n/translations.ts';

export const APP_ID = 'com.papelvivo.app';
export const DB_NAME = 'papelvivo_library_db';
export const CATALOG_STORE = 'catalog';
export const BOOKS_STORE = 'books';
export const FOLDER_KEY = 'papelvivo_library_folder_native_v1';
export const REPORT_KEY = 'papelvivo_import_report_v1';
export const DEVTOOLS_PORT = 9225;

// ---------------------------------------------------------------------------
// Ayudas puras (las prueba `--check`)
// ---------------------------------------------------------------------------

/** Pids de WebView que exponen DevTools, del listado de `/proc/net/unix`. */
export function parseDevtoolsPids(unixSockets) {
  const pids = new Set();
  for (const match of unixSockets.matchAll(/webview_devtools_remote_(\d+)/g)) {
    pids.add(Number(match[1]));
  }
  return [...pids];
}

/** Qué clase de id es: el de contenido, el provisorio por ruta, o inválido. */
export function catalogIdKind(id) {
  if (typeof id !== 'string') return 'invalid';
  if (/^book-[0-9a-f]{12}$/.test(id)) return 'content';
  if (/^seen-[0-9a-f]{12}$/.test(id)) return 'seen';
  return 'invalid';
}

const check = (name, ok, detail = '', skipped = false) => ({ name, ok, detail, skipped });

/**
 * Comprueba una foto de la app: carpeta, catálogo, biblioteca, ids y portadas.
 * `previousIds` viene de la corrida anterior para verificar que releer no
 * cambia los ids.
 */
export function validateSnapshot(snapshot, options = {}) {
  const checks = [];
  const folder = snapshot.folder ?? null;
  const catalog = Array.isArray(snapshot.catalog) ? snapshot.catalog : [];
  const books = Array.isArray(snapshot.books) ? snapshot.books : [];
  const bookIds = new Set(books.map((book) => book.id));

  checks.push(
    check(
      'la app corre en el WebView nativo',
      snapshot.native === true,
      String(snapshot.native)
    )
  );
  checks.push(
    check(
      'hay una carpeta elegida con permiso',
      Boolean(folder && String(folder.uri).startsWith('content://') && folder.name),
      folder ? `${folder.name} (${folder.uri})` : 'sin carpeta'
    )
  );
  checks.push(
    check('el catálogo tiene entradas', catalog.length > 0, `${catalog.length} entradas`)
  );

  const malformed = catalog.filter(
    (entry) =>
      !entry ||
      typeof entry.id !== 'string' ||
      typeof entry.path !== 'string' ||
      entry.path === '' ||
      typeof entry.name !== 'string' ||
      entry.name === '' ||
      typeof entry.uri !== 'string' ||
      entry.uri === '' ||
      typeof entry.folderUri !== 'string' ||
      typeof entry.size !== 'number' ||
      typeof entry.modified !== 'number' ||
      typeof entry.inLibrary !== 'boolean'
  );
  checks.push(
    check(
      'cada entrada trae nombre, ruta y uri',
      malformed.length === 0,
      malformed.length > 0 ? `${malformed.length} sin forma` : ''
    )
  );

  const kinds = catalog.map((entry) => catalogIdKind(entry?.id));
  checks.push(
    check(
      'los ids son de contenido o provisorios',
      kinds.every((kind) => kind !== 'invalid'),
      `contenido ${kinds.filter((k) => k === 'content').length} · provisorios ${
        kinds.filter((k) => k === 'seen').length
      }`
    )
  );

  const ids = catalog.map((entry) => entry?.id);
  checks.push(
    check('el catálogo no repite ids', new Set(ids).size === ids.length, `${ids.length} ids`)
  );

  const wrongContent = catalog.filter(
    (entry) => entry?.contentId != null && catalogIdKind(entry.contentId) !== 'content'
  );
  checks.push(
    check(
      'el id de contenido, cuando está, tiene su formato',
      wrongContent.length === 0,
      wrongContent.length > 0 ? `${wrongContent.length} raros` : ''
    )
  );

  const flagged = catalog.filter((entry) => entry?.inLibrary === true);
  const missing = flagged.filter(
    (entry) => !bookIds.has(entry.id) && !bookIds.has(entry.contentId ?? '')
  );
  checks.push(
    check(
      'lo marcado como importado está en la biblioteca',
      missing.length === 0,
      missing.length > 0 ? missing.map((entry) => entry.path).join(', ') : `${flagged.length} importados`
    )
  );

  // Dos entradas no pueden compartir id; si comparten contenido, sólo la dueña
  // lo usa y las demás quedaron con el provisorio.
  const byContent = new Map();
  for (const entry of catalog) {
    if (!entry?.contentId) continue;
    byContent.set(entry.contentId, [...(byContent.get(entry.contentId) ?? []), entry]);
  }
  const duplicated = [...byContent.entries()].filter(([, entries]) => entries.length > 1);
  const duplicatesOk = duplicated.every(
    ([contentId, entries]) => entries.filter((entry) => entry.id === contentId).length <= 1
  );
  checks.push(
    check(
      'los duplicados no comparten id',
      duplicatesOk,
      duplicated.length > 0 ? `${duplicated.length} contenido(s) en dos rutas` : 'sin duplicados'
    )
  );

  checks.push(
    check('la biblioteca no está vacía', books.length > 0, `${books.length} libros`)
  );

  if (Array.isArray(options.previousIds)) {
    const before = new Set(options.previousIds);
    const after = new Set(ids);
    const lost = [...before].filter((id) => !after.has(id));
    checks.push(
      check(
        'releer conserva los ids del catálogo',
        lost.length === 0,
        lost.length > 0 ? `${lost.length} cambiaron: ${lost.slice(0, 3).join(', ')}` : `${after.size} ids`
      )
    );
  }

  const pendingWithoutCover = catalog.filter(
    (entry) => entry?.inLibrary === false && !bookIds.has(entry?.contentId ?? '')
  );
  if (options.expectCovers === true) {
    if (pendingWithoutCover.length === 0) {
      checks.push(
        check('las portadas bajo demanda se generan', true, 'sin libros sueltos: no aplica', true)
      );
    } else {
      checks.push(
        check(
          'las portadas bajo demanda se generan',
          (snapshot.blobImages ?? 0) > 0,
          `${snapshot.blobImages ?? 0} imágenes de la sesión · ${pendingWithoutCover.length} sin importar`
        )
      );
    }
  }

  if (options.reportAfter !== undefined) {
    const report = snapshot.report ?? null;
    checks.push(
      check(
        'la relectura dejó su resultado',
        Boolean(report && report.kind === 'folder' && report.at >= options.reportAfter),
        report ? `${report.kind} · importados ${report.imported}` : 'sin resultado'
      )
    );
  }

  return checks;
}

/** Expresión que la app evalúa para devolver su foto. */
export function snapshotExpression() {
  return `(async () => {
    const readStore = (store) => new Promise((resolve) => {
      const open = indexedDB.open(${JSON.stringify(DB_NAME)});
      open.onerror = () => resolve([]);
      open.onsuccess = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains(store)) { db.close(); resolve([]); return; }
        const request = db.transaction(store, 'readonly').objectStore(store).getAll();
        request.onsuccess = () => { resolve(request.result); db.close(); };
        request.onerror = () => { resolve([]); db.close(); };
      };
    });
    const parse = (key) => {
      try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
    };
    const catalog = await readStore(${JSON.stringify(CATALOG_STORE)});
    const books = await readStore(${JSON.stringify(BOOKS_STORE)});
    return {
      native: Boolean(globalThis.Capacitor && globalThis.Capacitor.isNativePlatform && globalThis.Capacitor.isNativePlatform()),
      folder: parse(${JSON.stringify(FOLDER_KEY)}),
      report: parse(${JSON.stringify(REPORT_KEY)}),
      catalog,
      books: books.map((record) => ({ id: record.id, title: record.book && record.book.title })),
      blobImages: [...document.images].filter((image) => (image.currentSrc || image.src || '').startsWith('blob:')).length,
      bodyText: (document.body.innerText || '').slice(0, 400),
    };
  })()`;
}

/** Expresión que toca un botón por su texto exacto. */
export function clickExpression(label) {
  return `(() => {
    const wanted = ${JSON.stringify(label)};
    const nodes = [...document.querySelectorAll('button, a, [role="button"]')];
    const exact = nodes.find((node) => (node.textContent || '').trim() === wanted);
    const loose = nodes.find((node) => (node.textContent || '').trim().includes(wanted));
    const target = exact || loose;
    if (!target) {
      return { clicked: false, labels: nodes.map((node) => (node.textContent || '').trim()).filter(Boolean).slice(0, 40) };
    }
    target.click();
    return { clicked: true, labels: [] };
  })()`;
}

// ---------------------------------------------------------------------------
// Teléfono y DevTools
// ---------------------------------------------------------------------------

const DEFAULT_ADB = '.tools/android-sdk/platform-tools/adb';
const DEBUG_APK = 'android/app/build/outputs/apk/debug/app-debug.apk';

export async function runStep(command, options = {}) {
  console.log(`  $ ${command.join(' ')}`);
  const proc = Bun.spawn(command, {
    cwd: options.cwd,
    env: { ...process.env, ...(options.env ?? {}) },
    stdout: 'inherit',
    stderr: 'inherit',
  });
  const code = await proc.exited;
  if (code !== 0) throw new Error(`falló: ${command.join(' ')} (${code})`);
}

/** JDK del repo si JAVA_HOME no está puesto, en ruta absoluta para Gradle. */
async function defaultJdk() {
  if (process.env.JAVA_HOME) return path.resolve(process.env.JAVA_HOME);
  const listing = await sh('bash', ['-lc', 'ls -d .tools/jdk-* 2>/dev/null | sort -V | tail -1']);
  const found = listing.stdout.trim();
  return found ? path.resolve(found) : '';
}

/** Build debuggable e instalación: es la única forma de que haya DevTools. */
async function installDebugApk(adb, adbArgs) {
  const JAVA_HOME = process.env.JAVA_HOME || (await defaultJdk());
  const ANDROID_HOME = process.env.ANDROID_HOME || `${process.cwd()}/.tools/android-sdk`;
  const env = { JAVA_HOME, ANDROID_HOME, ANDROID_SDK_ROOT: ANDROID_HOME };
  console.log('→ build de tienda y copia a Android…');
  await runStep(['bun', 'run', '--bun', 'build:store']);
  await runStep(['bun', 'node_modules/@capacitor/cli/bin/capacitor', 'sync', 'android']);
  console.log('→ compilando APK debuggable…');
  await runStep(['./gradlew', ':app:assembleDebug', '--console=plain'], { cwd: 'android', env });
  console.log('→ instalando en el teléfono…');
  await runStep([adb, ...adbArgs, 'install', '-r', DEBUG_APK]);
}

export function resolveAdb() {
  return process.env.ADB ?? DEFAULT_ADB;
}

export async function sh(command, args, timeoutMs = 20_000) {
  const proc = Bun.spawn([command, ...args], { stdout: 'pipe', stderr: 'pipe' });
  const timer = setTimeout(() => proc.kill(), timeoutMs);
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  clearTimeout(timer);
  return { stdout, stderr, exitCode };
}

export class Devtools {
  constructor(socket, tab) {
    this.socket = socket;
    this.tab = tab;
    this.nextId = 1;
    this.pending = new Map();
  }

  static async open(port, timeoutMs = 20_000) {
    const deadline = Date.now() + timeoutMs;
    let target = null;
    while (Date.now() < deadline && !target) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/json`);
        const tabs = await response.json();
        target = tabs.find((tab) => tab.type === 'page' && tab.webSocketDebuggerUrl) ?? null;
      } catch {
        await Bun.sleep(400);
      }
    }
    if (!target) throw new Error(`el WebView no expone DevTools en 127.0.0.1:${port}`);
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    const ready = new Promise((resolve, reject) => {
      socket.onopen = () => resolve();
      socket.onerror = () => reject(new Error('no se pudo abrir el socket DevTools'));
    });
    await ready;
    const client = new Devtools(socket, target);
    socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data));
      const pending = client.pending.get(message.id);
      if (!pending) return;
      client.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    };
    return client;
  }

  evaluate(expression) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(
        JSON.stringify({
          id,
          method: 'Runtime.evaluate',
          params: { expression, awaitPromise: true, returnByValue: true, userGesture: true },
        })
      );
    }).then((result) => {
      if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description ?? 'excepción en la app');
      }
      return result.result?.value;
    });
  }

  /** Cualquier método del protocolo, por ejemplo `Input.dispatchTouchEvent`. */
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    }).then((result) => {
      if (result?.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description ?? 'excepción en la app');
      }
      return result;
    });
  }

  close() {
    try {
      this.socket.close();
    } catch {
      // Ya estaba cerrado.
    }
  }
}

export async function waitFor(label, probe, { timeoutMs = 30_000, intervalMs = 700 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await probe();
    if (last) return last;
    await Bun.sleep(intervalMs);
  }
  throw new Error(`se agotó el tiempo esperando ${label}`);
}

export function printChecks(checks) {
  let failures = 0;
  for (const item of checks) {
    const mark = item.skipped ? '·' : item.ok ? '✔' : '✖';
    if (!item.ok && !item.skipped) failures += 1;
    const detail = item.detail ? ` (${item.detail})` : '';
    console.log(`${mark} ${item.name}${detail}`);
  }
  return failures;
}

// ---------------------------------------------------------------------------
// Autoprueba sin teléfono
// ---------------------------------------------------------------------------

function entry(overrides = {}) {
  return {
    id: 'seen-aaaaaaaaaaaa',
    folderUri: 'content://tree/uno',
    path: 'comics/01.cbz',
    uri: 'content://tree/uno/comics/01.cbz',
    name: '01.cbz',
    size: 1024,
    modified: 1000,
    contentId: null,
    inLibrary: false,
    ...overrides,
  };
}

export function selfCheck() {
  const problems = [];
  const expect = (label, condition) => {
    if (!condition) problems.push(label);
  };

  const healthy = {
    native: true,
    folder: { uri: 'content://tree/uno', name: 'Biblioteca' },
    report: { kind: 'folder', at: 20, imported: 0, unchanged: 2, failures: [] },
    catalog: [
      entry({ id: 'book-1f695d7438a1', contentId: 'book-1f695d7438a1', inLibrary: true }),
      entry({ id: 'seen-bbbbbbbbbbbb', path: 'novelas/02.epub', name: '02.epub', uri: 'content://x' }),
    ],
    books: [{ id: 'book-1f695d7438a1', title: '01' }],
    blobImages: 1,
  };
  const healthyChecks = validateSnapshot(healthy, {
    previousIds: ['book-1f695d7438a1', 'seen-bbbbbbbbbbbb'],
    expectCovers: true,
    reportAfter: 10,
  });
  expect(
    'una foto sana pasa entera',
    healthyChecks.every((item) => item.ok || item.skipped)
  );

  const badId = validateSnapshot({ ...healthy, catalog: [entry({ id: 'otro-123' })] });
  expect(
    'un id raro falla',
    badId.some((item) => !item.ok && item.name.includes('ids'))
  );

  const repeated = validateSnapshot({
    ...healthy,
    catalog: [entry({}), entry({ path: 'otra/01.cbz' })],
  });
  expect(
    'ids repetidos fallan',
    repeated.some((item) => !item.ok && item.name.includes('no repite ids'))
  );

  const ownerLost = validateSnapshot({
    ...healthy,
    catalog: [
      entry({ id: 'book-1f695d7438a1', contentId: 'book-1f695d7438a1' }),
      entry({ id: 'book-1f695d7438a1', path: 'copia/01.cbz', contentId: 'book-1f695d7438a1' }),
    ],
  });
  expect(
    'dos rutas con el mismo id de contenido fallan',
    ownerLost.some((item) => !item.ok && item.name.includes('duplicados'))
  );

  const libraryMismatch = validateSnapshot({
    ...healthy,
    catalog: [entry({ id: 'book-1f695d7438a1', contentId: 'book-1f695d7438a1', inLibrary: true })],
    books: [],
  });
  expect(
    'lo importado que no está en la biblioteca falla',
    libraryMismatch.some((item) => !item.ok && item.name.includes('biblioteca'))
  );

  const idChanged = validateSnapshot(healthy, { previousIds: ['book-000000000000'] });
  expect(
    'un id que cambia al releer falla',
    idChanged.some((item) => !item.ok && item.name.includes('conserva los ids'))
  );

  const noCovers = validateSnapshot({ ...healthy, blobImages: 0 }, { expectCovers: true });
  expect(
    'una portada que no se generó falla',
    noCovers.some((item) => !item.ok && item.name.includes('portadas'))
  );

  const skippedCovers = validateSnapshot(
    { ...healthy, catalog: [entry({ inLibrary: false, uri: 'content://x' })], books: [{ id: 'x' }], blobImages: 0 },
    { expectCovers: false }
  );
  expect('sin pedir portadas no se exigen', skippedCovers.every((item) => item.ok || item.skipped));

  expect('lee los pids del socket', parseDevtoolsPids('@webview_devtools_remote_1234\n@webview_devtools_remote_99').join(',') === '1234,99');
  expect('clasifica el id de contenido', catalogIdKind('book-1f695d7438a1') === 'content');
  expect('clasifica el provisorio', catalogIdKind('seen-1f695d7438a1') === 'seen');
  expect('rechaza otra cosa', catalogIdKind('folder-abc') === 'invalid');

  // Contratos con la app: las claves que el harness lee son las que usa.
  const folderSource = Bun.file('src/utils/libraryFolderNative.ts');
  const storageSource = Bun.file('src/utils/bookStorage.ts');
  const reportSource = Bun.file('src/utils/importReport.ts');
  const strings = getUIStrings('es');
  const sourceText = (file) => file.text();
  return Promise.all([sourceText(folderSource), sourceText(storageSource), sourceText(reportSource), strings]).then(
    ([folderText, storageText, reportText, es]) => {
      expect('la clave de la carpeta coincide', folderText.includes(`'${FOLDER_KEY}'`));
      expect('el store del catálogo coincide', storageText.includes(`'${CATALOG_STORE}'`));
      expect('el store de la biblioteca coincide', storageText.includes(`'${BOOKS_STORE}'`));
      expect('el nombre de la base coincide', storageText.includes(`'${DB_NAME}'`));
      expect('la clave del último resultado coincide', reportText.includes(`'${REPORT_KEY}'`));
      expect('el botón de releer existe en la interfaz', typeof es.libraryFolderRefresh === 'string');
      expect('la pestaña de ajustes existe', typeof es.navSettings === 'string');
      return problems;
    }
  );
}

// ---------------------------------------------------------------------------
// Corrida en el teléfono
// ---------------------------------------------------------------------------

function help() {
  console.log(`Harness del camino de la carpeta en un Android real.

  bun scripts/harness-device-folder.mjs [opciones]

Opciones:
  --serial <id>      dispositivo de adb (por defecto, el único conectado)
  --port <n>         puerto local para DevTools (por defecto ${DEVTOOLS_PORT})
  --lang <código>    idioma de la interfaz para encontrar los botones (por defecto es)
  --wait-folder <s>  segundos a esperar a que elijas la carpeta (por defecto 120)
  --no-cover         no exigir portadas bajo demanda
  --snapshot         sólo leer la app, sin releer la carpeta
  --install-debug    compila e instala un APK debuggable antes de probar
                     (sin eso, una build de release no expone DevTools)
  --json             imprimir el informe en JSON
  --check            autoprueba sin teléfono
  --help             esta ayuda

Variables: ADB (ruta al ejecutable), DEVICE_SERIAL, DEVICE_LANG.

La primera vez hay que elegir la carpeta en el teléfono: el selector del sistema
no se puede manejar por adb. El harness espera y sigue solo.`);
}

async function main(argv) {
  const args = { port: DEVTOOLS_PORT, lang: 'es', waitFolder: 120, cover: true, snapshot: false, json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--help' || flag === '-h') return help(), 0;
    if (flag === '--check') {
      const problems = await selfCheck();
      if (problems.length > 0) {
        for (const problem of problems) console.error(`✖ ${problem}`);
        return 1;
      }
      console.log('✔ harness: ayudas puras, fixtures, claves de la app y textos');
      return 0;
    }
    if (flag === '--serial') args.serial = argv[++index];
    else if (flag === '--port') args.port = Number(argv[++index]);
    else if (flag === '--lang') args.lang = argv[++index];
    else if (flag === '--wait-folder') args.waitFolder = Number(argv[++index]);
    else if (flag === '--no-cover') args.cover = false;
    else if (flag === '--snapshot') args.snapshot = true;
    else if (flag === '--install-debug') args.installDebug = true;
    else if (flag === '--json') args.json = true;
    else throw new Error(`opción desconocida: ${flag}`);
  }

  const adb = resolveAdb();
  const serial = args.serial ?? process.env.DEVICE_SERIAL ?? '';
  const adbArgs = serial ? ['-s', serial] : [];

  const devices = await sh(adb, ['devices']);
  if (devices.exitCode !== 0) {
    console.error(`✖ no se pudo ejecutar adb (${adb}). Ajustá la variable ADB.`);
    return 2;
  }
  const attached = devices.stdout
    .split('\n')
    .slice(1)
    .map((line) => line.trim())
    .filter((line) => line.endsWith('device'))
    .map((line) => line.split(/\s+/)[0]);
  if (attached.length === 0) {
    console.error('✖ no hay ningún teléfono conectado: enchufalo, aceptá la depuración USB y repetí.');
    return 2;
  }
  if (!serial && attached.length > 1) {
    console.error(`✖ hay varios teléfonos (${attached.join(', ')}): elegí con --serial.`);
    return 2;
  }
  const target = serial || attached[0];

  if (args.installDebug) await installDebugApk(adb, adbArgs);

  const packages = await sh(adb, [...adbArgs, 'shell', 'pm', 'list', 'packages', APP_ID]);
  if (!packages.stdout.includes(APP_ID)) {
    console.error(`✖ ${APP_ID} no está instalada. Instalá el APK: bun run apk`);
    return 2;
  }

  const windowState = await sh(adb, [...adbArgs, 'shell', 'dumpsys', 'window']);
  if (/mDreamingLockscreen=true|isStatusBarKeyguard=true|mShowingLockscreen=true/.test(windowState.stdout)) {
    console.error('✖ el teléfono está bloqueado: desbloquealo y repetí (Samsung congela la app y muere DevTools).');
    return 2;
  }

  await sh(adb, [...adbArgs, 'shell', 'am', 'start', '-n', `${APP_ID}/.MainActivity`]);
  await Bun.sleep(1500);

  const appPids = (await sh(adb, [...adbArgs, 'shell', 'ps', '-A'])).stdout
    .split('\n')
    .filter((line) => line.includes(APP_ID))
    .map((line) => Number(line.trim().split(/\s+/)[1]))
    .filter((pid) => Number.isFinite(pid));
  if (appPids.length === 0) {
    console.error('✖ la app no quedó corriendo (¿primer plano?). Abrilа y repetí.');
    return 2;
  }

  let socketPid = null;
  try {
    socketPid = await waitFor('el socket DevTools del WebView', async () => {
      const unix = await sh(adb, [...adbArgs, 'shell', 'cat', '/proc/net/unix']);
      const pids = parseDevtoolsPids(unix.stdout);
      return pids.find((pid) => appPids.includes(pid)) ?? null;
    }, { timeoutMs: 30_000 });
  } catch {
    console.error(
      '✖ el WebView no expone DevTools. Suele ser una build de release (repetí con --install-debug), ' +
        'el teléfono bloqueado o la app congelada en segundo plano.'
    );
    return 2;
  }

  await sh(adb, [...adbArgs, 'forward', `tcp:${args.port}`, `localabstract:webview_devtools_remote_${socketPid}`]);
  let client;
  try {
    client = await Devtools.open(args.port);
  } catch (error) {
    console.error(`✖ ${error.message}`);
    return 2;
  }

  const strings = getUIStrings(args.lang);
  const report = { device: target, checks: [], folderWaited: false };
  try {
    await waitFor('la biblioteca', async () => {
      const ready = await client.evaluate(
        `Boolean(document.querySelector('main') || document.body.innerText.length > 40)`
      );
      return ready === true;
    }, { timeoutMs: 30_000 });

    const before = await client.evaluate(snapshotExpression());
    if (!before?.folder) {
      console.log('→ Elegí la carpeta de la biblioteca en el teléfono; el harness espera…');
      const picked = await waitFor('que elijas la carpeta', async () => {
        const current = await client.evaluate(snapshotExpression());
        return current?.folder ?? null;
      }, { timeoutMs: args.waitFolder * 1000, intervalMs: 2000 }).catch(() => null);
      report.folderWaited = Boolean(picked);
      if (!picked) {
        console.error(`✖ no se eligió ninguna carpeta en ${args.waitFolder}s.`);
        return 1;
      }
    }

    if (!args.snapshot) {
      const opened = await client.evaluate(clickExpression(strings.navSettings));
      if (!opened?.clicked) {
        console.error(`✖ no encontré la pestaña «${strings.navSettings}». Botones: ${opened?.labels?.slice(0, 12).join(' | ')}`);
        return 1;
      }
      await Bun.sleep(800);
      const reportBefore = (await client.evaluate(snapshotExpression()))?.report ?? null;
      const clicked = await client.evaluate(clickExpression(strings.libraryFolderRefresh));
      if (!clicked?.clicked) {
        console.error(`✖ no encontré «${strings.libraryFolderRefresh}». Botones: ${clicked?.labels?.slice(0, 12).join(' | ')}`);
        return 1;
      }
      // La relectura termina cuando el resultado guardado es nuevo.
      await waitFor('el final de la relectura', async () => {
        const current = await client.evaluate(snapshotExpression());
        const at = current?.report?.at ?? 0;
        return at > (reportBefore?.at ?? 0) ? current : null;
      }, { timeoutMs: 180_000, intervalMs: 1500 });
    }

    const after = await client.evaluate(snapshotExpression());
    report.folder = after?.folder ?? null;
    report.catalog = after?.catalog?.length ?? 0;
    report.books = after?.books?.length ?? 0;

    const previousIds = Array.isArray(before?.catalog) ? before.catalog.map((item) => item?.id) : [];
    const checks = validateSnapshot(after, {
      previousIds: previousIds.length > 0 ? previousIds : undefined,
      expectCovers: args.cover,
      reportAfter: args.snapshot ? undefined : (before?.report?.at ?? 0) + 1,
    });
    report.checks = checks;
    const failures = printChecks(checks);

    if (args.json) console.log(JSON.stringify(report, null, 2));
    if (failures > 0) {
      const logs = await sh(adb, [...adbArgs, 'logcat', '-d', '-t', '300']);
      const lines = logs.stdout
        .split('\n')
        .filter((line) => /Capacitor\/Console|chromium|PapelVivo/i.test(line))
        .slice(-25);
      if (lines.length > 0) {
        console.error('\nÚltimas líneas del WebView:');
        for (const line of lines) console.error(`  ${line}`);
      }
      return 1;
    }
    return 0;
  } catch (error) {
    console.error(`✖ ${error instanceof Error ? error.message : error}`);
    return 1;
  } finally {
    client?.close();
    await sh(adb, [...adbArgs, 'forward', '--remove', `tcp:${args.port}`]);
  }
}

if (import.meta.main) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(`✖ ${error.message}`);
      process.exit(2);
    });
}
