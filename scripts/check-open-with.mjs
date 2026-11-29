#!/usr/bin/env bun
/**
 * Abrir con PapelVivo: `ACTION_VIEW` y `ACTION_SEND` para EPUB, CBZ, FB2 y PDF.
 *
 *   bun scripts/check-open-with.mjs
 *
 * Lo que no se puede probar sin un teléfono:
 *
 *  1. el manifiesto declara los cuatro formatos en las dos acciones,
 *  2. el plugin toma el archivo de la intención —también al arrancar en frío— y
 *     lo entrega una sola vez,
 *  3. el libro recibido se importa con su uri de origen y su id por contenido,
 *  4. sin id por contenido cae al id por ruta, y sin archivo legible no importa
 *     nada.
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {importOpenedBook} from '../src/utils/openWith.ts';
import {folderBookId} from '../src/utils/libraryFolder.ts';
import {contentBookIdFromFile} from '../src/utils/bookIdentity.ts';

const MANIFEST = fileURLToPath(
  new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url)
);
const PLUGIN = fileURLToPath(
  new URL('../android/app/src/main/java/com/papelvivo/app/LibraryFolderPlugin.java', import.meta.url)
);
const NATIVE = fileURLToPath(new URL('../src/utils/libraryFolderNative.ts', import.meta.url));
const APP = fileURLToPath(new URL('../src/App.tsx', import.meta.url));

const problems = [];
const check = (label, condition, detail = '') => {
  const line = detail ? `${label} (${detail})` : label;
  if (condition) console.log(`✔ ${line}`);
  else problems.push(line);
};

const opened = {
  name: 'novela.epub',
  path: 'novela.epub',
  uri: 'content://com.android.externalstorage.documents/document/primary%3ABooks%2Fnovela.epub',
  size: 1234,
  modified: 1_700_000_000_000,
};
const file = new File([new Uint8Array([1, 2, 3, 4])], 'novela.epub', {
  type: 'application/epub+zip',
});

// 1. El libro recibido se importa con su uri de origen y su id por contenido.
{
  let readArgs = null;
  let importArgs = null;
  const book = await importOpenedBook(opened, 'es', {
    readBooks: async (books) => {
      readArgs = books;
      return {files: [file]};
    },
    importBook: async (files, language, options) => {
      importArgs = {files, language, options};
      return {id: 'provisional', title: 'novela'};
    },
    contentId: 'book-abc',
  });
  check('recibido: se lee el archivo de la intención', readArgs?.length === 1 && readArgs[0] === opened);
  check('recibido: se importa el archivo leído', importArgs?.files[0] === file);
  check('recibido: se conserva el idioma de la app', importArgs?.language === 'es');
  check(
    'recibido: la uri de origen viaja al importador',
    importArgs?.options.sourceUri === opened.uri,
    importArgs?.options.sourceUri
  );
  check(
    'recibido: el directorio de páginas usa el id por contenido',
    importArgs?.options.pageDirKey === 'book-abc',
    importArgs?.options.pageDirKey
  );
  check('recibido: el libro queda con el id por contenido', book?.id === 'book-abc', book?.id);
}

// 2. Sin id calculado se saca del archivo; sin poder sacarlo, queda el de ruta.
{
  const expected = await contentBookIdFromFile(file);
  let importArgs = null;
  const book = await importOpenedBook(opened, 'de', {
    readBooks: async () => ({files: [file]}),
    importBook: async (files, language, options) => {
      importArgs = {language, options};
      return {id: 'provisional'};
    },
  });
  check('recibido: el id por contenido se calcula del archivo', book?.id === expected, book?.id);
  check('recibido: ese id nombra el directorio de páginas', importArgs?.options.pageDirKey === expected);

  const broken = {
    name: 'roto.pdf',
    async arrayBuffer() {
      throw new Error('sin memoria');
    },
  };
  const fallback = await importOpenedBook({...opened, name: 'roto.pdf', path: 'roto.pdf'}, 'en', {
    readBooks: async () => ({files: [broken]}),
    importBook: async () => ({id: 'provisional'}),
    contentId: null,
  });
  check(
    'recibido: si no se puede identificar, se usa el id por ruta',
    fallback?.id === folderBookId('roto.pdf'),
    fallback?.id
  );
}

// 3. Si no se puede leer, no se importa nada.
{
  let imported = false;
  const book = await importOpenedBook(opened, 'fr', {
    readBooks: async () => ({files: []}),
    importBook: async () => {
      imported = true;
      return {id: 'x'};
    },
  });
  check('recibido: sin archivo legible no hay libro', book === null);
  check('recibido: sin archivo legible no se importa', imported === false);
}

// 4. El manifiesto declara los cuatro formatos, para abrir y para compartir.
{
  const manifest = fs.readFileSync(MANIFEST, 'utf8');
  const filters = manifest.match(/<intent-filter>[\s\S]*?<\/intent-filter>/g) ?? [];
  const viewFilters = filters.filter((block) => block.includes('android.intent.action.VIEW'));
  const sendFilters = filters.filter((block) => block.includes('android.intent.action.SEND'));
  const formats = [
    {label: 'EPUB', ext: 'epub', mimes: ['application/epub+zip']},
    {
      label: 'CBZ',
      ext: 'cbz',
      mimes: ['application/vnd.comicbook+zip', 'application/x-cbz', 'application/zip'],
    },
    {label: 'FB2', ext: 'fb2', mimes: ['application/x-fictionbook+xml']},
    {label: 'PDF', ext: 'pdf', mimes: ['application/pdf']},
  ];
  const accepts = (filter, format) =>
    format.mimes.some((mime) => filter.includes(`android:mimeType="${mime}"`)) ||
    filter.includes(`android:pathPattern=".*\\.${format.ext}"`);
  check('manifesto: hay filtro para abrir', viewFilters.length > 0);
  check('manifesto: hay filtro para compartir', sendFilters.length > 0);
  for (const format of formats) {
    check(`manifesto: VIEW acepta ${format.label}`, viewFilters.some((block) => accepts(block, format)));
    check(`manifesto: SEND acepta ${format.label}`, sendFilters.some((block) => accepts(block, format)));
  }
  check(
    'manifesto: abrir busca también por extensión',
    viewFilters.some(
      (block) => block.includes('android:scheme="content"') && block.includes('android:scheme="file"')
    )
  );
  check(
    'manifesto: compartir acepta lo que llega sin tipo',
    sendFilters.some((block) => block.includes('android:mimeType="application/octet-stream"'))
  );
  check(
    'manifesto: la actividad sigue exportada y en una sola instancia',
    /\bandroid:exported="true"/.test(manifest) && /\bandroid:launchMode="singleTask"/.test(manifest)
  );
}

// 5. El plugin recibe la intención y entrega el archivo una sola vez.
{
  const source = fs.readFileSync(PLUGIN, 'utf8');
  check(
    'plugin: escucha las intenciones nuevas',
    /protected void handleOnNewIntent\(Intent intent\)/.test(source)
  );
  check(
    'plugin: entiende VIEW y SEND',
    /Intent\.ACTION_VIEW\.equals\(action\)/.test(source) &&
      /Intent\.ACTION_SEND\.equals\(action\)/.test(source)
  );
  check('plugin: toma el archivo compartido de EXTRA_STREAM', /Intent\.EXTRA_STREAM/.test(source));
  check(
    'plugin: lee EXTRA_STREAM con la api nueva y la vieja',
    /Build\.VERSION_CODES\.TIRAMISU/.test(source) && /getParcelableExtra\(Intent\.EXTRA_STREAM\)/.test(source)
  );
  check(
    'plugin: ignora lo que no es un libro',
    /if \(!isBook\(name\)\) return;/.test(source)
  );
  check(
    'plugin: avisa a la web si la app ya estaba abierta',
    /notifyListeners\("openedBook", bookJson\(uri, name\)\)/.test(source)
  );
  check(
    'plugin: el pendiente se entrega una sola vez',
    /@PluginMethod\s+public void takeOpenedBook\(PluginCall call\)/.test(source) &&
      /pendingOpenUri = null;/.test(source) &&
      /call\.resolve\(canceled\(\)\);/.test(source)
  );
  check(
    'plugin: el libro llega con nombre, tamaño, fecha y uri',
    /book\.put\("uri", uri\.toString\(\)\)/.test(source) && /book\.put\("size", fileSize\(uri\)\)/.test(source)
  );
}

// 6. La web pregunta al arrancar y escucha mientras la app está abierta.
{
  const native = fs.readFileSync(NATIVE, 'utf8');
  check(
    'puente: pide el pendiente y escucha el aviso',
    /export async function takeOpenedBook\(/.test(native) &&
      /export async function onOpenedBook\(/.test(native) &&
      /addListener\('openedBook'/.test(native)
  );
  const app = fs.readFileSync(APP, 'utf8');
  check(
    'app: pregunta el pendiente y escucha los nuevos',
    /takeOpenedBook\(\)\.then\(open\)/.test(app) && /onOpenedBook\(\(opened\) => void open\(opened\)\)/.test(app)
  );
  check(
    'app: si el libro ya estaba, lo abre sin reimportarlo',
    /booksRef\.current\.find\(\(book\) => book\.id === knownId\)/.test(app) &&
      /importOpenedBook\(opened, uiLanguageRef\.current, \{/.test(app)
  );
}

if (problems.length > 0) {
  console.error(`\n${problems.length} comprobación(es) fallida(s):`);
  for (const problem of problems) console.error(`  ✖ ${problem}`);
  process.exit(1);
}

console.log('\nAbrir con PapelVivo: EPUB, CBZ, FB2 y PDF desde el gestor o desde otra app.');
