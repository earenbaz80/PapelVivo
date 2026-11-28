/**
 * Capturas para la ficha de Google Play.
 *
 * Usa la build de tienda (`vite build --mode store` servida con `vite preview`)
 * para que no aparezca ningún portal de descarga en las imágenes. No es parte de
 * la app: se ejecuta a mano cuando hay que regenerar los assets.
 *
 * La build de tienda arranca sin biblioteca de ejemplo, así que las capturas no
 * pueden mostrar libros que la app instalada no trae: los fixtures de
 * `play-store/fixtures/` se importan por el mismo input que usa el usuario y la
 * biblioteca de las capturas es la biblioteca real después de importar. La
 * primera captura del teléfono muestra el estado inicial vacío, que es
 * literalmente lo que ve quien instala.
 *
 * Las estadísticas tampoco se inyectan: la build de tienda arranca sin historial
 * (`#default-stats`), y el script abre el libro, pasa páginas y espera a que la
 * app sume los minutos con su propio contador, así que la gráfica muestra sólo
 * lo leído en esta corrida. Las barras quedan bajas, que es la verdad de una
 * sesión de capturas.
 *
 *   bun play-store/fixtures/make-fixtures.mjs   # EPUB + CBZ de prueba
 *   bun run --bun build:store
 *   bun run --bun vite preview --port 4173 --host 127.0.0.1
 *   bun play-store/capture.mjs
 *
 * Deja `play-store/phone` (6 capturas), `play-store/tablet-7` y
 * `play-store/tablet-10` (3 cada uno). Cada archivo lleva el nombre de la
 * pantalla que muestra. `prepare-listing.py` arma la carpeta
 * `play-store/ficha` con los tamaños que pide Play.
 */
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';
import {PORTAL_MARKERS} from '../src/data/portalMarkers.ts';

const BASE = process.env.PV_URL ?? 'http://127.0.0.1:4173/';
const OUT_PHONE = 'play-store/phone';
const OUT_TABLET_7 = 'play-store/tablet-7';
const OUT_TABLET_10 = 'play-store/tablet-10';
const FIXTURES_DIR = 'play-store/fixtures';

const PHONE = {viewport: {width: 594, height: 1056}, deviceScaleFactor: 2, isMobile: true, hasTouch: true};
// Play pide juegos propios por tamaño de tablet: 7" en vertical y 10" en
// apaisado, que es donde la app muestra el pliego de dos páginas.
const TABLET_7 = {viewport: {width: 1200, height: 1920}, deviceScaleFactor: 1, isMobile: false, hasTouch: true};
const TABLET_10 = {viewport: {width: 1920, height: 1200}, deviceScaleFactor: 1, isMobile: false, hasTouch: true};

// Misma lista que el guard de la build de tienda: sin duplicar el catálogo.
const PORTAL_WORDS = PORTAL_MARKERS.map((word) => word.toLowerCase());

/**
 * Libros de prueba: texto e ilustraciones propios (sin obra de terceros), en
 * `play-store/fixtures/`. `title` es lo que la app muestra en la estantería y
 * sirve para comprobar que la importación terminó.
 */
const FIXTURES = [
  {file: 'el-faro-y-la-marea.epub', title: 'El faro y la marea'},
  {file: 'La casa de los relojes.cbz', title: 'La casa de los relojes'},
  {file: 'El mapa de las mareas.cbz', title: 'El mapa de las mareas'},
  {file: 'Cuaderno de invierno.cbz', title: 'Cuaderno de invierno'},
];

/** Prosa: llena la página del lector y muestra el pliego en la tablet de 10". */
const READER_BOOK = 'El faro y la marea';

// La app suma 0,25 min cada 15 s con un libro abierto y cuenta una página por
// cada avance. Cinco minutos es lo que tarda en contar como día de racha, así
// que la captura de estadísticas sale con números reales y coherentes.
const READ_MINUTES = 5;
const PAGE_TURN_MS = 20_000;

// Las capturas se regeneran enteras: un archivo viejo con otro nombre quedaría
// en la ficha sin que nada lo avise.
for (const dir of [OUT_PHONE, OUT_TABLET_7, OUT_TABLET_10]) {
  fs.rmSync(dir, {recursive: true, force: true});
  fs.mkdirSync(dir, {recursive: true});
}

async function prepare(page) {
  // La app abre en inglés por defecto; la ficha se captura en español y sin
  // el onboarding, para que los selectores de abajo coincidan.
  await page.addInitScript(() => {
    localStorage.setItem('papelvivo_onboarding_v1', JSON.stringify({done: true}));
    localStorage.setItem('papelvivo_settings_v1', JSON.stringify({uiLanguage: 'es'}));
    // Las estadísticas no se tocan: la build de tienda arranca sin historial y
    // lo llena la lectura real de `readReal`.
  });
  await page.goto(BASE, {waitUntil: 'networkidle'});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  const text = (await page.innerText('body')).toLowerCase();
  const leaks = PORTAL_WORDS.filter((word) => text.includes(word));
  if (leaks.length > 0) {
    throw new Error(`La build servida nombra portales (${leaks.join(', ')}). ¿Compilaste con --mode store?`);
  }
}

async function shot(page, dir, name) {
  const text = (await page.innerText('body')).toLowerCase();
  const leaks = PORTAL_WORDS.filter((word) => text.includes(word));
  if (leaks.length > 0) {
    throw new Error(`La captura ${name} nombra portales (${leaks.join(', ')}); no se guarda.`);
  }
  await page.screenshot({path: `${dir}/${name}.png`});
  console.log('→', name);
}

/**
 * El lector abre en la última página leída, que puede ser el final de capítulo
 * (dos líneas y medio folio en blanco). Retrocede hasta una página con texto.
 */
async function ensureFullReaderPage(page) {
  const prev = page.getByRole('button', {name: 'Página anterior'});
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const text = await page.innerText('body');
    const match = text.match(/Pág\.\s*(\d+)\s*de\s*(\d+)/);
    const isLastPage = match ? match[1] === match[2] : false;
    const visible = (await page.innerText('main')).trim().length;
    if (!isLastPage && visible > 600) return;
    if ((await prev.count()) === 0 || (await prev.first().isDisabled())) return;
    await prev.first().click();
    await page.waitForTimeout(600);
  }
}

async function backToLibrary(page) {
  for (const name of ['Volver a biblioteca', 'Volver a la biblioteca', 'PapelVivo', 'Biblioteca']) {
    const button = page.getByRole('button', {name, exact: true});
    if ((await button.count()) > 0) {
      await button.first().click();
      await page.waitForTimeout(700);
      return name;
    }
  }
  return null;
}

/** El input de importación vive en la estantería: si no está, no estamos ahí. */
async function waitForLibrary(page) {
  const input = page.locator('input[type="file"][multiple]');
  for (let attempt = 0; attempt < 12; attempt += 1) {
    if ((await input.count()) > 0) return;
    await page.waitForTimeout(400);
  }
  throw new Error('No se pudo volver a la biblioteca: falta el input de importación.');
}

/**
 * Importa los fixtures con el mismo input que usa el usuario. Cada importación
 * abre el libro en el lector, así que se vuelve a la estantería antes de la
 * siguiente. Si un libro no llega a la estantería, la captura falla: una ficha
 * con la biblioteca vacía no puede pasar silenciosamente.
 */
async function seedLibrary(page) {
  for (const book of FIXTURES) {
    const file = path.resolve(FIXTURES_DIR, book.file);
    if (!fs.existsSync(file)) {
      throw new Error(`Falta el fixture ${file}. Generá los libros con: bun play-store/fixtures/make-fixtures.mjs`);
    }
    await waitForLibrary(page);
    await page.locator('input[type="file"][multiple]').first().setInputFiles(file);
    const back = page.getByRole('button', {name: 'Volver a biblioteca', exact: true});
    await back.first().waitFor({state: 'visible', timeout: 20000});
    await back.first().click();
    await page.waitForTimeout(700);
  }

  await waitForLibrary(page);
  for (const book of FIXTURES) {
    const card = page.getByText(book.title, {exact: false});
    if ((await card.count()) === 0) {
      throw new Error(`La biblioteca no muestra «${book.title}»: la importación no terminó.`);
    }
  }
  console.log(`   ${FIXTURES.length} libros importados`);
}

/** Abre un libro concreto por su portada y deja una página llena de texto. */
async function openBook(page, title) {
  const cover = page.getByRole('button', {name: new RegExp(title)});
  if ((await cover.count()) === 0) throw new Error(`No se encontró «${title}» en la estantería.`);
  await cover.first().click();
  await page.waitForTimeout(1400);
  await ensureFullReaderPage(page);
  await page.waitForTimeout(500);
}

/**
 * Lectura real antes de la captura de estadísticas: no se escribe ningún minuto.
 * Con el libro abierto la app suma tiempo con su propio contador y cada página
 * que avanza cuenta como página leída, así que acá sólo se pasa página de vez en
 * cuando y se espera a llegar a `minutes`. Si al final no hay minutos
 * registrados, falla: una gráfica vacía no puede pasar por una sesión de lectura.
 */
async function readReal(page, minutes) {
  const next = page.getByRole('button', {name: 'Página siguiente'});
  const end = Date.now() + minutes * 60_000;
  let turns = 0;
  while (Date.now() < end) {
    if ((await next.count()) > 0 && !(await next.first().isDisabled())) {
      await next.first().click();
      turns += 1;
    }
    const left = end - Date.now();
    if (left > 0) await page.waitForTimeout(Math.min(PAGE_TURN_MS, left));
  }

  const logged = await page.evaluate(() => {
    const raw = localStorage.getItem('papelvivo_stats_v1');
    const stats = raw ? JSON.parse(raw) : {};
    const entries = Object.values(stats.logs ?? {});
    return {
      minutes: entries.reduce((acc, entry) => acc + Number(entry.minutes ?? 0), 0),
      pages: entries.reduce((acc, entry) => acc + Number(entry.pagesRead ?? 0), 0),
    };
  });
  if (logged.minutes < minutes - 0.25) {
    throw new Error(
      `La app registró ${logged.minutes} min de ${minutes}. ¿Se cerró el libro o la pestaña quedó oculta?`
    );
  }
  console.log(`   ${logged.minutes} min y ${logged.pages} páginas de lectura real (${turns} giros)`);
}

/**
 * Juego de tres capturas por tamaño de tablet: biblioteca, lector y
 * estadísticas. Play exige al menos dos por tipo de dispositivo y separa 7" de
 * 10"; la biblioteca abre en cálido-carbón, así que antes se vuelve a ella.
 */
async function captureTablet({context, dir, prefix}) {
  const ctx = await browser.newContext({...context, locale: 'es-ES'});
  const page = await ctx.newPage();
  await prepare(page);
  await seedLibrary(page);

  // La biblioteca llena el ancho de la tablet; la portada de Inicio deja medio
  // lienzo en blanco.
  const library = page.getByRole('button', {name: 'Biblioteca', exact: true});
  if ((await library.count()) > 0) {
    await library.first().click();
    await page.waitForTimeout(800);
  }
  await shot(page, dir, `${prefix}-01-biblioteca`);

  // Un libro que abre en su primera página: el último leído abriría en el final
  // y el pliego mostraría una columna vacía y «Fin del libro».
  await openBook(page, READER_BOOK);
  await shot(page, dir, `${prefix}-02-lector`);

  // La estadística de la tablet sale de esta misma lectura, no de un historial.
  await readReal(page, READ_MINUTES);

  const back = await backToLibrary(page);
  if (!back) throw new Error(`No se pudo volver a la biblioteca en ${prefix}.`);
  const stats = page.getByRole('button', {name: /Estadísticas/i});
  if ((await stats.count()) === 0) throw new Error(`No se encontró la pestaña de estadísticas en ${prefix}.`);
  await stats.first().click();
  await page.waitForTimeout(1000);
  await shot(page, dir, `${prefix}-03-estadisticas`);

  await ctx.close();
}

const browser = await chromium.launch();
try {
  // ── Teléfono ────────────────────────────────────────────────────────────
  const phone = await browser.newContext({...PHONE, locale: 'es-ES'});
  const p = await phone.newPage();
  await prepare(p);

  // La barra inferior muestra etiquetas cortas («Libros») pero se anuncia con
  // el nombre largo («Biblioteca»), que es el que ve el lector de pantalla.
  const tab = (name) => p.getByRole('button', {name, exact: true});
  const booksTab = tab('Biblioteca');
  if ((await booksTab.count()) === 0) throw new Error('No se encontró la pestaña Biblioteca.');
  await booksTab.first().click();
  await p.waitForTimeout(900);

  // Primera captura: la estantería vacía, el estado real de una instalación.
  await shot(p, OUT_PHONE, 'phone-01-biblioteca-vacia');

  await seedLibrary(p);
  await shot(p, OUT_PHONE, 'phone-02-biblioteca');

  await openBook(p, READER_BOOK);
  await shot(p, OUT_PHONE, 'phone-03-lector');

  await p.getByRole('button', {name: 'Tipografía y modo de lectura'}).click();
  await p.waitForTimeout(700);
  await shot(p, OUT_PHONE, 'phone-04-tipografia');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(400);

  await readReal(p, READ_MINUTES);

  const back = await backToLibrary(p);
  if (!back) throw new Error('No se pudo volver a la biblioteca para las capturas 05 y 06.');

  const stats = p.getByRole('button', {name: /Estadísticas/i});
  if ((await stats.count()) === 0) throw new Error('No se encontró la pestaña de estadísticas.');
  await stats.first().click();
  await p.waitForTimeout(1000);
  await shot(p, OUT_PHONE, 'phone-05-estadisticas');

  const settings = p.getByRole('button', {name: /^Ajustes$/i});
  if ((await settings.count()) === 0) throw new Error('No se encontró la pestaña de ajustes.');
  await settings.first().click();
  await p.waitForTimeout(900);
  await shot(p, OUT_PHONE, 'phone-06-ajustes');

  await phone.close();

  // ── Tablets ─────────────────────────────────────────────────────────────
  await captureTablet({context: TABLET_7, dir: OUT_TABLET_7, prefix: 'tablet-7'});
  await captureTablet({context: TABLET_10, dir: OUT_TABLET_10, prefix: 'tablet-10'});
} finally {
  await browser.close();
}
