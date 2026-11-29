import type { AppLanguage, BookChapter, BookItem, ComicPage, ContentBlock } from '../types/reader';
import { fill, getUIStrings, type UIStrings } from '../i18n/translations';
import {
  ImportError,
  assertZipWithinLimits,
  hasZipSignature,
} from './importErrors';
import { assertFitsMemory } from './importMemory';
import {
  extractNativeCbzPages,
  nativeFileUrl,
  nativeSourceOf,
  supportsNativeLibraryFolder,
  type NativeCbzPages,
} from './libraryFolderNative';
import { folderBookId } from './libraryFolder';
import type { PDFPageProxy } from 'pdfjs-dist';

/**
 * Tapa de reemplazo para libros importados sin portada. Es un SVG propio del
 * proyecto, con la misma paleta que el icono: nada generado por IA viaja en el
 * AAB por esta vía.
 */
const DEFAULT_COVER_URL = '/src/assets/images/cover_papelvivo.svg';

// JSZip publica sus tipos con `export =`, así que el namespace dinámico se tipa
// como el propio constructor tras aplicar el interop de módulos.
type JSZipConstructor = typeof import('jszip');
type PdfJsModule = typeof import('pdfjs-dist');

let jsZipPromise: Promise<JSZipConstructor> | null = null;
let pdfJsPromise: Promise<PdfJsModule> | null = null;

/**
 * Dependencias pesadas bajo demanda: JSZip y pdf.js solo se descargan cuando el
 * usuario importa un libro, no al abrir la estantería. Se cachean entre
 * importaciones para no volver a pedirlas al servidor.
 */
async function loadJSZip(): Promise<JSZipConstructor> {
  if (!jsZipPromise) {
    jsZipPromise = import('jszip').then((mod) => {
      const interop = mod as unknown as { default?: JSZipConstructor };
      return interop.default ?? (mod as unknown as JSZipConstructor);
    });
    jsZipPromise.catch(() => {
      jsZipPromise = null;
    });
  }
  return jsZipPromise;
}

async function loadPdfJs(): Promise<PdfJsModule> {
  if (!pdfJsPromise) {
    pdfJsPromise = (async () => {
      // Los polyfills van antes que la librería: pdf.js 6 usa APIs que un WebView
      // viejo no trae y sin ellas no se abre ni se pinta ninguna página.
      await import('./pdfjs.bootstrap');
      const pdfjsLib = await import('pdfjs-dist');
      // Worker propio (src/workers/pdf.worker.ts) en vez del de la librería:
      // ahí se instalan los mismos polyfills, que el worker necesita por su lado.
      const worker = new Worker(new URL('../workers/pdf.worker.ts', import.meta.url), {
        type: 'module',
      });
      pdfjsLib.GlobalWorkerOptions.workerPort = worker;
      return pdfjsLib;
    })();
    pdfJsPromise.catch(() => {
      pdfJsPromise = null;
    });
  }
  return pdfJsPromise;
}

function stripHtmlToBlocks(html: string): ContentBlock[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const blocks: ContentBlock[] = [];
  if (!doc.body) return blocks;

  const nodes = doc.body.querySelectorAll('h1, h2, h3, p, blockquote');
  if (nodes.length === 0) {
    const raw = (doc.body.textContent ?? '').trim();
    raw
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .forEach((p) => blocks.push({ type: 'paragraph', text: p }));
    return blocks;
  }

  nodes.forEach((el) => {
    const parentBlock = el.parentElement?.closest('blockquote, h1, h2, h3');
    if (parentBlock && doc.body.contains(parentBlock)) return;
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!text) return;
    const tag = el.tagName.toLowerCase();
    if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
      blocks.push({ type: 'heading', text });
    } else if (tag === 'blockquote') {
      blocks.push({ type: 'quote', text });
    } else {
      blocks.push({ type: 'paragraph', text });
    }
  });

  return blocks;
}

/**
 * Ruta de una entrada a partir de un `href` relativo al paquete. No decodifica
 * acá: `findZipEntry` prueba la forma tal cual y la decodificada, así entran
 * tanto los ZIP que guardan `%20` en el nombre como los que guardan el espacio.
 */
function resolveZipPath(baseDir: string, href: string): string {
  const parts = `${baseDir}${href.split('#')[0]}`.split('/');
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join('/');
}

function decodePath(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** Una entrada del ZIP, con lo justo para leerla como texto o como binario. */
interface ZipEntry {
  /** Tamaño declarado al descomprimir; lo trae JSZip y evita descomprimir de más. */
  _data?: { uncompressedSize?: number };
  async(type: 'string'): Promise<string>;
  async(type: 'blob'): Promise<Blob>;
}

/**
 * Busca una entrada probando cada ruta tal cual, decodificada (`%20` → espacio)
 * y sin la barra inicial: entran los ZIP que guardan `%20` y los que guardan el
 * espacio, con o sin ruta absoluta.
 */
function findZipEntry(
  zip: { file: (path: string) => unknown },
  ...paths: string[]
): ZipEntry | null {
  const seen = new Set<string>();
  for (const path of paths) {
    const trimmed = path.replace(/^\//, '');
    for (const candidate of [path, decodePath(path), trimmed, decodePath(trimmed)]) {
      if (!candidate || seen.has(candidate)) continue;
      seen.add(candidate);
      const entry = zip.file(candidate) as ZipEntry | null;
      if (entry) return entry;
    }
  }
  return null;
}

/** Elementos del paquete por nombre local: tolera `<opf:item>` igual que `<item>`. */
function opfElements(doc: Document, localName: string): Element[] {
  return Array.from(doc.getElementsByTagNameNS('*', localName));
}

/** Formatos que se aceptan como portada: raster conocidos, nunca SVG ajeno. */
const COVER_MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
};

/** Una portada no justifica cargar decenas de MB: pasado este punto se omite. */
const COVER_MAX_BYTES = 12 * 1024 * 1024;

/** Portada a partir de una entrada de imagen del ZIP, o `null` si no sirve. */
async function coverUrlFromZip(
  zip: { file: (path: string) => unknown },
  imagePath: string
): Promise<string | null> {
  const extension = imagePath.split('.').pop()?.toLowerCase() ?? '';
  const mime = COVER_MIME_BY_EXTENSION[extension];
  if (!mime) return null;
  const entry = findZipEntry(zip, imagePath);
  if (!entry) return null;
  // El tamaño declarado se mira antes de descomprimir: una portada de 40 MB no
  // se toca, y así no se paga su pico de memoria sólo para descartarla.
  if ((entry._data?.uncompressedSize ?? 0) > COVER_MAX_BYTES) return null;
  try {
    const blob = await entry.async('blob');
    if (blob.size === 0 || blob.size > COVER_MAX_BYTES) return null;
    return URL.createObjectURL(new Blob([blob], {type: mime}));
  } catch {
    return null;
  }
}

/**
 * Portada de un EPUB: primero `properties="cover-image"` (EPUB 3), después
 * `<meta name="cover">` (EPUB 2) y por último la página `type="cover"` de la
 * guía, que suele ser un XHTML con la imagen adentro. Sin esto todos los EPUB
 * importados mostraban la tapa de reemplazo aunque trajeran la suya.
 */
async function extractEpubCover(
  zip: { file: (path: string) => unknown },
  opfDoc: Document,
  opfDir: string
): Promise<string | null> {
  const items = opfElements(opfDoc, 'item');
  const hrefOf = (item: Element | undefined) => item?.getAttribute('href') ?? '';

  const coverImageItem = items.find((item) =>
    /(^|\s)cover-image(\s|$)/.test(item.getAttribute('properties') ?? '')
  );
  let coverHref = hrefOf(coverImageItem);

  if (!coverHref) {
    const metaCoverId = opfElements(opfDoc, 'meta')
      .find((meta) => (meta.getAttribute('name') ?? '').toLowerCase() === 'cover')
      ?.getAttribute('content');
    if (metaCoverId) {
      coverHref = hrefOf(items.find((item) => item.getAttribute('id') === metaCoverId));
    }
  }

  if (coverHref) {
    const fromImage = await coverUrlFromZip(zip, resolveZipPath(opfDir, coverHref));
    if (fromImage) return fromImage;
  }

  // Guía de EPUB 2: la portada es una página; la imagen real está dentro.
  const coverPage = opfElements(opfDoc, 'reference').find(
    (reference) => (reference.getAttribute('type') ?? '').toLowerCase() === 'cover'
  );
  const coverPageHref = hrefOf(coverPage);
  if (!coverPageHref) return null;

  const pagePath = resolveZipPath(opfDir, coverPageHref);
  const pageEntry = findZipEntry(zip, pagePath);
  if (!pageEntry) return null;
  const markup = await pageEntry.async('string').catch(() => '');
  if (!markup) return null;
  const pageDoc = new DOMParser().parseFromString(markup, 'text/html');
  const imageEl = pageDoc.querySelector('img[src], image');
  const imageHref =
    imageEl?.getAttribute('src') ??
    imageEl?.getAttribute('xlink:href') ??
    imageEl?.getAttribute('href') ??
    '';
  if (!imageHref) return null;
  const pageDir = pagePath.includes('/') ? pagePath.slice(0, pagePath.lastIndexOf('/') + 1) : '';
  return coverUrlFromZip(zip, resolveZipPath(pageDir, imageHref));
}

async function importEpub(file: File, ui: UIStrings): Promise<BookItem> {
  // 1) Si no entra en la memoria del teléfono, se corta acá y se avisa: un
  //    EPUB que el WebView no puede tener abierto cierra la app sin mensaje.
  assertFitsMemory(file.size, 'EPUB');
  // 2) Un archivo vacío no es un libro: no hay nada que descomprimir.
  if (file.size === 0) {
    throw new ImportError('corrupt', 'El archivo está vacío (0 bytes). Vuelve a descargarlo o expórtalo de nuevo.');
  }

  // 3) Firma ZIP: un EPUB es un ZIP. Esto descarta .epub renombrados o descargas
  //    incompletas (HTML de error, PDF, etc.) sin intentar descomprimir.
  if (!(await hasZipSignature(file))) {
    throw new ImportError(
      'not-zip',
      'El archivo no es un EPUB: no tiene la firma ZIP. Puede ser una descarga incompleta, un HTML de error o un PDF renombrado; vuelve a descargarlo desde la fuente original.'
    );
  }

  const JSZip = await loadJSZip();
  let zip: Awaited<ReturnType<typeof JSZip.loadAsync>>;
  try {
    zip = await JSZip.loadAsync(file);
  } catch (err) {
    throw new ImportError(
      'corrupt',
      'El EPUB está dañado y no se puede abrir. Vuelve a descargarlo o expórtalo de nuevo desde tu lector.',
      err instanceof Error ? err.message : undefined
    );
  }

  // 4) Límites del contenedor: entradas y tamaño declarado (anti zip-bomb).
  assertZipWithinLimits(zip, 'EPUB');

  // 5) Metadatos mínimos: tipo MIME y contenedor.
  const mimeType = (await zip.file('mimetype')?.async('string'))?.trim();
  if (!mimeType || !mimeType.startsWith('application/epub+zip')) {
    throw new ImportError(
      'not-epub',
      'El ZIP no declara el tipo application/epub+zip, así que no es un EPUB válido. Si el archivo salió de un conversor, vuelve a exportarlo como EPUB 2 o 3.'
    );
  }
  if (zip.file('META-INF/encryption.xml')) {
    throw new ImportError(
      'drm',
      'El EPUB tiene DRM (META-INF/encryption.xml) y no se puede abrir aquí. Usa una copia sin protección, por ejemplo exportada desde una aplicación donde tengas la licencia.'
    );
  }

  const containerEntry = zip.file('META-INF/container.xml');
  if (!containerEntry) {
    throw new ImportError(
      'corrupt',
      'Al EPUB le falta META-INF/container.xml, el índice que dice dónde está el contenido. Está incompleto: vuelve a descargarlo.'
    );
  }
  const containerXml = await containerEntry.async('string');
  let opfPath = '';
  const containerDoc = new DOMParser().parseFromString(containerXml, 'application/xml');
  if (containerDoc.querySelector('parsererror')) {
    throw new ImportError('corrupt', 'El contenedor del EPUB (META-INF/container.xml) está mal formado y no se puede leer.');
  }
  opfPath = containerDoc.querySelector('rootfile')?.getAttribute('full-path') ?? '';
  if (!opfPath) {
    throw new ImportError('corrupt', 'El contenedor del EPUB no indica ningún paquete (.opf). El archivo está incompleto.');
  }

  let title = file.name.replace(/\.epub$/i, '');
  let author = ui.impUnknownAuthor;
  let epubLang = '';
  let coverUrl = DEFAULT_COVER_URL;
  const chapters: BookChapter[] = [];

  if (!zip.file(opfPath)) {
    throw new ImportError(
      'corrupt',
      `El EPUB apunta al paquete ${opfPath}, pero ese archivo no está dentro del ZIP. Está incompleto: vuelve a descargarlo.`,
      opfPath
    );
  }

  if (opfPath && zip.file(opfPath)) {
    const opfXml = await zip.file(opfPath)!.async('string');
    const opfDoc = new DOMParser().parseFromString(opfXml, 'application/xml');
    const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';

    if (opfDoc.querySelector('parsererror')) {
      throw new ImportError('corrupt', 'El paquete del EPUB (.opf) está mal formado y no se puede leer.');
    }

    {
      const dcNs = 'http://purl.org/dc/elements/1.1/';
      const dcTitle =
        opfDoc.getElementsByTagNameNS(dcNs, 'title')[0]?.textContent?.trim() ??
        opfDoc.getElementsByTagName('dc:title')[0]?.textContent?.trim();
      const dcCreator =
        opfDoc.getElementsByTagNameNS(dcNs, 'creator')[0]?.textContent?.trim() ??
        opfDoc.getElementsByTagName('dc:creator')[0]?.textContent?.trim();
      const dcLanguage =
        opfDoc.getElementsByTagNameNS(dcNs, 'language')[0]?.textContent?.trim() ??
        opfDoc.getElementsByTagName('dc:language')[0]?.textContent?.trim();
      if (dcTitle) title = dcTitle;
      if (dcCreator) author = dcCreator;
      if (dcLanguage) epubLang = dcLanguage.split(/[-_]/)[0].toUpperCase();

      try {
        coverUrl = (await extractEpubCover(zip, opfDoc, opfDir)) ?? DEFAULT_COVER_URL;
      } catch {
        // Sin portada legible se sigue con la tapa de reemplazo.
      }

      const manifestMap = new Map<string, string>();
      opfElements(opfDoc, 'item').forEach((item) => {
        const id = item.getAttribute('id');
        const href = item.getAttribute('href');
        if (id && href) manifestMap.set(id, href);
      });

      const spineItems = opfElements(opfDoc, 'itemref');
      if (spineItems.length === 0) {
        throw new ImportError(
          'empty',
          'El EPUB no declara capítulos en su spine, así que no hay nada que leer. Puede ser un libro vacío o un archivo de muestra.'
        );
      }
      for (let i = 0; i < spineItems.length; i++) {
        const idref = spineItems[i].getAttribute('idref');
        if (!idref) continue;
        const href = manifestMap.get(idref);
        if (!href) continue;
        const fullPath = resolveZipPath(opfDir, href);
        const fallbackPath = href.split('#')[0].replace(/^\//, '');
        const entry = findZipEntry(zip, fullPath, fallbackPath);
        if (!entry) continue;
        const html = await entry.async('string');
        const blocks = stripHtmlToBlocks(html);
        if (blocks.length > 0) {
          const headingBlock = blocks.find((b) => b.type === 'heading');
          chapters.push({
            id: `epub-ch-${i + 1}`,
            title: headingBlock?.text ?? fill(ui.impSection, { number: i + 1 }),
            blocks,
          });
        }
      }
    }
  }

  if (chapters.length === 0) {
    const htmlFiles = Object.keys(zip.files)
      .filter((name) => /\.(x?html?|htm)$/i.test(name))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    for (let i = 0; i < htmlFiles.length; i++) {
      const html = await zip.files[htmlFiles[i]].async('string');
      const blocks = stripHtmlToBlocks(html);
      if (blocks.length > 0) {
        chapters.push({
          id: `epub-sec-${i + 1}`,
          title: fill(ui.impChapter, { number: i + 1 }),
          blocks,
        });
      }
    }
  }

  if (chapters.length === 0) {
    throw new ImportError(
      'no-text',
      'El EPUB no tiene texto que se pueda leer: puede ser un cómic de imágenes fijas o un libro con el texto en capas no soportadas. Si son páginas escaneadas, impórtalo como CBZ o PDF.'
    );
  }

  return {
    id: `imported-epub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    author,
    category: 'novel',
    formatLabel: epubLang ? `EPUB · ${epubLang}` : `EPUB · ${ui.impImported}`,
    coverUrl,
    synopsis: fill(ui.impSynopsisEpub, { count: chapters.length }),
    preferredTheme: 'eink',
    chapters,
    isUserImported: true,
  };
}

/**
 * Páginas de un CBZ leídas de disco en vez de la memoria.
 *
 * El plugin nativo descomprime a un directorio por libro y devuelve las rutas;
 * la web las convierte en URLs con `convertFileSrc`. El lector no se entera:
 * sigue viendo un `imageUrl` por página. La portada sí se copia a un blob, que
 * es una sola imagen y mantiene la grilla y el respaldo como estaban.
 */
async function importCbzFromDisk(
  file: File,
  key: string,
  uri: string,
  ui: UIStrings
): Promise<BookItem> {
  let extracted: NativeCbzPages;
  try {
    extracted = await extractNativeCbzPages(key, uri);
  } catch (error) {
    const code = (error as {code?: string} | null)?.code;
    if (code === 'TOO_LARGE') {
      throw new ImportError(
        'too-large',
        'El CBZ ocupa demasiado al descomprimirse: reduce las imágenes o divídelo en tomos más chicos.'
      );
    }
    // Permiso o lectura: que decida el camino en memoria, que ya sabe avisar.
    throw error;
  }

  // El orden de lectura lo define el nombre de la entrada, no el del ZIP.
  const pages = [...extracted.pages].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, {numeric: true})
  );
  if (pages.length === 0) {
    throw new Error('El archivo CBZ no contiene páginas de imagen válidas.');
  }

  const comicPages: ComicPage[] = pages.map((page, index) => ({
    id: `cbz-p-${index + 1}`,
    imageUrl: nativeFileUrl(page.path),
    title: fill(ui.impPage, {number: index + 1}),
    bytes: page.size,
  }));

  const coverUrl =
    (await blobUrlFromFileUrl(comicPages[0].imageUrl)) ?? DEFAULT_COVER_URL;

  return {
    id: `imported-cbz-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: file.name.replace(/\.cbz$/i, ''),
    author: ui.impLocalCbz,
    category: 'comic',
    formatLabel: ui.impCbzFormat,
    coverUrl,
    synopsis: fill(ui.impSynopsisCbz, {count: comicPages.length}),
    preferredTheme: 'color',
    comicPages,
    isUserImported: true,
  };
}

/** Copia a un blob una imagen servida por el WebView (una sola página). */
async function blobUrlFromFileUrl(url: string): Promise<string | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    return blob.size > 0 ? URL.createObjectURL(blob) : null;
  } catch {
    return null;
  }
}

/**
 * Lo que quien importa sabe y el importador no: la uri nativa del archivo (el
 * listado de la carpeta ya la tiene) y el id con el que el libro va a quedar,
 * que también nombra su directorio de páginas en disco.
 */
export interface BookImportOptions {
  sourceUri?: string;
  pageDirKey?: string;
}

async function importCbz(
  file: File,
  ui: UIStrings,
  options: BookImportOptions = {}
): Promise<BookItem> {
  // Mismas guardas que el EPUB antes de descomprimir una sola página: memoria,
  // firma ZIP, cantidad de entradas y suma declarada.
  assertFitsMemory(file.size, 'CBZ');
  if (file.size === 0) {
    throw new Error('El archivo CBZ está vacío (0 bytes). Vuelve a descargarlo.');
  }
  if (!(await hasZipSignature(file))) {
    throw new Error(
      'El archivo no es un CBZ válido: no tiene la firma ZIP. Puede ser una descarga incompleta o un archivo renombrado.'
    );
  }

  // Android: el plugin descomprime a disco y el WebView carga cada página por
  // ruta, así que sólo vive una página en memoria. Sin uri nativa (navegador) o
  // si el plugin no puede con el archivo, se sigue con el camino de blobs.
  // La uri se toma del listado cuando quien importa la conoce: el mapa en
  // memoria sólo tiene los libros que esta pasada copió, y un archivo sin
  // cambios —o leído por otra vía— no está ahí.
  const relativePath = file.webkitRelativePath || file.name;
  const sourceUri =
    options.sourceUri ??
    (supportsNativeLibraryFolder() ? nativeSourceOf(relativePath) : null);
  if (sourceUri) {
    try {
      const key = options.pageDirKey || folderBookId(relativePath);
      return await importCbzFromDisk(file, key, sourceUri, ui);
    } catch (error) {
      if (error instanceof ImportError) throw error;
    }
  }

  const JSZip = await loadJSZip();
  let zip: Awaited<ReturnType<typeof JSZip.loadAsync>>;
  try {
    zip = await JSZip.loadAsync(file);
  } catch (err) {
    throw new Error(
      `El CBZ está dañado y no se puede abrir. Vuelve a descargarlo.${err instanceof Error ? ` (${err.message})` : ''}`
    );
  }
  assertZipWithinLimits(zip, 'CBZ');

  const imageNames = Object.keys(zip.files)
    .filter((name) => !zip.files[name].dir && /\.(jpe?g|png|webp|gif)$/i.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  if (imageNames.length === 0) {
    throw new Error('El archivo CBZ no contiene páginas de imagen válidas.');
  }

  const comicPages: ComicPage[] = [];
  for (let i = 0; i < imageNames.length; i++) {
    const blob = await zip.files[imageNames[i]].async('blob');
    const url = URL.createObjectURL(blob);
    comicPages.push({
      id: `cbz-p-${i + 1}`,
      imageUrl: url,
      title: fill(ui.impPage, { number: i + 1 }),
      bytes: blob.size,
    });
  }

  return {
    id: `imported-cbz-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: file.name.replace(/\.cbz$/i, ''),
    author: ui.impLocalCbz,
    category: 'comic',
    formatLabel: ui.impCbzFormat,
    coverUrl: comicPages[0].imageUrl,
    synopsis: fill(ui.impSynopsisCbz, { count: comicPages.length }),
    preferredTheme: 'color',
    comicPages,
    isUserImported: true,
  };
}

async function decodeXmlWithDeclaredEncoding(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const asciiHead = new TextDecoder('ascii', { fatal: false }).decode(buffer.slice(0, 256));
  const match = asciiHead.match(/encoding=["']([^"']+)["']/i);
  const encoding = match?.[1]?.trim() || 'utf-8';
  try {
    return new TextDecoder(encoding).decode(buffer);
  } catch {
    return new TextDecoder('utf-8').decode(buffer);
  }
}

function extractFb2SectionBlocks(sectionEl: Element, out: ContentBlock[]): void {
  Array.from(sectionEl.children).forEach((child) => {
    const tag = child.localName.toLowerCase();
    if (tag === 'title' || tag === 'subtitle') {
      const text = (child.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (text) out.push({ type: 'heading', text });
    } else if (tag === 'cite' || tag === 'epigraph') {
      const text = (child.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (text) out.push({ type: 'quote', text });
    } else if (tag === 'p' || tag === 'v') {
      const text = (child.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (text) out.push({ type: 'paragraph', text });
    } else if (tag === 'poem' || tag === 'stanza') {
      extractFb2SectionBlocks(child, out);
    } else if (tag === 'section') {
      extractFb2SectionBlocks(child, out);
    }
  });
}

/**
 * Portada de un FB2: la imagen en base64 que referencia `coverpage`. Sólo se
 * aceptan formatos raster conocidos; si el base64 está roto, no hay portada.
 */
function coverUrlFromFb2(doc: Document): string | null {
  const coverImageEl = doc.querySelector('description title-info coverpage image');
  const coverHref =
    coverImageEl?.getAttribute('l:href') ??
    coverImageEl?.getAttribute('xlink:href') ??
    coverImageEl?.getAttribute('href');
  if (!coverHref) return null;
  const cleanId = coverHref.replace(/^#/, '');
  const binaryEl = Array.from(doc.getElementsByTagName('binary')).find(
    (b) => b.getAttribute('id') === cleanId
  );
  const base64 = binaryEl?.textContent?.replace(/[^A-Za-z0-9+/=]/g, '');
  if (!base64) return null;
  const rawMime = (binaryEl?.getAttribute('content-type') || 'image/jpeg').toLowerCase().trim();
  const safeMime = /^image\/(jpeg|jpg|png|webp|gif)$/.test(rawMime)
    ? rawMime === 'image/jpg'
      ? 'image/jpeg'
      : rawMime
    : 'image/jpeg';
  try {
    const binaryString = atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    return URL.createObjectURL(new Blob([bytes], {type: safeMime}));
  } catch {
    return null;
  }
}

async function importFb2(file: File, ui: UIStrings): Promise<BookItem> {
  assertFitsMemory(file.size, 'FB2');
  const xmlText = await decodeXmlWithDeclaredEncoding(file);
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('El archivo FB2 no contiene XML válido.');
  }

  const titleEl = doc.querySelector('description title-info book-title');
  const title = titleEl?.textContent?.trim() || file.name.replace(/\.fb2$/i, '');

  const authorEl = doc.querySelector('description title-info author');
  const firstName = authorEl?.querySelector('first-name')?.textContent?.trim() ?? '';
  const middleName = authorEl?.querySelector('middle-name')?.textContent?.trim() ?? '';
  const lastName = authorEl?.querySelector('last-name')?.textContent?.trim() ?? '';
  const author = [firstName, middleName, lastName].filter(Boolean).join(' ') || ui.impUnknownAuthor;

  const langCode = doc.querySelector('description title-info lang')?.textContent?.trim().toUpperCase();
  const annotation = doc.querySelector('description title-info annotation')?.textContent?.replace(/\s+/g, ' ').trim();

  const coverUrl = coverUrlFromFb2(doc) ?? DEFAULT_COVER_URL;

  const chapters: BookChapter[] = [];
  const bodies = Array.from(doc.getElementsByTagName('body'));
  const primaryBody = bodies[0];
  if (primaryBody) {
    const topSections = Array.from(primaryBody.children).filter(
      (el) => el.localName.toLowerCase() === 'section'
    );
    const sourceSections = topSections.length > 0 ? topSections : [primaryBody];
    sourceSections.forEach((sec, idx) => {
      const blocks: ContentBlock[] = [];
      extractFb2SectionBlocks(sec, blocks);
      if (blocks.length > 0) {
        const heading = blocks.find((b) => b.type === 'heading');
        chapters.push({
          id: `fb2-ch-${idx + 1}`,
          title: heading?.text ?? fill(ui.impChapter, { number: idx + 1 }),
          blocks,
        });
      }
    });
  }

  if (chapters.length === 0) {
    throw new Error('No se encontró texto legible dentro del archivo FB2.');
  }

  return {
    id: `imported-fb2-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    author,
    category: 'novel',
    formatLabel: langCode ? `FB2 · ${langCode}` : 'FB2 · FictionBook',
    coverUrl,
    synopsis: annotation || fill(ui.impSynopsisFb2, { count: chapters.length }),
    preferredTheme: 'eink',
    chapters,
    isUserImported: true,
  };
}

/** Espera máxima por la tapa de un PDF antes de seguir sin ella. */
const PDF_RENDER_TIMEOUT_MS = 8000;

/**
 * Pinta una página del PDF como JPEG y libera el lienzo. La usan tanto la tapa
 * de un PDF de texto como las páginas de un PDF escaneado: son el mismo trabajo
 * con distinta escala y calidad.
 */
async function renderPdfPageBlob(
  page: PDFPageProxy,
  scale: number,
  quality: number,
  timeoutMs?: number
): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  try {
    const viewport = page.getViewport({ scale });
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const context = canvas.getContext('2d');
    if (!context) return null;
    const task = page.render({ canvasContext: context, viewport, canvas });
    if (timeoutMs) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          // Cancelar la tarea es lo que evita que la página quede «rendering» y
          // que el `cleanup()` del documento falle después.
          task.cancel();
          reject(new Error('render timeout'));
        }, timeoutMs);
      });
      // La cancelación rechaza la tarea: sin este catch queda sin manejar.
      void task.promise.catch(() => {});
      try {
        await Promise.race([task.promise, timeout]);
      } finally {
        clearTimeout(timer);
      }
    } else {
      await task.promise;
    }
    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality)
    );
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
  }
}

async function importPdf(file: File, ui: UIStrings): Promise<BookItem> {
  assertFitsMemory(file.size, 'PDF');
  const pdfjsLib = await loadPdfJs();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({ data: bytes });
  const pdf = await loadingTask.promise;

  try {
    let title = file.name.replace(/\.pdf$/i, '');
    let author = ui.impPdfDocument;
    try {
      const meta = await pdf.getMetadata();
      const info = meta?.info as Record<string, unknown> | undefined;
      if (info && typeof info.Title === 'string' && info.Title.trim()) {
        title = info.Title.trim();
      }
      if (info && typeof info.Author === 'string' && info.Author.trim()) {
        author = info.Author.trim();
      }
    } catch {
      // Keep filename fallback metadata
    }

    // La tapa es la primera página. Se pinta ahora y no al final: el recorrido de
    // abajo libera cada página con `cleanup()` y, después de eso, `render` se
    // queda esperando para siempre. En un PDF escaneado se pinta una vez de más
    // —después se rehace a escala 1,5 para el cómic—, y aun así compensa.
    // Con tope de espera: en motores donde pdf.js no completa el pintado, la tapa
    // no puede dejar la importación colgada; queda la de reemplazo.
    let coverUrl = DEFAULT_COVER_URL;
    try {
      const coverBlob = await renderPdfPageBlob(
        await pdf.getPage(1),
        1,
        0.82,
        PDF_RENDER_TIMEOUT_MS
      );
      if (coverBlob) coverUrl = URL.createObjectURL(coverBlob);
    } catch {
      // Si la primera página no se puede pintar queda la tapa de reemplazo.
    }

    const pageBlocksList: { pageNum: number; blocks: ContentBlock[] }[] = [];
    let totalExtractedChars = 0;

    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      try {
        const textContent = await page.getTextContent();
        const lines: string[] = [];
        let currentLine = '';
        let lastY: number | null = null;

        for (const rawItem of textContent.items) {
          if (!('str' in rawItem) || typeof rawItem.str !== 'string') continue;
          const str = rawItem.str;
          const transform = Array.isArray(rawItem.transform) ? rawItem.transform : null;
          const y: number | null =
            transform && typeof transform[5] === 'number' ? transform[5] : lastY;

          if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) {
            const cleanLine = currentLine.replace(/\s+/g, ' ').trim();
            if (cleanLine) lines.push(cleanLine);
            currentLine = str;
          } else {
            currentLine += currentLine && str && !currentLine.endsWith(' ') && !str.startsWith(' ')
              ? ` ${str}`
              : str;
          }
          if (y !== null) lastY = y;
        }

        const tailLine = currentLine.replace(/\s+/g, ' ').trim();
        if (tailLine) lines.push(tailLine);

        const paragraphs: string[] = [];
        let buffer = '';
        for (const line of lines) {
          if (!buffer) {
            buffer = line;
          } else if (/[.!?…:»"]$/.test(buffer) && line.length > 0 && /^[A-ZÁÉÍÓÚÑ¿¡«"—]/.test(line)) {
            paragraphs.push(buffer);
            buffer = line;
          } else {
            buffer = `${buffer} ${line}`;
          }
        }
        if (buffer) paragraphs.push(buffer);

        const blocks: ContentBlock[] = paragraphs.map((text) => ({
          type: 'paragraph',
          text,
        }));
        const pageChars = paragraphs.reduce((acc, s) => acc + s.length, 0);
        totalExtractedChars += pageChars;
        if (blocks.length > 0) {
          pageBlocksList.push({ pageNum: p, blocks });
        }
      } finally {
        page.cleanup();
      }
    }

    // Text-based PDF -> reflowable book grouped in 10-page sections
    if (totalExtractedChars >= 80 && pageBlocksList.length > 0) {
      const chapters: BookChapter[] = [];
      const chunkSize = 10;
      for (let i = 0; i < pageBlocksList.length; i += chunkSize) {
        const slice = pageBlocksList.slice(i, i + chunkSize);
        const startPage = slice[0].pageNum;
        const endPage = slice[slice.length - 1].pageNum;
        const combinedBlocks: ContentBlock[] = [
          {
            type: 'heading',
            text:
              startPage === endPage
                ? fill(ui.impPage, { number: startPage })
                : fill(ui.impPagesRange, { start: startPage, end: endPage }),
          },
          ...slice.flatMap((item) => item.blocks),
        ];
        chapters.push({
          id: `pdf-sec-${i + 1}`,
          title:
            startPage === endPage
              ? fill(ui.impPage, { number: startPage })
              : fill(ui.impPagesRange, { start: startPage, end: endPage }),
          blocks: combinedBlocks,
        });
      }

      return {
        id: `imported-pdf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title,
        author,
        category: 'novel',
        formatLabel: fill(ui.impPdfPagesFormat, { count: pdf.numPages }),
        coverUrl,
        synopsis: fill(ui.impSynopsisPdfText, { count: pdf.numPages }),
        preferredTheme: 'eink',
        chapters,
        isUserImported: true,
      };
    }

    // Scanned / Image-only PDF -> Render pages cleanly into Comic/Plate reader
    const maxScannedPages = Math.min(pdf.numPages, 60);
    const comicPages: ComicPage[] = [];
    for (let p = 1; p <= maxScannedPages; p++) {
      // Mismo tope que la tapa: si el motor no completa el pintado, se corta en
      // vez de esperar para siempre. El libro queda con las páginas que sí se
      // pintaron y, si no se pintó ninguna, el error de abajo lo avisa.
      let blob: Blob | null = null;
      try {
        blob = await renderPdfPageBlob(
          await pdf.getPage(p),
          1.5,
          0.86,
          PDF_RENDER_TIMEOUT_MS
        );
      } catch {
        break;
      }
      if (blob) {
        comicPages.push({
          id: `pdf-img-${p}`,
          imageUrl: URL.createObjectURL(blob),
          title: fill(ui.impPage, { number: p }),
        });
      }
    }

    if (comicPages.length === 0) {
      throw new Error('No se pudo extraer texto ni renderizar páginas de este PDF.');
    }

    return {
      id: `imported-pdf-scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      author,
      category: 'comic',
      formatLabel: fill(ui.impPdfPlatesFormat, { count: comicPages.length }),
      coverUrl: comicPages[0].imageUrl,
      synopsis: fill(ui.impSynopsisPdfScan, { count: comicPages.length }),
      preferredTheme: 'color',
      comicPages,
      isUserImported: true,
    };
  } finally {
    await pdf.cleanup();
    await loadingTask.destroy();
  }
}

async function importPlainText(file: File, ui: UIStrings): Promise<BookItem> {
  const raw = await file.text();
  const paragraphs = raw
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.replace(/\r?\n/g, ' ').trim())
    .filter(Boolean);

  const blocks: ContentBlock[] = paragraphs.map((p) => {
    if (p.startsWith('# ')) {
      return { type: 'heading', text: p.replace(/^#+\s*/, '') };
    }
    if (p.startsWith('> ')) {
      return { type: 'quote', text: p.replace(/^>\s*/, '') };
    }
    return { type: 'paragraph', text: p };
  });

  if (blocks.length === 0) {
    throw new Error('El archivo de texto está vacío.');
  }

  return {
    id: `imported-txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: file.name.replace(/\.(txt|md)$/i, ''),
    author: ui.impLocalDocument,
    category: 'novel',
    formatLabel: file.name.toLowerCase().endsWith('.md') ? 'Markdown' : ui.impTxtFormat,
    coverUrl: DEFAULT_COVER_URL,
    synopsis: ui.impSynopsisTxt,
    preferredTheme: 'eink',
    chapters: [
      {
        id: 'txt-ch-1',
        title: ui.impFullText,
        blocks,
      },
    ],
    isUserImported: true,
  };
}

/**
 * Portada de un archivo, sin parsear el libro entero.
 *
 * Sirve para rehacer la tapa de un libro que quedó con el marcador sin volver a
 * pasar por el contenido: en un cómic de cientos de MB eso sería descomprimir
 * todas las páginas otra vez. Devuelve una URL de blob, o `null` si el archivo
 * no trae portada utilizable (o no tiene portada, como TXT y Markdown).
 */
export async function extractBookCover(file: File): Promise<string | null> {
  const name = file.name.toLowerCase();
  try {
    if (name.endsWith('.epub')) return await epubCoverOnly(file);
    if (name.endsWith('.cbz')) return await cbzCoverOnly(file);
    if (name.endsWith('.pdf')) return await pdfCoverOnly(file);
    if (name.endsWith('.fb2')) return await fb2CoverOnly(file);
    return null;
  } catch {
    // Una portada no justifica romper la relectura de la carpeta.
    return null;
  }
}

async function epubCoverOnly(file: File): Promise<string | null> {
  const JSZip = await loadJSZip();
  const zip = await JSZip.loadAsync(file);
  const containerEntry = zip.file('META-INF/container.xml');
  if (!containerEntry) return null;
  const containerDoc = new DOMParser().parseFromString(
    await containerEntry.async('string'),
    'application/xml'
  );
  const opfPath = containerDoc.querySelector('rootfile')?.getAttribute('full-path') ?? '';
  const opfEntry = opfPath ? zip.file(opfPath) : null;
  if (!opfEntry) return null;
  const opfDoc = new DOMParser().parseFromString(await opfEntry.async('string'), 'application/xml');
  const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  return extractEpubCover(zip, opfDoc, opfDir);
}

async function cbzCoverOnly(file: File): Promise<string | null> {
  const JSZip = await loadJSZip();
  const zip = await JSZip.loadAsync(file);
  const first = Object.keys(zip.files)
    .filter((name) => !zip.files[name].dir && /\.(jpe?g|png|webp|gif)$/i.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, {numeric: true}))[0];
  return first ? coverUrlFromZip(zip, first) : null;
}

async function pdfCoverOnly(file: File): Promise<string | null> {
  const pdfjsLib = await loadPdfJs();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({data: bytes});
  const pdf = await loadingTask.promise;
  try {
    const blob = await renderPdfPageBlob(
      await pdf.getPage(1),
      1,
      0.82,
      PDF_RENDER_TIMEOUT_MS
    );
    return blob ? URL.createObjectURL(blob) : null;
  } finally {
    await pdf.cleanup();
    await loadingTask.destroy();
  }
}

async function fb2CoverOnly(file: File): Promise<string | null> {
  const doc = new DOMParser().parseFromString(
    await decodeXmlWithDeclaredEncoding(file),
    'application/xml'
  );
  if (doc.querySelector('parsererror')) return null;
  return coverUrlFromFb2(doc);
}

export async function importFilesToLibrary(
  files: FileList | File[],
  uiLanguage: AppLanguage = 'en',
  options: BookImportOptions = {}
): Promise<BookItem> {
  const ui = getUIStrings(uiLanguage);
  const fileArray = Array.from(files);
  if (fileArray.length === 0) {
    throw new Error('No se seleccionó ningún archivo.');
  }

  // If user selected multiple images, combine into a Color Comic volume
  const imageFiles = fileArray.filter((f) => /\.(jpe?g|png|webp|gif)$/i.test(f.name));
  if (imageFiles.length > 0 && imageFiles.length === fileArray.length) {
    imageFiles.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const comicPages: ComicPage[] = imageFiles.map((img, idx) => ({
      id: `img-p-${idx + 1}`,
      imageUrl: URL.createObjectURL(img),
      title: fill(ui.impPageFile, { number: idx + 1, file: img.name }),
    }));
    const baseTitle =
      imageFiles.length === 1
        ? imageFiles[0].name.replace(/\.[^.]+$/, '')
        : fill(ui.impIllustratedTitle, { count: imageFiles.length });
    return {
      id: `imported-imgs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: baseTitle,
      author: ui.impLocalImages,
      category: 'comic',
      formatLabel: ui.impComicFormat,
      coverUrl: comicPages[0].imageUrl,
      synopsis: fill(ui.impSynopsisImages, { count: comicPages.length }),
      preferredTheme: 'color',
      comicPages,
      isUserImported: true,
    };
  }

  const first = fileArray[0];
  const lower = first.name.toLowerCase();

  if (lower.endsWith('.epub')) {
    return importEpub(first, ui);
  }
  if (lower.endsWith('.cbz')) {
    return importCbz(first, ui, options);
  }
  if (lower.endsWith('.fb2')) {
    return importFb2(first, ui);
  }
  if (lower.endsWith('.pdf')) {
    return importPdf(first, ui);
  }
  if (lower.endsWith('.txt') || lower.endsWith('.md')) {
    return importPlainText(first, ui);
  }

  throw new ImportError(
    'unsupported',
    'Formato no compatible. Usa EPUB, CBZ, FB2, PDF, TXT, MD o imágenes JPG/PNG.'
  );
}
