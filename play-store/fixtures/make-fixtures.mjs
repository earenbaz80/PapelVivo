/**
 * Fixtures de las capturas de la ficha de Google Play.
 *
 * La build de tienda no trae la biblioteca de ejemplo, así que las capturas no
 * pueden mostrar libros que la app instalada nunca tendrá. Estos archivos son
 * contenido real importado: se siembran con `capture.mjs` a través del mismo
 * input de importación que usa el usuario, y lo que se ve en la ficha es lo que
 * la app muestra después de importar.
 *
 * El texto y las ilustraciones son propios: no hay obra de terceros, ni
 * traducciones, ni portadas ajenas. Los cómics se dibujan acá (HTML + SVG en
 * Chromium) y se empaquetan como CBZ; el libro de texto se empaqueta como EPUB.
 *
 *   bun play-store/fixtures/make-fixtures.mjs
 *
 * Es idempotente: sobrescribe los archivos de esta carpeta.
 */
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const FONTS = path.resolve(HERE, '..', 'fonts');
const TMP = path.resolve(HERE, '.tmp');

// ── Libro de texto (EPUB) ────────────────────────────────────────────────────

const BOOK = {
  file: 'el-faro-y-la-marea.epub',
  title: 'El faro y la marea',
  author: 'Anónimo',
  chapters: [
    {
      title: 'I. La luz que no gira',
      paragraphs: [
        'El faro llevaba once meses apagado y nadie del pueblo se había animado a decirlo en voz alta. Se hablaba del temporal, del presupuesto de la costa, de los permisos; se hablaba de todo menos de la luz. Las barcas salían al amanecer y volvían antes de que cayera la tarde, como si el mar fuera un animal que sólo respetara las horas de sol.',
        'Mateo subió por primera vez en octubre, con una caja de herramientas que le había dejado su padre y un cuaderno con tapas de hule. La escalera de caracol tenía ciento cuarenta y dos peldaños; los contó dos veces por costumbre, y las dos veces le dio el mismo número. Arriba, el faro olía a sal vieja y a aceite, y el mecanismo de la lámpara estaba quieto, cubierto por una tela que alguien había doblado con cuidado antes de irse.',
        'Esa noche encendió la luz sin permiso. No hubo ceremonia: giró la manivela, oyó el chasquido de la corona y vio cómo el haz se abría sobre el agua en una línea blanca que iba a morir a ninguna parte. A las dos de la mañana, una barca que no debía estar allí viró hacia el puerto siguiendo esa línea como quien sigue un hilo en la oscuridad.',
        'Al día siguiente le preguntaron quién había encendido el faro. Mateo dijo que el viento. Era una respuesta tan mala que el alguacil se rió y se fue, y esa risa, más que el permiso, fue lo que le permitió volver a subir cada noche durante los dos meses siguientes.',
        'Aprendió el ritmo del mecanismo: cuarenta segundos de luz, cuatro de sombra, otra vez. Aprendió a distinguir el ruido de la marea alta del de la resaca contra las rocas. Aprendió también que la soledad de un faro no es silencio, sino una conversación con cosas que no contestan.',
        'En noviembre llegó la primera carta sin remitente. Estaba dentro del buzón de hierro que nadie vaciaba desde el verano, y decía solamente: «Gracias por la luz del martes». Mateo la leyó cuatro veces y no supo qué martes. Guardó el papel entre las páginas del cuaderno y subió a encender.',
      ],
    },
    {
      title: 'II. Cartas sin remitente',
      paragraphs: [
        'Las cartas empezaron a llegar con regularidad de marea: una cada dos o tres semanas, siempre sin remitente, siempre con letra pequeña y apurada, como si quien escribía lo hiciera de pie y con el viento en contra.',
        '«Gracias por la luz del martes». «Mi padre decía que el faro era un reloj que se había cansado de dar la hora». «¿Usted también cuenta los peldaños?». Mateo contestó la cuarta, sin saber a quién: dejó una nota en el buzón con la palabra «sí» y la fecha, y a la semana encontró una respuesta que decía: «Entonces no está loco».',
        'En el pueblo, la gente había empezado a hablar del faro con naturalidad, como se habla de una persona mayor que vuelve a salir a la puerta. La panadera le guardaba el pan de la tarde; el alguacil le pidió, sin mirarlo, que revisara el mecanismo antes del invierno. Nadie volvió a mencionar permisos.',
        'Mateo escribió en su cuaderno: «Un faro no sirve para alumbrar el mar. Sirve para que alguien sepa que hay una orilla». Después tachó la frase, porque le pareció demasiado bonita para ser cierta, y la volvió a escribir debajo sin tachar nada.',
        'La última carta de noviembre no pedía nada. Decía: «El martes que viene voy a pasar cerca. Si la luz está encendida, voy a saber que llegué».',
      ],
    },
    {
      title: 'III. La marea de noviembre',
      paragraphs: [
        'El martes amaneció con ese gris que no es niebla sino paciencia. Mateo limpió el cristal del faro, revisó el aceite, subió los ciento cuarenta y dos peldaños, y a las seis de la tarde encendió la luz con veinte minutos de adelanto.',
        'El temporal entró por el suroeste. Las olas golpeaban la base con un ritmo que él ya conocía y que, esa noche, le pareció distinto: más lento, más hondo, como si el mar estuviera contando algo. A las diez se cortó la luz del pueblo y el faro siguió girando con la reserva de la batería vieja, y por un momento la costa entera fue solamente una línea de sombra y un haz blanco.',
        'A las once y cuarto vio la barca. Venía de fuera, contra la marea, con las luces apagadas y una sola persona a bordo. No hizo señales. Pasó despacio frente a las rocas, tan cerca que Mateo pudo ver el abrigo oscuro y la mano levantada, y después viró hacia el puerto siguiendo el haz como quien sigue un hilo.',
        'Al día siguiente no había nadie nuevo en el pueblo. El buzón de hierro estaba vacío; el cuaderno, abierto en la página de la frase tachada. Mateo subió a apagar la luz a las siete de la mañana, contó los ciento cuarenta y dos peldaños y se quedó un rato en la puerta, mirando cómo la marea borraba las huellas de la noche.',
        'Esa tarde escribió una carta, la primera con remitente, y la dejó en el buzón. Decía: «La luz va a estar encendida todos los martes. Y los demás días también».',
      ],
    },
  ],
};

function buildEpub(book) {
  const dir = path.join(TMP, 'epub');
  fs.rmSync(dir, {recursive: true, force: true});
  fs.mkdirSync(path.join(dir, 'META-INF'), {recursive: true});
  fs.mkdirSync(path.join(dir, 'OEBPS'), {recursive: true});

  fs.writeFileSync(path.join(dir, 'mimetype'), 'application/epub+zip');
  fs.writeFileSync(
    path.join(dir, 'META-INF', 'container.xml'),
    `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`
  );

  const manifest = book.chapters
    .map((_, i) => `    <item id="ch${i + 1}" href="ch${i + 1}.xhtml" media-type="application/xhtml+xml"/>`)
    .join('\n');
  const spine = book.chapters.map((_, i) => `    <itemref idref="ch${i + 1}"/>`).join('\n');

  fs.writeFileSync(
    path.join(dir, 'OEBPS', 'content.opf'),
    `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>${book.title}</dc:title>
    <dc:creator>${book.author}</dc:creator>
    <dc:language>es</dc:language>
    <dc:identifier id="bookid">urn:uuid:6c1f0f52-7c1a-4d9b-9f4e-1a2b3c4d5e6f</dc:identifier>
  </metadata>
  <manifest>
${manifest}
  </manifest>
  <spine>
${spine}
  </spine>
</package>
`
  );

  book.chapters.forEach((chapter, i) => {
    const body = chapter.paragraphs.map((p) => `    <p>${p}</p>`).join('\n');
    fs.writeFileSync(
      path.join(dir, 'OEBPS', `ch${i + 1}.xhtml`),
      `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="es" lang="es">
  <head>
    <meta charset="utf-8"/>
    <title>${chapter.title}</title>
  </head>
  <body>
    <h1>${chapter.title}</h1>
${body}
  </body>
</html>
`
    );
  });

  const out = path.join(HERE, book.file);
  fs.rmSync(out, {force: true});
  // El mimetype va primero y sin comprimir, como pide el formato EPUB.
  execFileSync('zip', ['-X', '-0', '-q', out, 'mimetype'], {cwd: dir});
  execFileSync('zip', ['-X', '-q', '-r', out, 'META-INF', 'OEBPS'], {cwd: dir});
  return out;
}

// ── Cómics (CBZ) ────────────────────────────────────────────────────────────

const COMICS = [
  {
    file: 'La casa de los relojes.cbz',
    title: 'La casa de los relojes',
    byline: 'Cuaderno de tinta y sombra',
    ink: '#161a33',
    paper: '#e7dfcc',
    accent: '#c8791f',
    motif: 'relojes',
  },
  {
    file: 'El mapa de las mareas.cbz',
    title: 'El mapa de las mareas',
    byline: 'Derrotero en cuatro estampas',
    ink: '#0f3a3d',
    paper: '#e3e6dc',
    accent: '#2f7f78',
    motif: 'olas',
  },
  {
    file: 'Cuaderno de invierno.cbz',
    title: 'Cuaderno de invierno',
    byline: 'Páginas de un mes corto',
    ink: '#201c1a',
    paper: '#ece4d6',
    accent: '#9a3f2b',
    motif: 'montanas',
  },
];

const PAGE_W = 760;
const PAGE_H = 1064;
const PAGES_PER_COMIC = 4;

function fontFace(name, file) {
  const data = fs.readFileSync(path.join(FONTS, file)).toString('base64');
  return `@font-face{font-family:'${name}';src:url(data:font/ttf;base64,${data}) format('truetype');}`;
}

function art(motif, ink, accent, seed) {
  if (motif === 'relojes') {
    const rings = Array.from({length: 5}, (_, i) => {
      const r = 60 + i * 46 + seed * 7;
      return `<circle cx="${PAGE_W * 0.5}" cy="${PAGE_H * 0.46}" r="${r}" fill="none" stroke="${accent}" stroke-width="${3 + i}" opacity="${0.72 - i * 0.1}"/>`;
    }).join('');
    const hands = `<line x1="${PAGE_W * 0.5}" y1="${PAGE_H * 0.46}" x2="${PAGE_W * 0.5 + 90}" y2="${PAGE_H * 0.46 - 130}" stroke="${accent}" stroke-width="9" stroke-linecap="round"/>
      <line x1="${PAGE_W * 0.5}" y1="${PAGE_H * 0.46}" x2="${PAGE_W * 0.5 - 40}" y2="${PAGE_H * 0.46 + 165}" stroke="${ink}" stroke-width="6" stroke-linecap="round" opacity="0.5"/>`;
    return `${rings}${hands}`;
  }
  if (motif === 'olas') {
    const lines = Array.from({length: 11}, (_, i) => {
      const y = PAGE_H * 0.3 + i * 46;
      return `<path d="M-40 ${y} Q ${PAGE_W * 0.25} ${y - 38 + (i % 3) * 12} ${PAGE_W * 0.5} ${y} T ${PAGE_W + 40} ${y}" fill="none" stroke="${i % 4 === 0 ? accent : ink}" stroke-width="${i % 4 === 0 ? 7 : 3}" opacity="${i % 4 === 0 ? 0.85 : 0.25}"/>`;
    }).join('');
    const compass = `<circle cx="${PAGE_W * 0.74}" cy="${PAGE_H * 0.19}" r="86" fill="none" stroke="${accent}" stroke-width="5" opacity="0.8"/>
      <path d="M ${PAGE_W * 0.74} ${PAGE_H * 0.19 - 70} L ${PAGE_W * 0.74 + 26} ${PAGE_H * 0.19 + 40} L ${PAGE_W * 0.74} ${PAGE_H * 0.19 + 10} Z" fill="${accent}" opacity="0.8"/>`;
    return `${lines}${compass}`;
  }
  const ridge = (y, fill, opacity) =>
    `<path d="M-40 ${PAGE_H} L-40 ${y} L ${PAGE_W * 0.22} ${y - 120} L ${PAGE_W * 0.44} ${y + 40} L ${PAGE_W * 0.66} ${y - 90} L ${PAGE_W + 40} ${y + 60} L ${PAGE_W + 40} ${PAGE_H} Z" fill="${fill}" opacity="${opacity}"/>`;
  return `${ridge(PAGE_H * 0.52, ink, 0.18)}${ridge(PAGE_H * 0.62, ink, 0.32)}${ridge(PAGE_H * 0.74, ink, 0.55)}
    <circle cx="${PAGE_W * 0.68}" cy="${PAGE_H * 0.26}" r="58" fill="${accent}" opacity="0.9"/>`;
}

function captionText(motif, page) {
  const captions = {
    relojes: ['El reloj de la entrada marcaba las cuatro', 'Nadie en la casa daba la hora', 'Las paredes guardaban el tic', 'Afuera, el día seguía su curso'],
    olas: ['La marea dibujaba el mapa', 'Cada bajamar dejaba una línea nueva', 'El derrotero cabía en la mano', 'Al norte, sólo agua'],
    montanas: ['El invierno llegó sin aviso', 'La nieve cubrió el camino viejo', 'Sólo quedó el humo de la casa', 'Y un mes corto por delante'],
  };
  return captions[motif][page % 4];
}

function comicHtml(comic, page) {
  const isCover = page === 0;
  const headline = isCover ? comic.title : captionText(comic.motif, page);
  const heading = isCover
    ? `<h1 style="font-size:74px;line-height:0.98;margin:0">${comic.title}</h1>
       <div style="font-family:'Sans';font-size:22px;letter-spacing:0.16em;text-transform:uppercase;margin-top:26px;color:${comic.ink};opacity:0.62">${comic.byline}</div>`
    : `<div style="font-family:'Sans';font-size:30px;line-height:1.3;max-width:78%;color:${comic.ink}">${headline}</div>`;
  return `<!doctype html>
<html><head><meta charset="utf-8"/>
<style>
  ${fontFace('Serif', 'fraunces-700.ttf')}
  ${fontFace('Sans', 'plus-jakarta-sans-400.ttf')}
  * { box-sizing: border-box; }
  html, body { margin: 0; width: ${PAGE_W}px; height: ${PAGE_H}px; }
  body {
    background: ${comic.paper};
    color: ${comic.ink};
    font-family: 'Serif', Georgia, serif;
    display: flex;
    flex-direction: column;
    justify-content: ${isCover ? 'flex-end' : 'flex-start'};
    padding: ${isCover ? '0 56px 74px' : '64px 56px 74px'};
    position: relative;
    overflow: hidden;
  }
  .art { position: absolute; inset: 0; }
  .text { position: relative; }
  .rule { height: 6px; width: 96px; background: ${comic.accent}; margin-bottom: 28px; }
  .folio { position: absolute; right: 56px; bottom: 34px; font-family: 'Sans'; font-size: 18px; letter-spacing: 0.22em; opacity: 0.5; }
</style></head>
<body>
  <svg class="art" viewBox="0 0 ${PAGE_W} ${PAGE_H}" xmlns="http://www.w3.org/2000/svg">
    <rect width="${PAGE_W}" height="${PAGE_H}" fill="${comic.paper}"/>
    ${art(comic.motif, comic.ink, comic.accent, page)}
  </svg>
  <div class="text">
    ${isCover ? `<div class="rule"></div>` : ''}
    ${heading}
  </div>
  <div class="folio">${String(page + 1).padStart(2, '0')}</div>
</body></html>`;
}

async function buildComic(browser, comic) {
  const dir = path.join(TMP, 'cbz', path.basename(comic.file, '.cbz'));
  fs.rmSync(dir, {recursive: true, force: true});
  fs.mkdirSync(dir, {recursive: true});

  const page = await browser.newPage({viewport: {width: PAGE_W, height: PAGE_H}, deviceScaleFactor: 1});
  for (let i = 0; i < PAGES_PER_COMIC; i += 1) {
    await page.setContent(comicHtml(comic, i), {waitUntil: 'load'});
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: path.join(dir, `${String(i + 1).padStart(2, '0')}.jpg`),
      type: 'jpeg',
      quality: 82,
    });
  }
  await page.close();

  const out = path.join(HERE, comic.file);
  fs.rmSync(out, {force: true});
  execFileSync('zip', ['-X', '-q', '-j', out, ...fs.readdirSync(dir).sort().map((name) => path.join(dir, name))]);
  return out;
}

// ── Ejecución ───────────────────────────────────────────────────────────────

fs.rmSync(TMP, {recursive: true, force: true});
fs.mkdirSync(TMP, {recursive: true});

const epub = buildEpub(BOOK);
console.log('→', path.basename(epub), (fs.statSync(epub).size / 1024).toFixed(0), 'KB');

const browser = await chromium.launch();
try {
  for (const comic of COMICS) {
    const file = await buildComic(browser, comic);
    console.log('→', path.basename(file), (fs.statSync(file).size / 1024).toFixed(0), 'KB');
  }
} finally {
  await browser.close();
}

fs.rmSync(TMP, {recursive: true, force: true});
