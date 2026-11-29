#!/usr/bin/env bun
/**
 * Comprueba el formato, la validación y el merge del respaldo.
 *
 *   bun scripts/check-library-backup.mjs
 *
 * Lo que cubre:
 *
 *  1. por defecto el respaldo es sólo datos (progreso, notas, colecciones,
 *     estadísticas y ajustes) y no lleva libros ni imágenes;
 *  2. con `includeBooks` los libros viajan con sus imágenes como archivos del
 *     contenedor, no en base64;
 *  3. al importar, el progreso gana por `lastReadAt` y un respaldo viejo no
 *     devuelve la página atrás ni desmarca un libro terminado;
 *  4. ajustes y colecciones no se aplican salvo que se pidan;
 *  5. el formato rechaza versiones ajenas, progreso fuera de rango, libros
 *     repetidos y estadísticas con la forma equivocada.
 */
import JSZip from 'jszip';
import {
  readStoredBookRecords,
  writeStoredBookRecords,
} from '../src/utils/bookStorage.ts';
import { loadCatalogEntries, saveCatalogEntries } from '../src/utils/libraryCatalog.ts';
import {
  applyBackup,
  BackupTooLargeError,
  estimateBackupBytes,
  exportBackup,
  MAX_BACKUP_BYTES,
  parseBackup,
  parseBackupFile,
  previewBackup,
} from '../src/utils/libraryBackup.ts';
import { buildZip, readZip, runBackupZipRequest } from '../src/utils/backupZip.ts';
import { assembleBackupZip, readBackupZip } from '../src/utils/backupZipClient.ts';

/** Los dos ZIP tienen que ser iguales byte a byte. */
function equalBytes(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

const JPEG_WORKER = new Uint8Array(2048).fill(9);

/**
 * IndexedDB mínimo en memoria. Fuera del navegador no existe, y sin él
 * `bookStorage` devuelve listas vacías y `applyBackup` no escribe nada; con esto
 * la ida y vuelta del respaldo se prueba de verdad, con los blobs incluidos.
 * Sólo implementa lo que usa `bookStorage`: open, transacción, put, delete y
 * getAll, resolviendo en microtareas como la API real.
 */
function installMemoryIndexedDb() {
  const bases = new Map(); // nombre -> Map(almacén -> Map(id -> registro))

  const base = (name) => {
    if (!bases.has(name)) bases.set(name, new Map());
    return bases.get(name);
  };

  // Una transacción puede abarcar varios stores (`['books', 'contents']`),
  // como la API real: cada `objectStore(nombre)` opera sobre su propio mapa y
  // las escrituras se ven al instante dentro de la transacción.
  const transaccion = (storeNames, name) => {
    const data = base(name);
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    for (const storeName of names) {
      if (!data.has(storeName)) data.set(storeName, new Map());
    }
    const tx = { error: null, oncomplete: null, onerror: null };
    queueMicrotask(() => tx.oncomplete?.());
    tx.objectStore = (storeName) => {
      const store = data.get(storeName);
      return {
        put: (record) => {
          store.set(record.id, record);
        },
        delete: (id) => {
          store.delete(id);
        },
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
        // `result` va antes de `onupgradeneeded`: `bookStorage` lo usa ahí para
        // crear el almacén, igual que la API real.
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

let failures = 0;

function check(label, condition, detail) {
  if (condition) {
    console.log(`  ✓ ${label}`);
    return;
  }
  failures += 1;
  console.error(`  ✖ ${label}${detail === undefined ? '' : ` — ${detail}`}`);
}

const emptyState = () => ({
  progress: {},
  bookmarks: [],
  highlights: [],
  collections: { customNames: [], assignments: {} },
  stats: { dailyGoalMinutes: 30, logs: {}, monthlyHistory: [] },
  settings: {},
});

const progress = (bookId, pageIndex, lastReadAt, extra = {}) => ({
  bookId,
  pageIndex,
  totalPages: 200,
  percentage: Math.round((pageIndex / 200) * 100),
  lastReadAt,
  ...extra,
});

const manifest = (sections) => ({
  format: 'papelvivo-backup',
  formatVersion: 2,
  exportedAt: '2026-11-20T10:00:00.000Z',
  library: { books: [] },
  progress: {},
  bookmarks: [],
  highlights: [],
  collections: { customNames: [], assignments: {} },
  stats: { dailyGoalMinutes: 30, logs: {}, monthlyHistory: [] },
  settings: {},
  ...sections,
});

/** Arma un contenedor como el que produce la app, sin pasar por IndexedDB. */
async function archive(payload, files = {}) {
  const zip = new JSZip();
  zip.file('backup.json', JSON.stringify(payload));
  for (const [path, bytes] of Object.entries(files)) {
    zip.file(path, bytes, { compression: 'STORE' });
  }
  return parseBackup(await zip.generateAsync({ type: 'arraybuffer' }));
}

console.log('Exportación: sólo datos por defecto');

const estadoDatos = {
  ...emptyState(),
  progress: { libro: progress('libro', 12, 5_000) },
  appVersion: '1.0.2',
};
const datos = await exportBackup(estadoDatos);
check('el archivo es .pvbackup', datos.fileName.endsWith('.pvbackup'), datos.fileName);
check('sin libros pesa kilobytes', datos.bytes < 8 * 1024, `${datos.bytes} bytes`);
check('no exporta libros si no se piden', datos.books === 0, String(datos.books));

console.log('Peso estimado antes de exportar');

const estimado = estimateBackupBytes(estadoDatos);
check(
  'el estimado acompaña al archivo real',
  Math.abs(estimado - datos.bytes) <= 400,
  `${estimado} vs ${datos.bytes}`
);
check(
  'el estimado sin libros es de kilobytes',
  estimado > 200 && estimado < 8 * 1024,
  String(estimado)
);
const conNotasExtras = estimateBackupBytes({
  ...estadoDatos,
  bookmarks: Array.from({ length: 20 }, (_, i) => ({
    id: `m${i}`,
    bookId: 'libro',
    pageIndex: i,
    label: 'nota',
    createdAt: '2026-11-20T00:00:00.000Z',
  })),
});
check(
  'el estimado crece con las notas',
  conNotasExtras > estimado,
  `${conNotasExtras} vs ${estimado}`
);

const soloDatos = await parseBackup(await datos.blob.arrayBuffer());
check('el propio contenedor se vuelve a leer', soloDatos.ok === true, JSON.stringify(soloDatos.errors));
check(
  'el manifiesto no trae libros',
  soloDatos.ok && soloDatos.archive.backup.library.books.length === 0,
  soloDatos.ok ? String(soloDatos.archive.backup.library.books.length) : 'inválido'
);
check('no hay imágenes sueltas', soloDatos.ok && soloDatos.archive.images.size === 0);

console.log('Catálogo en el respaldo');

const entradaCatalogo = {
  id: 'book-1f695d7438a1',
  folderUri: 'content://tree/primaria',
  path: 'comics/01.cbz',
  name: '01.cbz',
  size: 1024,
  modified: 1_700_000_000_000,
  contentId: 'book-1f695d7438a1',
  inLibrary: true,
};
await saveCatalogEntries([entradaCatalogo]);

const conCatalogo = await exportBackup(estadoDatos);
const manifiesto = JSON.parse((await readZip(await conCatalogo.blob.arrayBuffer())).manifest);
check(
  'el respaldo lleva las entradas del catálogo',
  manifiesto.catalog?.entries?.length === 1,
  JSON.stringify(manifiesto.catalog)
);
check(
  'la entrada viaja con su id de contenido',
  manifiesto.catalog?.entries?.[0]?.contentId === entradaCatalogo.contentId
);
check(
  'el catálogo no vuelve pesado el respaldo de datos',
  conCatalogo.bytes < 8 * 1024,
  `${conCatalogo.bytes} bytes`
);

const otroArchivo = {
  ...entradaCatalogo,
  id: 'seen-aaaaaaaaaaaa',
  path: 'novelas/02.epub',
  name: '02.epub',
  contentId: null,
  inLibrary: false,
};
const conCatalogoArchivo = await archive(
  manifest({ catalog: { entries: [entradaCatalogo, otroArchivo] } })
);
check(
  'un respaldo con catálogo se valida',
  conCatalogoArchivo.ok === true,
  JSON.stringify(conCatalogoArchivo.errors)
);
const aplicadoCatalogo = await applyBackup(conCatalogoArchivo.archive, emptyState());
check(
  'el resumen cuenta las entradas del catálogo',
  aplicadoCatalogo.summary.catalog === 2,
  String(aplicadoCatalogo.summary.catalog)
);
const catalogoGuardado = await loadCatalogEntries();
check(
  'las entradas del archivo quedan guardadas',
  catalogoGuardado.some((entrada) => entrada.path === 'novelas/02.epub')
);
check(
  'lo que ya estaba en el catálogo no se borra',
  catalogoGuardado.some((entrada) => entrada.path === 'comics/01.cbz')
);

const catalogoRoto = await archive(
  manifest({ catalog: { entries: [{ id: 'x', folderUri: 'u', name: 'n' }] } })
);
check(
  'se rechaza una entrada de catálogo sin ruta',
  catalogoRoto.ok === false,
  JSON.stringify(catalogoRoto)
);

const sinLibrosGuardados = await exportBackup(emptyState(), { includeBooks: true });
check(
  'sin libros guardados pidiendo libros no exporta ninguno',
  sinLibrosGuardados.books === 0 && sinLibrosGuardados.bytes > 0,
  `${sinLibrosGuardados.books} / ${sinLibrosGuardados.bytes}`
);

console.log('Ida y vuelta con el motor real: exportar, leer e importar');

const PORTADA_REAL = new Uint8Array(1024).fill(3);
const PAGINA_REAL = new Uint8Array(2048).fill(9);
await writeStoredBookRecords([
  {
    id: 'comic-real',
    savedAt: 1_700_000_000_000,
    book: {
      id: 'comic-real',
      title: 'Ida y vuelta',
      coverUrl: 'idb-blob://cover',
      comicPages: [{ imageUrl: 'idb-blob://comic-0', chapterTitle: 'Uno', pageNumber: 1 }],
      isUserImported: true,
    },
    blobs: {
      cover: new Blob([PORTADA_REAL], { type: 'image/jpeg' }),
      'comic-0': new Blob([PAGINA_REAL], { type: 'image/jpeg' }),
    },
  },
]);

const exportado = await exportBackup(
  { ...emptyState(), progress: { 'comic-real': progress('comic-real', 5, 9_000) } },
  { includeBooks: true }
);
check('el respaldo lleva el libro', exportado.books === 1, String(exportado.books));
check(
  'y pesa al menos las imágenes',
  exportado.bytes >= PORTADA_REAL.length + PAGINA_REAL.length,
  `${exportado.bytes} bytes`
);

const releido = await parseBackup(await exportado.blob.arrayBuffer());
check('el ZIP exportado se vuelve a leer', releido.ok === true, JSON.stringify(releido.errors));
check(
  'con las dos imágenes como archivos',
  releido.ok === true && releido.archive.images.size === 2,
  releido.ok ? String(releido.archive.images.size) : 'inválido'
);

const importado = await applyBackup(releido.archive, emptyState());
check('el libro entra en la base', importado.summary.books === 1, String(importado.summary.books));
check(
  'la portada vuelve como blob',
  importado.books[0]?.coverUrl?.startsWith('blob:') === true,
  String(importado.books[0]?.coverUrl)
);

const guardados = await readStoredBookRecords();
const guardado = guardados.find((record) => record.id === 'comic-real');
check('queda guardado con su id', Boolean(guardado), String(guardados.length));
check(
  'la portada conserva sus bytes',
  guardado?.blobs.cover?.size === PORTADA_REAL.length,
  String(guardado?.blobs.cover?.size)
);
check(
  'y la página del cómic también',
  guardado?.blobs['comic-0']?.size === PAGINA_REAL.length,
  String(guardado?.blobs['comic-0']?.size)
);

console.log('Tope del contenedor: el export no genera lo que el import rechaza');

check('el tope es de 150 MiB', MAX_BACKUP_BYTES === 150 * 1024 * 1024, String(MAX_BACKUP_BYTES));

let rechazadoPorTope = null;
try {
  await exportBackup({ ...emptyState() }, { includeBooks: true, maxBytes: 1024 });
} catch (error) {
  rechazadoPorTope = error;
}
check(
  'con libros, un respaldo que pasa el tope se rechaza',
  rechazadoPorTope instanceof BackupTooLargeError,
  String(rechazadoPorTope)
);
check(
  'el rechazo lleva el peso y el tope, para poder decirlos en pantalla',
  rechazadoPorTope?.bytes > 1024 && rechazadoPorTope?.limit === 1024,
  `bytes=${rechazadoPorTope?.bytes} limit=${rechazadoPorTope?.limit}`
);
check(
  'y el mensaje propone exportar sin libros',
  rechazadoPorTope?.message?.includes('sin libros') === true,
  rechazadoPorTope?.message
);
const sinLibrosConTope = await exportBackup({ ...emptyState() }, { maxBytes: 2048 });
check(
  'sin libros se exporta igual con un tope chico',
  sinLibrosConTope.books === 0 && sinLibrosConTope.bytes <= 2048,
  String(sinLibrosConTope.bytes)
);

// El corte previo no depende de llevar libros: sin ellos el manifiesto solo
// también se compara contra el tope antes de cargar JSZip y armar el ZIP.
let rechazadoSinLibros = null;
try {
  await exportBackup({ ...emptyState() }, { maxBytes: 1 });
} catch (error) {
  rechazadoSinLibros = error;
}
check(
  'sin libros, el tope se aplica también al manifiesto solo',
  rechazadoSinLibros instanceof Error && rechazadoSinLibros.message.includes('sin libros'),
  String(rechazadoSinLibros)
);

// El corte llega antes de armar nada: si se pidiera el ZIP, este cargador lo
// delataría con otro error. Vale para los dos caminos, con libros y sin ellos.
for (const includeBooks of [false, true]) {
  let zipPedido = false;
  let rechazoPrevio = null;
  try {
    await exportBackup(
      { ...emptyState() },
      {
        includeBooks,
        maxBytes: 1,
        loadZip: async () => {
          zipPedido = true;
          throw new Error('se pidió el ZIP');
        },
      }
    );
  } catch (error) {
    rechazoPrevio = error;
  }
  check(
    includeBooks
      ? 'con libros, el corte llega antes de cargar el ZIP'
      : 'sin libros, el corte llega antes de cargar el ZIP',
    rechazoPrevio?.message?.includes('sin libros') === true && zipPedido === false,
    `zipPedido=${zipPedido} error=${rechazoPrevio?.message}`
  );
}

console.log('Worker del ZIP: mismo resultado que el camino directo');

// El worker sólo conecta `runBackupZipRequest` a `postMessage`, así que probar
// esa función es probar el worker. Se compara byte a byte con el camino directo
// y con el archivo mandado tal cual, que es lo que hace la app al importar.
const manifiestoWorker = JSON.stringify(manifest({ progress: { libro: progress('libro', 3, 1_000) } }));
const archivosWorker = [
  { path: 'images/libro/cover.jpg', blob: new Blob([JPEG_WORKER]) },
  { path: 'images/libro/page-01.jpg', blob: new Blob([JPEG_WORKER]) },
];
const zipDirecto = await buildZip(manifiestoWorker, archivosWorker);
const armadoPorWorker = await runBackupZipRequest({
  id: 1,
  kind: 'build',
  manifest: manifiestoWorker,
  files: archivosWorker,
});
check('el worker arma el contenedor', armadoPorWorker.kind === 'built', armadoPorWorker.kind);
check(
  'y da los mismos bytes que el camino directo',
  armadoPorWorker.kind === 'built' &&
    equalBytes(new Uint8Array(armadoPorWorker.data), new Uint8Array(zipDirecto)),
  `${armadoPorWorker.kind === 'built' ? armadoPorWorker.data.byteLength : '—'} vs ${zipDirecto.byteLength}`
);

const leidoDirecto = await readZip(zipDirecto);
const leidoPorWorker = await runBackupZipRequest({ id: 2, kind: 'readBytes', data: zipDirecto });
const leidoDesdeArchivo = await runBackupZipRequest({
  id: 3,
  kind: 'readFile',
  file: new Blob([zipDirecto]),
});
const describe = (contents) =>
  `${contents.manifest?.length ?? -1}|${contents.entries}|${contents.images
    .map((image) => `${image.path}:${image.blob.size}`)
    .join(',')}`;
check(
  'el worker lee el mismo manifiesto y las mismas imágenes',
  leidoPorWorker.kind === 'read' &&
    describe(leidoPorWorker.contents) === describe(leidoDirecto) &&
    leidoPorWorker.contents.manifest === manifiestoWorker,
  leidoPorWorker.kind === 'read' ? describe(leidoPorWorker.contents) : leidoPorWorker.kind
);
check(
  'y leer un archivo tal cual da lo mismo que sus bytes',
  leidoDesdeArchivo.kind === 'read' &&
    describe(leidoDesdeArchivo.contents) === describe(leidoDirecto),
  leidoDesdeArchivo.kind === 'read' ? describe(leidoDesdeArchivo.contents) : leidoDesdeArchivo.kind
);

// Sin worker (Bun, o un WebView viejo) la app cae al camino directo y tiene que
// dar exactamente lo mismo.
const leidoSinWorker = await readBackupZip(new Blob([zipDirecto]));
check(
  'sin worker, la lectura del archivo da lo mismo',
  describe(leidoSinWorker) === describe(leidoDirecto),
  describe(leidoSinWorker)
);
const archivadoSinWorker = await assembleBackupZip(manifiestoWorker, archivosWorker);
check(
  'sin worker, el armado da los mismos bytes',
  equalBytes(new Uint8Array(archivadoSinWorker), new Uint8Array(zipDirecto)),
  `${archivadoSinWorker.byteLength} vs ${zipDirecto.byteLength}`
);
const validadoSinWorker = await parseBackupFile(new Blob([zipDirecto]));
check(
  'y el archivo importado pasa la misma validación',
  validadoSinWorker.ok === true && validadoSinWorker.archive.images.size === 2,
  JSON.stringify(validadoSinWorker.ok ? validadoSinWorker.archive.images.size : validadoSinWorker.errors)
);

// El avance del worker viaja como mensajes propios: la pantalla lo usa para
// mostrar el porcentaje mientras arma o lee.
const avancesArmado = [];
await runBackupZipRequest(
  { id: 4, kind: 'build', manifest: manifiestoWorker, files: archivosWorker },
  undefined,
  (progress) => avancesArmado.push(progress)
);
check(
  'el armado informa avance hasta el final',
  avancesArmado.length > 0 &&
    avancesArmado[avancesArmado.length - 1].done === avancesArmado[avancesArmado.length - 1].total,
  JSON.stringify(avancesArmado.slice(-2))
);

const avancesLectura = [];
await runBackupZipRequest(
  { id: 5, kind: 'readFile', file: new Blob([zipDirecto]) },
  undefined,
  (progress) => avancesLectura.push(progress)
);
check(
  'la lectura avanza imagen por imagen',
  avancesLectura.length === 2 &&
    avancesLectura[0].done === 1 &&
    avancesLectura[1].done === 2 &&
    avancesLectura[1].total === 2,
  JSON.stringify(avancesLectura)
);

const avancesCliente = [];
await assembleBackupZip(manifiestoWorker, archivosWorker, (progress) =>
  avancesCliente.push(progress)
);
check(
  'sin worker, el avance también llega a la pantalla',
  avancesCliente.length > 0, String(avancesCliente.length)
);

console.log('Importación: las imágenes son archivos, no base64');

const JPEG = new Uint8Array(4096).fill(7);
const conImagen = await archive(
  manifest({
    library: {
      books: [
        {
          id: 'comic-1',
          savedAt: 1,
          book: { title: 'Comic', coverUrl: 'images/comic-1/cover.jpg', comicPages: [] },
        },
      ],
    },
  }),
  { 'images/comic-1/cover.jpg': JPEG }
);
check('un contenedor con imágenes es válido', conImagen.ok === true, JSON.stringify(conImagen.errors));
check(
  'la imagen se lee como binario',
  conImagen.ok && conImagen.archive.images.get('images/comic-1/cover.jpg')?.size === JPEG.length,
  conImagen.ok ? String(conImagen.archive.images.get('images/comic-1/cover.jpg')?.size) : 'inválido'
);

const conDataUrl = await archive(
  manifest({
    library: {
      books: [
        {
          id: 'comic-1',
          savedAt: 1,
          book: { title: 'Comic', coverUrl: 'data:image/jpeg;base64,AAAA' },
        },
      ],
    },
  })
);
check('se rechaza un data: URL en el manifiesto', conDataUrl.ok === false, JSON.stringify(conDataUrl));

const sinArchivo = await archive(
  manifest({
    library: {
      books: [
        { id: 'comic-1', savedAt: 1, book: { title: 'Comic', coverUrl: 'images/comic-1/cover.jpg' } },
      ],
    },
  })
);
check('se rechaza una imagen citada que no está', sinArchivo.ok === false, JSON.stringify(sinArchivo));

const rutaPadre = await archive(
  manifest({
    library: {
      books: [{ id: 'comic-1', savedAt: 1, book: { title: 'Comic', coverUrl: 'images/../evil.jpg' } }],
    },
  })
);
check('se rechaza una ruta con ..', rutaPadre.ok === false, JSON.stringify(rutaPadre));
check(
  'y el motivo nombra la ruta esperada',
  rutaPadre.ok === false && rutaPadre.errors.some((error) => error.includes('images/')),
  rutaPadre.ok ? 'válido' : rutaPadre.errors.join('; ')
);
const rutaFuera = await archive(
  manifest({
    library: {
      books: [{ id: 'comic-1', savedAt: 1, book: { title: 'Comic', coverUrl: '../../etc/passwd' } }],
    },
  })
);
check('se rechaza una ruta fuera de images/', rutaFuera.ok === false, JSON.stringify(rutaFuera));

console.log('Importación: ida y vuelta completa con imágenes');

const PORTADA = new Uint8Array(1024).fill(3);
const PAGINA = new Uint8Array(2048).fill(9);
const completo = await archive(
  manifest({
    library: {
      books: [
        {
          id: 'comic-9',
          savedAt: 5,
          book: {
            title: 'Ida y vuelta',
            coverUrl: 'images/comic-9/cover.jpg',
            comicPages: [
              { imageUrl: 'images/comic-9/page-01.jpg', chapterTitle: 'Uno', pageNumber: 1 },
            ],
          },
        },
      ],
    },
  }),
  { 'images/comic-9/cover.jpg': PORTADA, 'images/comic-9/page-01.jpg': PAGINA }
);
check('el contenedor completo es válido', completo.ok === true, JSON.stringify(completo.errors));
check(
  'cada imagen llega con sus bytes',
  completo.ok === true &&
    completo.archive.images.get('images/comic-9/cover.jpg')?.size === PORTADA.length &&
    completo.archive.images.get('images/comic-9/page-01.jpg')?.size === PAGINA.length
);
const aplicadoCompleto = await applyBackup(completo.archive, emptyState());
check(
  'el libro se escribe una vez',
  aplicadoCompleto.summary.books === 1,
  String(aplicadoCompleto.summary.books)
);
check(
  'la portada queda enlazada al blob',
  aplicadoCompleto.books[0]?.coverUrl?.startsWith('blob:') === true,
  String(aplicadoCompleto.books[0]?.coverUrl)
);
check(
  'y la página del cómic también',
  aplicadoCompleto.books[0]?.comicPages?.[0]?.imageUrl?.startsWith('blob:') === true,
  String(aplicadoCompleto.books[0]?.comicPages?.[0]?.imageUrl)
);

const jsonViejo = await parseBackup(new TextEncoder().encode('{"format":"papelvivo-backup"}').buffer);
check('un JSON suelto se rechaza con pista', jsonViejo.ok === false, JSON.stringify(jsonViejo));

console.log('Progreso: gana la lectura más reciente');

const actual = { ...emptyState(), progress: { libro: progress('libro', 80, 9_000) } };
const viejo = await archive(manifest({ progress: { libro: progress('libro', 3, 1_000) } }));
const aplicadoViejo = await applyBackup(viejo.archive, actual);
check(
  'un respaldo viejo no retrocede la página',
  aplicadoViejo.progress.libro.pageIndex === 80,
  `quedó en ${aplicadoViejo.progress.libro.pageIndex}`
);
check(
  'tampoco toca su lastReadAt',
  aplicadoViejo.progress.libro.lastReadAt === 9_000,
  String(aplicadoViejo.progress.libro.lastReadAt)
);

const nuevo = await archive(manifest({ progress: { libro: progress('libro', 140, 12_000) } }));
const aplicadoNuevo = await applyBackup(nuevo.archive, actual);
check('un respaldo más nuevo avanza la página', aplicadoNuevo.progress.libro.pageIndex === 140);

const empate = await archive(manifest({ progress: { libro: progress('libro', 10, 9_000) } }));
const aplicadoEmpate = await applyBackup(empate.archive, actual);
check('con el mismo lastReadAt no se retrocede', aplicadoEmpate.progress.libro.pageIndex === 80);

const sinFecha = await archive(
  manifest({ progress: { libro: { pageIndex: 3, totalPages: 200, percentage: 2 } } })
);
check(
  'sin lastReadAt se toma 0, no la hora actual',
  sinFecha.ok && sinFecha.archive.backup.progress.libro.lastReadAt === 0,
  sinFecha.ok ? String(sinFecha.archive.backup.progress.libro.lastReadAt) : 'inválido'
);
const aplicadoSinFecha = await applyBackup(sinFecha.archive, actual);
check(
  'sin lastReadAt no retrocede la página',
  aplicadoSinFecha.progress.libro.pageIndex === 80,
  `quedó en ${aplicadoSinFecha.progress.libro.pageIndex}`
);

console.log('Progreso: los libros terminados no se desmarcan');

const terminado = {
  ...emptyState(),
  progress: { libro: progress('libro', 199, 9_000, { completed: true, completedAt: 8_500 }) },
};
const aMedias = await archive(manifest({ progress: { libro: progress('libro', 40, 2_000) } }));
const aplicadoMedias = await applyBackup(aMedias.archive, terminado);
check('sigue marcado como terminado', aplicadoMedias.progress.libro.completed === true);
check('conserva completedAt', aplicadoMedias.progress.libro.completedAt === 8_500);

const masNuevoSinCompletar = await archive(
  manifest({ progress: { libro: progress('libro', 120, 20_000, { completed: false }) } })
);
const aplicadoMasNuevo = await applyBackup(masNuevoSinCompletar.archive, terminado);
check(
  'una entrada más nueva y sin completed no lo desmarca',
  aplicadoMasNuevo.progress.libro.completed === true,
  JSON.stringify(aplicadoMasNuevo.progress.libro)
);
check('y conserva el completedAt original', aplicadoMasNuevo.progress.libro.completedAt === 8_500);
check(
  'pero sí avanza la página que trae el archivo',
  aplicadoMasNuevo.progress.libro.pageIndex === 120
);

console.log('Resto del merge');

const conNotas = {
  ...emptyState(),
  bookmarks: [
    { id: 'm1', bookId: 'libro', pageIndex: 5, label: 'viejo', createdAt: '2026-11-01T00:00:00.000Z' },
    { id: 'm2', bookId: 'libro', pageIndex: 9, label: 'propio', createdAt: '2026-11-02T00:00:00.000Z' },
  ],
  collections: { customNames: ['Favoritos'], assignments: { libro: ['Favoritos'] } },
  settings: { fontSize: 18, theme: 'claro' },
  stats: {
    dailyGoalMinutes: 20,
    logs: { '2026-11-26': { date: '2026-11-26', minutes: 50, pagesRead: 30 } },
    monthlyHistory: [],
  },
};
const mixto = await archive(
  manifest({
    bookmarks: [
      { id: 'm1', bookId: 'libro', pageIndex: 5, label: 'nuevo', createdAt: '2026-11-20T00:00:00.000Z' },
      { id: 'm3', bookId: 'otro', pageIndex: 1, label: 'sumado', createdAt: '2026-11-20T00:00:00.000Z' },
    ],
    collections: { customNames: ['Favoritos', 'Pendientes'], assignments: { otro: ['Pendientes'] } },
    settings: { fontSize: 24, noExiste: true },
    stats: {
      dailyGoalMinutes: 30,
      logs: { '2026-11-26': { date: '2026-11-26', minutes: 20, pagesRead: 10 } },
      monthlyHistory: [],
    },
  })
);
check('el contenedor de prueba es válido', mixto.ok === true, JSON.stringify(mixto.errors));
const aplicado = await applyBackup(mixto.archive, conNotas, {
  applySettings: true,
  applyCollections: true,
});
check('la nota con el mismo id se reemplaza', aplicado.bookmarks.find((b) => b.id === 'm1')?.label === 'nuevo');
check('la nota nueva se suma', aplicado.bookmarks.some((b) => b.id === 'm3'));
check('la nota propia se conserva', aplicado.bookmarks.some((b) => b.id === 'm2'));
check('los ajustes conocidos se aplican', aplicado.settings.fontSize === 24);
check('las claves desconocidas se ignoran', !('noExiste' in aplicado.settings));
check('los minutos del día no bajan', aplicado.stats.logs['2026-11-26'].minutes === 50);

console.log('Vista previa antes de aplicar');

const estadoPrevio = {
  ...emptyState(),
  progress: { libro: progress('libro', 80, 9_000) },
  bookmarks: [
    { id: 'm1', bookId: 'libro', pageIndex: 5, label: 'propia', createdAt: '2026-11-01T00:00:00.000Z' },
    { id: 'm2', bookId: 'libro', pageIndex: 6, label: 'sólo acá', createdAt: '2026-11-01T00:00:00.000Z' },
  ],
};
const previa = await archive(
  manifest({
    progress: { libro: progress('libro', 3, 1_000), otro: progress('otro', 10, 5_000) },
    bookmarks: [
      { id: 'm1', bookId: 'libro', pageIndex: 5, label: 'del archivo', createdAt: '2026-11-20T00:00:00.000Z' },
      { id: 'm3', bookId: 'otro', pageIndex: 7, label: 'nueva', createdAt: '2026-11-20T00:00:00.000Z' },
    ],
  })
);
const vista = previewBackup(previa.archive, estadoPrevio);
check(
  'un progreso del archivo gana y el otro queda',
  vista.progress.applied === 1 && vista.progress.kept === 1,
  JSON.stringify(vista.progress)
);
check('cuenta la nota nueva', vista.notes.added === 1, String(vista.notes.added));
check('cuenta la nota reemplazada', vista.notes.updated === 1, String(vista.notes.updated));
check('y la que queda sin tocar', vista.notes.kept === 1, String(vista.notes.kept));
check('sin libros en el archivo', vista.books === 0, String(vista.books));
const antesDelPreview = JSON.stringify(estadoPrevio);
previewBackup(previa.archive, estadoPrevio);
check('la vista previa no muta el estado', JSON.stringify(estadoPrevio) === antesDelPreview);

// La vista previa no lleva reglas propias: lo que anuncia tiene que ser lo que
// el merge deja. Se aplica de verdad y se compara contra el recuento previo.
const aplicadoDelPreview = await applyBackup(previa.archive, estadoPrevio);
const progresoDelArchivo = previa.archive.backup.progress;
const ganadosReales = Object.keys(aplicadoDelPreview.progress).filter(
  (bookId) =>
    progresoDelArchivo[bookId] &&
    aplicadoDelPreview.progress[bookId].lastReadAt === progresoDelArchivo[bookId].lastReadAt
).length;
check(
  'la vista previa anuncia el mismo progreso que aplica el merge',
  ganadosReales === vista.progress.applied,
  `${ganadosReales} vs ${vista.progress.applied}`
);
check(
  'los recuentos de notas suman lo que queda tras el merge',
  vista.notes.added + vista.notes.updated + vista.notes.kept ===
    aplicadoDelPreview.bookmarks.length + aplicadoDelPreview.highlights.length,
  `${vista.notes.added}+${vista.notes.updated}+${vista.notes.kept} vs ${
    aplicadoDelPreview.bookmarks.length + aplicadoDelPreview.highlights.length
  }`
);

console.log('Ajustes y colecciones: sólo si se piden');

const sinExtras = await applyBackup(mixto.archive, conNotas);
check('sin pedirlo no cambia el tema', sinExtras.settings.theme === 'claro');
check('sin pedirlo no cambia el tamaño de letra', sinExtras.settings.fontSize === 18);
check(
  'sin pedirlo no se suman colecciones',
  sinExtras.collections.customNames.join(',') === 'Favoritos',
  sinExtras.collections.customNames.join(',')
);
check('sin pedirlo no se reasignan libros', sinExtras.collections.assignments.libro.join(',') === 'Favoritos');

const conExtras = await applyBackup(mixto.archive, conNotas, {
  applySettings: true,
  applyCollections: true,
});
check('pidiéndolo aplica los ajustes', conExtras.settings.fontSize === 24);
check(
  'pidiéndolo une las colecciones',
  conExtras.collections.customNames.join(',') === 'Favoritos,Pendientes',
  conExtras.collections.customNames.join(',')
);

console.log('Formato');

const futuro = await archive(manifest({ formatVersion: 4 }));
check('se rechaza una versión más nueva', futuro.ok === false, JSON.stringify(futuro));
const cero = await archive(manifest({ formatVersion: 1 }));
check('se rechaza una versión anterior', cero.ok === false, JSON.stringify(cero));
const anterior = await archive(manifest({ formatVersion: 2 }));
check(
  'el 2 se sigue leyendo, con el catálogo vacío',
  anterior.ok === true && anterior.archive.backup.catalog.entries.length === 0,
  JSON.stringify(anterior)
);
const fueraDeRango = await archive(
  manifest({ progress: { libro: { pageIndex: 5, totalPages: 10, percentage: 140 } } })
);
check('se rechaza un porcentaje fuera de rango', fueraDeRango.ok === false, JSON.stringify(fueraDeRango));
const paginaNegativa = await archive(
  manifest({ progress: { libro: { bookId: 'libro', pageIndex: -1, totalPages: 10, percentage: 0 } } })
);
check('se rechaza una página negativa', paginaNegativa.ok === false, JSON.stringify(paginaNegativa));

const libroDuplicado = await archive(
  manifest({
    library: {
      books: [
        { id: 'comic-1', savedAt: 1, book: { title: 'Cómic' } },
        { id: 'comic-1', savedAt: 2, book: { title: 'El mismo, otra vez' } },
      ],
    },
  })
);
check('se rechaza un libro repetido', libroDuplicado.ok === false, JSON.stringify(libroDuplicado));
check(
  'y el motivo nombra el id repetido',
  libroDuplicado.ok === false && libroDuplicado.errors.some((error) => error.includes('dos veces')),
  libroDuplicado.ok ? 'válido' : libroDuplicado.errors.join('; ')
);
const unSoloLibro = await archive(
  manifest({ library: { books: [{ id: 'comic-1', savedAt: 1, book: { title: 'Cómic' } }] } })
);
check('el mismo libro una vez sí es válido', unSoloLibro.ok === true, JSON.stringify(unSoloLibro.errors));

const logsRotas = await archive(
  manifest({ stats: { dailyGoalMinutes: 30, logs: 'no es un objeto', monthlyHistory: [] } })
);
check('se rechazan stats con logs que no son objeto', logsRotas.ok === false, JSON.stringify(logsRotas));
const mesesRotas = await archive(
  manifest({ stats: { dailyGoalMinutes: 30, logs: {}, monthlyHistory: 'no es una lista' } })
);
check(
  'se rechazan stats con meses que no son lista',
  mesesRotas.ok === false,
  JSON.stringify(mesesRotas)
);
const metaRotas = await archive(
  manifest({ stats: { dailyGoalMinutes: -5, logs: {}, monthlyHistory: [] } })
);
check('se rechazan stats con meta inválida', metaRotas.ok === false, JSON.stringify(metaRotas));
const sinManifiesto = await (async () => {
  const zip = new JSZip();
  zip.file('otro.txt', 'hola');
  return parseBackup(await zip.generateAsync({ type: 'arraybuffer' }));
})();
check('se rechaza un contenedor sin backup.json', sinManifiesto.ok === false, JSON.stringify(sinManifiesto));

if (failures > 0) {
  console.error(`\n${failures} comprobación(es) fallida(s).`);
  process.exit(1);
}

console.log('\nRespaldo: sólo datos por defecto, imágenes opcionales y merge por última lectura.');
