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
  uri: string;
  size: number;
}

interface CachedBook {
  path: string;
  name: string;
  size: number;
}

interface CachedChunk {
  data: string;
  nextOffset: number;
  done: boolean;
}

interface LibraryFolderPlugin {
  pickDirectory(): Promise<NativeFolderRef | {canceled: true}>;
  pickBooks(): Promise<{books: NativeBookRef[]} | {canceled: true}>;
  listBooks(options: {uri: string}): Promise<{books: NativeBookRef[]}>;
  copyToCache(options: {uri: string}): Promise<CachedBook>;
  readCachedChunk(options: {path: string; offset: number}): Promise<CachedChunk>;
  deleteCachedBook(options: {path: string}): Promise<void>;
}

const LibraryFolder = registerPlugin<LibraryFolderPlugin>('LibraryFolder');

const STORAGE_KEY = 'papelvivo_library_folder_native_v1';

const MIME_BY_EXTENSION: Record<string, string> = {
  epub: 'application/epub+zip',
  cbz: 'application/vnd.comicbook+zip',
  fb2: 'application/x-fictionbook+xml',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
};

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

function mimeFor(name: string): string {
  const extension = name.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXTENSION[extension] ?? 'application/octet-stream';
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
async function readCachedByChunks(path: string): Promise<Blob | null> {
  const parts: BlobPart[] = [];
  let offset = 0;
  for (;;) {
    const chunk = await LibraryFolder.readCachedChunk({path, offset});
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
async function readNativeBook(book: NativeBookRef): Promise<File | null> {
  const cached = await LibraryFolder.copyToCache({uri: book.uri});
  try {
    const blob =
      (await readCachedByUrl(cached.path)) ?? (await readCachedByChunks(cached.path));
    if (!blob) return null;
    const file = new File([blob], book.name, {type: mimeFor(book.name)});
    // La ruta relativa da un id estable por libro dentro de la carpeta.
    Object.defineProperty(file, 'webkitRelativePath', {
      value: book.name,
      configurable: true,
    });
    return file;
  } finally {
    void LibraryFolder.deleteCachedBook({path: cached.path}).catch(() => {
      // La próxima importación limpia la carpeta de caché de todos modos.
    });
  }
}

export interface NativeReadResult {
  files: File[];
  /** Libros que no se pudieron leer (tope de tamaño, error del proveedor…). */
  skipped: number;
}

/**
 * Lee los libros uno por uno. Un archivo ilegible o demasiado grande no frena
 * al resto, pero se cuenta para poder avisarlo en el mensaje de la carpeta.
 */
export async function readNativeBooks(books: NativeBookRef[]): Promise<NativeReadResult> {
  const files: File[] = [];
  let skipped = 0;
  for (const book of books) {
    try {
      const file = await readNativeBook(book);
      if (file) files.push(file);
      else skipped += 1;
    } catch {
      skipped += 1;
    }
  }
  return {files, skipped};
}
