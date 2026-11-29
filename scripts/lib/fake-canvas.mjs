/**
 * Canvas falso para que el verificador de paginado mida de verdad sin navegador.
 *
 * El paginador mide el texto con `canvas.measureText`, así que en Bun caía a la
 * estimación por caracteres (0,54 × cuerpo), que inventa páginas: a 320×516 con
 * 32 px daba 39 donde el lector da 28. Acá se instala un `document` mínimo con
 * un canvas que devuelve anchos desde una tabla fija, y una sonda de scroll que
 * informa la barra que usa el lector (15 px en Chromium con `scrollbar-gutter`
 * estable), de modo que la composición sale igual que en el DOM.
 *
 * Las tablas son el avance real de cada familia a 1 em, en milésimas, medido con
 * `measureText` en Chromium sobre esta app (orden en `ORDER`): Lora, Fraunces,
 * Plus Jakarta Sans y Atkinson Hyperlegible. Alcanzan para anchos y cortes de
 * línea; no modelan kerning ni ligaduras, que el canvas del navegador tampoco le
 * cuenta al paginador.
 *
 * Por eso el conteo no da idéntico al navegador, y no hace falta que lo dé: sin
 * kerning ni ligaduras hay palabras que entran donde Chromium las manda al
 * renglón siguiente. En la auditoría de `check-pagination` la diferencia es de
 * una página en 3 de 48 maquetaciones (347 contra 344), **siempre de más**: el
 * falso corta después, no antes. Esa tolerancia la acota el chequeo con dos
 * reglas —hasta una página por maquetación y nunca por debajo del navegador— y
 * falla fuera de ellas. Un corrimiento que afecte a todas las maquetaciones por
 * igual no las rompe: se informa con su total en cada corrida, sin veredicto,
 * porque el tope por cantidad que hubo antes dependía del tamaño de la auditoría.
 * Las tablas no se retocan para igualar, porque cada geometría pediría una
 * corrección distinta (entre 0,5 % y 3,5 % del avance) y el resultado quedaría
 * atado a la versión de Chrome con la que se midió.
 */

const ORDER =
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,;:!?¿¡\"'()[]«»—–·…+%&/@#-";

const ADVANCES = {
  lora: '516,582,532,598,542,338,553,599,281,261,537,272,894,607,585,597,576,433,463,387,597,505,801,530,528,511,626,622,699,745,622,548,761,780,335,373,683,578,918,762,794,606,796,628,567,640,752,653,995,649,634,610,621,364,537,557,542,545,578,461,562,578,263,246,253,263,250,266,474,467,243,346,208,305,305,359,359,530,530,841,590,250,786,530,870,695,690,796,830,489',
  fraunces:
    '541,591,508,604,521,366,558,621,301,301,594,304,936,621,583,606,592,451,467,363,606,549,810,529,553,474,712,677,696,781,646,595,757,828,381,469,758,614,898,776,794,664,794,714,589,674,743,701,1031,722,681,636,648,448,594,539,595,565,592,506,581,596,224,242,252,259,248,308,495,471,301,335,157,345,345,326,330,554,554,818,515,273,846,556,738,743,491,884,648,415',
  jakarta:
    '572,667,600,667,615,393,662,573,229,229,548,229,908,573,655,667,667,338,509,388,573,517,797,487,536,449,652,693,781,742,612,581,821,736,256,383,654,531,836,736,878,643,878,641,646,512,700,652,984,597,623,584,732,371,600,609,630,616,597,543,628,597,170,286,270,306,286,282,499,499,282,395,245,295,295,315,315,540,540,898,568,286,686,606,974,734,429,929,790,498',
  atkinson:
    '526,566,500,564,539,311,560,546,278,254,490,239,841,546,552,566,576,340,471,324,536,441,654,461,429,460,626,619,656,673,567,548,710,690,414,510,627,539,820,689,727,601,753,618,596,558,690,589,840,623,595,607,648,402,549,574,614,583,598,510,615,598,280,205,205,205,205,281,520,520,281,301,160,300,300,315,315,562,562,800,480,235,696,602,927,705,377,780,655,368',
};

const TABLES = Object.fromEntries(
  Object.entries(ADVANCES).map(([family, csv]) => {
    const values = csv.split(',').map(Number);
    const table = new Map();
    [...ORDER].forEach((char, index) => table.set(char, (values[index] ?? 500) / 1000));
    return [family, table];
  })
);

/**
 * Lo que cambia el peso y la cursiva en el avance de cada familia, medido con
 * `measureText` en Chromium a 32 px sobre una línea de titulares. El paginador
 * compone tres fuentes: cuerpo, título en 700 y cita en cursiva.
 */
const STYLE_FACTORS = {
  lora: { bold: 1.0238, italic: 0.9708 },
  fraunces: { bold: 1.0634, italic: 0.9423 },
  jakarta: { bold: 1.0274, italic: 1.0029 },
  atkinson: { bold: 1.0788, italic: 1.0021 },
};

/** Cómo aparece cada familia en el `font` del canvas (`cssFont` de la app). */
const FAMILY_BY_NAME = {
  lora: 'lora',
  fraunces: 'fraunces',
  'plus jakarta sans': 'jakarta',
  'atkinson hyperlegible': 'atkinson',
};

/** Variables CSS que resuelve `resolveFontFamily`; mismas que `src/index.css`. */
const CSS_FONTS = {
  '--font-serif-classic': "'Lora', Georgia, serif",
  '--font-serif-editorial': "'Fraunces', Georgia, serif",
  '--font-ui': "'Plus Jakarta Sans', system-ui, sans-serif",
  '--font-dyslexic': "'Atkinson Hyperlegible', system-ui, sans-serif",
};

function parseFont(font) {
  const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 16);
  const afterSize = font.slice(font.indexOf('px') + 2).trim();
  const first = afterSize.split(',')[0].replace(/["']/g, '').trim().toLowerCase();
  const family = FAMILY_BY_NAME[first] ?? 'lora';
  const style = font.slice(0, font.indexOf('px'));
  const bold = /(^|\s)(bold|[6-9]00)(\s|$)/.test(style);
  const italic = /(italic|oblique)/.test(style);
  const factors = STYLE_FACTORS[family] ?? STYLE_FACTORS.lora;
  return { size, family, factor: (bold ? factors.bold : 1) * (italic ? factors.italic : 1) };
}

/**
 * Instala el `document` falso. Devuelve el control para sacarlo: el verificador
 * lo pone antes de auditar y lo quita después, para no dejar el global armado.
 */
export function installFakeCanvas({ gutter = 15 } = {}) {
  const previous = {
    document: globalThis.document,
    getComputedStyle: globalThis.getComputedStyle,
  };

  const context = {
    font: '16px serif',
    measureText(text) {
      const { size, family, factor } = parseFont(this.font);
      const table = TABLES[family] ?? TABLES.lora;
      let em = 0;
      for (const char of String(text)) {
        // Los acentos y demás signos compuestos no están en la tabla: se mide la
        // letra base, que es lo que hace el avance real.
        const base = char.normalize('NFD')[0];
        em += table.get(char) ?? table.get(base) ?? 0.5;
      }
      return { width: em * size * factor };
    },
  };

  globalThis.document = {
    documentElement: {},
    body: { appendChild() {} },
    createElement(tag) {
      if (tag === 'canvas') return { getContext: () => context };
      // Sonda de la barra de scroll: `offsetWidth - clientWidth` da el ancho.
      return { style: {}, offsetWidth: 100, clientWidth: 100 - gutter, remove() {} };
    },
  };
  globalThis.getComputedStyle = () => ({
    getPropertyValue: (name) => CSS_FONTS[name] ?? '',
  });

  return {
    gutter,
    uninstall() {
      if (previous.document === undefined) delete globalThis.document;
      else globalThis.document = previous.document;
      if (previous.getComputedStyle === undefined) delete globalThis.getComputedStyle;
      else globalThis.getComputedStyle = previous.getComputedStyle;
    },
  };
}
