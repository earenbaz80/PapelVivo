import type { BookItem } from '../types/reader';

const DB_NAME = 'papelvivo_library_db';
const DB_VERSION = 1;
const STORE_BOOKS = 'books';
const LEGACY_STORAGE_KEY = 'papelvivo_user_books_v1';
const BLOB_PREFIX = 'idb-blob://';

export interface StoredBookRecord {
  id: string;
  savedAt: number;
  book: BookItem;
  blobs: Record<string, Blob>;
}

function openLibraryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_BOOKS)) {
        db.createObjectStore(STORE_BOOKS, { keyPath: 'id' });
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

export async function saveBookToIndexedDB(book: BookItem): Promise<void> {
  try {
    const record = await serializeBookForDb(book);
    const db = await openLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_BOOKS, 'readwrite');
      tx.objectStore(STORE_BOOKS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save book'));
    });
    db.close();
  } catch {
    // Ignore storage errors gracefully if browser blocks IndexedDB
  }
}

export async function deleteBookFromIndexedDB(bookId: string): Promise<void> {
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_BOOKS, 'readwrite');
      tx.objectStore(STORE_BOOKS).delete(bookId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete book'));
    });
    db.close();
  } catch {
    // Ignore storage errors gracefully
  }
}

/**
 * Registros tal como están guardados, con sus blobs y las referencias
 * `idb-blob://`. Los usa el respaldo: para exportar hay que resolver esas
 * referencias a datos, y para importar hay que escribirlas de vuelta igual.
 */
export async function readStoredBookRecords(): Promise<StoredBookRecord[]> {
  try {
    const db = await openLibraryDb();
    const records = await new Promise<StoredBookRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_BOOKS, 'readonly');
      const req = tx.objectStore(STORE_BOOKS).getAll();
      req.onsuccess = () => resolve((req.result as StoredBookRecord[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('Failed to load books'));
    });
    db.close();
    return records.sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
  } catch {
    return [];
  }
}

/** Escribe registros ya armados (respaldo importado); no toca los existentes. */
export async function writeStoredBookRecords(records: StoredBookRecord[]): Promise<number> {
  if (records.length === 0) return 0;
  const db = await openLibraryDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, 'readwrite');
    const store = tx.objectStore(STORE_BOOKS);
    for (const record of records) store.put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to restore books'));
  });
  db.close();
  return records.length;
}

export async function loadBooksFromIndexedDB(): Promise<BookItem[]> {
  try {
    const db = await openLibraryDb();
    const records = await new Promise<StoredBookRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_BOOKS, 'readonly');
      const req = tx.objectStore(STORE_BOOKS).getAll();
      req.onsuccess = () => resolve((req.result as StoredBookRecord[]) ?? []);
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
      // Ignore legacy migration errors
    }

    const hydrated = records
      .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))
      .map(hydrateBookFromRecord);

    const normalizedLegacy = legacyBooks.map((lb) => ({
      ...lb,
      isUserImported: true,
    }));

    return [...normalizedLegacy, ...hydrated];
  } catch {
    return [];
  }
}
