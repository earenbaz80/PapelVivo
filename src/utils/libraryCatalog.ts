/**
 * Catálogo de la carpeta: la lista de libros que *están* ahí, conocida sin
 * abrirlos.
 *
 * El índice de relectura (`libraryIndex`) ya sabía qué archivo se importó y con
 * qué id; esto agrega la otra mitad: una entrada por archivo de la carpeta,
 * tenga copia en la biblioteca o no. Se llena con el listado del selector —
 * nombre, ruta, tamaño y fecha, que el proveedor entrega sin abrir nada— así
 * que un PDF de 300 MB cuesta lo mismo que uno de 3 KB.
 *
 * Reglas:
 *
 *  - el id es el de contenido (`book-<hex12>`) cuando se conoce; mientras no se
 *    haya leído el archivo, uno provisorio `seen-<hex12>` estable por ruta, que
 *    se reemplaza la primera vez que aparece el de contenido;
 *  - el mismo contenido en dos rutas es una sola entrada con dueño: la otra
 *    queda marcada como duplicada y apunta al id real;
 *  - la portada nunca se arma al escanear: nace `pending` y se pide a demanda.
 *
 * Nada de esto copia, descomprime ni parsea un libro. La copia sigue siendo el
 * camino de importación de siempre; el catálogo sólo describe.
 */
import type { BookItem } from '../types/reader';
import type { FolderIndex, FolderIndexEntry } from './libraryIndex';
import type { NativeBookRef } from './libraryFolderNative';
import {
  CATALOG_COVER_STORE,
  CATALOG_STORE,
  openLibraryDb,
} from './bookStorage';

export type CatalogFormat = 'epub' | 'cbz' | 'pdf' | 'fb2' | 'txt' | 'md' | 'other';

export type CatalogCoverState = 'none' | 'pending' | 'ready';

export interface CatalogEntry {
  /** Id de contenido si se conoce; si no, `seen-…` estable por ruta. */
  id: string;
  /** Ruta de la carpeta elegida: dos carpetas pueden llamarse igual. */
  folderUri: string;
  folderName: string;
  /** Ruta relativa dentro de la carpeta elegida (`comics/01.cbz`). */
  path: string;
  name: string;
  /** Bytes declarados por el proveedor, o -1 si no los informa. */
  size: number;
  /** Milisegundos, o 0 si el proveedor no informa la fecha. */
  modified: number;
  format: CatalogFormat;
  /** Id por contenido, cuando ya se calculó. */
  contentId: string | null;
  /** Hay una copia en la biblioteca con este id. */
  inLibrary: boolean;
  /** Es la misma copia que otro archivo: cuál manda. */
  duplicateOf: string | null;
  cover: CatalogCoverState;
  updatedAt: number;
}

export interface CatalogFolder {
  uri: string;
  name: string;
}

/** Prefijo de los ids provisorios: no es un id de contenido y no colisiona. */
export const SEEN_ID_PREFIX = 'seen-';

const FORMATS: CatalogFormat[] = ['epub', 'cbz', 'pdf', 'fb2', 'txt', 'md'];

export function isSeenId(id: string | null | undefined): boolean {
  return Boolean(id && id.startsWith(SEEN_ID_PREFIX));
}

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
export function catalogSeenId(folderUri: string, path: string): string {
  const hex = fnv1a64(`${folderUri}\u0000${path}`).toString(16).padStart(16, '0');
  return SEEN_ID_PREFIX + hex.slice(0, 12);
}

export function catalogFormatOf(name: string): CatalogFormat {
  const lower = name.toLowerCase();
  for (const format of FORMATS) {
    if (lower.endsWith(`.${format}`)) return format;
  }
  return 'other';
}

const clampSize = (value: number | undefined): number =>
  typeof value === 'number' && value >= 0 ? value : -1;
const clampModified = (value: number | undefined): number =>
  typeof value === 'number' && value > 0 ? value : 0;

/** ¿El archivo cambió desde la última vez que se lo miró? */
export function catalogEntryChanged(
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
  libraryIds: Set<string>,
  now: number = Date.now()
): CatalogEntry[] {
  const entries: CatalogEntry[] = [];
  const ownerByContentId = new Map<string, string>();

  for (const book of listed) {
    const format = catalogFormatOf(book.name);
    if (format === 'other') continue;
    const size = clampSize(book.size);
    const modified = clampModified(book.modified);

    const known = indexEntryOf(index, folder.name, book.path);
    // El id de contenido vale sólo para la huella con la que se calculó: si el
    // archivo cambió, el contenido es otro.
    const reusable =
      known && known.contentId && size >= 0 && known.size === size &&
      (modified === 0 || known.modified === 0 || known.modified === modified);
    const contentId = reusable ? known?.contentId ?? null : null;

    let id = contentId ?? catalogSeenId(folder.uri, book.path);
    let duplicateOf: string | null = null;
    if (contentId) {
      const owner = ownerByContentId.get(contentId);
      if (owner && owner !== book.path) {
        id = catalogSeenId(folder.uri, book.path);
        duplicateOf = contentId;
      } else {
        ownerByContentId.set(contentId, book.path);
      }
    }

    entries.push({
      id,
      folderUri: folder.uri,
      folderName: folder.name,
      path: book.path,
      name: book.name,
      size,
      modified,
      format,
      contentId,
      inLibrary: Boolean(contentId && libraryIds.has(contentId)),
      duplicateOf,
      cover: 'pending',
      updatedAt: now,
    });
  }

  return entries;
}

/** Entrada del índice de la carpeta para esa ruta, si existe. */
export function indexEntryOf(
  index: FolderIndex,
  folderName: string,
  path: string
): FolderIndexEntry | undefined {
  for (const entry of Object.values(index)) {
    if (entry.path === path && entry.folder === folderName) return entry;
  }
  return undefined;
}

/**
 * Aplica un listado nuevo sobre el catálogo guardado.
 *
 * - la misma ruta conserva id y portada mientras la huella no cambie; si
 *   cambió, el id de contenido deja de valer y la portada vuelve a `pending`;
 * - una ruta que ya no está sale del catálogo, salvo que tenga copia en la
 *   biblioteca: ese libro sigue existiendo aunque el archivo ya no esté;
 * - dos rutas con el mismo contenido no pueden compartir id: la segunda queda
 *   provisoria y marcada como duplicada.
 */
export function mergeCatalog(
  existing: CatalogEntry[],
  incoming: CatalogEntry[],
  now: number = Date.now()
): { entries: CatalogEntry[]; removed: string[] } {
  const byPath = new Map<string, CatalogEntry>();
  for (const entry of existing) {
    if (entry.path) byPath.set(pathKey(entry), entry);
  }

  const merged: CatalogEntry[] = [];
  const usedIds = new Set<string>();
  const ownerByContentId = new Map<string, string>();

  for (const entry of incoming) {
    const previous = byPath.get(pathKey(entry));
    byPath.delete(pathKey(entry));

    let next: CatalogEntry = {...entry};
    if (previous) {
      const changed = catalogEntryChanged(previous, entry.size, entry.modified);
      if (!changed) {
        next = {
          ...next,
          id: previous.contentId ?? previous.id,
          contentId: previous.contentId,
          cover: previous.cover,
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
        next = {
          ...next,
          id: catalogSeenId(next.folderUri, next.path),
          duplicateOf: next.contentId,
        };
      } else {
        ownerByContentId.set(next.contentId, next.path);
      }
    }

    // Dos entradas no pueden compartir id: la segunda se corre a provisorio.
    if (usedIds.has(next.id)) {
      next = {...next, id: catalogSeenId(next.folderUri, `${next.path}#dup`)};
    }
    usedIds.add(next.id);
    next.updatedAt = now;
    merged.push(next);
  }

  const removed: string[] = [];
  const survivors: CatalogEntry[] = [];
  for (const entry of byPath.values()) {
    if (entry.inLibrary && entry.contentId) survivors.push(entry);
    else removed.push(entry.id);
  }

  return {entries: [...merged, ...survivors], removed};
}

function pathKey(entry: Pick<CatalogEntry, 'folderUri' | 'path'>): string {
  return `${entry.folderUri}\u0000${entry.path}`;
}

export function catalogById(entries: CatalogEntry[]): Map<string, CatalogEntry> {
  return new Map(entries.map((entry) => [entry.id, entry] as const));
}

// --- Almacenamiento -------------------------------------------------------

const requestResult = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('request failed'));
  });

const transactionDone = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
  });

/**
 * Corre una transacción y cierra la conexión. Devuelve `null` si algo falla:
 * el catálogo es una comodidad, nunca un motivo para romper la biblioteca.
 */
async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => Promise<T>
): Promise<T | null> {
  let db: IDBDatabase | null = null;
  try {
    db = await openLibraryDb();
    const tx = db.transaction(storeName, mode);
    const value = await run(tx.objectStore(storeName));
    await transactionDone(tx);
    return value;
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

/** Catálogo completo. Es liviano a propósito: sólo metadatos. */
export async function loadCatalogEntries(): Promise<CatalogEntry[]> {
  const entries = await withStore(CATALOG_STORE, 'readonly', (store) =>
    requestResult(store.getAll())
  );
  return (entries as CatalogEntry[] | null) ?? [];
}

export async function saveCatalogEntries(entries: CatalogEntry[]): Promise<void> {
  if (entries.length === 0) return;
  await withStore(CATALOG_STORE, 'readwrite', async (store) => {
    for (const entry of entries) store.put(entry);
    return undefined;
  });
}

export async function deleteCatalogEntries(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await withStore(CATALOG_STORE, 'readwrite', async (store) => {
    for (const id of ids) store.delete(id);
    return undefined;
  });
}

/**
 * Escanea y guarda: lee el listado, arma las entradas sin abrir libros y
 * aplica las reglas de fusión. Devuelve el catálogo resultante o el que ya
 * había si algo falla.
 */
export async function syncCatalogFolder(
  folder: CatalogFolder,
  listed: NativeBookRef[],
  index: FolderIndex,
  library: BookItem[]
): Promise<CatalogEntry[]> {
  const libraryIds = new Set(library.map((book) => book.id));
  const incoming = catalogEntriesFromListing(folder, listed, index, libraryIds);
  const existing = await loadCatalogEntries();
  const {entries, removed} = mergeCatalog(existing, incoming);
  await saveCatalogEntries(entries);
  await deleteCatalogEntries(removed);
  return entries;
}

// --- Portadas a demanda ---------------------------------------------------

const coverUrls = new Map<string, string>();
const pendingCovers = new Map<string, Promise<string | null>>();

/** Portada ya generada, como URL de objeto, o `null` si todavía no hay. */
export async function loadCatalogCover(id: string): Promise<string | null> {
  const cached = coverUrls.get(id);
  if (cached) return cached;
  const record = await withStore(CATALOG_COVER_STORE, 'readonly', (store) =>
    requestResult(store.get(id))
  );
  const blob = (record as {id: string; blob: Blob} | null | undefined)?.blob ?? null;
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  coverUrls.set(id, url);
  return url;
}

/**
 * Portada bajo demanda: no se arma al escanear. La primera vez que la grilla la
 * pide se llama al generador (que abre el libro) y el resultado se guarda; las
 * siguientes lecturas salen del catálogo.
 */
export async function ensureCatalogCover(
  id: string,
  build: () => Promise<Blob | null>
): Promise<string | null> {
  const cached = coverUrls.get(id);
  if (cached) return cached;
  const inFlight = pendingCovers.get(id);
  if (inFlight) return inFlight;

  const task = (async () => {
    const stored = await loadCatalogCover(id);
    if (stored) return stored;
    const blob = await build().catch(() => null);
    if (!blob) return null;
    await saveCatalogCover(id, blob);
    const url = URL.createObjectURL(blob);
    coverUrls.set(id, url);
    return url;
  })();

  pendingCovers.set(id, task);
  try {
    return await task;
  } finally {
    pendingCovers.delete(id);
  }
}

export async function saveCatalogCover(id: string, blob: Blob): Promise<void> {
  await withStore(CATALOG_COVER_STORE, 'readwrite', async (store) => {
    store.put({id, blob, savedAt: Date.now()});
    return undefined;
  });
}

/** Marca la entrada como lista (o sin portada posible). */
export async function markCatalogCover(
  id: string,
  cover: CatalogCoverState
): Promise<void> {
  const entries = await loadCatalogEntries();
  const entry = entries.find((item) => item.id === id);
  if (!entry) return;
  await saveCatalogEntries([{...entry, cover, updatedAt: Date.now()}]);
}

/** Suelta las URLs de objeto de las portadas pedidas en esta sesión. */
export function releaseCatalogCovers(): void {
  for (const url of coverUrls.values()) URL.revokeObjectURL(url);
  coverUrls.clear();
}
