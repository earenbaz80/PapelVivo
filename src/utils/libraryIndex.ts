/**
 * Índice de la carpeta de la biblioteca.
 *
 * Para no repetir el trabajo caro —copiar el libro a la caché y parsearlo— se
 * guarda por libro el nombre, el tamaño y la fecha de modificación con los que
 * se importó. En la relectura, un libro con el mismo tamaño y la misma fecha se
 * saltea; sólo se vuelve a leer el que cambió.
 *
 * El índice es una comodidad y nada más: si se pierde, o el navegador no deja
 * escribir, todo se reimporta como siempre y la biblioteca no se entera.
 */
import {folderBookId} from './libraryFolder';

export interface FolderIndexEntry {
  /** Carpeta de la que salió el libro: dos carpetas pueden tener homónimos. */
  folder: string;
  /** Ruta relativa dentro de la carpeta. */
  path: string;
  name: string;
  /** -1 cuando el proveedor no informa el tamaño. */
  size: number;
  /** Milisegundos; 0 cuando el proveedor no informa la fecha. */
  modified: number;
  /** Id con el que quedó en la biblioteca (el de contenido, si ya se calculó). */
  bookId: string;
  /**
   * Id por contenido (`book-…`). Las entradas viejas no lo tienen: se completan
   * en la primera relectura sin volver a parsear el libro.
   */
  contentId?: string;
  /**
   * Este archivo es una copia de otro libro ya presente en la biblioteca. No se
   * importa de nuevo; se recuerda para no volver a intentarlo en cada pasada.
   */
  duplicateOf?: string;
  /**
   * Ya se intentó rehacer la portada de este libro. Se marca aunque el archivo
   * no tenga portada, para no volver a leerlo en cada pasada de la carpeta.
   */
  coverRetried?: boolean;
}

export type FolderIndex = Record<string, FolderIndexEntry>;

/** Lo mínimo que hace falta para saber si un libro cambió. */
export interface BookFingerprint {
  path: string;
  name: string;
  size?: number;
  modified?: number;
}

const STORAGE_KEY = 'papelvivo_library_index_v1';
/** Más allá de esto el índice pesa más de lo que ahorra. */
const MAX_ENTRIES = 2000;

export function indexKey(folder: string, path: string): string {
  return `${folder}::${path}`;
}

export function loadFolderIndex(): FolderIndex {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as FolderIndex | null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveFolderIndex(index: FolderIndex): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(index));
  } catch {
    // Sin índice todo se reimporta; es más lento, no roto.
  }
}

/**
 * Mismo tamaño y misma fecha: el libro no cambió.
 *
 * Sin tamaño informado no se saltea nada: es la única señal que siempre está.
 * Sin fecha (0), alcanza con que el tamaño coincida.
 */
export function isUnchanged(
  entry: FolderIndexEntry | undefined,
  book: BookFingerprint
): boolean {
  if (!entry) return false;
  const size = typeof book.size === 'number' ? book.size : -1;
  if (size < 0 || entry.size < 0) return false;
  if (entry.size !== size) return false;
  const modified = typeof book.modified === 'number' ? book.modified : 0;
  if (modified > 0 && entry.modified > 0) return entry.modified === modified;
  return true;
}

/**
 * Entrada del índice para un libro recién importado. Con `contentId` el id es el
 * del contenido, que sobrevive a renombres y viaja entre carpetas.
 */
export function fingerprintOf(
  folder: string,
  book: BookFingerprint,
  contentId?: string
): FolderIndexEntry {
  return {
    folder,
    path: book.path,
    name: book.name,
    size: typeof book.size === 'number' ? book.size : -1,
    modified: typeof book.modified === 'number' ? book.modified : 0,
    bookId: contentId ?? folderBookId(book.path),
    ...(contentId ? {contentId} : {}),
  };
}

/** Entrada anterior a la identidad por contenido. */
export function needsContentId(entry: FolderIndexEntry | undefined): boolean {
  return Boolean(entry && !entry.contentId);
}

/**
 * Ids de contenido que aparecen más de una vez en el índice: el mismo archivo en
 * dos carpetas (o dos veces en la misma).
 */
export function duplicateContentIds(index: FolderIndex): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const entry of Object.values(index)) {
    if (!entry.contentId || entry.duplicateOf) continue;
    if (seen.has(entry.contentId)) duplicates.add(entry.contentId);
    else seen.add(entry.contentId);
  }
  return [...duplicates];
}

/** Libros de la carpeta que hay que volver a copiar y parsear. */
export function pendingBooks<T extends BookFingerprint>(
  folder: string,
  books: T[],
  index: FolderIndex
): T[] {
  return books.filter(
    (book) => !isUnchanged(index[indexKey(folder, book.path)], book)
  );
}

export function rememberBooks(
  index: FolderIndex,
  entries: FolderIndexEntry[]
): FolderIndex {
  const next = {...index};
  for (const entry of entries) next[indexKey(entry.folder, entry.path)] = entry;
  const keys = Object.keys(next);
  if (keys.length > MAX_ENTRIES) {
    for (const key of keys.slice(0, keys.length - MAX_ENTRIES)) delete next[key];
  }
  return next;
}

/** Al quitar un libro de la biblioteca, la próxima relectura lo trae de nuevo. */
export function forgetBooks(index: FolderIndex, bookIds: string[]): FolderIndex {
  const ids = new Set(bookIds);
  const next: FolderIndex = {};
  for (const [key, entry] of Object.entries(index)) {
    if (!ids.has(entry.bookId)) next[key] = entry;
  }
  return next;
}
