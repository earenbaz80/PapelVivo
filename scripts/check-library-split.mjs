#!/usr/bin/env bun
/**
 * Comprueba la separación de catálogo y contenido en IndexedDB.
 *
 *   bun scripts/check-library-split.mjs
 *
 * El contrato:
 *
 *  1. el catálogo guarda metadatos y portada: nunca capítulos ni páginas;
 *  2. el contenido guarda capítulos y páginas, con los blobs de las páginas;
 *  3. el catálogo se queda con `pagesDir`, para borrar o barrer lo que está en
 *     disco sin abrir el libro;
 *  4. ids y `savedAt` no cambian al partir un registro: la migración conserva
 *     la identidad de cada libro;
 *  5. juntar las dos mitades devuelve el libro completo, que es lo que exporta
 *     el respaldo;
 *  6. guardar un libro sin contenido no trae contenido vacío: no puede borrar
 *     el que ya está guardado;
 *  7. la base sube a la versión 3, crea el store de contenido y migra de una
 *     pasada dentro de la transacción de versión;
 *  8. la biblioteca carga sólo el catálogo y el contenido se lee al abrir.
 *
 * Es el contrato puro, sin IndexedDB: la lectura y la escritura reales quedan
 * para la app corriendo y para el teléfono.
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {
  mergeStoredBookRecords,
  splitStoredBookRecord,
} from '../src/utils/bookStorage.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const STORAGE_SOURCE = fs.readFileSync(`${ROOT}src/utils/bookStorage.ts`, 'utf8');
const APP_SOURCE = fs.readFileSync(`${ROOT}src/App.tsx`, 'utf8');

const problems = [];
const check = (label, condition, detail = '') => {
  const line = detail ? `${label} (${detail})` : label;
  if (condition) console.log(`✔ ${line}`);
  else problems.push(line);
};

const cover = new Blob(['portada'], {type: 'image/jpeg'});
const page = new Blob(['pagina'], {type: 'image/jpeg'});
const pagesDir = '/data/user/0/com.papelvivo.app/files/library-books/book-1f695d7438a1';

const record = {
  id: 'book-1f695d7438a1',
  savedAt: 1700000000123,
  book: {
    id: 'book-1f695d7438a1',
    title: 'Cómic de prueba',
    author: 'Autora',
    category: 'comic',
    formatLabel: 'CBZ',
    coverUrl: 'idb-blob://cover',
    synopsis: 'Sinopsis',
    isUserImported: true,
    chapters: [
      {
        id: 'ch-0',
        title: 'Capítulo uno',
        blocks: [{type: 'paragraph', text: 'Texto del capítulo, largo como para pesar.'}],
      },
    ],
    comicPages: [
      {
        id: 'p-1',
        title: 'Página 1',
        imageUrl: '/_capacitor_file_/data/user/0/com.papelvivo.app/files/library-books/book-1f695d7438a1/p-0001.jpg',
        bytes: 2048,
      },
      {
        id: 'p-2',
        title: 'Página 2',
        imageUrl: 'idb-blob://comic-1',
        bytes: 1024,
      },
    ],
  },
  blobs: {cover, 'comic-1': page},
};

const {catalog, content} = splitStoredBookRecord(record);

check('el catálogo no lleva capítulos', catalog.book.chapters === undefined);
check('el catálogo no lleva páginas', catalog.book.comicPages === undefined);
check('el catálogo conserva título y autor', catalog.book.title === 'Cómic de prueba' && catalog.book.author === 'Autora');
check('el catálogo se queda con la portada', catalog.blobs.cover === cover && Object.keys(catalog.blobs).length === 1);
check('el catálogo guarda el directorio de páginas', catalog.book.pagesDir === pagesDir, catalog.book.pagesDir ?? 'sin pagesDir');

check('el contenido lleva los capítulos', content?.chapters?.length === 1);
check('el contenido lleva las páginas', content?.comicPages?.length === 2);
check(
  'las páginas con blob viajan al contenido',
  content?.blobs['comic-1'] === page && Object.keys(content.blobs).length === 1
);
check('el id se conserva al partir', catalog.id === record.id && content?.id === record.id);
check('la fecha se conserva al partir', catalog.savedAt === record.savedAt);

const merged = mergeStoredBookRecords(catalog, content);
check(
  'juntar las mitades devuelve el libro completo',
  merged.book.chapters?.length === 1 &&
    merged.book.comicPages?.length === 2 &&
    merged.book.title === record.book.title
);
check(
  'juntar las mitades devuelve los blobs',
  merged.blobs.cover === cover && merged.blobs['comic-1'] === page
);
check('el id sobrevive la ida y vuelta', merged.id === record.id && merged.book.id === record.id);

// Un libro del catálogo ya trae `pagesDir`: al volver a guardarlo no se pierde.
const metadataOnly = splitStoredBookRecord({
  ...record,
  book: {...record.book, pagesDir, chapters: undefined, comicPages: undefined},
});
check(
  'guardar sin contenido no trae contenido vacío',
  metadataOnly.content === null
);
check(
  'guardar sin contenido no pierde el directorio de páginas',
  metadataOnly.catalog.book.pagesDir === pagesDir
);

check('la base sube a la versión 3', /DB_VERSION = 3;/.test(STORAGE_SOURCE));
check(
  'el store de contenido se crea al migrar',
  /createObjectStore\(CONTENT_STORE/.test(STORAGE_SOURCE)
);
check(
  'la migración parte los registros viejos en la transacción de versión',
  /previousVersion > 0 && previousVersion < 3/.test(STORAGE_SOURCE) &&
    /splitStoredBookRecord\(cursor\.value/.test(STORAGE_SOURCE)
);
check(
  'el contenido se lee por id y aparte',
  /export async function loadBookContent\(bookId: string\)/.test(STORAGE_SOURCE)
);
check(
  'la biblioteca hidrata sólo el catálogo',
  /hydrateCatalogRecord\(record\)/.test(STORAGE_SOURCE) &&
    !/records\.map\(\(record\) => hydrateBookFromRecord/.test(STORAGE_SOURCE)
);
check(
  'las páginas en disco se borran sin leer el contenido',
  /if \(book\.pagesDir\) return book\.pagesDir;/.test(
    fs.readFileSync(`${ROOT}src/utils/libraryFolderNative.ts`, 'utf8')
  )
);

check(
  'abrir un libro lee su contenido',
  /void loadBookContent\(activeBookId\)/.test(APP_SOURCE)
);
check(
  'al cerrar el libro se sueltan sus blobs',
  /releaseBookContent\(openedContent\?\.content \?\? null\)/.test(APP_SOURCE)
);
check(
  'mientras llega el contenido no se abre el lector vacío',
  /openedContent\?\.bookId !== activeBookId/.test(APP_SOURCE)
);

if (problems.length > 0) {
  console.error(`\n${problems.length} comprobación(es) fallida(s):`);
  for (const problem of problems) console.error(`  ✖ ${problem}`);
  process.exit(1);
}

console.log('\nCatálogo y contenido separados: el arranque no lee lo que sólo sirve al abrir un libro.');
