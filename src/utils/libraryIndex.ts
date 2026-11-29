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
import type {BookIdRename} from './bookIdMigration';
import type {ImportFailureReason} from './libraryFolderNative';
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
  /**
   * El último intento de importarlo falló. Se guarda el motivo y la huella de
   * ese intento: un archivo que cambia se vuelve a probar, y uno que falla
   * siempre deja de copiarse.
   */
  failure?: RecordedFailure;
}

export interface RecordedFailure {
  reason: ImportFailureReason;
  /** Tamaño del archivo que falló; -1 si el proveedor no lo informa. */
  size: number;
  /** Fecha del archivo que falló; 0 si el proveedor no la informa. */
  modified: number;
  /** Cuántas veces falló con esta huella; ver `MAX_IMPORT_ATTEMPTS`. */
  attempts: number;
}

/**
 * Intentos antes de dejar de copiar un archivo que falla.
 *
 * Copiar cientos de MB para volver a fallar cuesta caro, pero un fallo de
 * copia puede ser pasajero —otra app con el archivo abierto, el proveedor
 * ocupado—: un segundo intento lo cubre y, agotado, el archivo deja de
 * leerse. El permiso revocado no cuenta: es transitorio (ver
 * `recordImportFailure`).
 */
export const MAX_IMPORT_ATTEMPTS = 2;

/** El permiso revocado no es un defecto del archivo: se reintenta sin contar. */
function isTransientFailure(reason: ImportFailureReason): boolean {
  return reason === 'no-permission';
}

/** La fecha coincide, o falta en alguno de los dos lados (0 = sin fecha). */
function sameDate(failed: number, book?: number): boolean {
  const left = typeof failed === 'number' ? failed : 0;
  const right = typeof book === 'number' ? book : 0;
  return !(left > 0 && right > 0) || left === right;
}

/**
 * ¿El fallo anotado es de este mismo archivo?
 *
 * Con tamaño de los dos lados manda la huella completa. Muchos proveedores SAF
 * no informan tamaño, y atarse sólo a él dejaba esos archivos reintentándose
 * enteros para siempre: sin tamaño alcanza la fecha y, si tampoco la hay, la
 * ruta (el fallo está guardado por ruta). El archivo que cambia se reintenta.
 */
function sameFailedFile(
  failure: RecordedFailure,
  book: BookFingerprint
): boolean {
  const bookSize = typeof book.size === 'number' ? book.size : -1;
  if (failure.size >= 0 && bookSize >= 0 && failure.size !== bookSize) {
    return false;
  }
  return sameDate(failure.modified, book.modified);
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
 * Misma huella que el archivo: mismo tamaño y misma fecha.
 *
 * Sin tamaño informado no hay coincidencia: es la única señal que siempre está.
 * Sin fecha (0), alcanza con que el tamaño coincida.
 */
function sameFingerprint(
  size: number,
  modified: number,
  book: BookFingerprint
): boolean {
  const bookSize = typeof book.size === 'number' ? book.size : -1;
  if (bookSize < 0 || size < 0 || size !== bookSize) return false;
  const bookModified = typeof book.modified === 'number' ? book.modified : 0;
  if (bookModified > 0 && modified > 0) return modified === bookModified;
  return true;
}

/**
 * El libro ya está en la biblioteca con el mismo tamaño y la misma fecha.
 *
 * Una entrada con fallo no cuenta: el archivo no está importado, así que hay
 * que volver a intentarlo (o dejarlo bloqueado, ver `isImportBlocked`).
 */
export function isUnchanged(
  entry: FolderIndexEntry | undefined,
  book: BookFingerprint
): boolean {
  if (!entry || entry.failure) return false;
  return sameFingerprint(entry.size, entry.modified, book);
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
 * Adopta ids de contenido en el índice de una carpeta.
 *
 * Es el mismo trámite en los dos caminos que identifican archivos —el listado
 * nativo, que lee las ventanas en el plugin, y la importación, que las lee del
 * `File`—: guardar el id nuevo en la entrada y decir qué libros de la biblioteca
 * tienen que mudarse. El libro con el id viejo tiene que existir y el id nuevo
 * no puede estar ocupado: si lo está, ese otro libro manda.
 */
export function adoptContentIds(
  index: FolderIndex,
  folderName: string,
  found: Array<{path: string; contentId: string}>,
  libraryIds: Set<string>
): {index: FolderIndex; renames: BookIdRename[]} {
  let next = index;
  const renames: BookIdRename[] = [];
  for (const {path, contentId} of found) {
    const key = indexKey(folderName, path);
    const entry = next[key];
    if (!entry) continue;
    if (entry.contentId !== contentId || entry.bookId !== contentId) {
      next = {...next, [key]: {...entry, bookId: contentId, contentId}};
    }
    if (
      entry.bookId !== contentId &&
      libraryIds.has(entry.bookId) &&
      !libraryIds.has(contentId)
    ) {
      renames.push({from: entry.bookId, to: contentId});
    }
  }
  return {index: next, renames};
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

/** De dónde sale el duplicado que impide importar un archivo. */
export type DuplicateImport = {kind: 'folder'; owner: string} | {kind: 'library'};

/**
 * ¿Este archivo ya está, antes de copiarlo?
 *
 * Dos señales, en ese orden: otra ruta de la misma carpeta ya tiene ese
 * contenido —el índice dice quién es el dueño—, o la biblioteca ya tiene ese
 * id de contenido, porque el mismo archivo entró desde otra carpeta o desde
 * «abrir con».
 *
 * La ruta dueña releída no es duplicada de sí misma: sin eso, releer la carpeta
 * marcaría todo como repetido. Las entradas que ya quedaron marcadas
 * `duplicateOf` no son dueñas de nada, y sin id de contenido no hay nada que
 * comparar todavía (se copia y se decide al importar).
 */
export function duplicateImportOf(
  index: FolderIndex,
  folder: string,
  book: {path: string; contentId?: string | null},
  libraryIds: ReadonlySet<string>
): DuplicateImport | null {
  const contentId = book.contentId;
  if (!contentId) return null;
  let owner: string | undefined;
  for (const entry of Object.values(index)) {
    if (entry.folder !== folder) continue;
    if (entry.duplicateOf) continue;
    if (entry.contentId === contentId) owner = entry.path;
  }
  if (owner) return owner === book.path ? null : {kind: 'folder', owner};
  return libraryIds.has(contentId) ? {kind: 'library'} : null;
}

/**
 * Deja anotado que un libro falló, con el motivo y la huella del intento.
 * Mantiene el resto de la entrada: el id y la portada no se pierden.
 *
 * El permiso revocado no se anota: no dice nada del archivo y bloquearlo por
 * eso lo dejaría fuera hasta que cambie de tamaño. Vuelve a probarse en la
 * próxima relectura, que es cuando la persona puede haberlo vuelto a otorgar.
 */
export function recordImportFailure(
  index: FolderIndex,
  folder: string,
  book: BookFingerprint,
  reason: ImportFailureReason
): FolderIndex {
  if (isTransientFailure(reason)) return index;
  const key = indexKey(folder, book.path);
  const entry = index[key] ?? fingerprintOf(folder, book);
  const attempts = (entry.failure?.attempts ?? 0) + 1;
  return {
    ...index,
    [key]: {
      ...entry,
      failure: {
        reason,
        size: typeof book.size === 'number' ? book.size : -1,
        modified: typeof book.modified === 'number' ? book.modified : 0,
        attempts,
      },
    },
  };
}

/**
 * Este archivo ya falló las veces justas y sigue siendo el mismo: no se copia
 * de nuevo.
 *
 * Sin agotar los intentos se reintenta —un fallo de copia puede ser pasajero—,
 * y agotados se deja de leer hasta que el archivo cambie. El motivo queda
 * guardado para seguir diciéndolo en pantalla. El permiso revocado nunca llega
 * acá porque no se anota.
 */
export function isImportBlocked(
  entry: FolderIndexEntry | undefined,
  book: BookFingerprint
): boolean {
  const failure = entry?.failure;
  if (!failure) return false;
  if (failure.attempts < MAX_IMPORT_ATTEMPTS) return false;
  return sameFailedFile(failure, book);
}

/** Libros de la carpeta que hay que volver a copiar y parsear. */
export function pendingBooks<T extends BookFingerprint>(
  folder: string,
  books: T[],
  index: FolderIndex
): T[] {
  return books.filter((book) => {
    const entry = index[indexKey(folder, book.path)];
    return !isUnchanged(entry, book) && !isImportBlocked(entry, book);
  });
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
