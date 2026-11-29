#!/usr/bin/env bun
/**
 * Comprueba el detalle de los libros que no se pudieron importar.
 *
 *   bun scripts/check-folder-failures.mjs
 *
 * Antes sólo se contaban. Ahora cada libro que falla viaja con su nombre y su
 * motivo (no cabe en memoria, no se pudo leer, sin permiso, dañado), para poder
 * mostrarlo y ofrecer el selector de archivos sueltos. Aquí se ejercita el
 * mapeo de los códigos del plugin y que un fallo no frene al resto.
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {
  importFailureDetail,
  importFailureReason,
  isMemoryFailure,
  readNativeBooks,
} from '../src/utils/libraryFolderNative.ts';
import {ImportError} from '../src/utils/importErrors.ts';
import {
  fingerprintOf,
  indexKey,
  isImportBlocked,
  isUnchanged,
  pendingBooks,
  recordImportFailure,
  rememberBooks,
} from '../src/utils/libraryIndex.ts';

const PLUGIN_SOURCE = fileURLToPath(
  new URL('../android/app/src/main/java/com/papelvivo/app/LibraryFolderPlugin.java', import.meta.url)
);
const TRANSLATIONS = fileURLToPath(new URL('../src/i18n/translations.ts', import.meta.url));

const problems = [];
const check = (label, condition, detail = '') => {
  const line = detail ? `${label} (${detail})` : label;
  if (condition) console.log(`✔ ${line}`);
  else problems.push(line);
};

const book = (path) => ({name: path.split('/').pop(), path, uri: `content://x/${path}`});

/** El plugin rechaza con `call.reject(mensaje, CODIGO)`: eso llega como `.code`. */
const rejected = (code) => Object.assign(new Error('rechazado'), code ? {code} : {});

function bridge({fails = {}, body = 'ok'} = {}) {
  const copied = [];
  const plugin = {
    async pickDirectory() {},
    async pickBooks() {},
    async listBooks() {},
    async copyToCache({uri, relativePath}) {
      if (uri in fails) throw rejected(fails[uri]);
      copied.push(relativePath);
      return {path: `/cache/${relativePath}`, relativePath};
    },
    async readCachedChunk({offset}) {
      return {data: Buffer.from(body).toString('base64'), nextOffset: offset + body.length, done: true};
    },
    async deleteCachedBook() {},
  };
  return {plugin, copied};
}

const originalFetch = globalThis.fetch;
globalThis.fetch = async () => {
  throw new Error('sin ruta local');
};

// 1. Cada código del plugin tiene su motivo.
{
  const cases = [
    ['NO_PERMISSION', 'no-permission'],
    ['READ_FAILED', 'unreadable'],
    ['COPY_FAILED', 'unreadable'],
    ['OPEN_FAILED', 'unreadable'],
    ['ALGO_RARO', 'unknown'],
    [undefined, 'unknown'],
  ];
  for (const [code, expected] of cases) {
    const item = book(`libros/${code ?? 'sin-codigo'}.cbz`);
    const {plugin} = bridge({fails: {[item.uri]: code}});
    const {failures} = await readNativeBooks([item], plugin);
    check(
      `código ${code ?? '(sin código)'} → ${expected}`,
      failures.length === 1 && failures[0].reason === expected,
      failures[0]?.reason ?? 'sin fallo'
    );
  }
}

// 2. Se informan nombre y ruta, no sólo el motivo.
{
  const item = book('comics/roto.cbz');
  const {plugin} = bridge({fails: {[item.uri]: 'COPY_FAILED'}});
  const {failures} = await readNativeBooks([item], plugin);
  check('el fallo lleva el nombre', failures[0]?.name === 'roto.cbz', failures[0]?.name);
  check('el fallo lleva la ruta', failures[0]?.path === 'comics/roto.cbz', failures[0]?.path);
}

// 3. Un fallo no frena al resto, y los conteos cuadran.
{
  const ok1 = book('comics/01.cbz');
  const unreadable = book('comics/enorme.cbz');
  const broken = book('libros/roto.epub');
  const denied = book('libros/ajeno.pdf');
  const {plugin, copied} = bridge({
    fails: {[unreadable.uri]: 'COPY_FAILED', [broken.uri]: 'READ_FAILED', [denied.uri]: 'NO_PERMISSION'},
  });
  const {files, skipped, failures} = await readNativeBooks([ok1, unreadable, broken, denied], plugin);
  check('se importa el que sí se puede', files.length === 1 && copied.length === 1);
  check('el conteo de omitidos sigue existiendo', skipped === 3, `${skipped}`);
  check('se detallan los tres fallos', failures.length === 3, `${failures.length}`);
  check(
    'cada fallo conserva su motivo',
    failures.map((item) => item.reason).join(',') === 'unreadable,unreadable,no-permission',
    failures.map((item) => item.reason).join(',')
  );
  check(
    'el orden del listado se respeta',
    failures.map((item) => item.name).join(',') === 'enorme.cbz,roto.epub,ajeno.pdf',
    failures.map((item) => item.name).join(',')
  );
}

// 4. Sin fallos, la lista viene vacía y el flujo es el de siempre.
{
  const {plugin} = bridge();
  const {files, skipped, failures} = await readNativeBooks([book('comics/01.cbz')], plugin);
  check('sin fallos: un libro y ninguna queja', files.length === 1 && skipped === 0 && failures.length === 0);
}

globalThis.fetch = originalFetch;

// 5. El plugin distingue el permiso del archivo ilegible.
{
  const source = fs.readFileSync(PLUGIN_SOURCE, 'utf8');
  check('plugin: rechaza con NO_PERMISSION al faltar el permiso', /"NO_PERMISSION"/.test(source));
  check(
    'plugin: NO_PERMISSION va antes del catch general',
    source.indexOf('SecurityException') > 0 && source.indexOf('SecurityException') < source.indexOf('"COPY_FAILED"')
  );
}

// 6. Los siete textos de los fallos están en los seis idiomas.
{
  const source = fs.readFileSync(TRANSLATIONS, 'utf8');
  const keys = [
    'libraryFolderFailedTitle',
    'libraryFolderFailMemory',
    'libraryFolderFailUnreadable',
    'libraryFolderFailNoPermission',
    'libraryFolderFailDamaged',
    'libraryFolderFailUnknown',
    'libraryFolderPickFailed',
    'libraryFolderRetry',
    'libraryFolderRetryAll',
  ];
  for (const key of keys) {
    const count = (source.match(new RegExp(`^\\s+${key}:`, 'gm')) ?? []).length;
    // Una en la interfaz de tipos y una por idioma.
    check(`${key}: declarada y traducida a seis idiomas`, count === 7, `${count} apariciones`);
  }
}

// 7. El índice recuerda el fallo con su huella y su motivo, se reintenta hasta
//    agotar los intentos y después deja de copiarlo.
{
  const folder = 'Biblioteca';
  const huge = {
    path: 'pdfs/enorme.pdf',
    name: 'enorme.pdf',
    size: 200 * 1024 * 1024,
    modified: 1_700_000_300_000,
  };
  const first = recordImportFailure({}, folder, huge, 'memory');
  const saved = first[indexKey(folder, huge.path)];
  check('índice: guarda el motivo', saved?.failure?.reason === 'memory', saved?.failure?.reason);
  check(
    'índice: guarda la huella del archivo (tamaño y fecha)',
    saved?.size === huge.size && saved?.modified === huge.modified
  );
  check(
    'índice: el primer fallo se reintenta',
    !isImportBlocked(saved, huge) && pendingBooks(folder, [huge], first).length === 1,
    `${saved?.failure?.attempts} intento(s)`
  );
  const second = recordImportFailure(first, folder, huge, 'memory');
  const done = second[indexKey(folder, huge.path)];
  check(
    'índice: agotados los intentos no se copia otra vez',
    done?.failure?.attempts === 2 &&
      isImportBlocked(done, huge) &&
      pendingBooks(folder, [huge], second).length === 0,
    `${done?.failure?.attempts} intento(s)`
  );
  check('índice: un fallo no cuenta como importado', !isUnchanged(saved, huge));
  const roundTrip = JSON.parse(JSON.stringify(second));
  check(
    'índice: el motivo y la huella sobreviven a guardarse',
    isImportBlocked(roundTrip[indexKey(folder, huge.path)], huge)
  );
  check(
    'índice: si el archivo cambia de tamaño o fecha se reintenta',
    pendingBooks(folder, [{...huge, size: huge.size + 1}], second).length === 1 &&
      pendingBooks(folder, [{...huge, modified: huge.modified + 1}], second).length === 1
  );
  // Sin tamaño informado (proveedores SAF) la huella no alcanza: agotados los
  // intentos se deja de leer igual, si no se reintenta entero para siempre.
  const noSize = {path: 'pdfs/sin-tamano.pdf', name: 'sin-tamano.pdf', size: -1, modified: 0};
  const noSizeOnce = recordImportFailure({}, folder, noSize, 'unreadable');
  const noSizeTwice = recordImportFailure(noSizeOnce, folder, noSize, 'unreadable');
  check(
    'índice: sin tamaño, agotados los intentos deja de leerse',
    isImportBlocked(noSizeTwice[indexKey(folder, noSize.path)], noSize) &&
      pendingBooks(folder, [noSize], noSizeTwice).length === 0
  );
  check(
    'índice: el permiso revocado no se anota (es transitorio)',
    recordImportFailure({}, folder, huge, 'no-permission') &&
      Object.keys(recordImportFailure({}, folder, huge, 'no-permission')).length === 0
  );
  check(
    'índice: el fallo no pisa el id ni la portada',
    recordImportFailure(
      rememberBooks({}, [{...fingerprintOf(folder, huge, 'book-abc'), coverRetried: true}]),
      folder,
      huge,
      'damaged'
    )[indexKey(folder, huge.path)].bookId === 'book-abc'
  );
}

// 8. Lo que falla al copiarse también queda anotado, no sólo lo que falla al abrirse.
{
  const view = fs.readFileSync(new URL('../src/components/LibraryView.tsx', import.meta.url), 'utf8');
  const indexSource = fs.readFileSync(
    new URL('../src/utils/libraryIndex.ts', import.meta.url),
    'utf8'
  );
  check('pantalla: hay un lugar que anota los fallos de copia', /const rememberReadFailures = \(/.test(view));
  check(
    'pantalla: se anotan al elegir la carpeta y al releerla',
    /rememberReadFailures\(folder\.name, pending, failures\)/.test(view) &&
      /rememberReadFailures\(nativeFolder\.name, pending, failures\)/.test(view)
  );
  check(
    'pantalla: el fallo de copia lleva la huella del listado',
    /index = recordImportFailure\(\s*index,\s*folderName,\s*ref,\s*failure\.reason(?:,\s*failure\.detail)?\s*\)/.test(
      view
    )
  );
  check(
    'índice: los intentos se limitan, no alcanza uno',
    /export const MAX_IMPORT_ATTEMPTS = \d+;/.test(indexSource) &&
      /failure\.attempts < MAX_IMPORT_ATTEMPTS/.test(indexSource)
  );
  check(
    'índice: el permiso revocado vuelve sin anotarse',
    /if \(isTransientFailure\(reason\)\) return index;/.test(indexSource) &&
      /return reason === 'no-permission';/.test(indexSource)
  );
}

// 9. La lista de fallos deja reintentar uno o todos sin recorrer la carpeta.
{
  const view = fs.readFileSync(new URL('../src/components/LibraryView.tsx', import.meta.url), 'utf8');
  check(
    'lista: hay un reintento por libro y otro para todos',
    /onRetry=\{\(failure\) => void retryFolderFailures\(\[failure\.path\]\)\}/.test(view) &&
      /onRetryAll=\{\(\) => void retryFolderFailures\(\)\}/.test(view) &&
      (view.match(/onRetryAll=\{/g) ?? []).length === 2,
    `${(view.match(/onRetryAll=\{/g) ?? []).length} listas`
  );
  check(
    'lista: los botones se apagan mientras se reintenta',
    /busy=\{isImportingFolder\}/.test(view) &&
      /disabled=\{busy\}/.test(view)
  );
  check(
    'reintento: no copia la carpeta, sólo los elegidos',
    /const refs = listed\.filter\(\(book\) => wantedPaths\.has\(book\.path\)\)/.test(view) &&
      !/retryFolderFailures[\s\S]{0,1500}syncCatalogFolder/.test(view) &&
      !/retryFolderFailures[\s\S]{0,1500}pendingBooks\(/.test(view)
  );
  check(
    'reintento: es una elección explícita, no se saltea por el índice',
    /await importFolderFiles\(files, nativeFolder\.name, false, skipped, \{\n\s*incremental: false,/.test(view)
  );
  check(
    'reintento: el fallo vuelve a contar si repite',
    /rememberReadFailures\(nativeFolder\.name, refs, failures\)/.test(view)
  );
}

// 11. Memoria y archivo roto son cosas distintas: sólo es «dañado» lo que falla
// por el archivo. Antes cualquier error que no fuera `ImportError('memory')` se
// informaba como dañado, y una copia válida del EPUB salió marcada así.
{
  const view = fs.readFileSync(new URL('../src/components/LibraryView.tsx', import.meta.url), 'utf8');
  const oom = Object.assign(new Error('Array buffer allocation failed'), {name: 'RangeError'});
  const named = Object.assign(new Error('sin memoria'), {name: 'OutOfMemoryError'});
  const notReadable = Object.assign(new Error('no se pudo leer'), {name: 'NotReadableError'});

  check(
    'motivo: el rechazo propio por memoria sigue siendo «memory»',
    importFailureReason(new ImportError('memory', 'no entra en memoria')) === 'memory'
  );
  check(
    'motivo: el motor sin memoria (RangeError) también es «memory»',
    importFailureReason(oom) === 'memory' &&
      importFailureReason(named) === 'memory' &&
      isMemoryFailure(oom) &&
      !isMemoryFailure(new ImportError('corrupt', 'roto'))
  );
  check(
    'motivo: un archivo roto sí es «damaged»',
    importFailureReason(new ImportError('corrupt', 'roto')) === 'damaged' &&
      importFailureReason(new ImportError('not-epub', 'no es EPUB')) === 'damaged' &&
      importFailureReason(new ImportError('drm', 'con DRM')) === 'damaged'
  );
  check(
    'motivo: un límite del importador no es un archivo dañado',
    importFailureReason(new ImportError('too-large', 'demasiado grande')) === 'unknown'
  );
  check(
    'motivo: un archivo válido que falla sin clasificar no es «damaged»',
    importFailureReason(new Error('falló la lectura del blob')) === 'unknown' &&
      importFailureReason(notReadable) === 'unreadable'
  );
  check(
    'motivo: los códigos del plugin se siguen respetando',
    importFailureReason(rejected('READ_FAILED')) === 'unreadable' &&
      importFailureReason(rejected('NO_PERMISSION')) === 'no-permission'
  );
  check(
    'pantalla: la relectura usa el clasificador, no un ternario binario',
    /const reason = importFailureReason\(error\);/.test(view) &&
      !/error\.code === 'memory' \? 'memory' : 'damaged'/.test(view) &&
      /recordImportFailure\(\s*nextIndex,\s*folderName,\s*fingerprint\(path, file\),\s*reason(?:,\s*detail)?\s*\)/.test(
        view
      )
  );
}

// 13. Etapa real del fallo. «No se pudo leer» junta tres roturas distintas: no
// se pudo abrir el documento, no se pudo copiar a la caché o la copia salió
// vacía. Sin la etapa, un EPUB válido que falla siempre no dice dónde mirar.
{
  const view = fs.readFileSync(new URL('../src/components/LibraryView.tsx', import.meta.url), 'utf8');
  const pluginSource = fs.readFileSync(PLUGIN_SOURCE, 'utf8');

  const detailOf = async (code) => {
    const item = book(`libros/${code}.epub`);
    const {plugin: bridgePlugin} = bridge({fails: {[item.uri]: code}});
    const {failures} = await readNativeBooks([item], bridgePlugin);
    return failures[0]?.detail;
  };

  check(
    'etapa: abrir, copiar y leer se distinguen en `detail`',
    (await detailOf('OPEN_FAILED')) === 'OPEN_FAILED' &&
      (await detailOf('COPY_FAILED')) === 'COPY_FAILED' &&
      (await detailOf('READ_FAILED')) === 'READ_FAILED'
  );
  check(
    'etapa: sin permiso también queda como etapa propia',
    (await detailOf('NO_PERMISSION')) === 'NO_PERMISSION' &&
      (await detailOf('ALGO_RARO')) === 'UNKNOWN' &&
      (await detailOf(undefined)) === 'UNKNOWN'
  );
  check(
    'etapa: la copia vacía se informa como `READ_NULL`, no como rechazo',
    await (async () => {
      const item = book('libros/vacio.epub');
      const {plugin: bridgePlugin} = bridge({body: ''});
      const {failures} = await readNativeBooks([item], bridgePlugin);
      return failures[0]?.reason === 'unreadable' && failures[0]?.detail === 'READ_NULL';
    })()
  );
  check(
    'etapa: el motor de importación deja su código como `IMPORT_<CÓDIGO>`',
    importFailureDetail(new ImportError('not-zip', 'no es ZIP')) === 'IMPORT_NOT_ZIP' &&
      importFailureDetail(new ImportError('no-text', 'sin texto')) === 'IMPORT_NO_TEXT' &&
      importFailureDetail(new ImportError('drm', 'con DRM')) === 'IMPORT_DRM'
  );
  check(
    'etapa: la falta de memoria no se disfraza de etapa del plugin',
    importFailureDetail(new ImportError('memory', 'no entra')) === 'MEMORY' &&
      importFailureDetail(Object.assign(new Error('boom'), {name: 'RangeError', message: 'Array buffer allocation failed'})) === 'MEMORY' &&
      importFailureDetail(new Error('nada')) === 'UNKNOWN'
  );
  check(
    'etapa: el plugin de Android rechaza con las tres etapas',
    (pluginSource.match(/call\.reject\([^;]{0,80}"(OPEN_FAILED|COPY_FAILED|READ_FAILED)"/g) ?? []).length >= 3 &&
      /"OPEN_FAILED"/.test(pluginSource) &&
      /"COPY_FAILED"/.test(pluginSource) &&
      /"READ_FAILED"/.test(pluginSource)
  );
  check(
    'pantalla: la relectura guarda la etapa junto al motivo',
    /const detail = importFailureDetail\(error\);/.test(view) &&
      /failures\.push\(\{name: file\.name, path, reason, detail\}\)/.test(view) &&
      /recordImportFailure\(\s*nextIndex,\s*folderName,\s*fingerprint\(path, file\),\s*reason,\s*detail\s*\)/.test(view)
  );
  check(
    'pantalla: el archivo bloqueado repite la etapa ya anotada',
    /detail: entryOf\(file\)\?\.failure\?\.detail,/.test(view) &&
      /recordImportFailure\(index, folderName, ref, failure\.reason, failure\.detail\)/.test(view)
  );
  check(
    'pantalla: la lista muestra la etapa después del motivo',
    /failure\.name\} — \{labels\[failure\.reason\]\}[\s\S]{0,120}failure\.detail/.test(view)
  );
  check(
    'índice: la etapa se guarda con el fallo y sobrevive a la relectura',
    (() => {
      const index = recordImportFailure({}, 'Carpeta', {path: 'a.epub'}, 'unreadable', 'COPY_FAILED');
      const recorded = index[indexKey('Carpeta', 'a.epub')]?.failure;
      return recorded?.reason === 'unreadable' && recorded?.detail === 'COPY_FAILED';
    })()
  );
}

// 14. La copia no vacía la caché compartida. Antes cada `copyToCache` borraba
// la carpeta entera; con dos copias en vuelo la segunda se llevaba el archivo
// de la primera y la lectura fallaba con READ_FAILED sin abrir el libro.
{
  const pluginSource = fs.readFileSync(PLUGIN_SOURCE, 'utf8');
  const start = pluginSource.indexOf('public void copyToCache');
  const copy = start < 0 ? '' : pluginSource.slice(start, pluginSource.indexOf('/**', start));
  check(
    'copiar: no vacía la carpeta de caché compartida',
    copy.length > 0 && !/deleteTree\(/.test(copy),
    `${(copy.match(/deleteTree\(/g) ?? []).length} borrados de árbol`
  );
  check(
    'copiar: prepara la carpeta y sólo tira las copias viejas',
    /mkdirs\(\)/.test(copy) && /pruneStaleCopies\(directory\);/.test(copy)
  );
  check(
    'copiar: la limpieza es por antigüedad',
    /STALE_COPY_MS/.test(pluginSource) &&
      /now - child\.lastModified\(\) <= STALE_COPY_MS/.test(pluginSource)
  );
  check(
    'copiar: cada copia lleva nombre propio (dos pasadas no se truncan)',
    /UUID\.randomUUID\(\)/.test(copy) && /unique \+ "_" \+ safeFileName/.test(copy)
  );
  check(
    'copiar: el archivo de cada lectura se borra al terminar',
    /public void deleteCachedBook/.test(pluginSource) &&
      /if \(isInsideCache\(file\)\)/.test(pluginSource)
  );
}

// 15. Dos pasadas a la vez sobre el mismo libro. Con una sola ruta de destino
// la segunda copia truncaba la primera y la lectura terminaba en READ_FAILED;
// con nombre por copia cada pasada lee su archivo.
{
  const item = book('libros/repetido.cbz');
  let copias = 0;
  const plugin = {
    async copyToCache({relativePath}) {
      copias += 1;
      return {
        path: `/cache/${String(copias).padStart(8, '0')}_${relativePath.replace(/\//g, '_')}`,
        relativePath,
      };
    },
    async readCachedChunk({offset}) {
      return {data: Buffer.from('ok').toString('base64'), nextOffset: offset + 2, done: true};
    },
    async deleteCachedBook() {},
  };
  const [uno, dos] = await Promise.all([
    readNativeBooks([item], plugin),
    readNativeBooks([item], plugin),
  ]);
  check(
    'copiar: dos pasadas del mismo libro a la vez no se invalidan',
    uno.files.length === 1 &&
      dos.files.length === 1 &&
      uno.failures.length === 0 &&
      dos.failures.length === 0 &&
      copias === 2,
    `${uno.failures.length + dos.failures.length} fallos con ${copias} copias`
  );
}

if (problems.length > 0) {
  console.error(`\n${problems.length} comprobación(es) fallida(s):`);
  for (const problem of problems) console.error(`  ✖ ${problem}`);
  process.exit(1);
}

console.log('\nFallos de importación: cada libro con su motivo, en los seis idiomas.');
