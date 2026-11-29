/**
 * Carpeta de la biblioteca.
 *
 * La app guarda los libros en IndexedDB para leerlos sin conexión. Además, si el
 * navegador soporta File System Access, conserva el handle de la carpeta elegida
 * para copiar allí los archivos que se importan desde Ajustes.
 */

const DB_NAME = 'papelvivo_library_folder_db';
const DB_VERSION = 1;
const STORE_HANDLES = 'handles';
const HANDLE_KEY = 'library';

export const LIBRARY_BOOK_PATTERN = /\.(epub|cbz|fb2|pdf|txt|md)$/i;

/**
 * ID estable por archivo para que reimportar una carpeta actualice, no duplique.
 *
 * Se calcula sobre la ruta dentro de la carpeta, no sobre el nombre: dos
 * `01.cbz` en subcarpetas distintas son dos libros distintos.
 */
export function folderBookId(relativePath: string): string {
  let hash = 2166136261;
  for (let i = 0; i < relativePath.length; i += 1) {
    hash ^= relativePath.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `folder-${(hash >>> 0).toString(36)}`;
}

/**
 * Nombre de archivo que la app sabe leer. La misma lista que usa el catálogo,
 * el índice y la relectura: antes cada uno tenía la suya.
 */
export const isLibraryBook = (name: string): boolean => LIBRARY_BOOK_PATTERN.test(name);

/**
 * Id del libro: el de contenido cuando ya se conoce; si no, el que da la ruta.
 * Es la regla que decide tanto el id del libro como el directorio de páginas.
 */
export const bookIdFor = (
  relativePath: string,
  contentId?: string | null
): string => contentId || folderBookId(relativePath);

/** Último tramo de una ruta: `…/library-books/<id>` → `<id>`. */
export function dirName(path: string): string {
  const clean = path.replace(/\/+$/, '');
  const at = clean.lastIndexOf('/');
  return at >= 0 ? clean.slice(at + 1) : clean;
}

interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
  }) => Promise<FileSystemDirectoryHandle>;
}

interface PermissionDirectoryHandle extends FileSystemDirectoryHandle {
  queryPermission?: (descriptor?: {
    mode?: 'read' | 'readwrite';
  }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: {
    mode?: 'read' | 'readwrite';
  }) => Promise<PermissionState>;
}

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_HANDLES)) {
        db.createObjectStore(STORE_HANDLES);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Failed to open library folder database'));
  });
}

export function supportsLibraryDirectoryPicker(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function'
  );
}

export async function pickLibraryDirectory(): Promise<FileSystemDirectoryHandle | null> {
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (!picker) return null;
  try {
    return await picker({ id: 'papelvivo-library', mode: 'readwrite' });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    throw error;
  }
}

export async function ensureLibraryDirectoryPermission(
  directory: FileSystemDirectoryHandle,
  mode: 'read' | 'readwrite' = 'readwrite'
): Promise<boolean> {
  const handle = directory as PermissionDirectoryHandle;
  if (!handle.queryPermission) return true;
  try {
    if ((await handle.queryPermission({ mode })) === 'granted') return true;
    return (await handle.requestPermission?.({ mode })) === 'granted';
  } catch {
    return false;
  }
}

export async function saveLibraryDirectoryHandle(
  directory: FileSystemDirectoryHandle
): Promise<void> {
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_HANDLES, 'readwrite');
      tx.objectStore(STORE_HANDLES).put(directory, HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save directory'));
    });
    db.close();
  } catch {
    // El handle sólo aporta la copia al disco; la biblioteca sigue funcionando.
  }
}

export async function loadLibraryDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openHandleDb();
    const handle = await new Promise<FileSystemDirectoryHandle | null>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_HANDLES, 'readonly');
        const request = tx.objectStore(STORE_HANDLES).get(HANDLE_KEY);
        request.onsuccess = () =>
          resolve((request.result as FileSystemDirectoryHandle | undefined) ?? null);
        request.onerror = () => reject(request.error);
      }
    );
    db.close();
    return handle;
  } catch {
    return null;
  }
}

export async function clearLibraryDirectoryHandle(): Promise<void> {
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_HANDLES, 'readwrite');
      tx.objectStore(STORE_HANDLES).delete(HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear directory'));
    });
    db.close();
  } catch {
    // Si no se puede borrar el handle, al menos se limpia la selección visual.
  }
}

export async function collectLibraryBookFiles(
  directory: FileSystemDirectoryHandle,
  limit = 250,
  depth = 0
): Promise<File[]> {
  if (depth > 6) return [];
  const files: File[] = [];
  try {
    for await (const entry of directory.values()) {
      if (files.length >= limit) break;
      if (entry.kind === 'file' && LIBRARY_BOOK_PATTERN.test(entry.name)) {
        files.push(await (entry as FileSystemFileHandle).getFile());
      } else if (entry.kind === 'directory' && files.length < limit) {
        files.push(
          ...(await collectLibraryBookFiles(
            entry as FileSystemDirectoryHandle,
            limit - files.length,
            depth + 1
          ))
        );
      }
    }
  } catch {
    // Una carpeta sin permiso o un error de lectura no bloquea la app.
  }
  return files;
}

async function fileExists(
  directory: FileSystemDirectoryHandle,
  name: string
): Promise<boolean> {
  try {
    await directory.getFileHandle(name);
    return true;
  } catch {
    return false;
  }
}

async function uniqueFileName(
  directory: FileSystemDirectoryHandle,
  name: string
): Promise<string> {
  if (!(await fileExists(directory, name))) return name;
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : '';
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${base} (${index})${extension}`;
    if (!(await fileExists(directory, candidate))) return candidate;
  }
  return `${base}-${Date.now()}${extension}`;
}

/** Copia el archivo a la carpeta sin sobrescribir uno existente. */
export async function writeLibraryBookFile(
  directory: FileSystemDirectoryHandle,
  file: File
): Promise<string> {
  const name = await uniqueFileName(directory, file.name);
  const fileHandle = await directory.getFileHandle(name, {
    create: true,
  });
  const writable = await fileHandle.createWritable();
  await writable.write(file);
  await writable.close();
  return name;
}
