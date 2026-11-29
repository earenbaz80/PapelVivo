import type { BookChapter, BookItem, ComicPage } from '../types/reader';
import type { BookIdRename } from './bookIdMigration';
import { nativePathOfUrl } from './nativePaths';

const DB_NAME = 'papelvivo_library_db';
/**
 * 2: catálogo de la carpeta (metadatos, sin abrir archivos).
 * 3: el contenido (capítulos y páginas) sale del catálogo a su propio store.
 */
const DB_VERSION = 3;
/** Catálogo: metadatos y portada, lo que la biblioteca dibuja al arrancar. */
const STORE_BOOKS = 'books';
/** Contenido: capítulos y páginas. Se lee recién al abrir el libro. */
export const CONTENT_STORE = 'contents';
/** Metadatos de los libros de la carpeta, sin copia ni parseo. */
export const CATALOG_STORE = 'catalog';
const LEGACY_STORAGE_KEY = 'papelvivo_user_books_v1';
const BLOB_PREFIX = 'idb-blob://';

/** Un libro completo tal como viaja en el respaldo: catálogo + contenido. */
export interface StoredBookRecord {
  id: string;
  savedAt: number;
  book: BookItem;
  blobs: Record<string, Blob>;
}

/**
 * Registro del catálogo: `book` sin `chapters` ni `comicPages`, con la portada
 * como blob. Lleva `pagesDir` para que borrar o barrer las páginas de un cómic
 * no obligue a leer su contenido.
 */
export interface StoredCatalogRecord {
  id: string;
  savedAt: number;
  book: BookItem;
  blobs: Record<string, Blob>;
}

/** Registro de contenido: lo que el lector necesita y la biblioteca no. */
export interface StoredContentRecord {
  id: string;
  chapters?: BookChapter[];
  comicPages?: ComicPage[];
  blobs: Record<string, Blob>;
}

export interface BookContent {
  chapters?: BookChapter[];
  comicPages?: ComicPage[];
}

export function openLibraryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_BOOKS)) {
        db.createObjectStore(STORE_BOOKS, { keyPath: 'id' });
      }
      // El catálogo es sólo metadatos: millones de entradas no pesarían nada
      // comparado con el texto de un solo libro.
      if (!db.objectStoreNames.contains(CATALOG_STORE)) {
        db.createObjectStore(CATALOG_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(CONTENT_STORE)) {
        db.createObjectStore(CONTENT_STORE, { keyPath: 'id' });
      }
      // Migración de una pasada: cada registro viejo se parte en catálogo y
      // contenido con el mismo id, dentro de la transacción de la versión.
      const previousVersion = event?.oldVersion ?? 0;
      if (previousVersion > 0 && previousVersion < 3 && request.transaction) {
        const books = request.transaction.objectStore(STORE_BOOKS);
        const contents = request.transaction.objectStore(CONTENT_STORE);
        const cursorRequest = books.openCursor();
        cursorRequest.onsuccess = () => {
          const cursor = cursorRequest.result;
          if (!cursor) return;
          const { catalog, content } = splitStoredBookRecord(cursor.value as StoredBookRecord);
          if (content) contents.put(content);
          cursor.update(catalog);
          cursor.continue();
        };
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

async function fetchBlobIfObjectUrl(url: string | undefined): Promise<Blob | null> {
  if (!url || !url.startsWith('blob:')) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

/** Directorio de páginas en disco, si el libro tiene páginas nativas. */
function pagesDirOfBook(book: BookItem): string | undefined {
  if (book.pagesDir) return book.pagesDir;
  for (const page of book.comicPages ?? []) {
    const path = nativePathOfUrl(page.imageUrl);
    if (path) return path.slice(0, path.lastIndexOf('/'));
  }
  return undefined;
}

/**
 * Parte un registro completo en catálogo y contenido. Es puro y lo usan tanto
 * la migración (dentro de la transacción de versión) como cada guardado.
 *
 * Sin capítulos ni páginas devuelve `content: null`: guardar un libro que sólo
 * trae metadatos (un renombre, una portada nueva) no debe borrar el contenido
 * que ya está en IndexedDB.
 */
export function splitStoredBookRecord(record: StoredBookRecord): {
  catalog: StoredCatalogRecord;
  content: StoredContentRecord | null;
} {
  const { chapters, comicPages, ...metadata } = record.book;
  const hasContent = Boolean(chapters?.length || comicPages?.length);
  const pageBlobs: Record<string, Blob> = {};
  const coverBlob = record.blobs?.cover;
  if (hasContent) {
    for (const [key, blob] of Object.entries(record.blobs ?? {})) {
      if (key !== 'cover') pageBlobs[key] = blob;
    }
  }
  return {
    catalog: {
      id: record.id,
      savedAt: record.savedAt,
      book: { ...metadata, pagesDir: pagesDirOfBook(record.book) },
      blobs: coverBlob ? { cover: coverBlob } : {},
    },
    content: hasContent
      ? { id: record.id, chapters, comicPages, blobs: pageBlobs }
      : null,
  };
}

/** Vuelve a juntar catálogo y contenido, como los espera el respaldo. */
export function mergeStoredBookRecords(
  catalog: StoredCatalogRecord,
  content: StoredContentRecord | null
): StoredBookRecord {
  return {
    id: catalog.id,
    savedAt: catalog.savedAt,
    book: {
      ...catalog.book,
      chapters: content?.chapters,
      comicPages: content?.comicPages,
    },
    blobs: { ...catalog.blobs, ...content?.blobs },
  };
}

async function serializeBookForDb(book: BookItem): Promise<StoredBookRecord> {
  const blobs: Record<string, Blob> = {};
  let coverUrl = book.coverUrl;

  if (coverUrl?.startsWith('blob:')) {
    const coverBlob = await fetchBlobIfObjectUrl(coverUrl);
    if (coverBlob) {
      blobs.cover = coverBlob;
      coverUrl = `${BLOB_PREFIX}cover`;
    }
  }

  let comicPages = book.comicPages;
  if (comicPages && comicPages.length > 0) {
    comicPages = await Promise.all(
      comicPages.map(async (page, idx) => {
        if (!page.imageUrl.startsWith('blob:')) return page;
        const pageBlob = await fetchBlobIfObjectUrl(page.imageUrl);
        if (!pageBlob) return page;
        const key = `comic-${idx}`;
        blobs[key] = pageBlob;
        return {
          ...page,
          imageUrl: `${BLOB_PREFIX}${key}`,
        };
      })
    );
  }

  return {
    id: book.id,
    savedAt: Date.now(),
    book: {
      ...book,
      coverUrl,
      comicPages,
      isUserImported: true,
    },
    blobs,
  };
}

export function hydrateBookFromRecord(record: StoredBookRecord): BookItem {
  const { book, blobs } = record;
  let coverUrl = book.coverUrl;
  if (coverUrl?.startsWith(BLOB_PREFIX)) {
    const key = coverUrl.slice(BLOB_PREFIX.length);
    const blob = blobs?.[key];
    coverUrl = blob ? URL.createObjectURL(blob) : '';
  }

  const comicPages = book.comicPages?.map((page) => {
    if (!page.imageUrl.startsWith(BLOB_PREFIX)) return page;
    const key = page.imageUrl.slice(BLOB_PREFIX.length);
    const blob = blobs?.[key];
    return {
      ...page,
      imageUrl: blob ? URL.createObjectURL(blob) : '',
    };
  });

  return {
    ...book,
    coverUrl,
    comicPages,
    isUserImported: true,
  };
}

/** Sólo la portada: el catálogo no necesita las páginas para dibujarse. */
function hydrateCatalogRecord(record: StoredCatalogRecord): BookItem {
  let coverUrl = record.book.coverUrl;
  if (coverUrl?.startsWith(BLOB_PREFIX)) {
    const key = coverUrl.slice(BLOB_PREFIX.length);
    const blob = record.blobs?.[key];
    coverUrl = blob ? URL.createObjectURL(blob) : '';
  }
  return { ...record.book, coverUrl, isUserImported: true };
}

function hydrateContentRecord(record: StoredContentRecord): BookContent {
  const comicPages = record.comicPages?.map((page) => {
    if (!page.imageUrl.startsWith(BLOB_PREFIX)) return page;
    const key = page.imageUrl.slice(BLOB_PREFIX.length);
    const blob = record.blobs?.[key];
    return {
      ...page,
      imageUrl: blob ? URL.createObjectURL(blob) : '',
    };
  });
  return { chapters: record.chapters, comicPages };
}

/**
 * Escrituras por libro, una detrás de otra.
 *
 * Sin esto, un guardado pedido antes y el borrado corren a la vez y puede ganar
 * el guardado: el libro vuelve a IndexedDB apuntando a un directorio de páginas
 * que ya se borró. Cada libro tiene su cola y su generación; el borrado sube la
 * generación, así que el guardado que quedó viejo se descarta en vez de
 * resucitar el libro. Nada de esto mira al lector: el borrado no espera a que
 * se cierre.
 */
const writeQueues = new Map<string, Promise<void>>();
const generations = new Map<string, number>();

function generationOf(bookId: string): number {
  return generations.get(bookId) ?? 0;
}

function inWritingOrder(bookId: string, task: () => Promise<void>): Promise<void> {
  const previous = writeQueues.get(bookId) ?? Promise.resolve();
  const next = previous.then(task, task);
  writeQueues.set(
    bookId,
    next.catch(() => undefined)
  );
  return next;
}

export async function saveBookToIndexedDB(book: BookItem): Promise<void> {
  const issuedAt = generationOf(book.id);
  await inWritingOrder(book.id, async () => {
    // Se borró después de pedir este guardado: escribirlo lo resucitaría con un
    // directorio de páginas que ya no está.
    if (generationOf(book.id) !== issuedAt) return;
    try {
      const record = await serializeBookForDb(book);
      const { catalog, content } = splitStoredBookRecord(record);
      const db = await openLibraryDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORE_BOOKS, CONTENT_STORE], 'readwrite');
        tx.objectStore(STORE_BOOKS).put(catalog);
        // Sin contenido en el libro no se toca el que ya está guardado.
        if (content) tx.objectStore(CONTENT_STORE).put(content);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to save book'));
      });
      db.close();
    } catch {
      // Ignore storage errors gracefully if browser blocks IndexedDB
    }
  });
}

/**
 * Capítulos y páginas de un libro, para el lector. La biblioteca no los lee:
 * con doscientos libros, cargar todo el texto al arrancar es lo que se tarda.
 * Devuelve `null` si el libro no tiene contenido guardado.
 */
export async function loadBookContent(bookId: string): Promise<BookContent | null> {
  try {
    const db = await openLibraryDb();
    const record = await new Promise<StoredContentRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(CONTENT_STORE, 'readonly');
      const req = tx.objectStore(CONTENT_STORE).get(bookId);
      req.onsuccess = () => resolve(req.result as StoredContentRecord | undefined);
      req.onerror = () => reject(req.error ?? new Error('Failed to load book content'));
    });
    db.close();
    return record ? hydrateContentRecord(record) : null;
  } catch {
    return null;
  }
}

/** Suelta las URLs de objeto de un contenido leído; sin esto queda memoria. */
export function releaseBookContent(content: BookContent | null): void {
  for (const page of content?.comicPages ?? []) {
    if (page.imageUrl.startsWith('blob:')) URL.revokeObjectURL(page.imageUrl);
  }
}

export async function deleteBookFromIndexedDB(bookId: string): Promise<void> {
  // La generación sube ya, antes de encolar: lo que estaba pedido antes de este
  // borrado queda viejo y, al llegarle el turno, no escribe.
  generations.set(bookId, generationOf(bookId) + 1);
  await inWritingOrder(bookId, async () => {
    try {
      const db = await openLibraryDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORE_BOOKS, CONTENT_STORE], 'readwrite');
        tx.objectStore(STORE_BOOKS).delete(bookId);
        tx.objectStore(CONTENT_STORE).delete(bookId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to delete book'));
      });
      db.close();
    } catch {
      // Ignore storage errors gracefully
    }
  });
}

/**
 * Cambia el id de un libro guardado cuando pasa del id por ruta al id por
 * contenido. Si el id nuevo ya tiene registro (el mismo archivo en otra
 * carpeta) se borra la copia vieja: el contenido es el mismo y el id nuevo manda.
 * Devuelve cuántos registros se mudaron.
 */
export async function renameStoredBookIds(
  renames: BookIdRename[]
): Promise<number> {
  if (renames.length === 0) return 0;
  const lookup = new Map(renames.map(({from, to}) => [from, to]));
  try {
    const db = await openLibraryDb();
    const moved = await new Promise<number>((resolve, reject) => {
      const tx = db.transaction([STORE_BOOKS, CONTENT_STORE], 'readwrite');
      const store = tx.objectStore(STORE_BOOKS);
      const contents = tx.objectStore(CONTENT_STORE);
      const request = store.getAll();
      let written = 0;
      request.onsuccess = () => {
        const records = (request.result as StoredCatalogRecord[]) ?? [];
        const contentSnapshot = contents.getAll();
        contentSnapshot.onsuccess = () => {
          const contentById = new Map(
            ((contentSnapshot.result as StoredContentRecord[]) ?? []).map((record) => [record.id, record])
          );
          const ids = new Set(records.map((record) => record.id));
          for (const record of records) {
            const target = lookup.get(record.id);
            if (!target) continue;
            const content = contentById.get(record.id);
            store.delete(record.id);
            contents.delete(record.id);
            ids.delete(record.id);
            // Ya hay una copia guardada con el id nuevo: no se duplica.
            if (ids.has(target)) continue;
            ids.add(target);
            store.put({ ...record, id: target, book: { ...record.book, id: target } });
            if (content) contents.put({ ...content, id: target });
            written += 1;
          }
        };
      };
      tx.oncomplete = () => resolve(written);
      tx.onerror = () => reject(tx.error ?? new Error('Failed to rename books'));
    });
    db.close();
    return moved;
  } catch {
    // Sin IndexedDB el renombre queda para la próxima importación.
    return 0;
  }
}

/**
 * Registros completos (catálogo + contenido) tal como están guardados. Los usa
 * el respaldo: para exportar hay que resolver las referencias `idb-blob://` a
 * datos, y para importar hay que escribirlas de vuelta igual.
 */
export async function readStoredBookRecords(): Promise<StoredBookRecord[]> {
  try {
    const db = await openLibraryDb();
    const { catalogRecords, contentRecords } = await new Promise<{
      catalogRecords: StoredCatalogRecord[];
      contentRecords: StoredContentRecord[];
    }>((resolve, reject) => {
      const tx = db.transaction([STORE_BOOKS, CONTENT_STORE], 'readonly');
      const catalogRequest = tx.objectStore(STORE_BOOKS).getAll();
      const contentRequest = tx.objectStore(CONTENT_STORE).getAll();
      tx.oncomplete = () =>
        resolve({
          catalogRecords: (catalogRequest.result as StoredCatalogRecord[]) ?? [],
          contentRecords: (contentRequest.result as StoredContentRecord[]) ?? [],
        });
      tx.onerror = () => reject(tx.error ?? new Error('Failed to load books'));
    });
    db.close();
    const contentById = new Map(contentRecords.map((record) => [record.id, record]));
    return catalogRecords
      .map((record) => mergeStoredBookRecords(record, contentById.get(record.id) ?? null))
      .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
  } catch {
    return [];
  }
}

/** Escribe registros ya armados (respaldo importado); no toca los existentes. */
export async function writeStoredBookRecords(records: StoredBookRecord[]): Promise<number> {
  if (records.length === 0) return 0;
  const db = await openLibraryDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_BOOKS, CONTENT_STORE], 'readwrite');
    const store = tx.objectStore(STORE_BOOKS);
    const contents = tx.objectStore(CONTENT_STORE);
    for (const record of records) {
      const { catalog, content } = splitStoredBookRecord(record);
      store.put(catalog);
      if (content) contents.put(content);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to restore books'));
  });
  db.close();
  return records.length;
}

/** La biblioteca: sólo catálogo. El contenido llega con `loadBookContent`. */
export async function loadBooksFromIndexedDB(): Promise<BookItem[]> {
  try {
    const db = await openLibraryDb();
    const records = await new Promise<StoredCatalogRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_BOOKS, 'readonly');
      const req = tx.objectStore(STORE_BOOKS).getAll();
      req.onsuccess = () => resolve((req.result as StoredCatalogRecord[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('Failed to load books'));
    });
    db.close();

    // Migrate legacy localStorage imported books once if present
    let legacyBooks: BookItem[] = [];
    try {
      const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw) as BookItem[];
        if (Array.isArray(parsed)) {
          const existingIds = new Set(records.map((r) => r.id));
          legacyBooks = parsed.filter(
            (b) =>
              b &&
              typeof b.id === 'string' &&
              !existingIds.has(b.id) &&
              !b.coverUrl?.startsWith('blob:')
          );
          for (const lb of legacyBooks) {
            await saveBookToIndexedDB(lb);
          }
        }
        localStorage.removeItem(LEGACY_STORAGE_KEY);
      }
    } catch {
      // Ignore legacy storage issues
    }

    return [...legacyBooks, ...records.map((record) => hydrateCatalogRecord(record))];
  } catch {
    return [];
  }
}
