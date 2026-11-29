/**
 * Carpeta de la biblioteca en Android.
 *
 * El WebView no tiene File System Access, así que en la app se usa el selector
 * de carpetas del sistema a través del plugin `LibraryFolder` (SAF). El plugin
 * copia el libro a la caché y aquí se lee desde esa ruta con `convertFileSrc`:
 * así un cómic de decenas de MB no viaja por el puente ni se duplica en base64.
 * El resultado sigue siendo un `File`, para no tocar la importación de siempre.
 */

import {Capacitor, registerPlugin} from '@capacitor/core';
import type {BookItem} from '../types/reader';
import {ImportError} from './importErrors';
import {contentBookIdFromBase64} from './bookIdentity';
import {nativePathOfUrl} from './nativePaths';

export interface NativeFolderRef {
  name: string;
  uri: string;
}

export interface NativeBookRef {
  name: string;
  /** Ruta dentro de la carpeta elegida: `comics/01.cbz`, no sólo `01.cbz`. */
  path: string;
  /** Tamaño en bytes; -1 si el proveedor no lo informa. */
  size?: number;
  /** Fecha de modificación en ms; 0 si el proveedor no la informa. */
  modified?: number;
  uri: string;
}

interface CachedBook {
  path: string;
  relativePath: string;
}

interface CachedChunk {
  data: string;
  nextOffset: number;
  done: boolean;
}

export interface NativeCbzPage {
  /** Nombre de la entrada dentro del CBZ: define el orden de lectura. */
  name: string;
  /** Ruta absoluta en `filesDir/library-books/<clave>/`. */
  path: string;
  size: number;
}

export interface NativeCbzPages {
  pages: NativeCbzPage[];
  dir: string;
}

export interface NativeBookFingerprint {
  /** Tamaño declarado por el proveedor; -1 si no lo informa. */
  size: number;
  modified: number;
  /** Primeros 64 KB y últimos 64 KB, en base64. */
  head: string;
  tail: string;
}

export interface LibraryFolderPlugin {
  pickDirectory(): Promise<NativeFolderRef | {canceled: true}>;
  pickBooks(): Promise<{books: NativeBookRef[]} | {canceled: true}>;
  listBooks(options: {uri: string}): Promise<{books: NativeBookRef[]}>;
  fingerprintBook(options: {uri: string}): Promise<NativeBookFingerprint>;
  copyToCache(options: {uri: string; relativePath: string}): Promise<CachedBook>;
  readCachedChunk(options: {path: string; offset: number}): Promise<CachedChunk>;
  deleteCachedBook(options: {path: string}): Promise<void>;
  extractCbzPages(options: {uri: string; key: string}): Promise<NativeCbzPages>;
  deleteBookPages(options: {dir: string}): Promise<void>;
  listPageDirs(): Promise<{dirs: string[]}>;
  moveBookPages(options: {from: string; toId: string}): Promise<{
    moved: boolean;
    dir?: string;
    merged?: boolean;
  }>;
  /** Libro que abrió la app desde fuera; se entrega una sola vez. */
  takeOpenedBook(): Promise<NativeBookRef | {canceled: true}>;
  addListener(
    eventName: 'openedBook',
    listener: (book: NativeBookRef) => void
  ): Promise<OpenedBookListener>;
}

/** Permite dejar de escuchar los libros que llegan desde otra app. */
export interface OpenedBookListener {
  remove(): Promise<void> | void;
}

const LibraryFolder = registerPlugin<LibraryFolderPlugin>('LibraryFolder');

const STORAGE_KEY = 'papelvivo_library_folder_native_v1';

/**
 * De qué archivo del dispositivo salió cada libro leído del selector.
 *
 * El importador recibe un `File` (sin uri), pero descomprimir el CBZ a disco
 * necesita la uri original: se anota acá al leer, con la ruta relativa como
 * clave, y se olvida cuando la importación termina.
 */
const nativeSources = new Map<string, string>();

export function rememberNativeSource(relativePath: string, uri: string): void {
  nativeSources.set(relativePath, uri);
  // Un listado de 300 libros no justifica guardar todos para siempre.
  if (nativeSources.size > 500) {
    const oldest = nativeSources.keys().next().value;
    if (oldest !== undefined) nativeSources.delete(oldest);
  }
}

export function nativeSourceOf(relativePath: string): string | null {
  return nativeSources.get(relativePath) ?? null;
}

/** Android: hay selector de carpetas del sistema; el navegador usa FSA. */
export function supportsNativeLibraryFolder(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function loadNativeLibraryFolder(): NativeFolderRef | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NativeFolderRef>;
    if (!parsed?.uri || !parsed.name) return null;
    return {uri: parsed.uri, name: parsed.name};
  } catch {
    return null;
  }
}

export function saveNativeLibraryFolder(folder: NativeFolderRef | null): void {
  try {
    if (folder) localStorage.setItem(STORAGE_KEY, JSON.stringify(folder));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Recordar la carpeta es una comodidad; sin eso se vuelve a elegir.
  }
}

export async function pickNativeLibraryFolder(): Promise<NativeFolderRef | null> {
  const result = await LibraryFolder.pickDirectory();
  if ('canceled' in result) return null;
  return result;
}

/**
 * Descomprime un CBZ a disco y devuelve las páginas ya escritas. Las rutas se
 * usan con `convertFileSrc`: el contenido nunca pasa por el puente.
 */
export async function extractNativeCbzPages(
  key: string,
  uri: string
): Promise<NativeCbzPages> {
  return LibraryFolder.extractCbzPages({uri, key});
}

/** URL que el WebView puede cargar en un `<img>` para una ruta local. */
export function nativeFileUrl(path: string): string {
  return Capacitor.convertFileSrc(path);
}

export {nativePathOfUrl} from './nativePaths';

/**
 * Directorio de páginas de un libro en disco, o `null` si sus páginas son
 * blobs. En la biblioteca el libro sólo trae `pagesDir` (el catálogo no lee
 * capítulos ni páginas), así que ahí se usa ese dato tal cual.
 */
export function nativePagesDirOf(book: BookItem): string | null {
  if (book.pagesDir) return book.pagesDir;
  for (const page of book.comicPages ?? []) {
    const path = nativePathOfUrl(page.imageUrl);
    if (path) return path.slice(0, path.lastIndexOf('/'));
  }
  return null;
}

/**
 * Borra las páginas que un libro tiene en disco. Se llama al quitar el libro:
 * sin esto quedarían cientos de MB huérfanos hasta desinstalar la app.
 */
export async function deleteNativeBookPages(book: BookItem): Promise<void> {
  const dir = nativePagesDirOf(book);
  if (!dir) return;
  try {
    await LibraryFolder.deleteBookPages({dir});
  } catch {
    // El barrido del arranque lo vuelve a intentar.
  }
}

/**
 * Muda las páginas en disco de un libro al id nuevo.
 *
 * El directorio de páginas se llama como el id con el que se descomprimió, así
 * que si el libro cambia de id (ruta → contenido) sus `imageUrl` quedarían
 * apuntando a una carpeta con el nombre viejo. Devuelve el libro con las rutas
 * reescritas, o `null` si no había nada que mover (sin páginas en disco, sin
 * permiso, o el plugin no pudo renombrar): nunca se escribe una ruta que no
 * exista.
 */
export async function adoptNativePagesDir(
  book: BookItem,
  newId: string,
  client: LibraryFolderPlugin = LibraryFolder
): Promise<BookItem | null> {
  const dir = nativePagesDirOf(book);
  if (!dir) return null;
  let result: {moved: boolean; dir?: string};
  try {
    result = await client.moveBookPages({from: dir, toId: newId});
  } catch {
    return null;
  }
  if (!result.moved || !result.dir || result.dir === dir) return null;
  const target = result.dir;
  const prefix = `${dir}/`;
  const moved = {...book, pagesDir: target};
  // Con el contenido ya leído se reescriben las rutas; en el catálogo alcanza
  // con el directorio nuevo para las próximas operaciones.
  if (!book.comicPages) return moved;
  const comicPages = book.comicPages.map((page) => {
    const path = nativePathOfUrl(page.imageUrl);
    if (!path || !path.startsWith(prefix)) return page;
    return {...page, imageUrl: nativeFileUrl(`${target}/${path.slice(prefix.length)}`)};
  });
  return {...moved, comicPages};
}

/**
 * Las páginas de este cómic todavía viven en memoria (o no tiene): falta
 * descomprimir el archivo a disco. En disco, cada página es una ruta del
 * WebView; en memoria, un blob.
 */
export function needsDiskPages(book: BookItem): boolean {
  // En el catálogo no hay páginas que mirar: el directorio ya extraído alcanza.
  if (book.pagesDir) return false;
  const pages = book.comicPages ?? [];
  return pages.length === 0 || pages.some((page) => page.imageUrl.startsWith('blob:'));
}

/**
 * Vuelve a escribir en disco las páginas de un CBZ que quedaron en memoria.
 *
 * La relectura no copia los libros sin cambios, así que un cómic importado antes
 * de que las páginas fueran a disco —o que cayó al camino de blobs porque la
 * descompresión nativa falló— nunca vuelve a pasar por el importador: conserva
 * el id por contenido y el lector cargando todas las páginas a la vez. Esta
 * pasada toma la uri del listado y descomprime sin copiar ni parsear de nuevo,
 * usando el id del libro como directorio, que es el que el lector espera.
 */
export async function restoreNativeCbzPages(
  book: BookItem,
  uri: string,
  client: LibraryFolderPlugin = LibraryFolder
): Promise<BookItem | null> {
  const pages = book.comicPages ?? [];
  // Ya están en disco (o no hay páginas): no se llama al plugin.
  if (!needsDiskPages(book)) return null;
  let extracted: NativeCbzPages;
  try {
    extracted = await client.extractCbzPages({uri, key: book.id});
  } catch {
    // Sin permiso, sin espacio o demasiado grande: se reintenta en otra pasada.
    return null;
  }
  // El orden de lectura lo define el nombre de la entrada, no el del ZIP.
  const ordered = [...extracted.pages].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, {numeric: true})
  );
  if (ordered.length === 0) return null;
  return {
    ...book,
    comicPages: ordered.map((page, index) => {
      const previous = pages[index];
      return {
        id: previous?.id ?? `cbz-p-${index + 1}`,
        imageUrl: nativeFileUrl(page.path),
        title: previous?.title || page.name,
        bytes: page.size,
      };
    }),
  };
}

/** Último tramo de una ruta; sirve para comparar directorios de dos fuentes. */
function dirNameOf(path: string): string {
  const clean = path.replace(/\/+$/, '');
  const at = clean.lastIndexOf('/');
  return at >= 0 ? clean.slice(at + 1) : clean;
}

/**
 * Borra los directorios de páginas que ya no pertenecen a ningún libro.
 *
 * Entre el «borrar libro» y el «borrar sus páginas» hay disco de por medio: si
 * la app muere en el medio, o si se restaura un respaldo, quedan carpetas de
 * CBZ de cientos de MB que nadie reclama y que sólo se irían desinstalando.
 * Se corre al arrancar, después de hidratar la biblioteca, porque antes no se
 * sabe qué libros existen todavía. También se lleva los `<clave>.tmp` de una
 * descompresión interrumpida.
 */
export async function sweepOrphanNativePageDirs(
  books: BookItem[],
  client: LibraryFolderPlugin = LibraryFolder
): Promise<string[]> {
  const owned = new Set<string>();
  for (const book of books) {
    const dir = nativePagesDirOf(book);
    if (dir) owned.add(dirNameOf(dir).toLowerCase());
  }

  let dirs: string[];
  try {
    ({dirs} = await client.listPageDirs());
  } catch {
    // Sin listado no hay forma de saber qué sobra: no se borra nada.
    return [];
  }

  const orphans = dirs.filter((dir) => !owned.has(dirNameOf(dir).toLowerCase()));
  const deleted: string[] = [];
  for (const dir of orphans) {
    try {
      await client.deleteBookPages({dir});
      deleted.push(dir);
    } catch {
      // Un directorio que no se deja borrar no frena a los demás.
    }
  }
  return deleted;
}

export async function pickNativeDeviceBooks(): Promise<NativeBookRef[] | null> {
  const result = await LibraryFolder.pickBooks();
  if ('canceled' in result) return null;
  return result.books;
}

export async function listNativeLibraryBooks(uri: string): Promise<NativeBookRef[]> {
  const {books} = await LibraryFolder.listBooks({uri});
  return books;
}

/**
 * Id por contenido de un libro del dispositivo, sin copiarlo: el plugin lee las
 * dos ventanas de 64 KB y acá se arma el hash. Se usa una vez por libro viejo,
 * para pasar del id por ruta al id por contenido sin reimportar nada.
 */
export async function nativeContentBookId(
  uri: string,
  client: LibraryFolderPlugin = LibraryFolder
): Promise<string> {
  const {size, head, tail} = await client.fingerprintBook({uri});
  return contentBookIdFromBase64(size, head, tail);
}

/**
 * El libro que abrió la app desde el gestor de archivos o desde otra app, si
 * todavía está pendiente. Se entrega una sola vez: al tomarlo, el plugin lo
 * olvida.
 */
export async function takeOpenedBook(
  client: LibraryFolderPlugin = LibraryFolder
): Promise<NativeBookRef | null> {
  if (!supportsNativeLibraryFolder()) return null;
  try {
    const opened = await client.takeOpenedBook();
    return 'canceled' in opened ? null : opened;
  } catch {
    return null;
  }
}

/**
 * Directorios de páginas que hay en disco, o `null` si no se pueden listar (en
 * la web no existe el plugin y un error del sistema no es una lista vacía).
 */
export async function listNativePageDirs(
  client: LibraryFolderPlugin = LibraryFolder
): Promise<string[] | null> {
  if (!supportsNativeLibraryFolder()) return null;
  try {
    const {dirs} = await client.listPageDirs();
    return dirs;
  } catch {
    return null;
  }
}

/** Un libro compartido mientras la app ya estaba abierta. */
export async function onOpenedBook(
  listener: (book: NativeBookRef) => void,
  client: LibraryFolderPlugin = LibraryFolder
): Promise<() => void> {
  if (!supportsNativeLibraryFolder()) return () => {};
  const handle = await client.addListener('openedBook', listener);
  return () => {
    void handle.remove();
  };
}

function base64ToBytes(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/** Camino normal: el WebView lee la ruta local por streaming. */
async function readCachedByUrl(path: string): Promise<Blob | null> {
  try {
    const response = await fetch(Capacitor.convertFileSrc(path));
    if (!response.ok) return null;
    const blob = await response.blob();
    return blob.size > 0 ? blob : null;
  } catch {
    return null;
  }
}

/**
 * Respaldo si la ruta local no responde: el plugin entrega la copia por bloques
 * de 1 MB y aquí se arma el archivo. No hay tope de tamaño por libro.
 */
async function readCachedByChunks(
  path: string,
  client: LibraryFolderPlugin
): Promise<Blob | null> {
  const parts: BlobPart[] = [];
  let offset = 0;
  for (;;) {
    const chunk = await client.readCachedChunk({path, offset});
    if (chunk.data) parts.push(base64ToBytes(chunk.data) as unknown as BlobPart);
    if (chunk.done) break;
    // Un avance nulo cortaría el bucle para siempre.
    if (chunk.nextOffset <= offset) break;
    offset = chunk.nextOffset;
  }
  if (parts.length === 0) return null;
  return new Blob(parts);
}

/**
 * Copia el libro a la caché y lo lee desde ahí: primero por la ruta local y, si
 * esa vía falla, por bloques a través del puente.
 */
async function readNativeBook(
  book: NativeBookRef,
  client: LibraryFolderPlugin
): Promise<File | null> {
  const cached = await client.copyToCache({uri: book.uri, relativePath: book.path});
  try {
    const blob =
      (await readCachedByUrl(cached.path)) ??
      (await readCachedByChunks(cached.path, client));
    if (!blob) return null;
    const file = new File([blob], book.name);
    // El id de la biblioteca sale de aquí: `comics/01.cbz` y `novelas/01.cbz`
    // son dos libros distintos.
    const relativePath = cached.relativePath || book.path || book.name;
    Object.defineProperty(file, 'webkitRelativePath', {
      value: relativePath,
      configurable: true,
    });
    // El importador de CBZ necesita la uri para descomprimir a disco.
    rememberNativeSource(relativePath, book.uri);
    return file;
  } finally {
    void client.deleteCachedBook({path: cached.path}).catch(() => {
      // La próxima importación limpia la carpeta de caché de todos modos.
    });
  }
}

export type ImportFailureReason =
  /** El libro no entra en la memoria del WebView (ver `importMemory`). */
  | 'memory'
  | 'unreadable'
  | 'no-permission'
  | 'damaged'
  | 'unknown';

/**
 * Dónde se rompió la lectura, además del motivo mostrable.
 *
 * El plugin rechaza con un código propio por etapa (`OPEN_FAILED` al abrir el
 * documento, `COPY_FAILED` al copiarlo a la caché, `READ_FAILED` al leer la
 * copia) y el motor de importación con los suyos (`IMPORT_NOT_ZIP`…). Antes
 * todos se veían igual, «no se pudo leer», y no había forma de saber si el
 * archivo llegó o no.
 */
export type ImportFailureDetail =
  | 'READ_FAILED'
  | 'OPEN_FAILED'
  | 'COPY_FAILED'
  | 'NO_PERMISSION'
  /** El documento del proveedor ya no está donde el listado lo vio. */
  | 'NOT_FOUND'
  /** La copia salió vacía: ni la ruta local ni los bloques dieron bytes. */
  | 'READ_NULL'
  | 'MEMORY'
  | `IMPORT_${string}`
  | 'UNKNOWN';

/** Un libro que no entró, con el motivo que se le puede mostrar a la persona. */
export interface ImportFailure {
  name: string;
  path: string;
  reason: ImportFailureReason;
  /** Etapa concreta del fallo; las listas sólo muestran `reason`. */
  detail?: ImportFailureDetail;
}

/** Textos con los que el motor avisa que se quedó sin memoria. */
const MEMORY_HINTS =
  /out of memory|memory allocation|allocation failed|invalid string length|array buffer|not enough memory|heap/i;

/** Códigos de `ImportError` que hablan del archivo, no del teléfono. */
const FILE_PROBLEM_CODES: ReadonlySet<string> = new Set([
  'corrupt',
  'not-zip',
  'not-epub',
  'drm',
  'empty',
  'no-text',
]);

/**
 * ¿El fallo es por falta de memoria del WebView? Cubre el rechazo propio
 * (`ImportError('memory')`) y los errores que lanza el motor al reservar
 * (`RangeError: Array buffer allocation failed`, `OutOfMemoryError`), que no
 * pasan por `ImportError` y antes se confundían con un archivo dañado.
 */
export function isMemoryFailure(error: unknown): boolean {
  if (error instanceof ImportError) return error.code === 'memory';
  const name = String((error as {name?: string} | null)?.name ?? '');
  const message = String((error as {message?: string} | null)?.message ?? '');
  if (name === 'OutOfMemoryError') return true;
  if (name === 'RangeError') return MEMORY_HINTS.test(message);
  return /out of memory|not enough memory|memory allocation/i.test(message);
}

/**
 * Motivo mostrable de un fallo de importación. Sólo se dice «dañado» cuando el
 * problema es del archivo; si falló por memoria, por una lectura cortada o por
 * algo sin clasificar, se informa eso y el archivo se reintenta.
 */
export function importFailureReason(error: unknown): ImportFailureReason {
  if (isMemoryFailure(error)) return 'memory';
  if (error instanceof ImportError) {
    return FILE_PROBLEM_CODES.has(error.code) ? 'damaged' : 'unknown';
  }
  const plugin = failureReason(error);
  if (plugin !== 'unknown') return plugin;
  const name = String((error as {name?: string} | null)?.name ?? '');
  if (name === 'NotReadableError' || name === 'NotFoundError') return 'unreadable';
  return 'unknown';
}

/** Códigos con los que rechaza el plugin, tal cual llegan en `error.code`. */
const PLUGIN_FAILURE_CODES: ReadonlySet<string> = new Set([
  'READ_FAILED',
  'OPEN_FAILED',
  'COPY_FAILED',
  'NO_PERMISSION',
]);

/**
 * Etapa real del fallo, para el diagnóstico y para la lista de la carpeta: el
 * código del plugin cuando lo hay, el del motor de importación si el archivo
 * llegó a parsearse, o `READ_NULL` cuando el puente devolvió la copia vacía.
 */
export function importFailureDetail(error: unknown): ImportFailureDetail {
  if (isMemoryFailure(error)) return 'MEMORY';
  if (error instanceof ImportError) {
    return `IMPORT_${String(error.code).toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;
  }
  const code = String((error as {code?: unknown} | null)?.code ?? '');
  if (PLUGIN_FAILURE_CODES.has(code)) return code as ImportFailureDetail;
  const name = String((error as {name?: string} | null)?.name ?? '');
  if (name === 'NotReadableError') return 'READ_FAILED';
  if (name === 'NotFoundError') return 'NOT_FOUND';
  return 'UNKNOWN';
}

/** Código con el que rechaza el plugin → motivo mostrable. */
export function failureReason(error: unknown): ImportFailureReason {
  const code = (error as {code?: string} | null)?.code;
  switch (code) {
    case 'NO_PERMISSION':
      return 'no-permission';
    case 'READ_FAILED':
    case 'OPEN_FAILED':
    case 'COPY_FAILED':
      return 'unreadable';
    default:
      return 'unknown';
  }
}

interface NativeReadResult {
  files: File[];
  /** Libros que no se pudieron leer (permiso, error del proveedor…). */
  skipped: number;
  failures: ImportFailure[];
}

/**
 * Lee los libros uno por uno. Un archivo ilegible no frena al resto, pero se
 * cuenta para poder avisarlo en el mensaje de la carpeta.
 */
export async function readNativeBooks(
  books: NativeBookRef[],
  client: LibraryFolderPlugin = LibraryFolder
): Promise<NativeReadResult> {
  const files: File[] = [];
  const failures: ImportFailure[] = [];
  let skipped = 0;
  for (const book of books) {
    try {
      const file = await readNativeBook(book, client);
      if (file) {
        files.push(file);
      } else {
        skipped += 1;
        failures.push({
          name: book.name,
          path: book.path,
          reason: 'unreadable',
          detail: 'READ_NULL',
        });
      }
    } catch (error) {
      skipped += 1;
      failures.push({
        name: book.name,
        path: book.path,
        reason: failureReason(error),
        detail: importFailureDetail(error),
      });
    }
  }
  return {files, skipped, failures};
}
