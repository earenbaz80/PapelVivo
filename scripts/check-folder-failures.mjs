#!/usr/bin/env bun
/**
 * Comprueba el detalle de los libros que no se pudieron importar.
 *
 *   bun scripts/check-folder-failures.mjs
 *
 * Antes sólo se contaban. Ahora cada libro que falla viaja con su nombre y su
 * motivo (supera el tope, no se pudo leer, sin permiso, dañado), para poder
 * mostrarlo y ofrecer el selector de archivos sueltos. Aquí se ejercita el
 * mapeo de los códigos del plugin y que un fallo no frene al resto.
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {readNativeBooks} from '../src/utils/libraryFolderNative.ts';

const PLUGIN_SOURCE = fileURLToPath(
  new URL('../android/app/src/main/java/com/papelvivo/app/LibraryFolderPlugin.java', import.meta.url)
);
const TRANSLATIONS = fileURLToPath(new URL('../src/i18n/translations.ts', import.meta.url));

const problems = [];
const check = (label, condition, detail = '') => {
  const line = detail ? `${label} (${detail})` : label;
  if (condition) console.log(`✔ ${line}`);
  else problems.push(line);
};

const book = (path) => ({name: path.split('/').pop(), path, uri: `content://x/${path}`});

/** El plugin rechaza con `call.reject(mensaje, CODIGO)`: eso llega como `.code`. */
const rejected = (code) => Object.assign(new Error('rechazado'), code ? {code} : {});

function bridge({fails = {}, body = 'ok'} = {}) {
  const copied = [];
  const plugin = {
    async pickDirectory() {},
    async pickBooks() {},
    async listBooks() {},
    async copyToCache({uri, relativePath}) {
      if (uri in fails) throw rejected(fails[uri]);
      copied.push(relativePath);
      return {path: `/cache/${relativePath}`, relativePath};
    },
    async readCachedChunk({offset}) {
      return {data: Buffer.from(body).toString('base64'), nextOffset: offset + body.length, done: true};
    },
    async deleteCachedBook() {},
  };
  return {plugin, copied};
}

const originalFetch = globalThis.fetch;
globalThis.fetch = async () => {
  throw new Error('sin ruta local');
};

// 1. Cada código del plugin tiene su motivo.
{
  const cases = [
    ['TOO_LARGE', 'too-large'],
    ['NO_PERMISSION', 'no-permission'],
    ['READ_FAILED', 'unreadable'],
    ['COPY_FAILED', 'unreadable'],
    ['OPEN_FAILED', 'unreadable'],
    ['ALGO_RARO', 'unknown'],
    [undefined, 'unknown'],
  ];
  for (const [code, expected] of cases) {
    const item = book(`libros/${code ?? 'sin-codigo'}.cbz`);
    const {plugin} = bridge({fails: {[item.uri]: code}});
    const {failures} = await readNativeBooks([item], plugin);
    check(
      `código ${code ?? '(sin código)'} → ${expected}`,
      failures.length === 1 && failures[0].reason === expected,
      failures[0]?.reason ?? 'sin fallo'
    );
  }
}

// 2. Se informan nombre y ruta, no sólo el motivo.
{
  const item = book('comics/enorme.cbz');
  const {plugin} = bridge({fails: {[item.uri]: 'TOO_LARGE'}});
  const {failures} = await readNativeBooks([item], plugin);
  check('el fallo lleva el nombre', failures[0]?.name === 'enorme.cbz', failures[0]?.name);
  check('el fallo lleva la ruta', failures[0]?.path === 'comics/enorme.cbz', failures[0]?.path);
}

// 3. Un fallo no frena al resto, y los conteos cuadran.
{
  const ok1 = book('comics/01.cbz');
  const big = book('comics/enorme.cbz');
  const broken = book('libros/roto.epub');
  const denied = book('libros/ajeno.pdf');
  const {plugin, copied} = bridge({
    fails: {[big.uri]: 'TOO_LARGE', [broken.uri]: 'READ_FAILED', [denied.uri]: 'NO_PERMISSION'},
  });
  const {files, skipped, failures} = await readNativeBooks([ok1, big, broken, denied], plugin);
  check('se importa el que sí se puede', files.length === 1 && copied.length === 1);
  check('el conteo de omitidos sigue existiendo', skipped === 3, `${skipped}`);
  check('se detallan los tres fallos', failures.length === 3, `${failures.length}`);
  check(
    'cada fallo conserva su motivo',
    failures.map((item) => item.reason).join(',') === 'too-large,unreadable,no-permission',
    failures.map((item) => item.reason).join(',')
  );
  check(
    'el orden del listado se respeta',
    failures.map((item) => item.name).join(',') === 'enorme.cbz,roto.epub,ajeno.pdf',
    failures.map((item) => item.name).join(',')
  );
}

// 4. Sin fallos, la lista viene vacía y el flujo es el de siempre.
{
  const {plugin} = bridge();
  const {files, skipped, failures} = await readNativeBooks([book('comics/01.cbz')], plugin);
  check('sin fallos: un libro y ninguna queja', files.length === 1 && skipped === 0 && failures.length === 0);
}

globalThis.fetch = originalFetch;

// 5. El plugin distingue el permiso del archivo ilegible.
{
  const source = fs.readFileSync(PLUGIN_SOURCE, 'utf8');
  check('plugin: rechaza con NO_PERMISSION al faltar el permiso', /"NO_PERMISSION"/.test(source));
  check(
    'plugin: NO_PERMISSION va antes del catch general',
    source.indexOf('SecurityException') > 0 && source.indexOf('SecurityException') < source.indexOf('"COPY_FAILED"')
  );
}

// 6. Los siete textos nuevos están en los seis idiomas.
{
  const source = fs.readFileSync(TRANSLATIONS, 'utf8');
  const keys = [
    'libraryFolderFailedTitle',
    'libraryFolderFailTooLarge',
    'libraryFolderFailUnreadable',
    'libraryFolderFailNoPermission',
    'libraryFolderFailDamaged',
    'libraryFolderFailUnknown',
    'libraryFolderPickFailed',
  ];
  for (const key of keys) {
    const count = (source.match(new RegExp(`^\\s+${key}:`, 'gm')) ?? []).length;
    // Una en la interfaz de tipos y una por idioma.
    check(`${key}: declarada y traducida a seis idiomas`, count === 7, `${count} apariciones`);
  }
}

if (problems.length > 0) {
  console.error(`\n${problems.length} comprobación(es) fallida(s):`);
  for (const problem of problems) console.error(`  ✖ ${problem}`);
  process.exit(1);
}

console.log('\nFallos de importación: cada libro con su motivo, en los seis idiomas.');
