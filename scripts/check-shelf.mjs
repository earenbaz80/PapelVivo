#!/usr/bin/env bun
/**
 * Comprueba la estantería de la fase 2: leer en el lugar.
 *
 *   bun scripts/check-shelf.mjs
 *
 * Lo que cubre:
 *
 *  1. las entradas del catálogo se vuelven tarjetas con nombre, formato y
 *     categoría, ordenadas por ruta y sin tocar nada;
 *  2. lo que ya está en la biblioteca no se repite en la estantería, y dos rutas
 *     del mismo contenido se señalan por id de contenido;
 *  3. la portada se pide una vez, sólo con la tarjeta dibujada, y se memoriza;
 *  4. al importar, la entrada del catálogo pasa a llevar el id del libro y deja
 *     de ofrecerse como pendiente;
 *  5. el cableado: abrir importa en ese momento, la pantalla suma las tarjetas y
 *     las marca, y los textos están en los seis idiomas.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const source = (path) => fs.readFileSync(`${ROOT}${path}`, 'utf8');

/**
 * IndexedDB mínimo en memoria, como el del respaldo: `markCatalogEntryImported`
 * escribe de verdad y así se comprueba la promoción de la entrada.
 */
function installMemoryIndexedDb() {
  const bases = new Map();
  const base = (name) => {
    if (!bases.has(name)) bases.set(name, new Map());
    return bases.get(name);
  };
  const transaccion = (storeNames, name) => {
    const data = base(name);
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    for (const storeName of names) {
      if (!data.has(storeName)) data.set(storeName, new Map());
    }
    const tx = { error: null, oncomplete: null, onerror: null, onabort: null };
    queueMicrotask(() => tx.oncomplete?.());
    tx.objectStore = (storeName) => {
      const store = data.get(storeName);
      return {
        put: (record) => store.set(record.id, record),
        delete: (id) => store.delete(id),
        get: (id) => {
          const req = { result: store.get(id), error: null, onsuccess: null, onerror: null };
          queueMicrotask(() => req.onsuccess?.());
          return req;
        },
        getAll: () => {
          const req = { result: [...store.values()], error: null, onsuccess: null, onerror: null };
          queueMicrotask(() => req.onsuccess?.());
          return req;
        },
      };
    };
    return tx;
  };
  return {
    open(name) {
      const req = { result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
      queueMicrotask(() => {
        const data = base(name);
        req.result = {
          objectStoreNames: { contains: (store) => data.has(store) },
          createObjectStore: (store) => data.set(store, new Map()),
          transaction: (store) => transaccion(store, name),
          close: () => undefined,
        };
        if (data.size === 0) req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };
}

globalThis.indexedDB = installMemoryIndexedDb();
globalThis.URL.createObjectURL = (blob) => `blob:${blob.id ?? 'cover'}`;
globalThis.URL.revokeObjectURL = () => undefined;

const {
  catalogCategoryOf,
  catalogFormatLabelOf,
  catalogTitleOf,
  shelfBooksFromCatalog,
} = await import('../src/utils/shelf.ts');
const { cachedCatalogCover, loadCatalogCover } = await import('../src/utils/catalogCovers.ts');
const {
  catalogEntriesFromListing,
  loadCatalogEntries,
  markCatalogEntryImported,
} = await import('../src/utils/libraryCatalog.ts');

const problems = [];
const check = (label, condition, detail = '') => {
  const line = detail ? `${label} (${detail})` : label;
  if (condition) console.log(`✔ ${line}`);
  else problems.push(line);
};

const SHELF_SOURCE = source('src/utils/shelf.ts');
const COVERS_SOURCE = source('src/utils/catalogCovers.ts');
const APP_SOURCE = source('src/App.tsx');
const LIBRARY_SOURCE = source('src/components/LibraryView.tsx');
const CATALOG_SOURCE = source('src/utils/libraryCatalog.ts');
const TRANSLATIONS_SOURCE = source('src/i18n/translations.ts');

// --- 1. Tarjetas ----------------------------------------------------------

check('el título sale del nombre del archivo', catalogTitleOf('01 - El faro.cbz') === '01 - El faro');
check('los guiones bajos se vuelven espacios', catalogTitleOf('oficio_de_letras.epub') === 'oficio de letras');
check('el formato manda la categoría', catalogCategoryOf('x.cbz') === 'comic');
check('un PDF es ilustrado', catalogCategoryOf('x.pdf') === 'illustrated');
check('un EPUB es novela', catalogCategoryOf('x.epub') === 'novel');
check('la etiqueta de formato va en mayúsculas', catalogFormatLabelOf('x.cbz') === 'CBZ');

const entry = (overrides) => ({
  id: 'seen-aaaaaaaaaaaa',
  folderUri: 'content://tree/uno',
  path: 'comics/01.cbz',
  uri: 'content://tree/uno/comics/01.cbz',
  name: '01 - El faro.cbz',
  size: 1024,
  modified: 1000,
  contentId: null,
  inLibrary: false,
  ...overrides,
});

const libraryBook = (id) => ({
  id,
  title: 'Ya importado',
  author: '',
  category: 'novel',
  formatLabel: 'EPUB',
  coverUrl: '',
  synopsis: '',
  isUserImported: true,
});

const shelf = shelfBooksFromCatalog(
  [
    entry({
      id: 'seen-dddddddddddd',
      path: 'novelas/02.epub',
      name: '02.epub',
      uri: 'content://tree/uno/novelas/02.epub',
    }),
    entry({}),
  ],
  []
);
check('una tarjeta por archivo de la carpeta', shelf.length === 2, String(shelf.length));
check('se ordenan por ruta', shelf[0]?.catalogPath === 'comics/01.cbz', shelf[0]?.catalogPath);
check('la tarjeta guarda la uri para abrir sin listar', shelf[0]?.catalogUri === entry({}).uri);
check('la tarjeta nace sin portada', shelf[0]?.coverUrl === '');
check('la tarjeta no se ofrece para borrar', shelf[0]?.isUserImported === false);

// --- 2. Duplicados y lo que ya está ---------------------------------------

const contentId = 'book-1f695d7438a1';
const duplicated = shelfBooksFromCatalog(
  [
    entry({ id: 'seen-bbbbbbbbbbbb', path: 'copias/01.cbz', contentId }),
    entry({ id: contentId, path: 'comics/01.cbz', contentId }),
  ],
  []
);
check('la primera ruta se queda con la tarjeta limpia', duplicated[0]?.catalogPath === 'comics/01.cbz');
check(
  'la copia se señala por id de contenido',
  duplicated[1]?.duplicateOfId === contentId,
  duplicated[1]?.duplicateOfId
);

check(
  'lo que ya está en la biblioteca no se repite',
  shelfBooksFromCatalog([entry({ inLibrary: true })], []).length === 0
);
check(
  'una entrada cuyo id es de la biblioteca tampoco',
  shelfBooksFromCatalog([entry({ id: 'libro-1' })], [libraryBook('libro-1')]).length === 0
);
check(
  'el mismo contenido que la biblioteca tampoco',
  shelfBooksFromCatalog([entry({ contentId })], [libraryBook(contentId)]).length === 0
);
check(
  'una entrada sin uri no se puede abrir y no se ofrece',
  shelfBooksFromCatalog([entry({ uri: '' })], []).length === 0
);

// --- 3. Portadas bajo demanda ---------------------------------------------

let reads = 0;
let covers = 0;
const deps = {
  readBooks: async () => {
    reads += 1;
    return { files: [new Blob(['epub'])] };
  },
  extractCover: async () => {
    covers += 1;
    return 'blob:portada';
  },
};
const target = entry({});
const first = await loadCatalogCover(target, deps);
const second = await loadCatalogCover(target, deps);
check('la portada se extrae una sola vez', reads === 1 && covers === 1, `${reads}/${covers}`);
check('la segunda lectura sale de la memoria de la sesión', first === second && first === 'blob:portada');
check('la portada queda cacheada por id', cachedCatalogCover(target.id) === 'blob:portada');
const sinUri = await loadCatalogCover(entry({ id: 'sin-uri', uri: '' }), deps);
check('sin uri no se pide la portada', sinUri === null && reads === 1);
check(
  'la portada no toca el catálogo guardado',
  /extractBookCover/.test(COVERS_SOURCE) && !/saveCatalogEntries/.test(COVERS_SOURCE)
);

// --- 4. Abrir importa y promueve la entrada --------------------------------

const pendiente = entry({ id: 'seen-cccccccccccc', contentId: null });
await (await import('../src/utils/libraryCatalog.ts')).saveCatalogEntries([pendiente]);
await markCatalogEntryImported(pendiente.id, { id: contentId });
const guardadas = await loadCatalogEntries();
check('la entrada pasa a contar como biblioteca', guardadas[0]?.inLibrary === true);
check('la entrada toma el id del libro', guardadas[0]?.id === contentId, guardadas[0]?.id);
check('no queda la entrada con el id provisorio', guardadas.length === 1, String(guardadas.length));
check(
  'la estantería ya no la ofrece',
  shelfBooksFromCatalog(guardadas, [libraryBook(contentId)]).length === 0
);

// --- 5. Cableado -----------------------------------------------------------

check(
  'el catálogo guarda la uri del archivo',
  /uri: book\.uri,/.test(CATALOG_SOURCE)
);
check(
  'abrir una tarjeta importa ese archivo en el momento',
  /if \(book\.catalogPath\) \{\s*\n\s*void handleOpenCatalogBook\(book\);/.test(APP_SOURCE) &&
    /uri: entry\.uri,/.test(APP_SOURCE) &&
    /await markCatalogEntryImported\(entry\.id, imported\);/.test(APP_SOURCE) &&
    /setActiveBookId\(imported\.id\);/.test(APP_SOURCE)
);
check(
  'la estantería sale del catálogo y no de la carpeta',
  /shelfBooksFromCatalog\(catalogEntries, books\)/.test(APP_SOURCE)
);
check(
  'la pantalla suma las tarjetas a la grilla',
  /const allBooks = React\.useMemo\(\(\) => \[\.\.\.books, \.\.\.shelfBooks\]/.test(LIBRARY_SOURCE)
);
check(
  'la portada se pide sólo para lo dibujado',
  /if \(book\.catalogPath\) onCatalogCoverNeeded\(book\.id\);/.test(LIBRARY_SOURCE)
);
check(
  'la tarjeta avisa que está en la carpeta o que es copia',
  /ui\.catalogDuplicate : ui\.catalogNotImported/.test(LIBRARY_SOURCE)
);
check(
  'releer la carpeta refresca el catálogo',
  (LIBRARY_SOURCE.match(/syncCatalogFolder\([^;]+;\s*\n\s*onCatalogChanged\(\);/g) ?? []).length === 2
);
check(
  'la estantería no copia ni parsea al dibujar',
  !/importFilesToLibrary|copyToCache|fingerprintBook/.test(SHELF_SOURCE)
);

// --- 6. Textos -------------------------------------------------------------

for (const key of ['catalogNotImported', 'catalogDuplicate', 'catalogOpening', 'catalogOpenFailed']) {
  const count = (TRANSLATIONS_SOURCE.match(new RegExp(`${key}:`, 'g')) ?? []).length;
  check(`textos: ${key} en los seis idiomas`, count === 7, `${count}`);
}

if (problems.length > 0) {
  console.error(`\n${problems.length} comprobación(es) fallida(s):`);
  for (const problem of problems) console.error(`  ✖ ${problem}`);
  process.exit(1);
}

console.log('\nEstantería del catálogo: tarjetas sin importar, portadas bajo demanda, abrir importa y duplicados por contenido.');
