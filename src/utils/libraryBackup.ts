/**
 * Respaldo de la biblioteca en un contenedor ZIP versionado:
 *
 *   backup.json                 manifiesto con todos los datos
 *   images/<libro>/cover.jpg    imágenes de portada
 *   images/<libro>/page-01.jpg  páginas de cómic
 *
 * El manifiesto es JSON y guarda sólo la ruta de cada imagen; los archivos van
 * como binarios dentro del ZIP, sin base64 (un 25 % menos y sin copias gigantes
 * en memoria). Se puede exportar sin libros —sólo progreso, notas, colecciones,
 * estadísticas y ajustes—, que es el modo por defecto y pesa kilobytes.
 *
 * Al importar se valida el contenedor entero antes de escribir nada: manifiesto,
 * versión, forma de cada sección, rutas de imagen seguras y presentes. Si algo
 * falla se devuelven los motivos y no se toca el equipo.
 *
 * Los libros del catálogo no viajan (vienen con la app y se referencian por
 * id), pero sí sus entradas: `catalog.entries` guarda qué archivos había en la
 * carpeta elegida y con qué id, que es lo que la biblioteca muestra sin abrir
 * nada. Pesa kilobytes y ahorra volver a escanear la carpeta al restaurar.
 */
import type {
  BookHighlight,
  Bookmark,
  BookItem,
  LibraryCollectionsState,
  ReaderSettings,
  ReadingProgress,
  ReadingStatsData,
} from '../types/reader';
import {
  readStoredBookRecords,
  writeStoredBookRecords,
  hydrateBookFromRecord,
  type StoredBookRecord,
} from './bookStorage';
import { assembleBackupZip, readBackupZip } from './backupZipClient';
import { loadCatalogEntries, saveCatalogEntries, type CatalogEntry } from './libraryCatalog';
import {
  buildZip,
  isSafeImagePath,
  MANIFEST_NAME,
  readZip,
  type JSZipConstructor,
  type ProgressReporter,
  type ZipContents,
  type ZipFileEntry,
} from './backupZip';

export const BACKUP_FORMAT = 'papelvivo-backup';
/**
 * 3: el manifiesto lleva también `catalog.entries`. El 2 (sin catálogo) se
 * sigue leyendo: un respaldo viejo restaura todo lo demás y deja el catálogo
 * como estaba.
 */
export const BACKUP_VERSION = 3;
export const BACKUP_EXTENSION = 'pvbackup';
/**
 * Techo del contenedor completo que se acepta al importar. 150 MiB y no 400:
 * el parseo copia el archivo entero a memoria y el pico ronda 3,7× su tamaño,
 * así que 400 MiB pedían ~1,5 GB y no entran en un móvil de gama media.
 */
export const MAX_BACKUP_BYTES = 150 * 1024 * 1024;

/**
 * El respaldo no entra en el tope. Lleva los tamaños para que la pantalla
 * pueda decir cuánto pesaría en vez de mostrar el mensaje crudo del error.
 */
export class BackupTooLargeError extends Error {
  readonly bytes: number;
  readonly limit: number;

  constructor(bytes: number, limit: number) {
    super(`el respaldo pasa de ${Math.round(limit / 1024 / 1024)} MiB; exportalo sin libros`);
    this.name = 'BackupTooLargeError';
    this.bytes = bytes;
    this.limit = limit;
  }
}

const IMAGES_DIR = 'images/';
const BLOB_PREFIX = 'idb-blob://';
const MAX_MANIFEST_BYTES = 32 * 1024 * 1024;
const MAX_IMAGE_BYTES = 16 * 1024 * 1024;
const MAX_FILES = 20_000;
const MAX_BOOKS = 5000;
const MAX_CATALOG_ENTRIES = 50_000;
const MAX_NOTES = 50_000;

export interface BackupBook {
  id: string;
  savedAt: number;
  book: BookItem;
}

export interface BackupPayload {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  exportedAt: string;
  appVersion?: string;
  library: { books: BackupBook[] };
  catalog: { entries: CatalogEntry[] };
  progress: Record<string, ReadingProgress>;
  bookmarks: Bookmark[];
  highlights: BookHighlight[];
  collections: LibraryCollectionsState;
  stats: ReadingStatsData;
  settings: Partial<ReaderSettings>;
}

export interface BackupState {
  progress: Record<string, ReadingProgress>;
  bookmarks: Bookmark[];
  highlights: BookHighlight[];
  collections: LibraryCollectionsState;
  stats: ReadingStatsData;
  settings: ReaderSettings;
  appVersion?: string;
}

export interface BackupOptions {
  /**
   * Por defecto `false`: sólo datos (progreso, notas, colecciones, estadísticas
   * y ajustes), unos pocos kilobytes. Con `true` viajan además los libros
   * importados y sus imágenes, como archivos binarios dentro del contenedor.
   */
  includeBooks?: boolean;
  /**
   * Tope del contenedor que se genera; por defecto `MAX_BACKUP_BYTES`. Existe
   * para poder probar el rechazo sin armar cientos de megabytes.
   */
  maxBytes?: number;
  /**
   * Carga del ZIP. Sólo lo usan las pruebas, para comprobar que el tope corta
   * antes de pedir el módulo y no después.
   */
  loadZip?: () => Promise<JSZipConstructor>;
  /** Avance del armado, para que la pantalla muestre el porcentaje. */
  onProgress?: ProgressReporter;
}

export interface ApplyOptions {
  /** Los ajustes no se aplican salvo que se pidan: importar no cambia el tema,
   * el tamaño de letra ni el idioma por sorpresa. */
  applySettings?: boolean;
  /** Las colecciones tampoco: reordenan la biblioteca que uno ya tiene armada. */
  applyCollections?: boolean;
}

/** Lo que se aplicó al importar, para contarlo en la interfaz. */
export interface ImportSummary {
  books: number;
  /** Entradas de catálogo que traía el archivo. */
  catalog: number;
  progress: number;
  notes: number;
}

export interface BackupArchive {
  backup: BackupPayload;
  /** Imágenes del contenedor, indexadas por su ruta dentro del ZIP. */
  images: Map<string, Blob>;
}

export type BackupValidation =
  | { ok: true; archive: BackupArchive }
  | { ok: false; errors: string[] };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const isString = (value: unknown): value is string => typeof value === 'string';

/** Ruta de imagen aceptable: dentro de `images/`, un solo nivel de libro. */

function imageExtension(type: string): string {
  if (type === 'image/png') return '.png';
  if (type === 'image/webp') return '.webp';
  if (type === 'image/gif') return '.gif';
  return '.jpg';
}

function safeSegment(value: string): string {
  const clean = value.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 60);
  return clean === '' ? 'libro' : clean;
}

/** Un registro de IndexedDB tal como viaja: manifiesto + archivos binarios. */
async function recordToBackupBook(
  record: StoredBookRecord
): Promise<{ entry: BackupBook; files: Array<{ path: string; blob: Blob }> }> {
  const blobs = record.blobs ?? {};
  const files: Array<{ path: string; blob: Blob }> = [];
  const folder = `${IMAGES_DIR}${safeSegment(record.id)}/`;

  let coverUrl = '';
  const cover = blobs.cover;
  if (cover instanceof Blob && cover.size > 0) {
    const path = `${folder}cover${imageExtension(cover.type)}`;
    files.push({ path, blob: cover });
    coverUrl = path;
  }

  // De a una: en Android las páginas de un cómic están en disco y leerlas todas
  // juntas para armar el respaldo sería justo el pico de memoria que se evitó.
  const comicPages: NonNullable<BookItem['comicPages']> = [];
  for (let index = 0; index < (record.book.comicPages?.length ?? 0); index += 1) {
    const page = record.book.comicPages![index];
    const blob = blobs[`comic-${index}`] ?? (await fetchPageFromDisk(page.imageUrl));
    if (!(blob instanceof Blob) || blob.size === 0) {
      comicPages.push({ ...page, imageUrl: '' });
      continue;
    }
    const path = `${folder}page-${String(index + 1).padStart(2, '0')}${imageExtension(blob.type)}`;
    files.push({ path, blob });
    comicPages.push({ ...page, imageUrl: path });
  }

  return {
    entry: {
      id: record.id,
      savedAt: record.savedAt ?? 0,
      book: {
        ...record.book,
        coverUrl,
        comicPages: record.book.comicPages ? comicPages : undefined,
        isUserImported: true,
      },
    },
    files,
  };
}

/** Página que vive en disco (Android): se lee para incluirla en el respaldo. */
async function fetchPageFromDisk(url: string): Promise<Blob | null> {
  if (!url || url.startsWith(BLOB_PREFIX)) return null;
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    return blob.size > 0 ? blob : null;
  } catch {
    return null;
  }
}

/**
 * Peso de las imágenes de un registro, sin leer nada.
 *
 * Las páginas de cómic se cuentan por su `bytes` anotado al importar; en los
 * registros viejos, que no lo tienen, se cae al tamaño de los blobs guardados.
 * La portada y el resto salen siempre de los blobs.
 */
function recordImageBytes(record: StoredBookRecord): number {
  let otherBytes = 0;
  let storedPageBytes = 0;
  for (const [key, image] of Object.entries(record.blobs ?? {})) {
    if (key.startsWith('comic-')) storedPageBytes += image.size;
    else otherBytes += image.size;
  }
  const pages = record.book.comicPages ?? [];
  const knownPageBytes = pages.every((page) => typeof page.bytes === 'number')
    ? pages.reduce((sum, page) => sum + (page.bytes ?? 0), 0)
    : storedPageBytes;
  return otherBytes + knownPageBytes;
}

export function backupFileName(date = new Date()): string {
  const stamp = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(
    date.getDate()
  ).padStart(2, '0')}`;
  return `papelvivo-respaldo-${stamp}.${BACKUP_EXTENSION}`;
}

/** Cabeceras por archivo y directorio del ZIP: lo que suma el contenedor. */
const ZIP_OVERHEAD_BYTES = 320;

function buildPayload(
  state: BackupState,
  books: BackupBook[],
  catalog: CatalogEntry[]
): BackupPayload {
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion: state.appVersion,
    library: { books },
    catalog: { entries: catalog },
    progress: state.progress,
    bookmarks: state.bookmarks,
    highlights: state.highlights,
    collections: state.collections,
    stats: state.stats,
    settings: state.settings,
  };
}

/**
 * Peso del contenedor antes de exportar, sin tocar IndexedDB: se serializa el
 * mismo manifiesto que se va a escribir y se le suman las cabeceras del ZIP.
 * Con libros hay que agregarles lo que ocupan las imágenes, que no se puede
 * medir sin leerlas.
 */
function manifestBytes(state: BackupState, catalog: CatalogEntry[] = []): number {
  const manifest = `${JSON.stringify(buildPayload(state, [], catalog), null, 2)}\n`;
  return new TextEncoder().encode(manifest).length;
}

export function estimateBackupBytes(state: BackupState): number {
  return manifestBytes(state) + ZIP_OVERHEAD_BYTES;
}

/**
 * Arma el respaldo con el estado de la app. Con `includeBooks: false` el
 * contenedor sólo lleva el manifiesto: kilobytes, sin imágenes ni base64.
 */
export async function exportBackup(
  state: BackupState,
  options: BackupOptions = {}
): Promise<{ fileName: string; blob: Blob; bytes: number; books: number }> {
  const limit = options.maxBytes ?? MAX_BACKUP_BYTES;
  const tooBig = (bytes: number) => new BackupTooLargeError(bytes, limit);

  // El mismo techo que el import, y antes de armar nada: un contenedor que
  // después no se puede abrir no sirve, y generarlo pide memoria de más. Con
  // STORE el ZIP final es el manifiesto más los bytes de las imágenes más las
  // cabeceras, así que esa suma es una cota inferior: si ya la pasa, no hay
  // archivo que valga la pena empezar.
  const records = options.includeBooks === true ? await readStoredBookRecords() : [];
  const catalog = await loadCatalogEntries();
  const imageBytes = records.reduce((total, record) => total + recordImageBytes(record), 0);
  const projectedBytes = manifestBytes(state, catalog) + imageBytes;
  if (projectedBytes > limit) throw tooBig(projectedBytes);

  const books: BackupBook[] = [];
  const files: ZipFileEntry[] = [];
  for (const record of records) {
    const { entry, files: recordFiles } = await recordToBackupBook(record);
    books.push(entry);
    files.push(...recordFiles);
  }

  const payload = buildPayload(state, books, catalog);
  const manifestText = `${JSON.stringify(payload, null, 2)}\n`;
  // El armado va al worker: con libros son decenas de megabytes y la pantalla
  // tiene que seguir respondiendo. El `ArrayBuffer` vuelve transferido.
  const data = options.loadZip
    ? await buildZip(manifestText, files, options.loadZip, options.onProgress)
    : await assembleBackupZip(manifestText, files, options.onProgress);
  const blob = new Blob([data], { type: 'application/zip' });
  // Segundo control, ya sobre el tamaño real: las cabeceras del ZIP no se
  // sumaron en el cálculo previo.
  if (blob.size > limit) throw tooBig(blob.size);
  return { fileName: backupFileName(), blob, bytes: blob.size, books: books.length };
}

function validateProgress(value: unknown, errors: string[]): Record<string, ReadingProgress> {
  if (value === undefined) return {};
  if (!isObject(value)) {
    errors.push('«progress» no es un objeto');
    return {};
  }
  const result: Record<string, ReadingProgress> = {};
  for (const [bookId, raw] of Object.entries(value)) {
    if (!isObject(raw)) {
      errors.push(`progreso de «${bookId}» no es un objeto`);
      continue;
    }
    const pageIndex = raw.pageIndex;
    const totalPages = raw.totalPages;
    const percentage = raw.percentage;
    if (!isFiniteNumber(pageIndex) || pageIndex < 0) {
      errors.push(`progreso de «${bookId}» sin página válida`);
      continue;
    }
    if (!isFiniteNumber(totalPages) || totalPages < 0) {
      errors.push(`progreso de «${bookId}» sin total de páginas válido`);
      continue;
    }
    if (!isFiniteNumber(percentage) || percentage < 0 || percentage > 100) {
      errors.push(`progreso de «${bookId}» con porcentaje fuera de rango`);
      continue;
    }
    result[bookId] = {
      bookId,
      pageIndex,
      totalPages,
      percentage,
      // Sin `lastReadAt` la entrada es vieja por definición: con la hora actual
      // ganaría cualquier merge y devolvería la lectura atrás.
      lastReadAt: isFiniteNumber(raw.lastReadAt) ? raw.lastReadAt : 0,
      ...(raw.completed === true ? { completed: true } : {}),
      ...(isFiniteNumber(raw.completedAt) ? { completedAt: raw.completedAt } : {}),
    };
  }
  return result;
}

function validateBookmarks(value: unknown, errors: string[]): Bookmark[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    errors.push('«bookmarks» no es una lista');
    return [];
  }
  if (value.length > MAX_NOTES) {
    errors.push(`«bookmarks» pasa de ${MAX_NOTES} entradas`);
    return [];
  }
  const result: Bookmark[] = [];
  for (const raw of value) {
    if (!isObject(raw) || !isString(raw.bookId) || !isFiniteNumber(raw.pageIndex)) {
      errors.push('marcador con forma inesperada');
      continue;
    }
    result.push({
      id: isString(raw.id) && raw.id ? raw.id : `${raw.bookId}-${raw.pageIndex}`,
      bookId: raw.bookId,
      pageIndex: raw.pageIndex,
      label: isString(raw.label) ? raw.label : '',
      createdAt: isString(raw.createdAt) ? raw.createdAt : new Date().toISOString(),
    });
  }
  return result;
}

const HIGHLIGHT_COLORS = new Set(['amber', 'sage', 'sky', 'rose']);

function validateHighlights(value: unknown, errors: string[]): BookHighlight[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    errors.push('«highlights» no es una lista');
    return [];
  }
  if (value.length > MAX_NOTES) {
    errors.push(`«highlights» pasa de ${MAX_NOTES} entradas`);
    return [];
  }
  const result: BookHighlight[] = [];
  for (const raw of value) {
    if (
      !isObject(raw) ||
      !isString(raw.bookId) ||
      !isFiniteNumber(raw.pageIndex) ||
      !isString(raw.selectedText)
    ) {
      errors.push('subrayado con forma inesperada');
      continue;
    }
    result.push({
      id: isString(raw.id) && raw.id ? raw.id : `${raw.bookId}-${raw.pageIndex}-${result.length}`,
      bookId: raw.bookId,
      chapterTitle: isString(raw.chapterTitle) ? raw.chapterTitle : '',
      pageIndex: raw.pageIndex,
      selectedText: raw.selectedText,
      ...(isString(raw.note) && raw.note ? { note: raw.note } : {}),
      color:
        isString(raw.color) && HIGHLIGHT_COLORS.has(raw.color)
          ? (raw.color as BookHighlight['color'])
          : 'amber',
      createdAt: isString(raw.createdAt) ? raw.createdAt : new Date().toISOString(),
    });
  }
  return result;
}

function validateCollections(value: unknown, errors: string[]): LibraryCollectionsState {
  const empty: LibraryCollectionsState = { customNames: [], assignments: {} };
  if (value === undefined) return empty;
  if (!isObject(value)) {
    errors.push('«collections» no es un objeto');
    return empty;
  }
  const customNames = Array.isArray(value.customNames)
    ? value.customNames.filter((name): name is string => isString(name) && name.trim() !== '')
    : [];
  const assignments: Record<string, string[]> = {};
  if (isObject(value.assignments)) {
    for (const [bookId, names] of Object.entries(value.assignments)) {
      if (!Array.isArray(names)) continue;
      const clean = names.filter((name): name is string => isString(name));
      if (clean.length > 0) assignments[bookId] = clean;
    }
  }
  return { customNames, assignments };
}

function validateStats(value: unknown, errors: string[]): ReadingStatsData | null {
  if (value === undefined) return null;
  if (!isObject(value)) {
    errors.push('«stats» no es un objeto');
    return null;
  }
  // Las secciones con el tipo equivocado se rechazan; las entradas sueltas
  // raras dentro de una sección válida se descartan sin invalidar el archivo.
  if (
    value.dailyGoalMinutes !== undefined &&
    (!isFiniteNumber(value.dailyGoalMinutes) || value.dailyGoalMinutes <= 0)
  ) {
    errors.push('«stats.dailyGoalMinutes» no es un número válido');
  }
  if (value.logs !== undefined && !isObject(value.logs)) {
    errors.push('«stats.logs» no es un objeto');
  }
  if (value.monthlyHistory !== undefined && !Array.isArray(value.monthlyHistory)) {
    errors.push('«stats.monthlyHistory» no es una lista');
  }
  const logs: ReadingStatsData['logs'] = {};
  if (isObject(value.logs)) {
    for (const [date, raw] of Object.entries(value.logs)) {
      if (!isObject(raw) || !isFiniteNumber(raw.minutes) || !isFiniteNumber(raw.pagesRead)) continue;
      if (raw.minutes < 0 || raw.pagesRead < 0) continue;
      logs[date] = { date, minutes: raw.minutes, pagesRead: raw.pagesRead };
    }
  }
  const monthlyHistory: ReadingStatsData['monthlyHistory'] = Array.isArray(value.monthlyHistory)
    ? value.monthlyHistory
        .filter(
          (entry): entry is ReadingStatsData['monthlyHistory'][number] =>
            isObject(entry) && isString(entry.monthKey) && isFiniteNumber(entry.completedCount)
        )
        .map((entry) => ({
          monthKey: entry.monthKey,
          label: isString(entry.label) ? entry.label : entry.monthKey,
          completedCount: Math.max(0, entry.completedCount),
        }))
    : [];
  return {
    dailyGoalMinutes:
      isFiniteNumber(value.dailyGoalMinutes) && value.dailyGoalMinutes > 0
        ? value.dailyGoalMinutes
        : 30,
    logs,
    monthlyHistory,
  };
}

const SETTINGS_NUMBER_KEYS = ['fontSize', 'brightness', 'warmth', 'speechRate'] as const;
const SETTINGS_BOOLEAN_KEYS = [
  'einkRefreshFlash',
  'comicDoubleSpread',
  'comicShowCaptions',
  'quickLookup',
  'focusMode',
  'hapticsEnabled',
  'uiLanguageExplicit',
] as const;
const SETTINGS_STRING_KEYS = [
  'uiLanguage',
  'theme',
  'fontFamily',
  'lineHeight',
  'margins',
  'verticalMargins',
  'contentWidth',
  'lineMeasure',
  'paragraphSpacing',
  'alignment',
  'layoutPreference',
  'scrollDirection',
  'orientationLock',
  'dictionaryLang',
  'libraryFolderName',
] as const;

/**
 * De los ajustes sólo se aceptan claves conocidas y del tipo correcto: un
 * respaldo viejo o manipulado no debe dejar la app con valores imposibles.
 */
function validateSettings(value: unknown): Partial<ReaderSettings> {
  if (!isObject(value)) return {};
  const result: Record<string, unknown> = {};
  for (const key of SETTINGS_NUMBER_KEYS) {
    if (isFiniteNumber(value[key])) result[key] = value[key];
  }
  for (const key of SETTINGS_BOOLEAN_KEYS) {
    if (typeof value[key] === 'boolean') result[key] = value[key];
  }
  for (const key of SETTINGS_STRING_KEYS) {
    if (isString(value[key])) result[key] = value[key];
  }
  return result as Partial<ReaderSettings>;
}

function validateBooks(
  value: unknown,
  errors: string[],
  imagePaths: Set<string>
): BackupBook[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    errors.push('«library.books» no es una lista');
    return [];
  }
  if (value.length > MAX_BOOKS) {
    errors.push(`la biblioteca pasa de ${MAX_BOOKS} libros`);
    return [];
  }
  const books: BackupBook[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (!isObject(raw) || !isString(raw.id) || raw.id === '' || !isObject(raw.book)) {
      errors.push('libro con forma inesperada');
      continue;
    }
    if (seen.has(raw.id)) {
      errors.push(`el libro «${raw.id}» aparece dos veces`);
      continue;
    }
    seen.add(raw.id);
    const book = raw.book as unknown as BookItem;
    if (!isString(book.title) || book.title.trim() === '') {
      errors.push(`el libro «${raw.id}» no tiene título`);
      continue;
    }

    /** Cada imagen del libro tiene que ser una ruta segura y estar en el ZIP. */
    const checkImage = (path: unknown, label: string): string => {
      if (path === undefined || path === '') return '';
      if (isString(path) && path.startsWith('data:')) {
        errors.push(`«${raw.id}» trae ${label} como data:; va como archivo del ZIP`);
        return '';
      }
      if (!isSafeImagePath(path)) {
        errors.push(`«${raw.id}» tiene ${label} con una ruta fuera de ${IMAGES_DIR}`);
        return '';
      }
      if (!imagePaths.has(path)) {
        errors.push(`«${raw.id}» referencia ${label} que no está en el archivo (${path})`);
        return '';
      }
      return path;
    };

    const coverUrl = checkImage(book.coverUrl, 'la portada');
    const comicPages = Array.isArray(book.comicPages)
      ? book.comicPages.map((page, index) => {
          if (!isObject(page)) return page;
          const imageUrl = checkImage(page.imageUrl, `la página ${index + 1}`);
          return { ...(page as Record<string, unknown>), imageUrl } as unknown as BookItem['comicPages'] extends (infer P)[] | undefined ? P : never;
        })
      : undefined;

    books.push({
      id: raw.id,
      savedAt: isFiniteNumber(raw.savedAt) ? raw.savedAt : 0,
      book: { ...book, id: raw.id, coverUrl, comicPages, isUserImported: true },
    });
  }
  return books;
}

/**
 * Entradas del catálogo: lo justo para volver a dibujar la carpeta sin
 * escanearla. Un archivo viejo (versión 2) no las trae y se acepta vacío.
 */
function validateCatalog(value: unknown, errors: string[]): CatalogEntry[] {
  if (value === undefined) return [];
  const raw = isObject(value) ? value.entries : undefined;
  if (!Array.isArray(raw)) {
    errors.push('«catalog.entries» no es una lista');
    return [];
  }
  if (raw.length > MAX_CATALOG_ENTRIES) {
    errors.push(`el catálogo pasa de ${MAX_CATALOG_ENTRIES} entradas`);
    return [];
  }
  const entries: CatalogEntry[] = [];
  for (const entry of raw) {
    if (!isObject(entry)) {
      errors.push('entrada de catálogo con forma inesperada');
      continue;
    }
    const id = entry.id;
    const folderUri = entry.folderUri;
    const path = entry.path;
    const name = entry.name;
    if (
      !isString(id) || id === '' ||
      !isString(folderUri) ||
      !isString(path) || path === '' ||
      !isString(name)
    ) {
      errors.push('entrada de catálogo sin id, carpeta, ruta o nombre');
      continue;
    }
    entries.push({
      id,
      folderUri,
      path,
      name,
      size: isFiniteNumber(entry.size) && entry.size >= -1 ? entry.size : -1,
      modified: isFiniteNumber(entry.modified) && entry.modified >= 0 ? entry.modified : 0,
      // Una entrada sin uri no se puede abrir (respaldo de una versión previa
      // del catálogo): viaja igual, y la estantería la saltea.
      uri: isString(entry.uri) ? entry.uri : '',
      contentId: isString(entry.contentId) ? entry.contentId : null,
      inLibrary: entry.inLibrary === true,
    });
  }
  return entries;
}

/** Valida el manifiesto ya leído; devuelve el respaldo o los motivos. */
function validateManifest(
  text: string,
  imagePaths: Set<string>
): { ok: true; backup: BackupPayload } | { ok: false; errors: string[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['el manifiesto no es JSON'] };
  }
  if (!isObject(parsed)) return { ok: false, errors: ['el manifiesto no es un objeto JSON'] };
  if (parsed.format !== BACKUP_FORMAT) {
    return { ok: false, errors: ['el encabezado «format» no es de PapelVivo'] };
  }
  if (!isFiniteNumber(parsed.formatVersion) || !Number.isInteger(parsed.formatVersion)) {
    return { ok: false, errors: ['«formatVersion» no es un entero'] };
  }
  if (parsed.formatVersion > BACKUP_VERSION) {
    return {
      ok: false,
      errors: [
        `el respaldo es de una versión más nueva (${parsed.formatVersion}); esta app lee hasta ${BACKUP_VERSION}`,
      ],
    };
  }
  // El 2 se sigue leyendo: es el mismo manifiesto sin `catalog`.
  if (parsed.formatVersion < 2) {
    return {
      ok: false,
      errors: [
        `el respaldo es de la versión ${parsed.formatVersion} y esta app lee desde la 2`,
      ],
    };
  }

  const errors: string[] = [];
  const library = isObject(parsed.library) ? parsed.library : {};
  const books = validateBooks(library.books, errors, imagePaths);
  const progress = validateProgress(parsed.progress, errors);
  const bookmarks = validateBookmarks(parsed.bookmarks, errors);
  const highlights = validateHighlights(parsed.highlights, errors);
  const collections = validateCollections(parsed.collections, errors);
  const stats = validateStats(parsed.stats, errors);
  const settings = validateSettings(parsed.settings);
  const catalog = validateCatalog(parsed.catalog, errors);

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    backup: {
      format: BACKUP_FORMAT,
      formatVersion: parsed.formatVersion,
      exportedAt: isString(parsed.exportedAt) ? parsed.exportedAt : '',
      appVersion: isString(parsed.appVersion) ? parsed.appVersion : undefined,
      library: { books },
      catalog: { entries: catalog },
      progress,
      bookmarks,
      highlights,
      collections,
      stats: stats ?? { dailyGoalMinutes: 30, logs: {}, monthlyHistory: [] },
      settings,
    },
  };
}

/**
 * Lee y valida un contenedor completo sin escribir nada. Rechaza ZIP inválidos,
 * manifiesto ausente o enorme, imágenes fuera de `images/`, imágenes citadas que
 * no están y entradas por encima del techo por imagen.
 */
export async function parseBackup(data: ArrayBuffer): Promise<BackupValidation> {
  if (data.byteLength > MAX_BACKUP_BYTES) return tooLarge();
  let contents: ZipContents;
  try {
    contents = await readZip(data);
  } catch {
    return notAZip();
  }
  return parseContents(contents);
}

/**
 * Igual que `parseBackup`, pero desde el archivo elegido: al worker le va el
 * `Blob` tal cual, así el hilo principal no tiene que materializar sus bytes.
 */
export async function parseBackupFile(
  file: Blob,
  onProgress?: ProgressReporter
): Promise<BackupValidation> {
  if (file.size > MAX_BACKUP_BYTES) return tooLarge();
  let contents: ZipContents;
  try {
    contents = await readBackupZip(file, onProgress);
  } catch {
    return notAZip();
  }
  return parseContents(contents);
}

function tooLarge(): BackupValidation {
  return {
    ok: false,
    errors: [`el archivo pasa de ${Math.round(MAX_BACKUP_BYTES / 1024 / 1024)} MiB`],
  };
}

function notAZip(): BackupValidation {
  return {
    ok: false,
    errors: [
      'no es un ZIP válido; si es un respaldo JSON de la versión 1, esta app lee la 2',
    ],
  };
}

/**
 * Lo que sigue a leer el ZIP, sea del worker o del camino directo: manifiesto
 * presente y razonable, imágenes dentro de `images/` y del techo por archivo.
 */
function parseContents(contents: ZipContents): BackupValidation {
  const { manifest: manifestText, images: imageEntries, entries } = contents;
  if (manifestText === null) return { ok: false, errors: [`no tiene ${MANIFEST_NAME}`] };
  if (entries > MAX_FILES) {
    return { ok: false, errors: [`el archivo pasa de ${MAX_FILES} entradas`] };
  }
  if (manifestText.length > MAX_MANIFEST_BYTES) {
    return {
      ok: false,
      errors: [`el manifiesto pasa de ${Math.round(MAX_MANIFEST_BYTES / 1024 / 1024)} MiB`],
    };
  }

  const imagePaths = new Set<string>();
  const images = new Map<string, Blob>();
  for (const entry of imageEntries) {
    if (!isSafeImagePath(entry.path)) continue;
    if (entry.blob.size > MAX_IMAGE_BYTES) {
      return { ok: false, errors: [`la imagen ${entry.path} pasa de 16 MiB`] };
    }
    imagePaths.add(entry.path);
    images.set(entry.path, entry.blob);
  }

  const manifestResult = validateManifest(manifestText, imagePaths);
  if (!manifestResult.ok) return manifestResult;
  return { ok: true, archive: { backup: manifestResult.backup, images } };
}

/** Junta dos listas por id: lo importado pisa lo que ya estaba con ese id. */
function mergeById<T extends { id: string }>(current: T[], incoming: T[]): T[] {
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) byId.set(item.id, item);
  return [...byId.values()];
}

/**
 * Notas por id: lo importado pisa a la nota del mismo id, lo demás se conserva.
 * Devuelve el merge y sus recuentos juntos para que la vista previa no tenga
 * una copia propia de la regla.
 */
function mergeNotesById<T extends { id: string }>(current: T[], incoming: T[]) {
  const existingIds = new Set(current.map((item) => item.id));
  const incomingIds = new Set(incoming.map((item) => item.id));
  let added = 0;
  let updated = 0;
  for (const id of incomingIds) {
    if (existingIds.has(id)) updated += 1;
    else added += 1;
  }
  return { merged: mergeById(current, incoming), added, updated, kept: current.length - updated };
}

/** Une los registros diarios quedándose con el mayor de cada día. */
function mergeStats(current: ReadingStatsData, incoming: ReadingStatsData | null): ReadingStatsData {
  if (!incoming) return current;
  const logs: ReadingStatsData['logs'] = { ...current.logs };
  for (const [date, entry] of Object.entries(incoming.logs)) {
    const existing = logs[date];
    logs[date] = {
      date,
      minutes: Math.max(existing?.minutes ?? 0, entry.minutes),
      pagesRead: Math.max(existing?.pagesRead ?? 0, entry.pagesRead),
    };
  }
  const months = new Map(current.monthlyHistory.map((entry) => [entry.monthKey, entry]));
  for (const entry of incoming.monthlyHistory) {
    const existing = months.get(entry.monthKey);
    months.set(entry.monthKey, {
      ...entry,
      completedCount: Math.max(existing?.completedCount ?? 0, entry.completedCount),
    });
  }
  return {
    dailyGoalMinutes: incoming.dailyGoalMinutes || current.dailyGoalMinutes,
    logs,
    monthlyHistory: [...months.values()].sort((a, b) => a.monthKey.localeCompare(b.monthKey)),
  };
}

/**
 * La nota más reciente gana: la vista previa y el merge preguntan lo mismo, así
 * no pueden contar y aplicar reglas distintas.
 */
function progressEntryWins(
  existing: ReadingProgress | undefined,
  entry: ReadingProgress
): boolean {
  return !existing || (entry.lastReadAt ?? 0) > (existing.lastReadAt ?? 0);
}

/**
 * Progreso: gana la lectura más reciente (`lastReadAt`), no el archivo. Un
 * respaldo viejo no puede devolver la página atrás ni desmarcar un libro.
 */
function mergeProgress(
  current: Record<string, ReadingProgress>,
  incoming: Record<string, ReadingProgress>
): Record<string, ReadingProgress> {
  const result = { ...current };
  for (const [bookId, entry] of Object.entries(incoming)) {
    const existing = result[bookId];
    if (progressEntryWins(existing, entry)) {
      // Un libro terminado no se desmarca aunque el archivo lo traiga a medias.
      result[bookId] = existing?.completed
        ? { ...entry, completed: true, completedAt: existing.completedAt ?? entry.completedAt }
        : entry;
    }
  }
  return result;
}

/** Registro de IndexedDB a partir de la entrada del manifiesto y sus imágenes. */
function backupBookToRecord(entry: BackupBook, images: Map<string, Blob>): StoredBookRecord {
  const blobs: Record<string, Blob> = {};
  const take = (path: string | undefined, key: string): string => {
    if (!path) return '';
    const blob = images.get(path);
    if (!blob) return '';
    blobs[key] = blob;
    return `${BLOB_PREFIX}${key}`;
  };

  const coverUrl = take(entry.book.coverUrl, 'cover');
  const comicPages = entry.book.comicPages?.map((page, index) => ({
    ...page,
    imageUrl: take(page.imageUrl, `comic-${index}`),
  }));

  return {
    id: entry.id,
    savedAt: entry.savedAt || Date.now(),
    book: { ...entry.book, coverUrl, comicPages, isUserImported: true },
    blobs,
  };
}

/** Lo que el merge va a cambiar, contado antes de escribir nada. */
export interface ImportPreview {
  /** Libros que vienen en el archivo. */
  books: number;
  /** Progresos del archivo que ganan por `lastReadAt`, y los que no. */
  progress: { applied: number; kept: number };
  /** Notas nuevas, notas que reemplazan a una del mismo id y las que quedan. */
  notes: { added: number; updated: number; kept: number };
}

/**
 * Cuenta lo que haría `applyBackup` sin tocar nada: los mismos criterios, sobre
 * el estado actual. La pantalla lo muestra y recién después se confirma.
 */
export function previewBackup(archive: BackupArchive, current: BackupState): ImportPreview {
  const { backup } = archive;

  const entries = Object.entries(backup.progress);
  const applied = entries.filter(([bookId, entry]) =>
    progressEntryWins(current.progress[bookId], entry)
  ).length;

  // Los mismos recuentos que produce el merge de las notas al aplicarse.
  const bookmarks = mergeNotesById(current.bookmarks, backup.bookmarks);
  const highlights = mergeNotesById(current.highlights, backup.highlights);

  return {
    books: backup.library.books.length,
    progress: { applied, kept: entries.length - applied },
    notes: {
      added: bookmarks.added + highlights.added,
      updated: bookmarks.updated + highlights.updated,
      kept: bookmarks.kept + highlights.kept,
    },
  };
}

/**
 * Guarda las entradas del archivo sobre las que hay: lo importado gana por id
 * y lo que no viene se conserva. Devuelve cuántas traía el respaldo.
 */
async function writeCatalogEntries(incoming: CatalogEntry[]): Promise<number> {
  if (incoming.length === 0) return 0;
  try {
    const byId = new Map((await loadCatalogEntries()).map((entry) => [entry.id, entry] as const));
    for (const entry of incoming) byId.set(entry.id, entry);
    await saveCatalogEntries([...byId.values()]);
  } catch {
    return 0;
  }
  return incoming.length;
}

export interface ApplyBackupResult {
  summary: ImportSummary;
  progress: Record<string, ReadingProgress>;
  bookmarks: Bookmark[];
  highlights: BookHighlight[];
  collections: LibraryCollectionsState;
  stats: ReadingStatsData;
  settings: ReaderSettings;
  books: BookItem[];
}

/**
 * Aplica un respaldo ya validado sobre lo que hay. No borra nada: los libros,
 * notas y progresos que no vienen en el archivo se conservan. El progreso gana
 * por `lastReadAt`; notas y libros, por id; las colecciones se unen y de las
 * estadísticas se guarda el mayor de cada día.
 */
export async function applyBackup(
  archive: BackupArchive,
  current: BackupState,
  options: ApplyOptions = {}
): Promise<ApplyBackupResult> {
  const { backup, images } = archive;
  const records: StoredBookRecord[] = backup.library.books.map((entry) =>
    backupBookToRecord(entry, images)
  );
  const mergedBookmarks = mergeNotesById(current.bookmarks, backup.bookmarks);
  const mergedHighlights = mergeNotesById(current.highlights, backup.highlights);

  // Si IndexedDB no está disponible, el progreso, las notas y los ajustes
  // igual se recuperan: se pierden los libros, no el resto del respaldo.
  let written = 0;
  let importedBooks: BookItem[] = [];
  try {
    written = await writeStoredBookRecords(records);
    importedBooks = records.map(hydrateBookFromRecord);
  } catch {
    written = 0;
    importedBooks = [];
  }
  // El catálogo es una caché: si el almacenamiento falla se pierde el
  // escaneo, nunca la restauración de lo demás.
  const catalogWritten = await writeCatalogEntries(backup.catalog.entries);

  const collections: LibraryCollectionsState = options.applyCollections
    ? {
        customNames: [
          ...current.collections.customNames,
          ...backup.collections.customNames.filter(
            (name) => !current.collections.customNames.includes(name)
          ),
        ],
        assignments: { ...current.collections.assignments },
      }
    : current.collections;
  if (options.applyCollections) {
    for (const [bookId, names] of Object.entries(backup.collections.assignments)) {
      const existing = collections.assignments[bookId] ?? [];
      collections.assignments[bookId] = [...new Set([...existing, ...names])];
    }
  }

  return {
    summary: {
      books: written,
      catalog: catalogWritten,
      progress: Object.keys(backup.progress).length,
      notes: backup.bookmarks.length + backup.highlights.length,
    },
    progress: mergeProgress(current.progress, backup.progress),
    bookmarks: mergedBookmarks.merged,
    highlights: mergedHighlights.merged,
    collections,
    stats: mergeStats(current.stats, backup.stats),
    settings: options.applySettings
      ? { ...current.settings, ...backup.settings }
      : current.settings,
    books: importedBooks,
  };
}
