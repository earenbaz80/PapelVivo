#!/usr/bin/env bun
/**
 * Comprueba la identidad de los libros de la carpeta.
 *
 *   bun scripts/check-folder-book-ids.mjs
 *
 * Contrato nuevo: un libro se identifica por su contenido —tamaño, primeros
 * 64 KB y últimos 64 KB— y no por su ruta. Eso tiene que cumplir cuatro cosas:
 *
 *  1. el mismo archivo da el mismo id en dos carpetas distintas (para detectar
 *     duplicados) y un archivo distinto da otro id,
 *  2. renombrar el archivo no cambia el id, aunque cambie la ruta,
 *  3. las entradas viejas del índice (id por ruta) se reconocen como pendientes
 *     de migrar y conservan su `isUnchanged`,
 *  4. la migración mueve progreso, notas, subrayados, colecciones, libro
 *     activo y las páginas de un CBZ en disco sin perder lo que había, y
 *     fusiona cuando el id ya existía,
 *  5. la importación no copia lo que ya está: se saltea si otra ruta de la
 *     carpeta es dueña de ese contenido o si la biblioteca ya tiene ese id,
 *     y lo recuerda como duplicado para la próxima relectura.
 *
 * También se comprueba que el plugin nativo sepa leer las dos ventanas sin
 * copiar el libro, mover el directorio de páginas al id nuevo, y que el camino
 * nativo siga conservando la ruta relativa.
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {
  contentBookIdFromBase64,
  contentBookIdFromParts,
} from '../src/utils/bookIdentity.ts';
import {
  mergeProgress,
  normalizeRenames,
  renameActiveBookId,
  renameBookIdField,
  renameCollections,
  renameIdField,
  renameKeyedMap,
} from '../src/utils/bookIdMigration.ts';
import {folderBookId} from '../src/utils/libraryFolder.ts';
import {
  duplicateContentIds,
  duplicateImportOf,
  fingerprintOf,
  indexKey,
  isUnchanged,
  needsContentId,
  rememberBooks,
} from '../src/utils/libraryIndex.ts';
import {
  adoptNativePagesDir,
  nativeContentBookId,
  readNativeBooks,
} from '../src/utils/libraryFolderNative.ts';

const PLUGIN_SOURCE = fileURLToPath(
  new URL('../android/app/src/main/java/com/papelvivo/app/LibraryFolderPlugin.java', import.meta.url)
);

const problems = [];
const check = (label, condition, detail = '') => {
  const line = detail ? `${label} (${detail})` : label;
  if (condition) console.log(`✔ ${line}`);
  else problems.push(line);
};

// --- 1. Identidad por contenido -------------------------------------------

const head = new Uint8Array([1, 2, 3, 4, 5]);
const tail = new Uint8Array([6, 7, 8]);
const idA = await contentBookIdFromParts(1000, head, tail);
const idSameContentOtherPath = await contentBookIdFromParts(1000, head, tail);
const idOtherHead = await contentBookIdFromParts(1000, new Uint8Array([9, 2, 3, 4, 5]), tail);
const idOtherTail = await contentBookIdFromParts(1000, head, new Uint8Array([6, 7, 9]));
const idOtherSize = await contentBookIdFromParts(1001, head, tail);

check('el id de contenido tiene el formato esperado', /^book-[0-9a-f]{12}$/.test(idA), idA);
check('el mismo contenido da el mismo id', idA === idSameContentOtherPath, idA);
check('otra cabecera da otro id', idA !== idOtherHead);
check('otra cola da otro id', idA !== idOtherTail);
check('otro tamaño da otro id', idA !== idOtherSize);

// El id viejo dependía de la ruta: ahí estaba el problema.
const oldComics = folderBookId('comics/01.cbz');
const oldNovels = folderBookId('novelas/01.cbz');
check('el id por ruta distinguía homónimos', oldComics !== oldNovels, `${oldComics} / ${oldNovels}`);
check(
  'renombrar el archivo no cambia el id de contenido',
  (await contentBookIdFromParts(1000, head, tail)) === idA
);

// --- 2. Índice: migración de entradas viejas ------------------------------

const FOLDER = 'Mi biblioteca';
const legacyEntry = fingerprintOf(FOLDER, {
  path: 'comics/01.cbz',
  name: '01.cbz',
  size: 1000,
  modified: 1_700_000_000_000,
});
check('una entrada vieja guarda el id por ruta', legacyEntry.bookId === oldComics, legacyEntry.bookId);
check('una entrada vieja no tiene id de contenido', needsContentId(legacyEntry));
check(
  'la entrada vieja se reconoce como sin cambios',
  isUnchanged(legacyEntry, {path: 'comics/01.cbz', name: '01.cbz', size: 1000, modified: 1_700_000_000_000})
);

const migratedEntry = fingerprintOf(
  FOLDER,
  {path: 'comics/01.cbz', name: '01.cbz', size: 1000, modified: 1_700_000_000_000},
  idA
);
check('la entrada migrada usa el id de contenido', migratedEntry.bookId === idA, migratedEntry.bookId);
check('la entrada migrada recuerda el contentId', migratedEntry.contentId === idA);
check('la entrada migrada ya no pide migración', !needsContentId(migratedEntry));

// --- 3. Duplicados --------------------------------------------------------

const indexWithDuplicates = rememberBooks({}, [
  migratedEntry,
  fingerprintOf(FOLDER, {path: 'copias/01.cbz', name: '01.cbz', size: 1000, modified: 1}, idA),
  fingerprintOf(FOLDER, {path: 'novelas/02.epub', name: '02.epub', size: 2000, modified: 2}, idOtherHead),
  {...fingerprintOf(FOLDER, {path: 'copias/02.epub', name: '02.epub', size: 2000, modified: 3}, idOtherHead), duplicateOf: idOtherHead},
]);
const duplicateIds = duplicateContentIds(indexWithDuplicates);
check('se detecta el contenido repetido', duplicateIds.length === 1 && duplicateIds[0] === idA, duplicateIds.join(', '));
check(
  'una copia ya marcada no cuenta como dueña',
  !duplicateIds.includes(idOtherHead),
  duplicateIds.join(', ')
);
check(
  'las dos rutas conviven en el índice',
  Boolean(indexWithDuplicates[indexKey(FOLDER, 'comics/01.cbz')]) &&
    Boolean(indexWithDuplicates[indexKey(FOLDER, 'copias/01.cbz')])
);

// --- 3b. Importación: qué se saltea por duplicado -------------------------

const withLibrary = new Set([idA]);
const duplicateOfA = duplicateImportOf(
  indexWithDuplicates,
  FOLDER,
  {path: 'novelas/07.epub', contentId: idA},
  new Set()
);
check(
  'importar: otra ruta de la carpeta ya lo tiene',
  duplicateOfA?.kind === 'folder' && duplicateOfA.owner === 'copias/01.cbz',
  JSON.stringify(duplicateOfA)
);
// Con dos rutas para el mismo contenido, la última del índice es la dueña; una
// carpeta normal tiene una sola, y ésa es la que se relee sin marcarse.
const singleOwner = rememberBooks({}, [migratedEntry]);
check(
  'importar: la ruta dueña releída no es duplicada de sí misma',
  duplicateImportOf(singleOwner, FOLDER, {path: 'comics/01.cbz', contentId: idA}, new Set()) === null
);
check(
  'importar: la ruta dueña manda sobre la biblioteca',
  duplicateImportOf(indexWithDuplicates, FOLDER, {path: 'novelas/07.epub', contentId: idA}, withLibrary)?.kind ===
    'folder'
);
const fromLibrary = duplicateImportOf({}, FOLDER, {path: 'nuevo.epub', contentId: idA}, withLibrary);
check(
  'importar: la biblioteca ya tiene ese id de contenido',
  fromLibrary?.kind === 'library',
  JSON.stringify(fromLibrary)
);
check(
  'importar: un contenido desconocido no es duplicado',
  duplicateImportOf({}, FOLDER, {path: 'nuevo.epub', contentId: idA}, new Set()) === null
);
check(
  'importar: sin id de contenido todavía no se decide',
  duplicateImportOf(indexWithDuplicates, FOLDER, {path: 'nuevo.epub'}, withLibrary) === null
);
const onlyMarkedCopy = rememberBooks({}, [
  {...fingerprintOf(FOLDER, {path: 'copias/02.epub', name: '02.epub', size: 2000, modified: 3}, idOtherHead), duplicateOf: idOtherHead},
]);
check(
  'importar: una copia ya marcada no es dueña de nada',
  duplicateImportOf(onlyMarkedCopy, FOLDER, {path: 'otra.epub', contentId: idOtherHead}, new Set()) === null
);
check(
  'importar: el índice de otra carpeta no cuenta',
  duplicateImportOf(indexWithDuplicates, 'Otra biblioteca', {path: 'novelas/07.epub', contentId: idA}, new Set()) ===
    null
);

const LIBRARY_VIEW = fs.readFileSync(
  fileURLToPath(new URL('../src/components/LibraryView.tsx', import.meta.url)),
  'utf8'
);
check(
  'importar: la pantalla decide con ese predicado',
  /duplicateImportOf\(nextIndex, folderName, \{path, contentId\}, knownIds\)/.test(LIBRARY_VIEW)
);
check(
  'importar: el duplicado queda recordado en el índice',
  /duplicateOf: contentId/.test(LIBRARY_VIEW)
);

// --- 4. Migración de lo que cuelga del id ---------------------------------

const renames = [{from: oldComics, to: idA}];
check('un renombre sin cambio se descarta', normalizeRenames([{from: idA, to: idA}]).length === 0);
check(
  'un renombre repetido se queda con el último destino',
  normalizeRenames([{from: 'a', to: 'b'}, {from: 'a', to: 'c'}])[0]?.to === 'c'
);
// Los ids por ruta (`folder-…`) y los de contenido (`book-…`) no comparten
// formato, así que un destino nunca es origen de otro renombre: cada uno se
// aplica tal cual, sin cadenas.
check(
  'cada renombre se aplica tal cual',
  normalizeRenames([{from: 'a', to: 'b'}, {from: 'b', to: 'c'}]).length === 2 &&
    oldComics.startsWith('folder-') &&
    idA.startsWith('book-')
);

const progress = renameKeyedMap(
  {
    [oldComics]: {pageIndex: 40, totalPages: 100},
    unrelated: {pageIndex: 1, totalPages: 10},
  },
  renames,
  mergeProgress
);
check('el progreso se muda al id nuevo', progress[idA]?.pageIndex === 40);
check('el progreso viejo desaparece', !(oldComics in progress));
check('lo ajeno no se toca', progress.unrelated?.pageIndex === 1);

const mergedProgress = renameKeyedMap(
  {
    [oldComics]: {pageIndex: 10},
    [idA]: {pageIndex: 55},
  },
  renames,
  mergeProgress
);
check('al fusionar gana el progreso más avanzado', mergedProgress[idA]?.pageIndex === 55);

const bookmarks = renameBookIdField(
  [{id: 'm1', bookId: oldComics}, {id: 'm2', bookId: 'otro'}],
  renames
);
check('los marcadores siguen al libro', bookmarks[0]?.bookId === idA && bookmarks[1]?.bookId === 'otro');

const highlights = renameBookIdField([{id: 'h1', bookId: oldComics, note: 'ojo'}], renames);
check('las notas de los subrayados siguen al libro', highlights[0]?.bookId === idA && highlights[0]?.note === 'ojo');

const collections = renameCollections({[oldComics]: ['favoritos'], [idA]: ['comics']}, renames);
check(
  'las colecciones se fusionan sin perder etiquetas',
  collections[idA]?.length === 2 &&
    collections[idA].includes('favoritos') &&
    collections[idA].includes('comics'),
  JSON.stringify(collections)
);

const books = renameIdField([{id: oldComics, title: 'Uno'}, {id: 'otro'}], renames);
check('el libro cambia de id', books[0]?.id === idA, books[0]?.id);
check('el libro activo se renombra', renameActiveBookId(oldComics, renames) === idA);
check('sin libro activo no hay nada que renombrar', renameActiveBookId(null, renames) === null);

// --- 4b. Páginas de un CBZ en disco ---------------------------------------

const pagesBook = {
  id: oldComics,
  comicPages: [
    {imageUrl: 'http://localhost/_capacitor_file_/files/library-books/book-viejo/p-0001.jpg'},
    {imageUrl: 'blob:http://localhost/0000-1111'},
  ],
};
const moveCalls = [];
const movedBook = await adoptNativePagesDir(pagesBook, idA, {
  async moveBookPages({from, toId}) {
    moveCalls.push({from, toId});
    return {moved: true, dir: '/files/library-books/' + toId};
  },
});
// En el navegador `convertFileSrc` devuelve la ruta tal cual; en Android la
// envuelve. Lo que importa es que el directorio nuevo sea el del id nuevo.
const movedPageUrl = movedBook?.comicPages[0].imageUrl ?? '';
check(
  'las páginas siguen al id nuevo',
  movedPageUrl.endsWith(`/files/library-books/${idA}/p-0001.jpg`),
  movedPageUrl
);
check(
  'el directorio se muda desde el viejo',
  moveCalls[0]?.from === '/files/library-books/book-viejo' && moveCalls[0]?.toId === idA,
  JSON.stringify(moveCalls[0])
);
check(
  'las páginas en memoria no se tocan',
  movedBook?.comicPages[1].imageUrl === 'blob:http://localhost/0000-1111'
);
check('el libro conserva el resto de sus datos', movedBook?.id === oldComics);

// Si el plugin no puede mover, las rutas guardadas no pueden quedar huérfanas.
const stuckBook = await adoptNativePagesDir(pagesBook, idA, {
  async moveBookPages() {
    return {moved: false};
  },
});
check('sin movimiento no hay libro que adoptar', stuckBook === null);

// Un libro de texto no tiene directorio: no hay nada que mudar.
const textBook = {id: oldComics};
const untouched = await adoptNativePagesDir(textBook, idA, {
  async moveBookPages() {
    throw new Error('no se debería llamar');
  },
});
check('sin páginas en disco no se llama al plugin', untouched === null);

// --- 5. Plugin nativo: ventanas sin copiar --------------------------------

const pluginSource = fs.readFileSync(PLUGIN_SOURCE, 'utf8');
check('el plugin expone fingerprintBook', /public void fingerprintBook\(PluginCall call\)/.test(pluginSource));
check('el plugin mueve el directorio de páginas', /public void moveBookPages\(PluginCall call\)/.test(pluginSource));
{
  const move = pluginSource.slice(
    pluginSource.indexOf('public void moveBookPages'),
    pluginSource.indexOf('public void listPageDirs')
  );
  check(
    'el destino se arma desde el id nuevo, no desde una ruta de la web',
    /new File\(root, safeKey\(toId\)\)/.test(move)
  );
  check(
    'sólo mueve lo que está dentro de library-books',
    /!isInsideBooks\(source\)/.test(move)
  );
  check(
    'si el id nuevo ya tiene páginas, se queda con ésas',
    /target\.isDirectory\(\)[\s\S]{0,200}deleteTree\(source\)/.test(move)
  );
}
check('la ventana es de 64 KB', /FINGERPRINT_WINDOW = 64 \* 1024/.test(pluginSource));
check(
  'devuelve cabecera y cola',
  /ret\.put\(\s*"head"/.test(pluginSource) && /ret\.put\(\s*"tail"/.test(pluginSource)
);

const bytes = new Uint8Array([1, 2, 3, 4, 5]);
const base64 = Buffer.from(bytes).toString('base64');
const fromBase64 = await contentBookIdFromBase64(bytes.length, base64, base64);
const fromParts = await contentBookIdFromParts(bytes.length, bytes, bytes);
check('la base64 del plugin da el mismo id', fromBase64 === fromParts, `${fromBase64} / ${fromParts}`);

/** Puente nativo falso: responde como el plugin, sin Android de por medio. */
function fakeBridge(payload = bytes) {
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
      async fingerprintBook() {
        const encoded = Buffer.from(payload).toString('base64');
        return {size: payload.length, modified: 1, head: encoded, tail: encoded};
      },
      async copyToCache({uri, relativePath}) {
        return {path: `/cache/${relativePath.replace('/', '_')}`, relativePath};
      },
      async readCachedChunk() {
        // El `fetch` de la ruta local falla en este entorno y se usa el respaldo.
        return {data: 'AAECAwQ', nextOffset: 5, done: true};
      },
      async deleteCachedBook({path}) {
        deleted.push(path);
      },
    },
  };
}

const {plugin, deleted} = fakeBridge();
const nativeId = await nativeContentBookId('content://tree/x/comics/01.cbz', plugin);
check('el id nativo coincide con el de la copia', nativeId === fromBase64, `${nativeId} / ${fromBase64}`);

const {files, skipped} = await readNativeBooks(
  [
    {name: '01.cbz', path: 'comics/01.cbz', uri: 'content://tree/comics/01.cbz'},
    {name: '01.cbz', path: 'novelas/01.cbz', uri: 'content://tree/novelas/01.cbz'},
  ],
  plugin
);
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
check('se borraron las dos copias en caché', deleted.length === 2, deleted.join(' / '));

if (problems.length > 0) {
  console.error(`\n${problems.length} comprobación(es) fallida(s):`);
  for (const problem of problems) console.error(`  ✖ ${problem}`);
  process.exit(1);
}

console.log('\nLos libros se identifican por contenido: el id sobrevive a renombres y detecta copias.');
