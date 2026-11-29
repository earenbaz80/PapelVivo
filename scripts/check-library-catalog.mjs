#!/usr/bin/env bun
/**
 * Comprueba el catálogo de la carpeta (fase 1 de «leer en el lugar»).
 *
 *   bun scripts/check-library-catalog.mjs
 *
 * El contrato, sin IndexedDB ni teléfono de por medio:
 *
 *  1. el escaneo arma una entrada por archivo de libro usando sólo lo que
 *     informa el listado (nombre, ruta, tamaño, fecha): no abre, no copia,
 *     no parsea, y saltea lo que no es un libro;
 *  2. el id es el de contenido cuando el índice ya lo conoce para la misma
 *     huella, y uno provisorio `seen-…` estable cuando no;
 *  3. si el archivo cambió, el id de contenido deja de valer;
 *  4. el mismo contenido en dos rutas no comparte id;
 *  5. una ruta que desaparece sale del catálogo, salvo que tenga copia en la
 *     biblioteca;
 *  6. la base crea el store del catálogo al subir de versión;
 *  7. la carpeta se cataloga antes de copiar el primer libro.
 *
 * No se prueba la lectura/escritura real en IndexedDB (no hay IndexedDB en
 * Bun); eso queda para el teléfono y para `verify` con la app corriendo.
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {catalogEntriesFromListing, mergeCatalog} from '../src/utils/libraryCatalog.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CATALOG_SOURCE = fs.readFileSync(`${ROOT}src/utils/libraryCatalog.ts`, 'utf8');
const STORAGE_SOURCE = fs.readFileSync(`${ROOT}src/utils/bookStorage.ts`, 'utf8');
const LIBRARY_SOURCE = fs.readFileSync(`${ROOT}src/components/LibraryView.tsx`, 'utf8');

const problems = [];
const check = (label, condition, detail = '') => {
  const line = detail ? `${label} (${detail})` : label;
  if (condition) console.log(`✔ ${line}`);
  else problems.push(line);
};
const isSeen = (id) => /^seen-[0-9a-f]{12}$/.test(id ?? '');

const FOLDER = {uri: 'content://tree/primaria', name: 'Biblioteca'};
const OTHER_FOLDER = {uri: 'content://tree/secundaria', name: 'Biblioteca'};
const contentId = 'book-1f695d7438a1';

const listing = [
  {name: '01.cbz', path: 'comics/01.cbz', size: 1024, modified: 1000, uri: 'content://a'},
  {name: '02.epub', path: 'novelas/02.epub', size: 2048, modified: 2000, uri: 'content://b'},
  {name: 'leeme.txt', path: 'leeme.txt', size: 10, modified: 3000, uri: 'content://c'},
  {name: 'portada.jpg', path: 'portada.jpg', size: 512, modified: 3000, uri: 'content://d'},
];

const index = {
  'Biblioteca::comics/01.cbz': {
    folder: 'Biblioteca',
    path: 'comics/01.cbz',
    name: '01.cbz',
    size: 1024,
    modified: 1000,
    bookId: contentId,
    contentId,
  },
};

const fromListing = (folder, listed) =>
  catalogEntriesFromListing(folder, listed, index, new Set([contentId]));

// --- 1. Escaneo liviano ----------------------------------------------------

const entries = fromListing(FOLDER, listing);
check('una entrada por archivo de libro, no por imagen', entries.length === 3, `${entries.length}`);
check(
  'el escaneo no lee ventanas ni copia: sólo usa el listado',
  !/fingerprintBook|copyToCache|extractCbzPages|readNativeBooks|nativeContentBookId/.test(
    CATALOG_SOURCE
  )
);
check(
  'no importa el plugin como valor, sólo sus tipos',
  /import type \{ NativeBookRef \}/.test(CATALOG_SOURCE)
);

// --- 2. Identidad ----------------------------------------------------------

const cbz = entries.find((entry) => entry.path === 'comics/01.cbz');
const epub = entries.find((entry) => entry.path === 'novelas/02.epub');
check('con el id del índice, la entrada usa el de contenido', cbz?.id === contentId, cbz?.id);
check('el epub sin índice queda con id provisorio', isSeen(epub?.id), epub?.id);
check(
  'el id provisorio es estable para la misma ruta',
  fromListing(FOLDER, listing).find((entry) => entry.path === epub?.path)?.id === epub?.id
);
check(
  'la misma ruta en otra carpeta da otro id provisorio',
  fromListing(OTHER_FOLDER, listing).find((entry) => entry.path === epub?.path)?.id !== epub?.id
);
check('la entrada guarda la uri del archivo', cbz?.uri === 'content://a', cbz?.uri);
check('el índice dice qué libros ya están en la biblioteca', cbz?.inLibrary === true);
check('sin id de contenido no se puede estar en la biblioteca', epub?.inLibrary === false);

const changed = fromListing(FOLDER, [{...listing[0], size: 4096}])[0];
check(
  'si la huella cambió no se reusa el id de contenido',
  isSeen(changed?.id) && changed?.contentId === null,
  changed?.id
);

// --- 3. Duplicados ---------------------------------------------------------

const duplicated = catalogEntriesFromListing(
  FOLDER,
  [
    {...listing[0], path: 'comics/01.cbz'},
    {...listing[0], name: '01 copia.cbz', path: 'copias/01.cbz'},
  ],
  {
    ...index,
    // El índice ya sabía que la segunda ruta es la misma copia.
    'Biblioteca::copias/01.cbz': {
      folder: 'Biblioteca',
      path: 'copias/01.cbz',
      name: '01 copia.cbz',
      size: 1024,
      modified: 1000,
      bookId: contentId,
      contentId,
      duplicateOf: contentId,
    },
  },
  new Set([contentId])
);
check('la primera ruta se queda con el id de contenido', duplicated[0]?.id === contentId);
check(
  'la copia queda con id provisorio',
  duplicated[1]?.contentId === contentId && isSeen(duplicated[1]?.id),
  duplicated[1]?.id
);

// --- 4. Fusión con el catálogo guardado ------------------------------------

const stored = [{...cbz, inLibrary: true}];
const keptCbz = mergeCatalog(stored, fromListing(FOLDER, listing)).entries.find(
  (entry) => entry.path === 'comics/01.cbz'
);
check('sin cambios se conserva el id', keptCbz?.id === contentId, keptCbz?.id);
check('sin cambios se conserva «está en la biblioteca»', keptCbz?.inLibrary === true);

const grownCbz = mergeCatalog(
  stored,
  fromListing(FOLDER, [{...listing[0], size: 8192}])
).entries.find((entry) => entry.path === 'comics/01.cbz');
check('al cambiar el archivo el id de contenido se suelta', grownCbz?.contentId === null);
check('al cambiar el archivo ya no cuenta como copia', grownCbz?.inLibrary === false);

const vanished = mergeCatalog([epub], []);
check(
  'una ruta que ya no está sale del catálogo',
  vanished.removed.length === 1 && vanished.removed[0] === epub?.id,
  vanished.removed.join(',')
);

const kept = mergeCatalog([{...cbz, inLibrary: true}], []);
check(
  'la copia de la biblioteca sobrevive sin archivo',
  kept.entries.length === 1 && kept.removed.length === 0
);

const ids = new Set();
let repeated = 0;
for (const entry of mergeCatalog(stored, fromListing(FOLDER, listing)).entries) {
  if (ids.has(entry.id)) repeated += 1;
  ids.add(entry.id);
}
check('el catálogo no repite ids', repeated === 0, `${repeated}`);

// --- 5. Base y plomería ---------------------------------------------------

check('la base sube a la versión 3', /DB_VERSION = 3;/.test(STORAGE_SOURCE));
check(
  'el store del catálogo se crea al migrar',
  /createObjectStore\(CATALOG_STORE, \{ keyPath: 'id' \}\)/.test(STORAGE_SOURCE)
);
check(
  'el catálogo no guarda blobs ni arma portadas',
  !/createObjectURL|Blob|cover/i.test(CATALOG_SOURCE)
);

const openCall = LIBRARY_SOURCE.indexOf('syncCatalogFolder(folder, books');
const refreshCall = LIBRARY_SOURCE.indexOf('syncCatalogFolder(nativeFolder, listed');
const copyCall = LIBRARY_SOURCE.indexOf('readNativeBooks(pending);');
check('la carpeta se cataloga al elegirla', openCall > 0);
check('la relectura también cataloga', refreshCall > 0);
check(
  'se cataloga antes de copiar el primer libro',
  openCall > 0 && copyCall > 0 && openCall < copyCall
);

if (problems.length > 0) {
  console.error(`\n${problems.length} comprobación(es) fallida(s):`);
  for (const problem of problems) console.error(`  ✖ ${problem}`);
  process.exit(1);
}

console.log('\nCatálogo de la carpeta: entradas sin abrir archivos e ids por contenido.');
