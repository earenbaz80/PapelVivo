#!/usr/bin/env bun
/**
 * Verificador de paginado.
 *
 * Regla de maquetación: cada capítulo abre en página nueva, así que
 * una página nunca lleva bloques de dos capítulos. Se comprueba ejecutando el
 * paginador real (`paginateChapters`) con la biblioteca de ejemplo en varias
 * geometrías y siguiendo el texto palabra a palabra: si una página continúa el
 * texto de otro capítulo, si la etiqueta de capítulo no coincide con su
 * contenido o si se pierde texto, falla. Un paginador que encadene capítulos en
 * la misma hoja rompe la cabecera, el índice y la etiqueta de los resaltados.
 *
 * Además repasa el llenado de cada página: recalcula su alto desde los bloques
 * con los mismos anchos y rellenos del lector (`pageGeometry`) y falla si una
 * página no entra en el alto útil.
 *
 * Y vigila la reserva de imagen, que ya se desalineó una vez sin que saltara
 * nada: el paginador reservaba 0,68 del alto útil cuando el lector topa la
 * imagen a 42vh de la ventana y le suma el marco y el pie de foto. El total de
 * páginas y el llenado no lo delataban (el texto ocupaba el hueco que sobraba),
 * así que se comprueban tres cosas: que `pageGeometry` reserve el marco más el
 * 42 % de la ventana y que esa cifra siga a la ventana y no a la página; que un
 * pie de foto reserve sus líneas medidas; y que una página con imagen se lleve
 * todas las líneas que caben al lado, en vez de cerrarse al 68 % del alto útil.
 * Las tres se resuelven con el canvas falso y las mismas fórmulas del lector, así
 * que no hacen falta un navegador: Chromium sólo sirve para cotejar los conteos
 * de página, no la reserva.
 *
 * Con qué mide: canvas falso (ver `scripts/lib/fake-canvas.mjs`). El paginador
 * mide con `canvas.measureText`, así que acá se instala un canvas con tablas de
 * avance fijas por familia —las reales de Lora, Fraunces, Jakarta y Atkinson— y
 * una barra de scroll de 15 px, la que reserva el lector. Así el verificador
 * cubre anchos y tipografías, y no la estimación por caracteres, que contaba
 * páginas de más (39 contra 28 en 320×516 con 32 px).
 *
 * El cotejo con un navegador real no es opcional: se busca uno en
 * `PAGINATION_BROWSER`, en el PATH o en el que deja Playwright
 * (`~/.cache/ms-playwright`), se mide la misma auditoría con su canvas y se
 * comparan los conteos. Sin navegador —o si el probe no devuelve el informe—
 * el verificador **falla**: el canvas falso mide con tablas fijas, así que sin
 * cotejo nada controla que no se haya ido de rango, y eso ya pasó inadvertido.
 *
 * La comparación no exige igualdad exacta, porque el canvas falso no puede
 * darla: sus tablas tienen un avance por carácter y un factor por estilo, sin
 * kerning, ligaduras ni hinting, así que en algunas geometrías corta la página
 * antes que el navegador. La tolerancia es explícita y acotada en tres reglas,
 * que se cumplen o el chequeo falla:
 *
 * 1. ninguna maquetación se desvía **más de una página**;
 * 2. el canvas falso **nunca cuenta menos** que el navegador —esa es la
 *    dirección peligrosa: un desborde quedaría tapado—;
 * 3. se desvían **como mucho 6 de las 48** maquetaciones, que es la señal de
 *    que el modelo se movió entero (otra versión de Chromium, una tabla
 *    tocada) y no de una geometría suelta en el borde de página.
 *
 * Medido hoy: 3 de 48, siempre una página de más (347 contra 344 páginas).
 * Ajustar las tablas para forzar igualdad se evaluó y se descartó: ninguna
 * escala única lo logra —cada geometría pide entre 0,5 % y 3,5 % de corrección—
 * y ataría el resultado a la versión de Chrome del día.
 *
 * La página del probe la sirve este mismo verificador
 * (`pagination-probe-server.mjs`) en 127.0.0.1 con un puerto libre: no hace falta
 * tener levantado `bun run dev`.
 */
import { compareCounts, runPaginationAudit } from './lib/pagination-audit.mjs';
import { findBrowser, measureInBrowser, openProbe } from './lib/pagination-browser.mjs';
import { installFakeCanvas } from './lib/fake-canvas.mjs';

const MAX_REPORTED = 6;
/** Tolerancia del cotejo: ver las tres reglas en la cabecera. */
const MAX_PAGE_DELTA = 1;
const MAX_DEVIATING = 6;

const fake = installFakeCanvas({ gutter: 15 });
let report;
try {
  report = runPaginationAudit();
} finally {
  fake.uninstall();
}

if (report.engine !== 'canvas') {
  console.error(
    'Paginado: el canvas falso no quedó instalado y la auditoría midió con la estimación ' +
      'de respaldo; los conteos no son los del lector.'
  );
  process.exit(1);
}

let crossCheck = null;
let browserNote = '';
let probeMode = '';
const browser = findBrowser();
if (browser.path) {
  let probe = null;
  try {
    probe = await openProbe();
  } catch (error) {
    browserNote = `no se pudo armar la página del probe: ${error?.message ?? error}`;
  }
  if (probe) {
    try {
      const result = await measureInBrowser(browser.path, probe.url);
      if (result.report) {
        crossCheck = result.report;
        probeMode = probe.mode;
      } else {
        browserNote = `el navegador no devolvió la medición: ${result.error}`;
      }
    } finally {
      probe.stop();
    }
  }
} else {
  // Sin navegador no hay cotejo, y sin cotejo más abajo se falla: el motivo se
  // arrastra hasta el mensaje para no dejarlo en un «no hay navegador» genérico.
  browserNote = browser.error;
}

const diffs = crossCheck ? compareCounts(report, crossCheck) : [];
const engineName =
  `canvas falso (avances reales de Lora, Fraunces, Jakarta y Atkinson, ` +
  `barra de ${report.gutter} px)` +
  (crossCheck ? ` · cotejado con Chromium, ${probeMode}` : '');

if (report.failures.length > 0) {
  console.error(
    `Paginado: ${report.failures.length} problema(s) en ${report.runs} maquetaciones ` +
      `(${engineName}). Cada capítulo debe abrir en página nueva, ninguna página puede desbordar ` +
      'y la reserva de imagen tiene que ser la que se pinta.'
  );
  for (const failure of report.failures.slice(0, MAX_REPORTED)) {
    console.error(`✗ ${failure.book} [${failure.geometry}]: ${failure.problem}`);
  }
  if (report.failures.length > MAX_REPORTED) {
    console.error(`  (+${report.failures.length - MAX_REPORTED} más)`);
  }
  process.exit(1);
}

// Sin cotejo, el canvas falso queda solo y no hay nada que controle que sus
// tablas de avance sigan dando los conteos del lector. Pasó semanas midiendo
// así porque el aviso se perdía entre el resto de `verify`; ahora falla, como la
// sonda de onboarding.
if (!crossCheck) {
  console.error(
    'Paginado: no hubo cotejo con un navegador real' +
      (browserNote ? ` (${browserNote})` : '') +
      '. La medición quedó en el canvas falso, sin control contra Chromium.'
  );
  console.error(
    '  Instalá uno (`bunx playwright install chromium`), poné uno en el PATH o ' +
      'indicá el binario con PAGINATION_BROWSER=/ruta/al/chrome.'
  );
  process.exit(1);
}

// La tolerancia se aplica acá y no se imprime como advertencia: fuera de las
// tres reglas de la cabecera, el chequeo falla. Un delta positivo es el falso
// contando de más (inofensivo si es una página); negativo es el falso cortando
// antes que el navegador, que es donde un desborde podría quedar tapado.
const deltas = diffs.map((diff) => ({ ...diff, delta: diff.from - diff.to }));
const outside = deltas.filter((diff) => Math.abs(diff.delta) > MAX_PAGE_DELTA);
// Sólo el desvío de una página hacia abajo se informa como «cuenta menos»; los
// que pasan de una página ya salen en `outside`, y no conviene listarlos dos veces.
const shortcuts = deltas.filter((diff) => diff.delta < 0 && Math.abs(diff.delta) <= MAX_PAGE_DELTA);

if (outside.length > 0 || shortcuts.length > 0) {
  console.error(
    `Paginado: el canvas falso se aparta del navegador más de lo tolerado ` +
      `(hasta ${MAX_PAGE_DELTA} página por maquetación y nunca por debajo).`
  );
  for (const diff of shortcuts.slice(0, MAX_REPORTED)) {
    console.error(
      `✗ ${diff.key}: el canvas falso cuenta ${diff.from} y el navegador ${diff.to}: cuenta menos`
    );
  }
  for (const diff of outside.slice(0, MAX_REPORTED)) {
    console.error(
      `✗ ${diff.key}: el canvas falso cuenta ${diff.from} y el navegador ${diff.to} ` +
        `(${diff.delta} páginas de diferencia)`
    );
  }
  console.error(
    '  Revisá las tablas de avance de scripts/lib/fake-canvas.mjs o la versión de Chromium del cotejo.'
  );
  process.exit(1);
}

if (deltas.length > MAX_DEVIATING) {
  console.error(
    `Paginado: el canvas falso se desvía en ${deltas.length} de ${report.counts.length} ` +
      `maquetaciones y el tope es ${MAX_DEVIATING}. No es una geometría suelta en el borde de ` +
      'página: se movió el modelo entero.'
  );
  for (const diff of deltas.slice(0, MAX_REPORTED)) {
    console.error(`✗ ${diff.key}: ${diff.from} → ${diff.to}`);
  }
  if (deltas.length > MAX_REPORTED) {
    console.error(`  (+${deltas.length - MAX_REPORTED} más)`);
  }
  console.error(
    '  Revisá las tablas de avance de scripts/lib/fake-canvas.mjs o la versión de Chromium del cotejo.'
  );
  process.exit(1);
}

console.log(
  `Paginado: ${report.runs} maquetaciones sobre ${report.bookCount} libros ` +
    `(${report.pagesChecked} páginas), ninguna página mezcla capítulos y ninguna ` +
    'desborda el alto útil ' +
    `(llenado máximo ${(report.worstFill.fill * 100).toFixed(1)} % en ${report.worstFill.book}, ` +
    `${report.worstFill.geometry}, página ${report.worstFill.page}).`
);
console.log(`medición: ${engineName}`);
console.log(
  `reserva de imagen: ${report.imageReserve.minPx}–${report.imageReserve.maxPx} px ` +
    `(marco + 42 % de la ventana), ${report.imageReserve.minPct}–${report.imageReserve.maxPct} % del ` +
    'alto útil, con el pie de foto medido por líneas'
);

if (diffs.length > 0) {
  const worst = diffs.reduce((max, diff) => Math.max(max, Math.abs(diff.to - diff.from)), 0);
  console.log(
    `el canvas falso se desvía del navegador en ${diffs.length} de ${report.counts.length} ` +
      `maquetaciones (hasta ${worst} página${worst === 1 ? '' : 's'}): ` +
      diffs
        .slice(0, MAX_REPORTED)
        .map((diff) => `${diff.key}: ${diff.from} → ${diff.to}`)
        .join(' · ') +
      (diffs.length > MAX_REPORTED ? ` (+${diffs.length - MAX_REPORTED} más)` : '')
  );
  const browserPages =
    crossCheck.pagesChecked ??
    report.pagesChecked - deltas.reduce((sum, diff) => sum + diff.delta, 0);
  console.log(
    `  dentro de la tolerancia (hasta ${MAX_PAGE_DELTA} página por maquetación, nunca por debajo, ` +
      `como mucho ${MAX_DEVIATING} de ${report.counts.length}): ` +
      `${report.pagesChecked} contra ${browserPages} páginas en total.`
  );
} else {
  console.log(`el canvas falso coincide con el navegador en las ${report.counts.length} maquetaciones.`);
}
process.exit(0);