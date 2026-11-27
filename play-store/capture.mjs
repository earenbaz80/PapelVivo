/**
 * Capturas para la ficha de Google Play.
 *
 * Usa la build de tienda (`vite build --mode store` servida con `vite preview`)
 * para que no aparezca ningún portal de descarga en las imágenes. No es parte de
 * la app: se ejecuta a mano cuando hay que regenerar los assets.
 *
 *   PV_DEMO=1 bun run --bun build:store   # la build de tienda va sin la
 *                                        # biblioteca de ejemplo; las capturas la
 *                                        # necesitan
 *   bun run --bun vite preview --port 4173 --host 127.0.0.1
 *   bun add --no-save playwright && bun node_modules/playwright/cli.js install chromium
 *   bun play-store/capture.mjs
 *
 * Deja `play-store/phone` (6 capturas), `play-store/tablet-7` y
 * `play-store/tablet-10` (3 cada uno). Cada archivo lleva el nombre de la
 * pantalla que muestra. `prepare-listing.py` arma la carpeta
 * `play-store/ficha` con los tamaños que pide Play.
 */
import fs from 'node:fs';
import {chromium} from 'playwright';
import {PORTAL_MARKERS} from '../src/data/webPortals.ts';

const BASE = process.env.PV_URL ?? 'http://127.0.0.1:4173/';
const OUT_PHONE = 'play-store/phone';
const OUT_TABLET_7 = 'play-store/tablet-7';
const OUT_TABLET_10 = 'play-store/tablet-10';

const PHONE = {viewport: {width: 594, height: 1056}, deviceScaleFactor: 2, isMobile: true, hasTouch: true};
// Play pide juegos propios por tamaño de tablet: 7" en vertical y 10" en
// apaisado, que es donde la app muestra el pliego de dos páginas.
const TABLET_7 = {viewport: {width: 1200, height: 1920}, deviceScaleFactor: 1, isMobile: false, hasTouch: true};
const TABLET_10 = {viewport: {width: 1920, height: 1200}, deviceScaleFactor: 1, isMobile: false, hasTouch: true};

// Misma lista que el guard de la build de tienda: sin duplicar el catálogo.
const PORTAL_WORDS = PORTAL_MARKERS.map((word) => word.toLowerCase());

fs.mkdirSync(OUT_PHONE, {recursive: true});
fs.mkdirSync(OUT_TABLET_7, {recursive: true});
fs.mkdirSync(OUT_TABLET_10, {recursive: true});

async function prepare(page) {
  // La app abre en inglés por defecto; la ficha se captura en español y sin
  // el onboarding, para que los selectores de abajo coincidan.
  await page.addInitScript(() => {
    localStorage.setItem('papelvivo_onboarding_v1', JSON.stringify({done: true}));
    localStorage.setItem('papelvivo_settings_v1', JSON.stringify({uiLanguage: 'es'}));
    // Una semana de lectura de ejemplo: la captura de estadísticas no puede
    // salir con todo en cero.
    const minutesByDay = [0, 64, 27, 45, 71, 52, 38]; // de hace 6 días a hoy
    const logs = {};
    const now = new Date();
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      const minutes = minutesByDay[6 - i];
      if (minutes > 0) {
        logs[key] = {date: key, minutes, pagesRead: Math.round(minutes * 1.4)};
      }
    }
    // Sin historial mensual inventado: "Libros terminados" se deriva de la
    // estantería real, así la captura no muestra cifras contradictorias.
    localStorage.setItem(
      'papelvivo_stats_v1',
      JSON.stringify({dailyGoalMinutes: 30, logs, monthlyHistory: []})
    );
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

/**
 * Juego de tres capturas por tamaño de tablet: biblioteca, lector y
 * estadísticas. Play exige al menos dos por tipo de dispositivo y separa 7" de
 * 10"; la biblioteca abre en cálido-carbón, así que antes se vuelve a ella.
 */
async function captureTablet({context, dir, prefix}) {
  const ctx = await browser.newContext({...context, locale: 'es-ES'});
  const page = await ctx.newPage();
  await prepare(page);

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
  const cover = page.getByRole('button', {name: /Atlas de Flora Austral/});
  if ((await cover.count()) === 0) throw new Error(`No se encontró el libro de ejemplo en ${prefix}.`);
  await cover.first().click();
  await page.waitForTimeout(1200);
  await ensureFullReaderPage(page);
  await page.waitForTimeout(500);
  await shot(page, dir, `${prefix}-02-lector`);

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

  // Inicio y biblioteca son pantallas distintas: cada archivo lleva el nombre
  // de lo que muestra, para no confundir la ficha al subirla.
  await shot(p, OUT_PHONE, 'phone-01-inicio');

  // La barra inferior muestra etiquetas cortas («Libros») pero se anuncia con
  // el nombre largo («Biblioteca»), que es el que ve el lector de pantalla.
  const tab = (name) => p.getByRole('button', {name, exact: true});
  const booksTab = tab('Biblioteca');
  if ((await booksTab.count()) === 0) throw new Error('No se encontró la pestaña Biblioteca.');
  await booksTab.first().click();
  await p.waitForTimeout(900);
  await shot(p, OUT_PHONE, 'phone-02-biblioteca');

  const homeTab = tab('Inicio');
  if ((await homeTab.count()) === 0) throw new Error('No se encontró la pestaña Inicio.');
  await homeTab.first().click();
  await p.waitForTimeout(700);

  await p.getByRole('button', {name: 'Continuar leyendo'}).click();
  await p.waitForTimeout(1200);
  await ensureFullReaderPage(p);
  await p.waitForTimeout(500);
  await shot(p, OUT_PHONE, 'phone-03-lector');

  await p.getByRole('button', {name: 'Tipografía y modo de lectura'}).click();
  await p.waitForTimeout(700);
  await shot(p, OUT_PHONE, 'phone-04-tipografia');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(400);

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
