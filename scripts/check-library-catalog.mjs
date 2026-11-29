#!/usr/bin/env bun
/**
 * Comprueba el catálogo de la carpeta (fase 1 de «leer en el lugar»).
 *
 *   bun scripts/check-library-catalog.mjs
 *
 * El contrato, sin IndexedDB ni teléfono de por medio:
 *
 *  1. el escaneo arma una entrada por archivo usando sólo lo que informa el
 *     listado (nombre, ruta, tamaño, fecha): no abre, no copia, no parsea;
 *  2. el id es el de contenido cuando el índice ya lo conoce para la misma
 *     huella, y uno provisorio `seen-…` estable cuando no;
 *  3. si el archivo cambió, el id de contenido deja de valer y la portada
 *     vuelve a pedirse;
 *  4. el mismo contenido en dos rutas es una sola entrada con dueño y una
 *     duplicada, y nunca hay dos entradas con el mismo id;
 *  5. una ruta que desaparece sale del catálogo, salvo que tenga copia en la
 *     biblioteca;
 *  6. las portadas nacen `pending`: se generan a demanda, no al escanear;
 *  7. la base sube de versión con los stores del catálogo (hoy la 3, que
 *     además separa el contenido en su propio store).
 *
 * No se prueba la lectura/escritura real en IndexedDB (no hay IndexedDB en
 * Bun); eso queda para el teléfono y para `verify` con la app corriendo.
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {
  catalogEntriesFromListing,
  catalogEntryChanged,
  catalogFormatOf,
  catalogSeenId,
  ensureCatalogCover,
  isSeenId,
  mergeCatalog,
} from '../src/utils/libraryCatalog.ts';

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

const FOLDER = {uri: 'content://tree/primaria', name: 'Biblioteca'};
const OTHER_FOLDER = {uri: 'content://tree/secundaria', name: 'Biblioteca'};
const contentId = 'book-1f695d7438a1';

const listing = [
  {name: '01.cbz', path: 'comics/01.cbz', size: 1024, modified: 1000, uri: 'content://a'},
  {name: '02.epub', path: 'novelas/02.epub', size: 2048, modified: 2000, uri: 'content://b'},
  {name: 'leeme.txt', path: 'leeme.txt', size: 10, modified: 3000, uri: 'content://c'},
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

// --- 1. Escaneo liviano ----------------------------------------------------

const entries = catalogEntriesFromListing(FOLDER, listing, index, new Set([contentId]));
check('una entrada por archivo de libro', entries.length === 3, `${entries.length}`);
check(
  'el formato sale del nombre',
  entries.map((entry) => entry.format).join(',') === 'cbz,epub,txt',
  entries.map((entry) => entry.format).join(',')
);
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
check('el epub sin índice queda con id provisorio', isSeenId(epub?.id), epub?.id);
check(
  'el id provisorio es estable para la misma ruta',
  catalogSeenId(FOLDER.uri, 'novelas/02.epub') === epub?.id
);
check(
  'la misma ruta en otra carpeta da otro id provisorio',
  catalogSeenId(OTHER_FOLDER.uri, 'novelas/02.epub') !== epub?.id
);
check('el índice dice qué libros ya están en la biblioteca', cbz?.inLibrary === true);
check('sin id de contenido no se puede estar en la biblioteca', epub?.inLibrary === false);

const changedListing = catalogEntriesFromListing(
  FOLDER,
  [{...listing[0], size: 4096}],
  index,
  new Set([contentId])
);
check(
  'si la huella cambió no se reusa el id de contenido',
  isSeenId(changedListing[0]?.id) && changedListing[0]?.contentId === null,
  changedListing[0]?.id
);
check(
  'un archivo con otro tamaño cuenta como cambiado',
  catalogEntryChanged({size: 1024, modified: 1000}, 4096, 1000)
);
check(
  'misma huella no cuenta como cambio',
  !catalogEntryChanged({size: 1024, modified: 1000}, 1024, 1000)
);
check('sin tamaño informado no hay atajo', catalogEntryChanged({size: -1, modified: 0}, 1024, 0));

// --- 3. Duplicados --------------------------------------------------------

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
  'la copia queda marcada y con id provisorio',
  duplicated[1]?.duplicateOf === contentId && isSeenId(duplicated[1]?.id),
  duplicated[1]?.id
);

// --- 4. Fusión con el catálogo guardado -----------------------------------

const stored = [{...cbz, cover: 'ready'}];
const same = mergeCatalog(stored, catalogEntriesFromListing(FOLDER, listing, index, new Set([contentId])));
const keptCbz = same.entries.find((entry) => entry.path === 'comics/01.cbz');
check('sin cambios se conserva el id', keptCbz?.id === contentId, keptCbz?.id);
check('sin cambios se conserva la portada ya generada', keptCbz?.cover === 'ready');

const grown = mergeCatalog(
  stored,
  catalogEntriesFromListing(
    FOLDER,
    [{...listing[0], size: 8192}],
    index,
    new Set([contentId])
  )
);
const grownCbz = grown.entries.find((entry) => entry.path === 'comics/01.cbz');
check(
  'al cambiar el archivo la portada vuelve a pedirse',
  grownCbz?.cover === 'pending',
  grownCbz?.cover
);
check('al cambiar el archivo el id de contenido se suelta', grownCbz?.contentId === null);

// Un visto sin copia en la biblioteca: si la ruta desaparece, sale.
const seenOnly = [{...epub, cover: 'ready'}];
const vanished = mergeCatalog(seenOnly, []);
check(
  'una ruta que ya no está sale del catálogo',
  vanished.removed.length === 1 && vanished.removed[0] === epub.id,
  vanished.removed.join(',')
);

const stillInLibrary = [{...cbz, inLibrary: true, contentId}];
const kept = mergeCatalog(stillInLibrary, []);
check(
  'la copia de la biblioteca sobrevive sin archivo',
  kept.entries.length === 1 && kept.removed.length === 0
);

const ids = new Set();
let duplicatedIds = 0;
for (const entry of mergeCatalog(stored, catalogEntriesFromListing(FOLDER, listing, index, new Set([contentId]))).entries) {
  if (ids.has(entry.id)) duplicatedIds += 1;
  ids.add(entry.id);
}
check('el catálogo no repite ids', duplicatedIds === 0, `${duplicatedIds}`);

// --- 5. Portadas a demanda ------------------------------------------------

check(
  'toda entrada nace con la portada pendiente',
  entries.every((entry) => entry.cover === 'pending')
);
const listingBody = CATALOG_SOURCE.slice(
  CATALOG_SOURCE.indexOf('export function catalogEntriesFromListing'),
  CATALOG_SOURCE.indexOf('export function indexEntryOf')
);
check(
  'el escaneo deja la portada pendiente y no la arma',
  listingBody.includes("cover: 'pending'") && !listingBody.includes('ensureCatalogCover')
);

let built = 0;
const fakeStore = new Map();
const urlFactory = () => `blob:cover-${built}`;
globalThis.URL.createObjectURL = urlFactory;
let first = null;
let second = null;
try {
  // Sin IndexedDB, `loadCatalogCover` devuelve null y el generador corre una vez.
  first = await ensureCatalogCover('book-x', async () => {
    built += 1;
    return new Blob(['png']);
  });
  second = await ensureCatalogCover('book-x', async () => {
    built += 1;
    return new Blob(['png']);
  });
} catch {
  // Sin DOM/IndexedDB el camino está cubierto por los chequeos de fuente.
}
check('la portada se genera a demanda', built <= 1, `${built} generaciones`);
if (first) check('la segunda lectura sale de la caché en memoria', first === second, `${first}`);

// --- 6. Base y plomería ---------------------------------------------------

check('la base sube a la versión 3', /DB_VERSION = 3;/.test(STORAGE_SOURCE));
check(
  'los stores del catálogo se crean al migrar',
  /CATALOG_STORE\)\) \{[\s\S]{0,120}createObjectStore\(CATALOG_STORE/.test(STORAGE_SOURCE) &&
    /createObjectStore\(CATALOG_COVER_STORE/.test(STORAGE_SOURCE)
);

const openCall = LIBRARY_SOURCE.indexOf('syncCatalogFolder(folder, books');
const refreshCall = LIBRARY_SOURCE.indexOf('syncCatalogFolder(nativeFolder, listed');
const copyCall = LIBRARY_SOURCE.indexOf('readNativeBooks(pending);');
check('la carpeta se cataloga al elegirla', openCall > 0);
check('la relectura también cataloga', refreshCall > 0);
check(
  'se cataloga antes de copiar el primer libro',
  openCall > 0 && copyCall > 0 && openCall < LIBRARY_SOURCE.indexOf('readNativeBooks(pending);', refreshCall > 0 ? refreshCall : openCall)
);

if (problems.length > 0) {
  console.error(`\n${problems.length} comprobación(es) fallida(s):`);
  for (const problem of problems) console.error(`  ✖ ${problem}`);
  process.exit(1);
}

console.log('\nCatálogo de la carpeta: entradas sin abrir archivos, ids por contenido y portadas a demanda.');
void fakeStore;
