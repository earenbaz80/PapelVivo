/**
 * Catálogo de la carpeta: qué libros *están* ahí, sin abrirlos.
 *
 * El índice de relectura (`libraryIndex`) sabe qué archivo se importó y con qué
 * id; esto guarda la otra mitad: una entrada por archivo, tenga copia en la
 * biblioteca o no. Se llena con lo que da el listado del selector —nombre, ruta,
 * tamaño y fecha—, así que un PDF de 300 MB cuesta lo mismo que uno de 3 KB.
 *
 * Reglas:
 *
 *  - el id es el de contenido (`book-<hex12>`) cuando el índice ya lo conoce
 *    para la misma huella; si no, uno provisorio `seen-<hex12>` estable por
 *    carpeta y ruta, que se reemplaza la primera vez que aparece el de contenido;
 *  - dos rutas con el mismo contenido no comparten id: la segunda queda con el
 *    provisorio;
 *  - una ruta que ya no está sale del catálogo, salvo que tenga copia en la
 *    biblioteca: ese libro sigue existiendo aunque el archivo no esté.
 *
 * Nada de esto copia, descomprime ni parsea un libro: sólo describe. La copia
 * sigue siendo el camino de importación de siempre.
 */
import type { BookItem } from '../types/reader';
import { indexKey, type FolderIndex } from './libraryIndex';
import type { NativeBookRef } from './libraryFolderNative';
import { CATALOG_STORE, openLibraryDb } from './bookStorage';

export interface CatalogEntry {
  /** Id de contenido, o `seen-…` mientras no se sepa. */
  id: string;
  /** Ruta de la carpeta elegida: dos carpetas pueden llamarse igual. */
  folderUri: string;
  /** Ruta relativa dentro de la carpeta (`comics/01.cbz`). */
  path: string;
  /** Uri del archivo en el proveedor: abrirlo o pedir portada no lista nada. */
  uri: string;
  name: string;
  /** Bytes declarados por el proveedor, o -1 si no los informa. */
  size: number;
  /** Milisegundos, o 0 si el proveedor no informa la fecha. */
  modified: number;
  /** Id por contenido, cuando el índice ya lo conocía para esta huella. */
  contentId: string | null;
  /** Hay una copia en la biblioteca con ese id. */
  inLibrary: boolean;
}

export interface CatalogFolder {
  uri: string;
  name: string;
}

/** Prefijo de los ids provisorios: no es un id de contenido y no colisiona. */
const SEEN_ID_PREFIX = 'seen-';

const BOOK_EXTENSIONS = ['epub', 'cbz', 'pdf', 'fb2', 'txt', 'md'];

function fnv1a64(text: string): bigint {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash ^ BigInt(text.charCodeAt(index))) * prime;
    hash &= 0xffffffffffffffffn;
  }
  return hash;
}

/** Id provisorio y estable para un archivo que todavía no se identificó. */
function catalogSeenId(folderUri: string, path: string): string {
  const hex = fnv1a64(`${folderUri}\u0000${path}`).toString(16).padStart(16, '0');
  return SEEN_ID_PREFIX + hex.slice(0, 12);
}

const isBookName = (name: string): boolean => {
  const lower = name.toLowerCase();
  return BOOK_EXTENSIONS.some((extension) => lower.endsWith(`.${extension}`));
};

const clampSize = (value: number | undefined): number =>
  typeof value === 'number' && value >= 0 ? value : -1;
const clampModified = (value: number | undefined): number =>
  typeof value === 'number' && value > 0 ? value : 0;

/** ¿El archivo cambió desde la última vez que se lo miró? */
function changedSince(
  entry: Pick<CatalogEntry, 'size' | 'modified'>,
  size: number,
  modified: number
): boolean {
  if (entry.size < 0 || size < 0) return true;
  if (entry.size !== size) return true;
  if (entry.modified > 0 && modified > 0) return entry.modified !== modified;
  return false;
}

/**
 * Entradas a partir del listado de la carpeta, **sin abrir un solo archivo**.
 * Donde el índice ya tiene el id de contenido para la misma huella se usa ése;
 * si no, la entrada nace provisoria y se promueve cuando el libro se abre.
 */
export function catalogEntriesFromListing(
  folder: CatalogFolder,
  listed: NativeBookRef[],
  index: FolderIndex,
  libraryIds: Set<string>
): CatalogEntry[] {
  const entries: CatalogEntry[] = [];
  const ownerByContentId = new Map<string, string>();

  for (const book of listed) {
    if (!isBookName(book.name)) continue;
    const size = clampSize(book.size);
    const modified = clampModified(book.modified);

    const known = index[indexKey(folder.name, book.path)];
    // El id de contenido vale sólo para la huella con la que se calculó: si el
    // archivo cambió, el contenido es otro.
    const reusable =
      known?.contentId &&
      size >= 0 &&
      known.size === size &&
      (modified === 0 || known.modified === 0 || known.modified === modified);
    const contentId = reusable ? (known?.contentId ?? null) : null;

    const owner = contentId ? ownerByContentId.get(contentId) : undefined;
    if (contentId && !owner) ownerByContentId.set(contentId, book.path);

    entries.push({
      id: contentId && !owner ? contentId : catalogSeenId(folder.uri, book.path),
      folderUri: folder.uri,
      path: book.path,
      uri: book.uri,
      name: book.name,
      size,
      modified,
      contentId,
      inLibrary: Boolean(contentId && libraryIds.has(contentId)),
    });
  }

  return entries;
}

/**
 * Aplica un listado nuevo sobre el catálogo guardado.
 *
 * - la misma ruta conserva su id mientras la huella no cambie; si cambió, el
 *   id de contenido deja de valer y el libro sale de «está en la biblioteca»;
 * - una ruta que ya no está sale del catálogo, salvo que tenga copia en la
 *   biblioteca;
 * - dos entradas nunca comparten id.
 */
export function mergeCatalog(
  existing: CatalogEntry[],
  incoming: CatalogEntry[]
): { entries: CatalogEntry[]; removed: string[] } {
  const byPath = new Map<string, CatalogEntry>();
  for (const entry of existing) byPath.set(pathKey(entry), entry);

  const merged: CatalogEntry[] = [];
  const usedIds = new Set<string>();
  const ownerByContentId = new Map<string, string>();

  for (const entry of incoming) {
    const previous = byPath.get(pathKey(entry));
    byPath.delete(pathKey(entry));

    let next: CatalogEntry = { ...entry };
    if (previous) {
      if (!changedSince(previous, entry.size, entry.modified)) {
        next = {
          ...next,
          id: previous.id,
          contentId: previous.contentId,
          inLibrary: previous.inLibrary || next.inLibrary,
        };
      } else if (previous.contentId && previous.contentId !== next.contentId) {
        // El archivo cambió: su contenido anterior ya no es éste.
        next.inLibrary = false;
      }
    }

    if (next.contentId) {
      const owner = ownerByContentId.get(next.contentId);
      if (owner && owner !== next.path) {
        next = { ...next, id: catalogSeenId(next.folderUri, next.path) };
      } else {
        ownerByContentId.set(next.contentId, next.path);
      }
    }

    // Dos entradas no pueden compartir id: la segunda se corre a provisorio.
    if (usedIds.has(next.id)) {
      next = { ...next, id: catalogSeenId(next.folderUri, `${next.path}#dup`) };
    }
    usedIds.add(next.id);
    merged.push(next);
  }

  const removed: string[] = [];
  const survivors: CatalogEntry[] = [];
  for (const entry of byPath.values()) {
    if (entry.inLibrary && entry.contentId) survivors.push(entry);
    else removed.push(entry.id);
  }

  return { entries: [...merged, ...survivors], removed };
}

function pathKey(entry: Pick<CatalogEntry, 'folderUri' | 'path'>): string {
  return `${entry.folderUri}\u0000${entry.path}`;
}

/**
 * El archivo de la carpeta ya se importó: la entrada pasa a llevar el id del
 * libro y a contar como parte de la biblioteca, así deja de dibujarse como
 * pendiente en la estantería.
 */
export async function markCatalogEntryImported(
  entryId: string,
  book: { id: string }
): Promise<void> {
  const entries = await loadCatalogEntries();
  const entry = entries.find((item) => item.id === entryId);
  if (!entry) return;
  await saveCatalogEntries([{ ...entry, id: book.id, contentId: book.id, inLibrary: true }]);
  if (entryId !== book.id) await deleteCatalogEntries([entryId]);
}

// --- Almacenamiento -------------------------------------------------------

const requestResult = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('request failed'));
  });

const transactionDone = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('transaction failed'));
    transaction.onabort = () => reject(transaction.error ?? new Error('transaction aborted'));
  });

/**
 * Corre una transacción y cierra la conexión. Devuelve `null` si algo falla:
 * el catálogo es una comodidad, nunca un motivo para romper la biblioteca.
 */
async function withCatalog<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => Promise<T>
): Promise<T | null> {
  let db: IDBDatabase | null = null;
  try {
    db = await openLibraryDb();
    const transaction = db.transaction(CATALOG_STORE, mode);
    // El cierre se escucha antes de correr: una transacción puede terminar
    // antes de que llegue el resultado de la última petición.
    const done = transactionDone(transaction);
    done.catch(() => undefined);
    const value = await run(transaction.objectStore(CATALOG_STORE));
    await done;
    return value;
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

export async function loadCatalogEntries(): Promise<CatalogEntry[]> {
  const entries = await withCatalog('readonly', (store) => requestResult(store.getAll()));
  return (entries as CatalogEntry[] | null) ?? [];
}

export async function saveCatalogEntries(entries: CatalogEntry[]): Promise<void> {
  if (entries.length === 0) return;
  await withCatalog('readwrite', async (store) => {
    for (const entry of entries) store.put(entry);
    return undefined;
  });
}

async function deleteCatalogEntries(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await withCatalog('readwrite', async (store) => {
    for (const id of ids) store.delete(id);
    return undefined;
  });
}

/**
 * Escanea y guarda: lee el listado, arma las entradas sin abrir libros y aplica
 * las reglas de fusión. Si el almacenamiento falla, la importación sigue igual.
 */
export async function syncCatalogFolder(
  folder: CatalogFolder,
  listed: NativeBookRef[],
  index: FolderIndex,
  library: BookItem[]
): Promise<void> {
  const libraryIds = new Set(library.map((book) => book.id));
  const incoming = catalogEntriesFromListing(folder, listed, index, libraryIds);
  const { entries, removed } = mergeCatalog(await loadCatalogEntries(), incoming);
  await saveCatalogEntries(entries);
  await deleteCatalogEntries(removed);
}
