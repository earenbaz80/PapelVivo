#!/usr/bin/env bun
/**
 * Ejercita `readNativeBooks` con un puente nativo falso.
 *
 *   bun scripts/check-native-import.mjs
 *
 * Cubre las cuatro cosas que no se pueden probar sin un teléfono:
 *
 *  1. lectura por `convertFileSrc` (la vía normal, sin pasar por el puente),
 *  2. respaldo por bloques cuando esa vía falla,
 *  3. tope de 64 MB: el plugin rechaza, el libro se omite,
 *  4. conteo de omitidos, sin que un fallo frene a los demás libros.
 *
 * El tope vive en el plugin de Android, así que además se comprueba en su
 * fuente que siga declarado y aplicado al copiar y al leer por bloques.
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {readNativeBooks} from '../src/utils/libraryFolderNative.ts';

const PLUGIN_SOURCE = fileURLToPath(
  new URL('../android/app/src/main/java/com/papelvivo/app/LibraryFolderPlugin.java', import.meta.url)
);

const problems = [];
const check = (label, condition, detail = '') => {
  const line = detail ? `${label} (${detail})` : label;
  if (condition) console.log(`✔ ${line}`);
  else problems.push(line);
};

const base64 = (text) => Buffer.from(text, 'utf8').toString('base64');

/**
 * Puente falso. `refuse` simula lo que hace el plugin de verdad: rechazar los
 * libros que superan el tope o que no se pueden leer.
 */
function makeBridge({urlBody = null, chunkText = '', chunkSize = 4, stuck = false, refuse = {}} = {}) {
  const calls = {copied: [], chunks: [], deleted: []};
  const plugin = {
    async pickDirectory() {
      throw new Error('no se usa');
    },
    async pickBooks() {
      throw new Error('no se usa');
    },
    async listBooks() {
      throw new Error('no se usa');
    },
    async copyToCache({uri, relativePath}) {
      if (refuse[uri]) throw new Error(refuse[uri]);
      calls.copied.push(relativePath);
      return {path: `/cache/${relativePath.replace('/', '_')}`, relativePath};
    },
    async readCachedChunk({offset}) {
      calls.chunks.push(offset);
      if (stuck) return {data: '', nextOffset: offset, done: false};
      const slice = chunkText.slice(offset, offset + chunkSize);
      return {
        data: slice ? base64(slice) : '',
        nextOffset: offset + slice.length,
        done: offset + slice.length >= chunkText.length,
      };
    },
    async deleteCachedBook({path}) {
      calls.deleted.push(path);
    },
  };
  return {plugin, calls};
}

/** `fetch` falso: o devuelve el contenido, o falla como una ruta local inaccesible. */
function stubFetch(body) {
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    if (body === null) throw new Error('ruta local inaccesible');
    return new Response(new TextEncoder().encode(body), {status: 200});
  };
  return () => {
    globalThis.fetch = original;
  };
}

const book = (name, path) => ({name, path, uri: `content://tree/${path}`});

// 1. Lectura por la ruta local: el contenido llega entero y no se pide ni un bloque.
{
  const {plugin, calls} = makeBridge({urlBody: 'ABCDEFGHIJ'});
  const restore = stubFetch('ABCDEFGHIJ');
  const {files, skipped} = await readNativeBooks([book('01.cbz', 'comics/01.cbz')], plugin);
  restore();
  check('vía URL: un libro leído', files.length === 1 && skipped === 0, `${files.length}/${skipped}`);
  check('vía URL: el contenido es el del archivo', (await files[0]?.text()) === 'ABCDEFGHIJ');
  check('vía URL: no se pidieron bloques', calls.chunks.length === 0, `${calls.chunks.length} bloques`);
  check('vía URL: se pasó la ruta relativa al plugin', calls.copied[0] === 'comics/01.cbz', calls.copied[0]);
  check('vía URL: se borró la copia en caché', calls.deleted.length === 1, calls.deleted.join(' '));
}

// 2. Respaldo: si la ruta local falla, el libro se arma con bloques de 1 MB.
{
  const {plugin, calls} = makeBridge({chunkText: '0123456789', chunkSize: 4});
  const restore = stubFetch(null);
  const {files, skipped} = await readNativeBooks([book('02.cbz', 'comics/02.cbz')], plugin);
  restore();
  check('respaldo: un libro leído', files.length === 1 && skipped === 0, `${files.length}/${skipped}`);
  check('respaldo: el contenido es la unión de los bloques', (await files[0]?.text()) === '0123456789');
  check('respaldo: se pidieron los tres bloques', calls.chunks.join(',') === '0,4,8', calls.chunks.join(','));
  check('respaldo: se borró la copia en caché', calls.deleted.length === 1);
}

// 3. Tope: el plugin rechaza por tamaño y el libro cuenta como omitido.
{
  const big = book('enorme.cbz', 'comics/enorme.cbz');
  const {plugin, calls} = makeBridge({refuse: {[big.uri]: 'TOO_LARGE'}});
  const restore = stubFetch('x');
  const {files, skipped} = await readNativeBooks([big], plugin);
  restore();
  check('tope: no se importa nada', files.length === 0, `${files.length} libros`);
  check('tope: cuenta como omitido', skipped === 1, `${skipped} omitidos`);
  check('tope: no se pide ningún bloque', calls.chunks.length === 0);
  check('tope: no hay copia que borrar', calls.deleted.length === 0);
}

// 4. Un libro que falla no frena al resto, y los omitidos se suman.
{
  const ok1 = book('01.cbz', 'comics/01.cbz');
  const ok2 = book('01.cbz', 'novelas/01.cbz');
  const big = book('enorme.cbz', 'comics/enorme.cbz');
  const broken = book('roto.epub', 'libros/roto.epub');
  const {plugin, calls} = makeBridge({
    chunkText: 'abc',
    refuse: {[big.uri]: 'TOO_LARGE', [broken.uri]: 'READ_FAILED'},
  });
  const restore = stubFetch(null);
  const {files, skipped} = await readNativeBooks([ok1, big, ok2, broken], plugin);
  restore();
  check('mezcla: se importan los dos buenos', files.length === 2, `${files.length} libros`);
  check('mezcla: los dos omitidos se cuentan', skipped === 2, `${skipped} omitidos`);
  check(
    'mezcla: los homónimos conservan rutas distintas',
    files.map((file) => file.webkitRelativePath).join('|') === 'comics/01.cbz|novelas/01.cbz',
    files.map((file) => file.webkitRelativePath).join('|')
  );
  check('mezcla: sólo se borra lo que se copió', calls.deleted.length === 2, `${calls.deleted.length}`);
}

// 5. Un bloque que no avanza no cuelga la importación: se omite.
{
  const {plugin} = makeBridge({stuck: true});
  const restore = stubFetch(null);
  const {files, skipped} = await readNativeBooks([book('03.cbz', 'comics/03.cbz')], plugin);
  restore();
  check('bloque atascado: no devuelve archivo', files.length === 0);
  check('bloque atascado: cuenta como omitido', skipped === 1, `${skipped}`);
}

// 6. El tope sigue en la fuente del plugin: declarado y aplicado en los dos caminos.
{
  const source = fs.readFileSync(PLUGIN_SOURCE, 'utf8');
  check(
    'plugin: el tope declarado es 64 MB',
    /MAX_BOOK_BYTES = 64L \* 1024 \* 1024/.test(source)
  );
  check('plugin: el tope se aplica al copiar', /copied > MAX_BOOK_BYTES/.test(source));
  check('plugin: el tope se aplica al leer por bloques', /size > MAX_BOOK_BYTES/.test(source));
}

if (problems.length > 0) {
  console.error(`\n${problems.length} comprobación(es) fallida(s):`);
  for (const problem of problems) console.error(`  ✖ ${problem}`);
  process.exit(1);
}

console.log('\nImportación nativa: URL, respaldo por bloques, tope y omitidos en orden.');
