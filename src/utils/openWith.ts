/**
 * Abrir un libro con PapelVivo.
 *
 * El gestor de archivos (`ACTION_VIEW`) o otra app (`ACTION_SEND`) mandan el
 * archivo con una uri; el plugin `LibraryFolder` la entrega y aquí se toma el
 * mismo camino que la carpeta: copiar a la caché, leer el archivo, identificarlo
 * por contenido e importarlo con su uri de origen, para que un CBZ guarde sus
 * páginas en disco.
 *
 * El id por contenido es lo que evita que el libro quede dos veces: si ya estaba
 * en la biblioteca, la app lo abre en vez de volver a copiarlo.
 */

import type {AppLanguage, BookItem} from '../types/reader';
import type {BookImportOptions} from './bookImporter';
import {contentBookIdFromFile} from './bookIdentity';
import {folderBookId} from './libraryFolder';
import {readNativeBooks, type NativeBookRef} from './libraryFolderNative';

export interface OpenWithDeps {
  /** Lectura del archivo; por defecto pasa por el plugin de Android. */
  readBooks?: (books: NativeBookRef[]) => Promise<{files: File[]}>;
  /**
   * Importador. Por defecto se carga el de verdad: así las comprobaciones no
   * arrastran el lector de EPUB/PDF ni el WebView.
   */
  importBook?: (
    files: File[],
    language: AppLanguage,
    options: BookImportOptions
  ) => Promise<BookItem>;
  /** Id por contenido ya calculado por el plugin, sin copiar el libro entero. */
  contentId?: string | null;
}

/**
 * Importa el archivo que llegó por `VIEW`/`SEND`.
 *
 * Devuelve `null` cuando no se pudo leer —permiso vencido, proveedor caído, el
 * sistema cortó la copia—: la biblioteca queda como estaba y no se avisa nada
 * porque no hay libro que mostrar.
 */
export async function importOpenedBook(
  opened: NativeBookRef,
  language: AppLanguage,
  deps: OpenWithDeps = {}
): Promise<BookItem | null> {
  const read = deps.readBooks ?? readNativeBooks;
  const {files} = await read([opened]);
  const file = files[0];
  if (!file) return null;

  const contentId =
    deps.contentId ?? (await contentBookIdFromFile(file).catch(() => null));
  // Sin id por contenido queda el de siempre, por ruta: el libro entra igual.
  const id = contentId ?? folderBookId(opened.path);

  const importBook =
    deps.importBook ?? (await import('./bookImporter')).importFilesToLibrary;
  const imported = await importBook([file], language, {
    // La uri permite descomprimir el CBZ a disco; la clave nombra el directorio.
    sourceUri: opened.uri,
    pageDirKey: id,
  });
  imported.id = id;
  return imported;
}
