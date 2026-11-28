#!/usr/bin/env bun
/**
 * Comprueba la relectura incremental de la carpeta.
 *
 *   bun scripts/check-folder-reread.mjs
 *
 * La regla: un libro que ya está en la biblioteca con el mismo tamaño y la
 * misma fecha de modificación no se vuelve a copiar ni a parsear. Aquí se
 * ejercita la decisión (el índice) y su efecto sobre la importación, con un
 * puente nativo falso que cuenta cuántas copias se pidieron.
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {
  fingerprintOf,
  forgetBooks,
  indexKey,
  isUnchanged,
  pendingBooks,
  rememberBooks,
} from '../src/utils/libraryIndex.ts';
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

const FOLDER = 'Mi biblioteca';
const book = (path, size, modified) => ({name: path.split('/').pop(), path, size, modified, uri: `content://x/${path}`});

const index = rememberBooks({}, [
  fingerprintOf(FOLDER, book('comics/01.cbz', 1000, 1_700_000_000_000)),
  fingerprintOf(FOLDER, book('novelas/02.epub', 2000, 1_700_000_100_000)),
]);
const entry = (path) => index[indexKey(FOLDER, path)];

// 1. La decisión, caso por caso.
check('sin entrada previa: se importa', !isUnchanged(undefined, book('nuevo.cbz', 10, 1)));
check(
  'mismo tamaño y fecha: se saltea',
  isUnchanged(entry('comics/01.cbz'), book('comics/01.cbz', 1000, 1_700_000_000_000))
);
check(
  'tamaño distinto: se importa',
  !isUnchanged(entry('comics/01.cbz'), book('comics/01.cbz', 1001, 1_700_000_000_000))
);
check(
  'fecha distinta con el mismo tamaño: se importa (se reescribió el archivo)',
  !isUnchanged(entry('comics/01.cbz'), book('comics/01.cbz', 1000, 1_700_000_500_000))
);
check(
  'proveedor sin fecha, mismo tamaño: se saltea',
  isUnchanged(entry('comics/01.cbz'), book('comics/01.cbz', 1000, 0))
);
check(
  'proveedor sin tamaño: nunca se saltea',
  !isUnchanged(entry('comics/01.cbz'), book('comics/01.cbz', -1, 1_700_000_000_000))
);
check(
  'una entrada con tamaño desconocido tampoco saltea',
  !isUnchanged({...entry('comics/01.cbz'), size: -1}, book('comics/01.cbz', 1000, 1_700_000_000_000))
);
check(
  'el mismo path en otra carpeta no colisiona',
  indexKey('A', '01.cbz') !== indexKey('B', '01.cbz'),
  `${indexKey('A', '01.cbz')} / ${indexKey('B', '01.cbz')}`
);

// 2. Qué queda pendiente al releer la carpeta.
const rescan = [
  book('comics/01.cbz', 1000, 1_700_000_000_000), // igual
  book('novelas/02.epub', 2000, 1_700_000_900_000), // cambió
  book('comics/03.cbz', 3000, 1_700_000_200_000), // nuevo
];
const pending = pendingBooks(FOLDER, rescan, index);
check(
  'relectura: queda pendiente sólo lo que cambió o es nuevo',
  pending.map((item) => item.path).join('|') === 'novelas/02.epub|comics/03.cbz',
  pending.map((item) => item.path).join('|')
);
check('relectura: los sin cambios se cuentan', rescan.length - pending.length === 1);

// 3. Lo pendiente es lo único que se copia y se parsea.
{
  const copied = [];
  const plugin = {
    async pickDirectory() {},
    async pickBooks() {},
    async listBooks() {},
    async copyToCache({uri, relativePath}) {
      copied.push(relativePath);
      return {path: `/cache/${relativePath.replace('/', '_')}`, relativePath};
    },
    async readCachedChunk({offset}) {
      return {data: Buffer.from('x').toString('base64'), nextOffset: offset + 1, done: true};
    },
    async deleteCachedBook() {},
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('sin ruta local');
  };
  const {files, skipped} = await readNativeBooks(pending, plugin);
  globalThis.fetch = originalFetch;
  check(
    'sólo se copian los pendientes',
    copied.join('|') === 'novelas/02.epub|comics/03.cbz',
    copied.join('|') || 'ninguno'
  );
  check('los pendientes se leen enteros', files.length === 2 && skipped === 0);
  check(
    'el libro sin cambios no toca la caché',
    !copied.includes('comics/01.cbz')
  );
}

// 4. Quitar un libro de la biblioteca lo olvida: vuelve a importarse.
{
  const withId = index[indexKey(FOLDER, 'comics/01.cbz')].bookId;
  const afterDelete = forgetBooks(index, [withId]);
  const again = pendingBooks(FOLDER, [book('comics/01.cbz', 1000, 1_700_000_000_000)], afterDelete);
  check('tras quitar el libro, la relectura lo vuelve a traer', again.length === 1);
  check('el resto del índice sigue intacto', pendingBooks(
    FOLDER,
    [book('novelas/02.epub', 2000, 1_700_000_100_000)],
    afterDelete
  ).length === 0);
}

// 5. El índice no crece sin control.
{
  const many = {};
  for (let i = 0; i < 2100; i += 1) {
    const item = fingerprintOf(FOLDER, book(`libros/${i}.cbz`, i, i));
    many[indexKey(FOLDER, item.path)] = item;
  }
  const capped = rememberBooks(many, []);
  check('el índice se recorta a 2000 entradas', Object.keys(capped).length === 2000, `${Object.keys(capped).length}`);
}

// 6. El plugin entrega tamaño y fecha en el listado, sin copiar nada.
{
  const source = fs.readFileSync(PLUGIN_SOURCE, 'utf8');
  check(
    'plugin: el listado pide tamaño y fecha',
    /COLUMN_SIZE/.test(source) && /COLUMN_LAST_MODIFIED/.test(source)
  );
  check(
    'plugin: cada libro sale con size y modified',
    /book\.put\("size",/.test(source) && /book\.put\("modified",/.test(source)
  );
  check(
    'plugin: los libros sueltos también traen size y modified',
    /fileSize\(uri\)/.test(source) && /fileModified\(uri\)/.test(source)
  );
}

if (problems.length > 0) {
  console.error(`\n${problems.length} comprobación(es) fallida(s):`);
  for (const problem of problems) console.error(`  ✖ ${problem}`);
  process.exit(1);
}

console.log('\nRelectura incremental: sólo se copia y se parsea lo que cambió.');
