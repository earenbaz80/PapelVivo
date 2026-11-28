#!/usr/bin/env bun
/**
 * Comprueba la identidad de los libros importados desde una carpeta en Android.
 *
 *   bun scripts/check-folder-book-ids.mjs
 *
 * El bug que esto cubre: el plugin nativo devolvía sólo el nombre del archivo,
 * así que `comics/01.cbz` y `novelas/01.cbz` acababan con el mismo id y uno
 * pisaba al otro en la biblioteca. Aquí se simula el puente nativo con dos
 * `01.cbz` en carpetas distintas y se comprueba que:
 *
 *  1. el `File` que se arma lleva la ruta relativa que devolvió el plugin,
 *  2. `folderBookId` da ids distintos para esas dos rutas.
 */
import {folderBookId} from '../src/utils/libraryFolder.ts';
import {readNativeBooks} from '../src/utils/libraryFolderNative.ts';

const BYTES = 'AAECAwQ';

/** Puente nativo falso: responde como el plugin, sin Android de por medio. */
function fakeBridge() {
  const deleted = [];
  return {
    deleted,
    plugin: {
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
        return {path: `/cache/${relativePath.replace('/', '_')}`, relativePath};
      },
      async readCachedChunk() {
        // El `fetch` de la ruta local falla en este entorno y se usa el respaldo.
        return {data: BYTES, nextOffset: 5, done: true};
      },
      async deleteCachedBook({path}) {
        deleted.push(path);
      },
    },
  };
}

const problems = [];
const check = (label, condition, detail = '') => {
  if (condition) console.log(`✔ ${label}`);
  else problems.push(`${label}${detail ? ` (${detail})` : ''}`);
};

const books = [
  {name: '01.cbz', path: 'comics/01.cbz', uri: 'content://tree/comics/01.cbz'},
  {name: '01.cbz', path: 'novelas/01.cbz', uri: 'content://tree/novelas/01.cbz'},
];

const {plugin, deleted} = fakeBridge();
const {files, skipped} = await readNativeBooks(books, plugin);

check('se leyeron los dos libros', files.length === 2 && skipped === 0, `${files.length} leídos, ${skipped} omitidos`);
check(
  'el primero conserva su ruta relativa',
  files[0]?.webkitRelativePath === 'comics/01.cbz',
  files[0]?.webkitRelativePath
);
check(
  'el segundo conserva su ruta relativa',
  files[1]?.webkitRelativePath === 'novelas/01.cbz',
  files[1]?.webkitRelativePath
);

const ids = files.map((file) => folderBookId(file.webkitRelativePath || file.name));
check('los dos ids existen', ids.every(Boolean), ids.join(' / '));
check('los ids son distintos', ids[0] !== ids[1], ids.join(' / '));

// El caso viejo: sin ruta, los dos habrían coincidido.
check(
  'con sólo el nombre los ids habrían colisionado',
  folderBookId('01.cbz') === folderBookId('01.cbz')
);
check('el id es estable entre importaciones', folderBookId('comics/01.cbz') === ids[0]);
check('se borraron las dos copias en caché', deleted.length === 2, deleted.join(' / '));

if (problems.length > 0) {
  console.error(`\n${problems.length} comprobación(es) fallida(s):`);
  for (const problem of problems) console.error(`  ✖ ${problem}`);
  process.exit(1);
}

console.log('\nLos libros homónimos de carpetas distintas quedan con ids distintos.');
