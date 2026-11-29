#!/usr/bin/env bun
/**
 * Arnés de gestos en un Android real: pellizco, gesto de volver y el borde
 * contra las franjas de brillo, sin repetir la prueba a mano.
 *
 *   bun scripts/harness-device-gestures.mjs             # corrida completa
 *   bun scripts/harness-device-gestures.mjs --check      # sin teléfono, autoprueba
 *   bun scripts/harness-device-gestures.mjs --help
 *
 * Qué hace, en orden:
 *
 *  1. encuentra el teléfono, comprueba que la app está y que no está bloqueado;
 *  2. compila el APK con `-PpvHarnessDebuggable=true`: misma firma que la tienda,
 *     pero con el WebView inspeccionable, así `install -r` conserva los datos
 *     (nada de parchear `build.gradle` a mano ni de perder la biblioteca);
 *  3. deja dos libros de prueba —un CBZ de 4 páginas y un EPUB de 2 capítulos—
 *     dentro de la carpeta elegida, con nombres propios, y relee la carpeta;
 *  4. pellizca el cómic (la página crece y vuelve a 1×) y el EPUB (sube el
 *     cuerpo de la letra y vuelve), midiendo píxeles CSS de verdad;
 *  5. abre el panel de brillo y comprueba que el gesto de volver desde el borde
 *     lo cierra sin tocar el brillo, y que el arrastre vertical sobre la franja
 *     sí lo cambia;
 *  6. vuelve desde el lector y desde cada sección de la biblioteca, y comprueba
 *     que en el estante el gesto sí manda la app a segundo plano;
 *  7. borra los libros de prueba si no se pide conservarlos y relee la carpeta.
 *
 * Sale 0 si todo pasa, 1 si alguna comprobación falla, 2 si el entorno no está.
 */
import {resolve} from 'node:path';
import {deflateSync} from 'node:zlib';
import JSZip from 'jszip';
import {getUIStrings} from '../src/i18n/translations.ts';
import {FONT_MAX_SIZE, FONT_MIN_SIZE} from '../src/utils/readerZoom.ts';
import {
  APP_ID,
  DEVTOOLS_PORT,
  Devtools,
  clickExpression,
  parseDevtoolsPids,
  printChecks,
  resolveAdb,
  runStep,
  sh,
  waitFor,
} from './harness-device-folder.mjs';

export {APP_ID, DEVTOOLS_PORT};

export const FIXTURE_DIR = '_harness-gestos';
export const COMIC_FILE = 'harness-comic.cbz';
export const EPUB_FILE = 'harness-epub.epub';
export const EPUB_TITLE = 'Harness EPUB';
export const SETTINGS_KEY = 'papelvivo_settings_v1';
export const HARNESS_FLAG = 'pvHarnessDebuggable';
export const RELEASE_APK = 'android/app/build/outputs/apk/release/app-release.apk';

/** Crecimiento que se acepta en el segundo pellizco cuando el tope ya frenó. */
export const CAP_TOLERANCE = 1.02;
/** Diferencia de píxeles que se acepta al volver a 1× (layout del WebView). */
export const WIDTH_TOLERANCE = 2;

const check = (name, ok, detail = '', skipped = false) => ({name, ok, detail, skipped});

// ---------------------------------------------------------------------------
// Ayudas puras (las prueba `--check`)
// ---------------------------------------------------------------------------

/**
 * Ruta del sistema de archivos a partir de un árbol SAF.
 * `content://…/tree/primary%3ABooks` → `/sdcard/Books`. Sólo el
 * almacenamiento primario: en una SD la ruta la tendría que decir el usuario.
 */
export function devicePathFromTree(uri) {
  const match = /\/tree\/primary(?:%3A|:)([^/?#]+)/i.exec(String(uri ?? ''));
  if (!match) return null;
  const folder = decodeURIComponent(match[1]).replace(/\/+$/, '');
  return folder ? `/sdcard/${folder}` : '/sdcard';
}

/** Puntos de los dos dedos del pellizco, a `radius` píxeles del centro. */
export function pinchFrame({cx, cy, radius}) {
  return [
    {x: Math.round(cx - radius), y: Math.round(cy)},
    {x: Math.round(cx + radius), y: Math.round(cy)},
  ];
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let value = n;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[n] = value;
  }
  return table;
})();

function crc32(bytes) {
  let crc = -1;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/**
 * PNG en escala de grises con bandas horizontales, sin dependencias: sirve de
 * página de cómic y su tamaño natural (600×900) hace que el zoom se mida.
 */
export function pngBytes(width = 600, height = 900) {
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8; // bits por canal
  header[9] = 0; // escala de grises
  const raw = new Uint8Array(height * (width + 1));
  for (let y = 0; y < height; y += 1) {
    const row = y * (width + 1);
    raw[row] = 0; // filtro «none»
    raw.fill(y % 120 < 60 ? 0x22 : 0xee, row + 1, row + 1 + width);
  }
  const chunks = [
    signature,
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', new Uint8Array(0)),
  ];
  const total = chunks.reduce((size, chunk) => size + chunk.length, 0);
  const png = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    png.set(chunk, offset);
    offset += chunk.length;
  }
  return png;
}

/** CBZ de cuatro páginas con nombres ordenados, como los de verdad. */
export async function fixtureCbz() {
  const zip = new JSZip();
  for (let page = 1; page <= 4; page += 1) {
    zip.file(`page-0${page}.png`, pngBytes());
  }
  return zip.generateAsync({type: 'uint8array', compression: 'STORE'});
}

function epubChapter(number) {
  const paragraphs = Array.from(
    {length: 6},
    (_, index) =>
      `<p>Capítulo ${number}, párrafo ${index + 1}. Texto de prueba para que el lector tenga qué recompaginar cuando cambia el cuerpo de la letra; si el pellizco funciona, estas líneas se reparten en más páginas.</p>`
  ).join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="es">
<head><title>Capítulo ${number}</title></head>
<body><h1>Capítulo ${number}</h1>${paragraphs}</body>
</html>`;
}

/** EPUB 3 mínimo de dos capítulos, con el título que busca el arnés. */
export async function fixtureEpub() {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', {compression: 'STORE'});
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`
  );
  zip.file(
    'OPS/content.opf',
    `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">urn:uuid:harness-gestos</dc:identifier>
    <dc:title>${EPUB_TITLE}</dc:title>
    <dc:creator>PapelVivo</dc:creator>
    <dc:language>es</dc:language>
  </metadata>
  <manifest>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
  </spine>
</package>`
  );
  zip.file('OPS/ch1.xhtml', epubChapter(1));
  zip.file('OPS/ch2.xhtml', epubChapter(2));
  return zip.generateAsync({type: 'uint8array', compression: 'DEFLATE'});
}

/**
 * Decide si los gestos medidos en el teléfono se comportaron. `probe` es lo que
 * devuelve cada paso de la corrida; con `--check` se prueban fixtures aquí.
 */
export function validateGestures(probe, options = {}) {
  const fontMin = options.fontMin ?? FONT_MIN_SIZE;
  const fontMax = options.fontMax ?? FONT_MAX_SIZE;
  const shelf = options.shelfLabel ?? 'home';
  const checks = [];
  const comic = probe.comic ?? {};
  const epub = probe.epub ?? {};
  const sheet = probe.sheet ?? {};
  const brightness = probe.brightness ?? {};
  const sections = Array.isArray(probe.sections) ? probe.sections : [];

  const zoomGrowth = comic.widthBefore > 0 ? comic.widthDuring / comic.widthBefore : 0;
  checks.push(
    check(
      'pellizco en el cómic: la página se agranda',
      zoomGrowth > 1.3,
      `${comic.widthBefore}px → ${comic.widthDuring}px (×${zoomGrowth.toFixed(2)})`
    )
  );
  // El tope se comprueba con un segundo pellizco: si ya está en el máximo, la
  // página no puede volver a crecer (el ancho no escala igual que el zoom).
  const cappedGrowth = comic.widthDuring > 0 ? (comic.widthCapped ?? 0) / comic.widthDuring : 0;
  checks.push(
    check(
      'pellizco en el cómic: el tope frena el segundo pellizco',
      cappedGrowth > 0 && cappedGrowth <= CAP_TOLERANCE,
      `${comic.widthDuring}px → ${comic.widthCapped ?? 0}px`
    )
  );
  checks.push(
    check(
      'pellizco en el cómic: vuelve a 1×',
      Math.abs(comic.widthAfter - comic.widthBefore) <= (options.widthTolerance ?? WIDTH_TOLERANCE),
      `${comic.widthDuring}px → ${comic.widthAfter}px (base ${comic.widthBefore}px)`
    )
  );

  checks.push(
    check(
      'pellizco en el EPUB: sube el cuerpo de la letra',
      epub.fontDuring > epub.fontBefore,
      `${epub.fontBefore}px → ${epub.fontDuring}px`
    )
  );
  checks.push(
    check(
      'pellizco en el EPUB: el texto se recompagina',
      epub.domDuring > epub.domBefore,
      `${epub.domBefore} → ${epub.domDuring} (CSS)`
    )
  );
  checks.push(
    check(
      'pellizco en el EPUB: respeta los topes del lector',
      epub.fontDuring >= fontMin && epub.fontDuring <= fontMax,
      `entre ${fontMin} y ${fontMax}`
    )
  );
  checks.push(
    check(
      'pellizco en el EPUB: vuelve al cuerpo de partida',
      Math.abs(epub.fontAfter - epub.fontBefore) <= (options.fontTolerance ?? 1),
      `${epub.fontDuring}px → ${epub.fontAfter}px (base ${epub.fontBefore}px)`
    )
  );

  checks.push(
    check(
      'gesto de volver: el panel abierto se cierra y el lector sigue',
      sheet.closed === true && sheet.stayedInReader === true,
      `panel abierto: ${sheet.opened} · cerrado: ${sheet.closed} · sigue en el lector: ${sheet.stayedInReader}`
    )
  );

  checks.push(
    check(
      'borde: el gesto de volver no toca el brillo',
      brightness.before > 0 && brightness.afterBack === brightness.before,
      `${brightness.before}% → ${brightness.afterBack}%`
    )
  );
  checks.push(
    check(
      'franja: el arrastre vertical sí cambia el brillo',
      brightness.afterDrag !== brightness.afterBack,
      `${brightness.afterBack}% → ${brightness.afterDrag}%`
    )
  );

  const failedSections = sections.filter((item) => item.sectionAfter !== shelf);
  checks.push(
    check(
      'gesto de volver: cada sección vuelve al estante',
      sections.length >= 4 && failedSections.length === 0,
      sections.length === 0
        ? 'sin secciones'
        : `${sections.length - failedSections.length}/${sections.length} volvieron` +
          (failedSections.length > 0
            ? ` · se quedaron: ${failedSections.map((item) => item.name).join(', ')}`
            : '')
    )
  );
  checks.push(
    check(
      'gesto de volver: el lector vuelve a la biblioteca',
      probe.readerLeftToLibrary === true,
      String(probe.readerLeftToLibrary)
    )
  );
  checks.push(
    check(
      'gesto de volver: en el estante la app sí se va a segundo plano',
      probe.shelfToBackground === true,
      String(probe.shelfToBackground)
    )
  );

  return checks;
}

// ---------------------------------------------------------------------------
// Expresiones que corren en la app
// ---------------------------------------------------------------------------

/** Foto del lector: ancho de la página, cuerpo de letra y estado del panel. */
export function readerProbeExpression(brightnessLabel = '') {
  return `(() => {
    const parse = (key) => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
    const settings = parse(${JSON.stringify(SETTINGS_KEY)}) || {};
    // La página dibujada: cualquier imagen visible dentro del lector (el src puede
    // ser blob:, un archivo convertido o un data:).
    const page = [...document.querySelectorAll('figure img')].find(
      (image) => image.getBoundingClientRect().width > 0
    );
    const chapter = document.querySelector('[data-chapter-title]');
    const brightnessButton = [...document.querySelectorAll('button')].find(
      (button) => button.getAttribute('aria-label') === ${JSON.stringify(brightnessLabel)}
    );
    return {
      inReader: Boolean(document.querySelector('[data-brightness-margin="left"]')),
      pageWidth: page ? Math.round(page.getBoundingClientRect().width) : 0,
      fontPx: Math.round(settings.fontSize || 0),
      domPx: chapter ? parseFloat(getComputedStyle(chapter).fontSize) : 0,
      brightness: typeof settings.brightness === 'number' ? settings.brightness : 0,
      sheetOpen: brightnessButton ? brightnessButton.getAttribute('aria-expanded') === 'true' : false,
      bodyText: (document.body.innerText || '').slice(0, 200),
    };
  })()`;
}

/** Texto de la pestaña activa de la biblioteca. */
export function sectionExpression() {
  return `(() => {
    const active = document.querySelector('nav [aria-current="page"]');
    return active ? (active.getAttribute('aria-label') || active.textContent || '').trim() : '';
  })()`;
}

/** Toca un botón por su `aria-label` exacto; si el HUD se ocultó, lo despierta. */
export function ariaClickExpression(label) {
  return `(() => {
    const wanted = ${JSON.stringify(label)};
    const find = () => [...document.querySelectorAll('button')]
      .find((button) => (button.getAttribute('aria-label') || '') === wanted);
    const target = find();
    if (!target) return {clicked: false, labels: [...document.querySelectorAll('button')]
      .map((button) => button.getAttribute('aria-label') || '')
      .filter(Boolean)
      .slice(0, 30)};
    target.click();
    return {clicked: true, labels: []};
  })()`;
}

// ---------------------------------------------------------------------------
// Teléfono
// ---------------------------------------------------------------------------

async function deviceShell(adb, adbArgs, command) {
  return sh(adb, [...adbArgs, ...command]);
}

async function focusWindows(adb, adbArgs) {
  const state = await deviceShell(adb, adbArgs, ['shell', 'dumpsys', 'window']);
  const match = /mCurrentFocus=Window\{[^}]*\s([\w.]+)\/([\w.$]+)\}/.exec(state.stdout);
  return match ? `${match[1]}/${match[2]}` : '';
}

async function isLocked(adb, adbArgs) {
  const state = await deviceShell(adb, adbArgs, ['shell', 'dumpsys', 'window']);
  return /mDreamingLockscreen=true|isStatusBarKeyguard=true|mShowingLockscreen=true/.test(state.stdout);
}

/** JDK del repo, siempre como ruta absoluta: Gradle corre dentro de `android/`. */
async function defaultJdkHome() {
  const configured = process.env.JAVA_HOME;
  if (configured) return resolve(configured);
  const listing = await sh('bash', ['-lc', 'ls -d .tools/jdk-* 2>/dev/null | sort -V | tail -1']);
  const found = listing.stdout.trim();
  return found ? resolve(found) : '';
}

/**
 * Compila e instala el APK del arnés: release firmado como la tienda pero
 * `debuggable`, para que DevTools exista sin perder los datos de la app.
 */
async function installHarnessApk(adb, adbArgs) {
  const JAVA_HOME = await defaultJdkHome();
  const ANDROID_HOME = process.env.ANDROID_HOME || `${process.cwd()}/.tools/android-sdk`;
  const env = {JAVA_HOME, ANDROID_HOME, ANDROID_SDK_ROOT: ANDROID_HOME};
  console.log('→ build de tienda y copia a Android…');
  await runStep(['bun', 'run', '--bun', 'build:store']);
  await runStep(['bun', 'node_modules/@capacitor/cli/bin/capacitor', 'sync', 'android']);
  console.log(`→ compilando el APK inspeccionable (-P${HARNESS_FLAG}=true)…`);
  await runStep(
    ['./gradlew', ':app:assembleRelease', `-P${HARNESS_FLAG}=true`, '--console=plain'],
    {cwd: 'android', env}
  );
  console.log('→ instalando sobre la app, conservando los datos…');
  await runStep([adb, ...adbArgs, 'install', '-r', RELEASE_APK]);
}

/** Envía dos dedos al WebView: es la única forma de pellizcar por adb. */
async function pinch(devtools, {cx, cy, from, to, steps = 8, pauseMs = 40}) {
  const points = (radius) =>
    pinchFrame({cx, cy, radius}).map((point, index) => ({
      x: point.x,
      y: point.y,
      id: index + 1,
      radiusX: 8,
      radiusY: 8,
      force: 1,
    }));
  await devtools.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: points(from)});
  for (let step = 1; step <= steps; step += 1) {
    const radius = from + ((to - from) * step) / steps;
    await devtools.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: points(radius)});
    await Bun.sleep(pauseMs);
  }
  await devtools.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
}

/** Un toque de un dedo, para despertar el HUD del lector. */
async function tap(devtools, x, y) {
  const point = {x: Math.round(x), y: Math.round(y), id: 1, radiusX: 8, radiusY: 8, force: 1};
  await devtools.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [point]});
  await Bun.sleep(60);
  await devtools.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
}

async function pressBack(adb, adbArgs) {
  await deviceShell(adb, adbArgs, ['shell', 'input', 'keyevent', '4']);
}

async function screenSize(devtools) {
  const size = await devtools.evaluate(
    '({width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio})'
  );
  return size ?? {width: 360, height: 720, dpr: 3};
}

function help() {
  console.log(`Arnés de gestos del teléfono: pellizco, gesto de volver y borde.

  bun scripts/harness-device-gestures.mjs [opciones]

Opciones:
  --serial <id>        dispositivo de adb (por defecto, el único conectado)
  --port <n>           puerto local para DevTools (por defecto ${DEVTOOLS_PORT})
  --lang <código>      idioma de la interfaz para encontrar los botones
                       (por defecto, el que declara la app en el teléfono)
  --no-install         no compilar ni instalar el APK (se usa el que ya está)
  --folder-path <ruta> ruta en el teléfono si la carpeta no es del almacenamiento
                      primario (por ejemplo /storage/XXXX-XXXX/Biblioteca)
  --keep-fixtures      deja los libros de prueba en el teléfono
  --json               imprimir el informe en JSON
  --check              autoprueba sin teléfono
  --help               esta ayuda

Variables: ADB (ruta al ejecutable), DEVICE_SERIAL, DEVICE_LANG, JAVA_HOME.

El APK que instala es el de tienda firmado con la misma clave, pero con
\`debuggable\`: sobrevive a \`install -r\` sin perder la biblioteca y expone
DevTools. Para volver al APK publicado: bun run apk.

Los libros de prueba viven en «<carpeta elegida>/${FIXTURE_DIR}/» y se borran al
terminar (salvo --keep-fixtures).`);
}

async function main(argv) {
  const args = {port: DEVTOOLS_PORT, lang: null, install: true, keep: false, json: false};
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--help' || flag === '-h') return help(), 0;
    if (flag === '--check') {
      const problems = await selfCheck();
      if (problems.length > 0) {
        for (const problem of problems) console.error(`✖ ${problem}`);
        return 1;
      }
      console.log('✔ arnés de gestos: ayudas puras, fixtures y contratos con la app');
      return 0;
    }
    if (flag === '--serial') args.serial = argv[++index];
    else if (flag === '--port') args.port = Number(argv[++index]);
    else if (flag === '--lang') args.lang = argv[++index];
    else if (flag === '--folder-path') args.folderPath = argv[++index];
    else if (flag === '--no-install') args.install = false;
    else if (flag === '--keep-fixtures') args.keep = true;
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

  if (await isLocked(adb, adbArgs)) {
    console.error('✖ el teléfono está bloqueado: desbloquealo y repetí (con la pantalla apagada el WebView no corre).');
    return 2;
  }

  const packages = await deviceShell(adb, adbArgs, ['shell', 'pm', 'list', 'packages', APP_ID]);
  if (!packages.stdout.includes(APP_ID)) {
    console.error(`✖ ${APP_ID} no está instalada. Instalá el APK: bun run apk`);
    return 2;
  }

  if (args.install) await installHarnessApk(adb, adbArgs);

  const navigationMode = (
    await deviceShell(adb, adbArgs, ['shell', 'settings', 'get', 'secure', 'navigation_mode'])
  ).stdout.trim();
  if (navigationMode === '0') {
    console.error('✖ el teléfono usa los tres botones: sin navegación por gestos no hay borde que probar.');
    return 2;
  }

  await deviceShell(adb, adbArgs, ['shell', 'am', 'start', '-n', `${APP_ID}/.MainActivity`]);
  await Bun.sleep(1500);

  const appPids = (await deviceShell(adb, adbArgs, ['shell', 'ps', '-A'])).stdout
    .split('\n')
    .filter((line) => line.includes(APP_ID))
    .map((line) => Number(line.trim().split(/\s+/)[1]))
    .filter((pid) => Number.isFinite(pid));

  let socketPid = null;
  try {
    socketPid = await waitFor(
      'el socket DevTools del WebView',
      async () => {
        const unix = await deviceShell(adb, adbArgs, ['shell', 'cat', '/proc/net/unix']);
        return parseDevtoolsPids(unix.stdout).find((pid) => appPids.includes(pid)) ?? null;
      },
      {timeoutMs: 30_000}
    );
  } catch {
    console.error('✖ el WebView no expone DevTools. Repetí con la instalación normal (sin --no-install).');
    return 2;
  }

  await deviceShell(adb, adbArgs, ['forward', `tcp:${args.port}`, `localabstract:webview_devtools_remote_${socketPid}`]);
  let client;
  try {
    client = await Devtools.open(args.port);
  } catch (error) {
    console.error(`✖ ${error.message}`);
    return 2;
  }

  // El teléfono puede estar en otro idioma: los botones se buscan por el texto
  // que la app declara, salvo que se pida uno con --lang.
  let lang = args.lang ?? 'es';
  if (!args.lang) {
    const declared = await client.evaluate('document.documentElement.lang || navigator.language || ""');
    const code = String(declared ?? '').slice(0, 2).toLowerCase();
    if (code) lang = code;
  }
  const strings = getUIStrings(lang);
  const report = {device: target, navigationMode, lang, checks: []};
  try {
    // La app puede arrancar con el lector de la sesión anterior abierto: en ese
    // caso se sale con el mismo gesto que se va a probar, hasta la biblioteca.
    const appState = `(() => ({
      shelf: Boolean(document.querySelector('nav [aria-current]')),
      reader: Boolean(document.querySelector('[data-brightness-margin="left"]')),
    }))()`;
    await waitFor(
      'la app',
      async () => {
        const state = await client.evaluate(appState);
        return state?.shelf || state?.reader;
      },
      {timeoutMs: 30_000}
    );
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const state = await client.evaluate(appState);
      if (state?.shelf) break;
      if (!state?.reader) {
        await Bun.sleep(800);
        continue;
      }
      await pressBack(adb, adbArgs);
      await Bun.sleep(1200);
    }
    await waitFor(
      'la biblioteca',
      async () => (await client.evaluate(appState))?.shelf === true,
      {timeoutMs: 30_000}
    );

    const folder = await client.evaluate(`(() => {
      try { return JSON.parse(localStorage.getItem('papelvivo_library_folder_native_v1') || 'null'); }
      catch { return null; }
    })()`);
    const devicePath = devicePathFromTree(folder?.uri) ?? args.folderPath ?? null;
    if (!folder) {
      console.error('✖ no hay carpeta elegida: abrí la biblioteca en el teléfono y elegí tu carpeta de libros.');
      return 2;
    }
    if (!devicePath) {
      console.error(`✖ no sé traducir ${folder.uri} a una ruta del teléfono: pasala con --folder-path.`);
      return 2;
    }
    const fixturePath = `${devicePath}/${FIXTURE_DIR}`;
    // Los gestos tocan ajustes reales (cuerpo de letra, brillo): se guardan para
    // devolverlos al terminar y que el teléfono quede como estaba.
    const settingsBefore = await client.evaluate(
      `localStorage.getItem(${JSON.stringify(SETTINGS_KEY)})`
    );

    // El teléfono es del humano: puede abrir otra app a mitad de la prueba. Si
    // eso pasa, se trae la app al frente otra vez (y si se reinició, se avisa).
    const foreground = async () => {
      const pids = (await deviceShell(adb, adbArgs, ['shell', 'pidof', APP_ID])).stdout.trim();
      const alive = pids
        .split(/\s+/)
        .map(Number)
        .some((pid) => appPids.includes(pid));
      if (!alive) throw new Error('la app se cerró o se reinició a mitad de la prueba');
      await deviceShell(adb, adbArgs, ['shell', 'am', 'start', '-n', `${APP_ID}/.MainActivity`]);
      // Con la pantalla apagada el WebView se congela: se despierta antes de medir.
      await deviceShell(adb, adbArgs, ['shell', 'input', 'keyevent', 'KEYCODE_WAKEUP']);
      await Bun.sleep(700);
    };

    console.log(`→ libros de prueba en ${fixturePath}`);
    const [comic, epub] = await Promise.all([fixtureCbz(), fixtureEpub()]);
    const localDir = `${Bun.env.TMPDIR ?? '/tmp'}/pv-gestos`;
    await Bun.write(`${localDir}/${COMIC_FILE}`, comic);
    await Bun.write(`${localDir}/${EPUB_FILE}`, epub);
    await deviceShell(adb, adbArgs, ['shell', 'mkdir', '-p', fixturePath]);
    await runStep([adb, ...adbArgs, 'push', `${localDir}/${COMIC_FILE}`, `${fixturePath}/${COMIC_FILE}`]);
    await runStep([adb, ...adbArgs, 'push', `${localDir}/${EPUB_FILE}`, `${fixturePath}/${EPUB_FILE}`]);

    const reportKey = 'papelvivo_import_report_v1';
    const readReport = async () => {
      const raw = await client.evaluate(`localStorage.getItem(${JSON.stringify(reportKey)})`);
      try {
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    };

    console.log(`→ releyendo la carpeta («${strings.libraryFolderRefresh}»)…`);
    const reportBefore = await readReport();
    await foreground();
    const openedSettings = await client.evaluate(ariaClickExpression(strings.navSettings));
    if (!openedSettings?.clicked) {
      console.error(`✖ no encontré «${strings.navSettings}». Botones: ${openedSettings?.labels?.slice(0, 12).join(' | ')}`);
      return 1;
    }
    await Bun.sleep(800);
    const rescanned = await client.evaluate(clickExpression(strings.libraryFolderRefresh));
    if (!rescanned?.clicked) {
      console.error(`✖ no encontré «${strings.libraryFolderRefresh}».`);
      return 1;
    }
    await waitFor(
      'el final de la relectura',
      async () => {
        const current = await readReport();
        return (current?.at ?? 0) > (reportBefore?.at ?? 0) ? current : null;
      },
      {timeoutMs: 240_000, intervalMs: 1500}
    );

    const titles = await waitFor(
      'que los libros de prueba estén en la biblioteca',
      async () => {
        const books = await client.evaluate(`(async () => {
          const read = (store) => new Promise((resolve) => {
            const open = indexedDB.open('papelvivo_library_db');
            open.onerror = () => resolve([]);
            open.onsuccess = () => {
              const db = open.result;
              const request = db.transaction(store, 'readonly').objectStore(store).getAll();
              request.onsuccess = () => { resolve(request.result); db.close(); };
              request.onerror = () => { resolve([]); db.close(); };
            };
          });
          const books = await read('books');
          return books.map((record) => record.book?.title).filter(Boolean);
        })()`);
        const list = Array.isArray(books) ? books : [];
        const comicTitle = list.find((title) => /harness-comic/i.test(title));
        const epubTitle = list.find((title) => title === EPUB_TITLE);
        return comicTitle && epubTitle ? {comicTitle, epubTitle} : null;
      },
      {timeoutMs: 240_000, intervalMs: 2000}
    );
    report.fixtures = {comic: titles.comicTitle, epub: titles.epubTitle};

    const shelfLabel = strings.navHome;
    const probeReader = () => client.evaluate(readerProbeExpression(strings.rdrBrightnessControl));
    const cardClick = (title) =>
      client.evaluate(`(() => {
        const wanted = ${JSON.stringify([`${strings.openBook}: ${title}`, title])};
        for (const label of wanted) {
          const button = [...document.querySelectorAll('button')].find(
            (node) => ((node.getAttribute('aria-label') || node.textContent || '').trim()) === label
          );
          if (button) { button.click(); return { clicked: true, label }; }
        }
        return {
          clicked: false,
          labels: [...document.querySelectorAll('button')]
            .map((node) => (node.getAttribute('aria-label') || '').trim())
            .filter(Boolean)
            .slice(0, 20),
        };
      })()`);

    const openBook = async (title) => {
      await foreground();
      // La pestaña de la biblioteca lista todos los libros; el estante destaca
      // sólo unos pocos, y los de prueba no tienen por qué estar entre ellos.
      await client.evaluate(ariaClickExpression(strings.navLibrary));
      await waitFor(
        'la pestaña de la biblioteca',
        async () => (await client.evaluate(sectionExpression())) === strings.navLibrary,
        {timeoutMs: 20_000, intervalMs: 500}
      );
      // La tarjeta destacada lleva «Abrir libro: título»; las demás, sólo el título.
      let opened = await cardClick(title);
      if (!opened?.clicked) {
        // En el carrusel 3D no están todas las tarjetas en pantalla: en rejilla sí.
        await client.evaluate(ariaClickExpression(strings.libraryGridView));
        await Bun.sleep(900);
        opened = await cardClick(title);
      }
      if (!opened?.clicked) {
        throw new Error(
          `no encontré «${title}» en el estante (${(opened?.labels ?? []).slice(0, 8).join(' | ')})`
        );
      }
      const readerReady = async () => (await probeReader()).inReader === true;
      try {
        await waitFor('el lector', readerReady, {timeoutMs: 6_000, intervalMs: 700});
      } catch {
        // En la rejilla la tarjeta abre la ficha del libro y hay que confirmar.
        const confirm = await client.evaluate(clickExpression(strings.openBook));
        if (!confirm?.clicked) {
          throw new Error(`la tarjeta «${title}» no abrió el lector ni su ficha`);
        }
        await waitFor('el lector', readerReady, {timeoutMs: 60_000, intervalMs: 1000});
      }
    };
    const backToShelf = async () => {
      await pressBack(adb, adbArgs);
      await Bun.sleep(900);
      if ((await client.evaluate(sectionExpression())) !== shelfLabel) {
        await client.evaluate(ariaClickExpression(strings.navHome));
      }
      await waitFor(
        'el estante',
        async () => (await client.evaluate(sectionExpression())) === shelfLabel,
        {timeoutMs: 30_000, intervalMs: 800}
      );
    };

    const screen = await screenSize(client);
    const center = {cx: Math.round(screen.width / 2), cy: Math.round(screen.height / 2)};
    const pinchOut = {cx: center.cx, cy: center.cy, from: 40, to: 130};
    const pinchIn = {cx: center.cx, cy: center.cy, from: 130, to: 45};

    // --- cómic ---
    console.log(`→ cómic: «${titles.comicTitle}»`);
    await openBook(titles.comicTitle);
    await Bun.sleep(1200);
    const comicBefore = await probeReader();
    await pinch(client, pinchOut);
    await Bun.sleep(500);
    const comicDuring = await probeReader();
    // Segundo pellizco hacia afuera: si el tope funciona, ya no crece.
    await pinch(client, pinchOut);
    await Bun.sleep(500);
    const comicCapped = await probeReader();
    await pinch(client, pinchIn);
    await Bun.sleep(600);
    let comicAfter = await probeReader();
    if (comicAfter.pageWidth > comicBefore.pageWidth * 1.1) {
      // Un segundo intento más marcado: el WebView a veces se come el gesto si
      // llega mientras el lector recompagina.
      await pinch(client, {cx: center.cx, cy: center.cy, from: 110, to: 22, pauseMs: 80});
      await Bun.sleep(800);
      comicAfter = await probeReader();
    }
    report.comic = {
      widthBefore: comicBefore.pageWidth,
      widthDuring: comicDuring.pageWidth,
      widthCapped: comicCapped.pageWidth,
      widthAfter: comicAfter.pageWidth,
    };
    await backToShelf();

    // --- EPUB ---
    console.log(`→ EPUB: «${titles.epubTitle}»`);
    await openBook(titles.epubTitle);
    await Bun.sleep(1200);
    const epubBefore = await probeReader();
    await pinch(client, pinchOut);
    await Bun.sleep(600);
    const epubDuring = await probeReader();
    // Para volver al cuerpo de partida el gesto tiene que encogerse en la
    // proporción medida (el cuerpo no baja del mínimo, y quedarse corto se nota).
    const backRadius = Math.round(
      (pinchIn.from * epubBefore.fontPx) / Math.max(1, epubDuring.fontPx)
    );
    await pinch(client, {cx: center.cx, cy: center.cy, from: pinchIn.from, to: Math.max(20, backRadius)});
    await Bun.sleep(600);
    let epubAfter = await probeReader();
    if (Math.abs(epubAfter.fontPx - epubBefore.fontPx) > 1) {
      await pinch(client, {cx: center.cx, cy: center.cy, from: 120, to: 30, pauseMs: 80});
      await Bun.sleep(800);
      epubAfter = await probeReader();
    }
    report.epub = {
      fontBefore: epubBefore.fontPx,
      fontDuring: epubDuring.fontPx,
      fontAfter: epubAfter.fontPx,
      domBefore: epubBefore.domPx,
      domDuring: epubDuring.domPx,
    };

    // --- panel de brillo, gesto desde el borde y franja ---
    console.log('→ panel de brillo y gesto desde el borde');
    await foreground();
    const openedSheet = await client.evaluate(ariaClickExpression(strings.rdrBrightnessControl));
    let sheetState = openedSheet?.clicked ? await probeReader() : {sheetOpen: false};
    if (!sheetState.sheetOpen) {
      // El HUD del lector se esconde solo: un toque en el centro lo devuelve.
      await tap(client, center.cx, center.cy);
      await Bun.sleep(400);
      const retried = await client.evaluate(ariaClickExpression(strings.rdrBrightnessControl));
      if (retried?.clicked) sheetState = await probeReader();
      if (!retried?.clicked) report.sheetLabels = retried?.labels ?? openedSheet?.labels ?? [];
    }
    const brightnessBefore = sheetState.brightness;
    await deviceShell(adb, adbArgs, [
      'shell',
      'input',
      'swipe',
      '2',
      '900',
      '620',
      '900',
      '220',
    ]);
    await Bun.sleep(1200);
    const afterBack = await probeReader();
    report.sheet = {
      opened: sheetState.sheetOpen === true,
      closed: afterBack.sheetOpen === false,
      stayedInReader: afterBack.inReader === true,
    };
    report.brightness = {before: brightnessBefore, afterBack: afterBack.brightness};

    // El brillo puede estar ya al 100 %: se prueba bajar y, si no cambió, subir.
    let afterDrag = brightnessBefore;
    for (const [from, to] of [
      ['900', '1400'],
      ['1400', '900'],
    ]) {
      await foreground();
      await deviceShell(adb, adbArgs, ['shell', 'input', 'swipe', '16', from, '16', to, '500']);
      await Bun.sleep(1200);
      const state = await probeReader();
      if (state.brightness !== brightnessBefore) {
        afterDrag = state.brightness;
        break;
      }
    }
    report.brightness.afterDrag = afterDrag;

    // --- gesto desde el lector y desde cada sección ---
    await backToShelf();
    report.readerLeftToLibrary = (await client.evaluate(sectionExpression())) === shelfLabel;

    report.sections = [];
    for (const [name, label] of [
      ['all', strings.navLibrary],
      ['catalog', strings.navCatalog],
      ['stats', strings.navStats],
      ['settings', strings.navSettings],
    ]) {
      await foreground();
      const opened = await client.evaluate(ariaClickExpression(label));
      if (!opened?.clicked) {
        report.sections.push({name, sectionAfter: `sin botón «${label}»`});
        continue;
      }
      await Bun.sleep(900);
      await pressBack(adb, adbArgs);
      await Bun.sleep(1200);
      const section = await client.evaluate(sectionExpression());
      report.sections.push({name, sectionAfter: section});
      console.log(`  gesto desde «${label}» → ${section || '(sin pestaña)'}`);
    }

    // --- desde el estante el gesto sí manda la app a segundo plano ---
    await foreground();
    await pressBack(adb, adbArgs);
    await Bun.sleep(1500);
    const focus = await focusWindows(adb, adbArgs);
    report.shelfToBackground = !focus.startsWith(`${APP_ID}/`);
    report.focusAfterShelfBack = focus;
    await deviceShell(adb, adbArgs, ['shell', 'am', 'start', '-n', `${APP_ID}/.MainActivity`]);
    await Bun.sleep(1200);

    // --- limpieza ---
    if (!args.keep) {
      console.log('→ borrando los libros de prueba…');
      await deviceShell(adb, adbArgs, ['shell', 'rm', '-rf', fixturePath]);
      const cleanBefore = await readReport();
      await client.evaluate(ariaClickExpression(strings.navSettings));
      await Bun.sleep(800);
      await client.evaluate(clickExpression(strings.libraryFolderRefresh));
      await waitFor(
        'el final de la limpieza',
        async () => {
          const current = await readReport();
          return (current?.at ?? 0) > (cleanBefore?.at ?? 0) ? current : null;
        },
        {timeoutMs: 240_000, intervalMs: 1500}
      ).catch(() => null);
      report.cleaned = true;
    } else {
      report.cleaned = false;
    }

    if (typeof settingsBefore === 'string' && settingsBefore) {
      report.settingsRestored = await client.evaluate(`(() => {
        const before = ${JSON.stringify(settingsBefore)};
        if (!before) return false;
        localStorage.setItem(${JSON.stringify(SETTINGS_KEY)}, before);
        return true;
      })()`);
      if (report.settingsRestored) {
        // Para que el cambio se vea sin reiniciar la app, se recarga el WebView.
        await client.evaluate('setTimeout(() => location.reload(), 150); true');
      }
    }

    const checks = validateGestures(report, {shelfLabel});
    report.checks = checks;
    const failures = printChecks(checks);
    if (args.json) console.log(JSON.stringify(report, null, 2));
    if (failures > 0) {
      const logs = await deviceShell(adb, adbArgs, ['logcat', '-d', '-t', '300']);
      const lines = logs.stdout
        .split('\n')
        .filter((line) => /Capacitor\/Console|chromium|PapelVivo/i.test(line))
        .slice(-20);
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
    await deviceShell(adb, adbArgs, ['forward', '--remove', `tcp:${args.port}`]).catch(() => null);
  }
}

// ---------------------------------------------------------------------------
// Autoprueba sin teléfono
// ---------------------------------------------------------------------------

export async function selfCheck() {
  const problems = [];
  const expect = (label, condition) => {
    if (!condition) problems.push(label);
  };

  const png = pngBytes(600, 900);
  expect('el PNG lleva su firma', [...png.subarray(0, 8)].join(',') === '137,80,78,71,13,10,26,10');
  expect('el PNG tiene tamaño razonable', png.length > 500 && png.length < 200_000);

  const cbz = await fixtureCbz();
  const epub = await fixtureEpub();
  expect('el CBZ se arma', cbz.length > 1000);
  expect('el EPUB se arma', epub.length > 500);
  const epubZip = await JSZip.loadAsync(epub);
  expect('el EPUB declara su tipo', (await epubZip.file('mimetype').async('string')) === 'application/epub+zip');
  expect('el EPUB trae el título que busca el arnés', (await epubZip.file('OPS/content.opf').async('string')).includes(EPUB_TITLE));

  expect('traduce el árbol primario', devicePathFromTree('content://com.android.externalstorage.documents/tree/primary%3ABooks') === '/sdcard/Books');
  expect('traduce subcarpetas', devicePathFromTree('content://x/tree/primary%3ABooks%2FComics') === '/sdcard/Books/Comics');
  expect('rechaza un árbol que no es primario', devicePathFromTree('content://x/tree/1234-5678%3ABooks') === null);

  const frame = pinchFrame({cx: 200, cy: 400, radius: 40});
  expect('el pellizco abre dos dedos', frame.length === 2 && frame[0].x === 160 && frame[1].x === 240);
  expect('el pellizco queda en la misma altura', frame.every((point) => point.y === 400));

  const healthy = {
    comic: {widthBefore: 321, widthDuring: 893, widthCapped: 895, widthAfter: 322},
    epub: {fontBefore: 14, fontDuring: 23, fontAfter: 14, domBefore: 16.1, domDuring: 26.45},
    sheet: {opened: true, closed: true, stayedInReader: true},
    brightness: {before: 80, afterBack: 80, afterDrag: 100},
    sections: [
      {name: 'all', sectionAfter: 'home'},
      {name: 'catalog', sectionAfter: 'home'},
      {name: 'stats', sectionAfter: 'home'},
      {name: 'settings', sectionAfter: 'home'},
    ],
    readerLeftToLibrary: true,
    shelfToBackground: true,
  };
  const healthyChecks = validateGestures(healthy, {shelfLabel: 'home'});
  expect('una corrida sana pasa entera', healthyChecks.every((item) => item.ok || item.skipped));

  const noZoom = validateGestures({...healthy, comic: {...healthy.comic, widthDuring: 340}}, {shelfLabel: 'home'});
  expect('un cómic que no crece falla', noZoom.some((item) => !item.ok && item.name.includes('se agranda')));

  const overZoom = validateGestures(
    {...healthy, comic: {...healthy.comic, widthCapped: 1000}},
    {shelfLabel: 'home'}
  );
  expect('un pellizco que sigue creciendo tras el tope falla', overZoom.some((item) => !item.ok && item.name.includes('tope')));

  const stuckZoom = validateGestures({...healthy, comic: {...healthy.comic, widthAfter: 500}}, {shelfLabel: 'home'});
  expect('un cómic que no vuelve a 1× falla', stuckZoom.some((item) => !item.ok && item.name.includes('vuelve a 1×')));

  const noFont = validateGestures({...healthy, epub: {...healthy.epub, fontDuring: 14}}, {shelfLabel: 'home'});
  expect('un EPUB que no sube el cuerpo falla', noFont.some((item) => !item.ok && item.name.includes('sube el cuerpo')));

  const overshoot = validateGestures(
    {...healthy, epub: {fontBefore: 22, fontDuring: 30, fontAfter: 14, domBefore: 25.3, domDuring: 34.5}},
    {shelfLabel: 'home'}
  );
  expect(
    'un pellizco de vuelta que se pasa de largo falla',
    overshoot.some((item) => !item.ok && item.name.includes('cuerpo de partida'))
  );

  const brightnessLost = validateGestures({...healthy, brightness: {before: 80, afterBack: 62, afterDrag: 100}}, {shelfLabel: 'home'});
  expect('un swipe de borde que cambia el brillo falla', brightnessLost.some((item) => !item.ok && item.name.includes('no toca el brillo')));

  const sheetAway = validateGestures({...healthy, sheet: {opened: true, closed: true, stayedInReader: false}}, {shelfLabel: 'home'});
  expect('un panel que se lleva el lector falla', sheetAway.some((item) => !item.ok && item.name.includes('lector sigue')));

  const stuckSection = validateGestures({
    ...healthy,
    sections: [...healthy.sections.slice(0, 3), {name: 'settings', sectionAfter: 'settings'}],
  }, {shelfLabel: 'home'});
  expect('una sección que no vuelve falla', stuckSection.some((item) => !item.ok && item.name.includes('cada sección')));

  const noBackground = validateGestures({...healthy, shelfToBackground: false}, {shelfLabel: 'home'});
  expect('un estante que no se va a segundo plano falla', noBackground.some((item) => !item.ok && item.name.includes('segundo plano')));

  // Contratos con la app: lo que el arnés toca y mide tiene que existir.
  const reader = await Bun.file('src/components/ReaderView.tsx').text();
  const gradle = await Bun.file('android/app/build.gradle').text();
  const pkg = JSON.parse(await Bun.file('package.json').text());
  const strings = getUIStrings('es');
  expect('el lector expone las franjas de brillo', /data-brightness-margin="left"/.test(reader) && /data-brightness-margin="right"/.test(reader));
  expect('el panel de brillo dice si está abierto', /aria-expanded=\{brightnessPopoverOpen\}/.test(reader));
  expect('el lector reacciona al pellizco', /pinchZoom\(/.test(reader) && /pinchFontSize\(/.test(reader));
  expect('el gesto usa el mismo manejador que el teléfono', /readerBackAction\(\{/.test(reader));
  expect('el APK inspeccionable se enciende por propiedad', gradle.includes(HARNESS_FLAG) && /debuggable/.test(gradle));
  expect('la app trae @capacitor/app', Boolean(pkg.dependencies?.['@capacitor/app']));
  expect('la app trae jszip, que usan los fixtures', Boolean(pkg.dependencies?.jszip));
  expect('existen los textos de la interfaz que se tocan', typeof strings.rdrBrightnessControl === 'string' && typeof strings.rdrToc === 'string');
  expect('existen las pestañas de la biblioteca', typeof strings.navLibrary === 'string' && typeof strings.navCatalog === 'string' && typeof strings.navStats === 'string' && typeof strings.navSettings === 'string');
  expect('existe el botón de abrir libro', typeof strings.openBook === 'string');
  expect('existe el botón de releer carpeta', typeof strings.libraryFolderRefresh === 'string');

  return problems;
}

if (import.meta.main) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(`✖ ${error.message}`);
      process.exit(2);
    });
}
