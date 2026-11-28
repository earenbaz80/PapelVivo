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

export interface LibraryFolderPlugin {
  pickDirectory(): Promise<NativeFolderRef | {canceled: true}>;
  pickBooks(): Promise<{books: NativeBookRef[]} | {canceled: true}>;
  listBooks(options: {uri: string}): Promise<{books: NativeBookRef[]}>;
  copyToCache(options: {uri: string; relativePath: string}): Promise<CachedBook>;
  readCachedChunk(options: {path: string; offset: number}): Promise<CachedChunk>;
  deleteCachedBook(options: {path: string}): Promise<void>;
}

const LibraryFolder = registerPlugin<LibraryFolderPlugin>('LibraryFolder');

const STORAGE_KEY = 'papelvivo_library_folder_native_v1';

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

export async function pickNativeDeviceBooks(): Promise<NativeBookRef[] | null> {
  const result = await LibraryFolder.pickBooks();
  if ('canceled' in result) return null;
  return result.books;
}

export async function listNativeLibraryBooks(uri: string): Promise<NativeBookRef[]> {
  const {books} = await LibraryFolder.listBooks({uri});
  return books;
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
 * de 1 MB y aquí se arma el archivo. El tope de 64 MB lo aplica el plugin.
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
    Object.defineProperty(file, 'webkitRelativePath', {
      value: cached.relativePath || book.path || book.name,
      configurable: true,
    });
    return file;
  } finally {
    void client.deleteCachedBook({path: cached.path}).catch(() => {
      // La próxima importación limpia la carpeta de caché de todos modos.
    });
  }
}

export type ImportFailureReason =
  | 'too-large'
  | 'unreadable'
  | 'no-permission'
  | 'damaged'
  | 'unknown';

/** Un libro que no entró, con el motivo que se le puede mostrar a la persona. */
export interface ImportFailure {
  name: string;
  path: string;
  reason: ImportFailureReason;
}

/** Código con el que rechaza el plugin → motivo mostrable. */
export function failureReason(error: unknown): ImportFailureReason {
  const code = (error as {code?: string} | null)?.code;
  switch (code) {
    case 'TOO_LARGE':
      return 'too-large';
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
  /** Libros que no se pudieron leer (tope de tamaño, error del proveedor…). */
  skipped: number;
  failures: ImportFailure[];
}

/**
 * Lee los libros uno por uno. Un archivo ilegible o demasiado grande no frena
 * al resto, pero se cuenta para poder avisarlo en el mensaje de la carpeta.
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
        failures.push({name: book.name, path: book.path, reason: 'unreadable'});
      }
    } catch (error) {
      skipped += 1;
      failures.push({
        name: book.name,
        path: book.path,
        reason: failureReason(error),
      });
    }
  }
  return {files, skipped, failures};
}
