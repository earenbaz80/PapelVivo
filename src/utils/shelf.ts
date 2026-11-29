/**
 * Estantería desde el catálogo: los libros que están en la carpeta y todavía no
 * se importaron, con la misma forma que un libro de la biblioteca.
 *
 * La tarjeta no tiene portada ni contenido: se dibuja con lo único que dice el
 * catálogo (nombre, formato, tamaño) y muestra la portada cuando llega. Al
 * abrirla se importa ese archivo en ese momento, así que hasta entonces no se
 * copió ni se parseó nada.
 *
 * Los duplicados se señalan por id de contenido: si dos rutas son el mismo
 * archivo, la primera es la dueña y la otra queda marcada; si el contenido ya
 * está en la biblioteca, la ruta ni se muestra —el libro ya está, con su
 * progreso—.
 */
import type { BookCategory, BookItem } from '../types/reader';
import type { CatalogEntry } from './libraryCatalog';

const CATEGORY_BY_EXTENSION: Record<string, BookCategory> = {
  cbz: 'comic',
  pdf: 'illustrated',
  epub: 'novel',
  fb2: 'novel',
  txt: 'novel',
  md: 'novel',
};

function extensionOf(name: string): string {
  const match = /\.([^.]+)$/.exec(name);
  return match ? match[1].toLowerCase() : '';
}

/** Título de la tarjeta: el nombre sin extensión, con los guiones bajos sueltos. */
export function catalogTitleOf(name: string): string {
  const clean = name.replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim();
  return clean === '' ? name : clean;
}

export function catalogCategoryOf(name: string): BookCategory {
  return CATEGORY_BY_EXTENSION[extensionOf(name)] ?? 'novel';
}

export function catalogFormatLabelOf(name: string): string {
  const extension = extensionOf(name);
  return extension === '' ? '' : extension.toUpperCase();
}

/**
 * Libros de la carpeta que faltan en la biblioteca, ordenados por ruta para que
 * la dueña de un contenido repetido sea siempre la misma.
 */
export function shelfBooksFromCatalog(
  entries: CatalogEntry[],
  books: BookItem[]
): BookItem[] {
  const libraryIds = new Set(books.map((book) => book.id));
  const ownerByContentId = new Map<string, string>();
  const shelf: BookItem[] = [];
  const seenIds = new Set<string>();

  for (const entry of [...entries].sort((a, b) => a.path.localeCompare(b.path))) {
    const inLibrary =
      entry.inLibrary ||
      libraryIds.has(entry.id) ||
      (entry.contentId !== null && libraryIds.has(entry.contentId));

    let duplicateOfId: string | undefined;
    if (entry.contentId) {
      const owner = ownerByContentId.get(entry.contentId);
      if (owner && owner !== entry.path) duplicateOfId = entry.contentId;
      else ownerByContentId.set(entry.contentId, entry.path);
    }
    // Ya está en la biblioteca o no se puede abrir (una entrada vieja sin uri).
    if (inLibrary || !entry.uri || seenIds.has(entry.id)) continue;
    seenIds.add(entry.id);

    shelf.push({
      id: entry.id,
      title: catalogTitleOf(entry.name),
      author: '',
      category: catalogCategoryOf(entry.name),
      formatLabel: catalogFormatLabelOf(entry.name),
      coverUrl: '',
      synopsis: '',
      isUserImported: false,
      catalogPath: entry.path,
      catalogUri: entry.uri,
      catalogFolderUri: entry.folderUri,
      ...(duplicateOfId ? { duplicateOfId } : {}),
    });
  }

  return shelf;
}
