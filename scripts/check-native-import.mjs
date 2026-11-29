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
 *  3. rechazo del plugin: el libro se omite y se guarda el motivo,
 *  4. conteo de omitidos, sin que un fallo frene a los demás libros.
 *
 * No hay tope de tamaño por libro, así que además se comprueba en la fuente del
 * plugin que no quede ninguno y que la copia siga yendo por bloques.
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {
  needsDiskPages,
  readNativeBooks,
  restoreNativeCbzPages,
  sweepOrphanNativePageDirs,
} from '../src/utils/libraryFolderNative.ts';

const PLUGIN_SOURCE = fileURLToPath(
  new URL('../android/app/src/main/java/com/papelvivo/app/LibraryFolderPlugin.java', import.meta.url)
);
const LIBRARY_VIEW = fileURLToPath(
  new URL('../src/components/LibraryView.tsx', import.meta.url)
);
const IMPORTER = fileURLToPath(new URL('../src/utils/bookImporter.ts', import.meta.url));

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
      if (refuse[uri]) {
        // El plugin rechaza con un código estable en `error.code`.
        const error = new Error(refuse[uri]);
        error.code = refuse[uri];
        throw error;
      }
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

// 3. Rechazo del plugin: el libro cuenta como omitido y se guarda el motivo.
{
  const denied = book('negado.cbz', 'comics/negado.cbz');
  const {plugin, calls} = makeBridge({refuse: {[denied.uri]: 'COPY_FAILED'}});
  const restore = stubFetch('x');
  const {files, skipped, failures} = await readNativeBooks([denied], plugin);
  restore();
  check('rechazo: no se importa nada', files.length === 0, `${files.length} libros`);
  check('rechazo: cuenta como omitido', skipped === 1, `${skipped} omitidos`);
  check(
    'rechazo: el motivo es ilegible',
    failures[0]?.reason === 'unreadable',
    String(failures[0]?.reason)
  );
  check('rechazo: no se pide ningún bloque', calls.chunks.length === 0);
  check('rechazo: no hay copia que borrar', calls.deleted.length === 0);
}

// 4. Un libro que falla no frena al resto, y los omitidos se suman.
{
  const ok1 = book('01.cbz', 'comics/01.cbz');
  const ok2 = book('01.cbz', 'novelas/01.cbz');
  const denied = book('negado.cbz', 'comics/negado.cbz');
  const broken = book('roto.epub', 'libros/roto.epub');
  const {plugin, calls} = makeBridge({
    chunkText: 'abc',
    refuse: {[denied.uri]: 'COPY_FAILED', [broken.uri]: 'READ_FAILED'},
  });
  const restore = stubFetch(null);
  const {files, skipped} = await readNativeBooks([ok1, denied, ok2, broken], plugin);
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

// 6. Sin tope por libro al copiar, y los mismos techos del importador web
//    cuando un CBZ se descomprime a disco.
{
  const source = fs.readFileSync(PLUGIN_SOURCE, 'utf8');
  check('plugin: no queda tope por libro', !/MAX_BOOK_BYTES/.test(source));
  const copyToCache = source.slice(
    source.indexOf('public void copyToCache'),
    source.indexOf('public void readCachedChunk')
  );
  check(
    'plugin: la copia no rechaza por tamaño',
    copyToCache.length > 0 && !/TOO_LARGE|MAX_BOOK/.test(copyToCache)
  );
  check(
    'plugin: la copia sigue yendo por bloques de 64 KB',
    /byte\[\] buffer = new byte\[64 \* 1024\]/.test(source)
  );
  check('plugin: descomprime el CBZ por libro', /public void extractCbzPages/.test(source));
  check('plugin: borra las páginas del libro', /public void deleteBookPages/.test(source));
  check('plugin: lista los directorios de páginas', /public void listPageDirs/.test(source));
  // Vaciarlo sin borrarlo deja la carpeta y el barrido la ve en cada arranque.
  const deleteTree = source.slice(source.indexOf('private static void deleteTree'));
  check(
    'plugin: el borrado incluye el propio directorio',
    /directory\.delete\(\)/.test(
      deleteTree.slice(0, deleteTree.indexOf('private static boolean isBook'))
    )
  );
  check(
    'plugin: la descompresión usa los techos del importador web',
    /MAX_PAGE_BYTES = 60L \* 1024 \* 1024/.test(source) &&
      /MAX_TOTAL_BYTES = 500L \* 1024 \* 1024/.test(source)
  );
  check(
    'plugin: las páginas van a filesDir y no a la caché',
    /new File\(getContext\(\)\.getFilesDir\(\), BOOKS_DIR\)/.test(source)
  );
}

// 7. Barrido al arrancar: sólo se borra lo que ningún libro reclama.
{
  const deleted = [];
  const client = {
    async listPageDirs() {
      return {
        dirs: [
          '/files/library-books/book-aaa',
          '/files/library-books/book-bbb',
          '/files/library-books/book-ccc.tmp',
        ],
      };
    },
    async deleteBookPages({dir}) {
      deleted.push(dir);
    },
  };
  const books = [
    {
      id: 'imported-cbz-1',
      comicPages: [
        {imageUrl: 'http://localhost/_capacitor_file_/files/library-books/book-aaa/p-0001.jpg'},
      ],
    },
    // Un libro sin páginas en disco (blobs) no reclama ningún directorio.
    {id: 'imported-cbz-2', comicPages: []},
  ];
  const orphans = await sweepOrphanNativePageDirs(books, client);
  check(
    'barrido: conserva el libro y borra lo que nadie reclama',
    deleted.length === 2 &&
      deleted.includes('/files/library-books/book-bbb') &&
      deleted.includes('/files/library-books/book-ccc.tmp') &&
      !deleted.includes('/files/library-books/book-aaa'),
    deleted.join('|')
  );
  check('barrido: informa lo que borró', orphans.length === 2, `${orphans.length}`);

  // Si el plugin no puede listar, no hay derecho a borrar nada.
  deleted.length = 0;
  const failing = {
    async listPageDirs() {
      throw new Error('sin carpeta');
    },
    async deleteBookPages({dir}) {
      deleted.push(dir);
    },
  };
  const none = await sweepOrphanNativePageDirs(books, failing);
  check(
    'barrido: sin listado no borra nada',
    none.length === 0 && deleted.length === 0,
    `${none.length}/${deleted.length}`
  );
}

// 7. Cómics con las páginas en memoria: la relectura no copia los libros sin
//    cambios, así que no pasan por el importador. Se reparan con la uri del
//    listado y el id del libro como directorio.
{
  const extracted = [];
  const client = {
    async extractCbzPages({uri, key}) {
      extracted.push({uri, key});
      return {
        dir: `/files/library-books/${key}`,
        pages: [
          {name: '02.jpg', path: `/files/library-books/${key}/02.jpg`, size: 20},
          {name: '01.jpg', path: `/files/library-books/${key}/01.jpg`, size: 10},
        ],
      };
    },
  };
  const uri = 'content://tree/comics/01.cbz';
  const blobComic = {
    id: 'book-1f695d7438a1',
    category: 'comic',
    comicPages: [
      {id: 'cbz-p-1', imageUrl: 'blob:http://localhost/1', title: 'Página 1'},
      {id: 'cbz-p-2', imageUrl: 'blob:http://localhost/2', title: 'Página 2'},
    ],
  };
  const repaired = await restoreNativeCbzPages(blobComic, uri, client);
  check(
    'páginas: se descomprime el archivo del listado con el id del libro',
    extracted[0]?.uri === uri && extracted[0]?.key === blobComic.id,
    JSON.stringify(extracted[0])
  );
  const names = repaired?.comicPages.map((page) => page.imageUrl.split('/').pop()).join(',');
  check('páginas: el orden lo define el nombre de la entrada', names === '01.jpg,02.jpg', names);
  check(
    'páginas: el id y los títulos no cambian',
    repaired?.id === blobComic.id && repaired?.comicPages[0]?.title === 'Página 1'
  );
  check(
    'páginas: el directorio queda con el nombre del id',
    Boolean(repaired?.comicPages[0]?.imageUrl.includes(`/library-books/${blobComic.id}/`))
  );

  const already = await restoreNativeCbzPages(repaired, uri, client);
  check(
    'páginas: lo que ya está en disco no se vuelve a descomprimir',
    already === null && extracted.length === 1,
    `${extracted.length} extracciones`
  );
  const failing = {
    async extractCbzPages() {
      const error = new Error('sin permiso');
      error.code = 'NO_PERMISSION';
      throw error;
    },
  };
  check(
    'páginas: si el plugin no puede, el libro queda como estaba',
    (await restoreNativeCbzPages(blobComic, uri, failing)) === null
  );
  check(
    'páginas: un libro sin páginas no pide nada',
    (await restoreNativeCbzPages({id: 'book-x', category: 'novel'}, uri, failing)) === null
  );
}

// 8. Las dos entradas a la carpeta nativa reparan esos cómics, y resuelven los
//    libros por ruta antes de que el renombre de ids deje viejo el prop.
{
  const view = fs.readFileSync(LIBRARY_VIEW, 'utf8');
  check(
    'relectura: el mapa por ruta se arma antes de adoptar ids',
    (view.match(/const booksByPath = libraryBooksByPath\(/g) ?? []).length === 2
  );
  check(
    'relectura: repara las páginas en las dos entradas a la carpeta',
    (view.match(/await restoreFolderCbzPages\(/g) ?? []).length === 2
  );
  check(
    'relectura: la reparación va después de importar',
    /await importFolderFiles\(files, nativeFolder\.name[\s\S]{0,900}await restoreFolderCbzPages\(nativeFolder\.name, listed, booksByPath\)/.test(
      view
    )
  );
  // Lo que importa: la reparación ocurre con el estado encendido. Si importar
  // lo apaga antes, un CBZ grande se descomprime sin aviso y con la pantalla
  // en reposo.
  const repairAt = view.indexOf('await restoreFolderCbzPages(nativeFolder.name, listed, booksByPath)');
  const closeAfterRepair = view.indexOf('setIsImportingFolder(false)', repairAt);
  check(
    'relectura: el estado sigue encendido durante la reparación',
    repairAt > 0 && closeAfterRepair > repairAt && view.indexOf('setIsImportingFolder(false)', repairAt + 1) === closeAfterRepair
  );
  check(
    'relectura: la importación no apaga el estado por su cuenta',
    (view.match(/closeState: false/g) ?? []).length === 2 &&
      /if \(options\.closeState !== false\) setIsImportingFolder\(false\)/.test(view)
  );
  check(
    'relectura: el aviso dice que se están descomprimiendo páginas',
    (view.match(/setFolderMessage\(ui\.libraryFolderPagesWorking\);/g) ?? []).length === 2
  );
  check(
    'relectura: el mensaje cuenta los cómics que pasaron a disco',
    (view.match(/noteRestoredPages\(restored, summary\.message\)/g) ?? []).length === 2 &&
      /fill\(ui\.libraryFolderPages, \{count: restored\.repaired\}\)/.test(view)
  );
  // Un tope por pasada: decenas de CBZ no se descomprimen de una vez.
  const restoreStart = view.indexOf('const restoreFolderCbzPages');
  const restoreBody = view.slice(restoreStart, view.indexOf('const blockedImportFailures'));
  check(
    'reparación: hay un tope por pasada',
    /const MAX_PAGE_RESTORES_PER_PASS = \d+;/.test(view) &&
      /if \(repairedCount >= MAX_PAGE_RESTORES_PER_PASS\)/.test(restoreBody),
    (view.match(/MAX_PAGE_RESTORES_PER_PASS = (\d+);/) ?? [])[1] ?? 'sin tope'
  );
  check(
    'reparación: el resto queda para la próxima relectura',
    /pendingCount \+= 1;/.test(restoreBody) &&
      /return \{repaired: repairedCount, pending: pendingCount\};/.test(restoreBody) &&
      /fill\(ui\.libraryFolderPagesPending, \{count: restored\.pending\}\)/.test(view)
  );
  check(
    'reparación: el tope no toca la importación normal',
    restoreBody.includes('restoreNativeCbzPages') &&
      !restoreBody.includes('importFilesToLibrary') &&
      /for \(const file of pending\)/.test(view)
  );
}

// 9. El importador de la carpeta no depende del mapa de fuentes: la uri se la
//    pasa quien ya la tiene del listado, y el directorio de páginas se nombra
//    con el id por contenido.
{
  const importer = fs.readFileSync(IMPORTER, 'utf8');
  const view = fs.readFileSync(LIBRARY_VIEW, 'utf8');
  check(
    'importador: usa la uri del listado antes que el mapa en memoria',
    /options\.sourceUri \?\?\s*\(supportsNativeLibraryFolder\(\) \? nativeSourceOf\(relativePath\) : null\)/.test(
      importer
    )
  );
  check(
    'importador: el directorio de páginas sale del id que fija quien importa',
    /const key = options\.pageDirKey \|\| folderBookId\(relativePath\)/.test(importer)
  );
  // Elegir la carpeta, releerla, reintentar un fallo y el atajo del dispositivo:
  // todas pasan la uri que ya tiene el listado, sin volver a pedirla.
  check(
    'carpeta: las cuatro entradas pasan la uri del listado',
    (view.match(/sourceUri: nativeUri\(/g) ?? []).length === 4,
    `${(view.match(/sourceUri: nativeUri\(/g) ?? []).length} entradas`
  );
  check(
    'carpeta: el id por contenido nombra el directorio de páginas',
    /pageDirKey: contentId \?\? folderBookId\(path\)/.test(view)
  );
}

// 10. Qué cómic necesita sus páginas en disco: los que están en memoria o no
//     tienen.
{
  const comic = (pages) => ({id: 'book-1f695d7438a1', category: 'comic', comicPages: pages});
  check(
    'páginas en memoria: necesita disco',
    needsDiskPages(comic([{id: 'p1', imageUrl: 'blob:http://localhost/1', title: '1'}]))
  );
  check(
    'páginas en disco: no necesita nada',
    !needsDiskPages(
      comic([{id: 'p1', imageUrl: '/files/library-books/book-1f695d7438a1/01.jpg', title: '1'}])
    )
  );
  check('sin páginas: necesita disco', needsDiskPages({id: 'book-x', category: 'comic'}));
}

if (problems.length > 0) {
  console.error(`\n${problems.length} comprobación(es) fallida(s):`);
  for (const problem of problems) console.error(`  ✖ ${problem}`);
  process.exit(1);
}

console.log('\nImportación nativa: URL, respaldo por bloques, rechazos y omitidos en orden.');
