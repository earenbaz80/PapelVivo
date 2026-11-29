/**
 * Portadas bajo demanda para la estantería del catálogo.
 *
 * El catálogo guarda sólo metadatos: la portada de un archivo que todavía no se
 * importó no existe. Cuando la tarjeta se dibuja se copia ese archivo (uno solo),
 * se le extrae la portada y se suelta el archivo: lo que queda es la URL de la
 * imagen, memorizada por sesión y pedida una sola vez aunque la grilla redibuje.
 *
 * No se guarda en IndexedDB: la próxima sesión vuelve a pedirla, y así el
 * catálogo sigue siendo metadatos livianos.
 */
import { extractBookCover } from './bookImporter';
import type { CatalogEntry } from './libraryCatalog';
import { readNativeBooks, type NativeBookRef } from './libraryFolderNative';

const urls = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();

export interface CatalogCoverDeps {
  /** Lectura del archivo; por defecto pasa por el selector del sistema. */
  readBooks?: typeof readNativeBooks;
  /** Extracción de la portada; por defecto, el lector de EPUB/CBZ. */
  extractCover?: typeof extractBookCover;
}

export function cachedCatalogCover(entryId: string): string | null {
  return urls.get(entryId) ?? null;
}

export async function loadCatalogCover(
  entry: CatalogEntry,
  deps: CatalogCoverDeps = {}
): Promise<string | null> {
  const cached = urls.get(entry.id);
  if (cached) return cached;
  const inFlight = pending.get(entry.id);
  if (inFlight) return inFlight;

  const task = (async () => {
    if (!entry.uri) return null;
    const ref: NativeBookRef = {
      name: entry.name,
      path: entry.path,
      size: entry.size,
      modified: entry.modified,
      uri: entry.uri,
    };
    const read = deps.readBooks ?? readNativeBooks;
    const { files } = await read([ref]);
    const file = files[0];
    if (!file) return null;
    const extract = deps.extractCover ?? extractBookCover;
    const url = await extract(file);
    if (!url) return null;
    urls.set(entry.id, url);
    return url;
  })();

  pending.set(entry.id, task);
  try {
    return await task;
  } finally {
    pending.delete(entry.id);
  }
}

/** Suelta las URLs de objeto de la sesión. */
export function releaseCatalogCovers(): void {
  for (const url of urls.values()) URL.revokeObjectURL(url);
  urls.clear();
}
