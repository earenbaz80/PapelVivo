/**
 * Respaldo completo de la biblioteca: libros importados, progreso, notas
 * (marcadores y subrayados), colecciones, estadísticas y ajustes.
 *
 * El archivo es JSON con un encabezado versionado:
 *
 *   { "format": "papelvivo-backup", "formatVersion": 1, "exportedAt": "…", … }
 *
 * Al importar se valida antes de tocar nada: si el archivo no es un respaldo,
 * trae una versión más nueva o alguna sección tiene la forma equivocada, se
 * devuelven los motivos y no se escribe en disco. Los libros del catálogo
 * incluido no viajan: vienen con la app y se identifican por id.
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

export const BACKUP_FORMAT = 'papelvivo-backup';
export const BACKUP_VERSION = 1;
/** Techo del archivo que se acepta al importar (200 MiB de JSON). */
export const MAX_BACKUP_BYTES = 200 * 1024 * 1024;
const MAX_BOOKS = 5000;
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

/** Lo que se aplicó al importar, para contarlo en la interfaz. */
export interface ImportSummary {
  books: number;
  progress: number;
  notes: number;
}

export type BackupValidation =
  | { ok: true; backup: BackupPayload }
  | { ok: false; errors: string[] };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const isString = (value: unknown): value is string => typeof value === 'string';

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('No se pudo leer la imagen'));
    reader.readAsDataURL(blob);
  });
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob | null> {
  try {
    const response = await fetch(dataUrl);
    if (!response.ok) return null;
    return await response.blob();
  } catch {
    return null;
  }
}

const BLOB_PREFIX = 'idb-blob://';

/**
 * Un registro de IndexedDB tal como viaja en el respaldo: las imágenes que
 * apuntaban a blobs guardados se convierten a `data:` para que el archivo se
 * baste solo, sin depender de la base del equipo de origen.
 */
async function recordToBackupBook(record: StoredBookRecord): Promise<BackupBook> {
  const blobs = record.blobs ?? {};
  const entries = Object.entries(blobs).filter(([, blob]) => blob instanceof Blob);
  const dataUrls = new Map<string, string>();
  for (const [key, blob] of entries) {
    try {
      dataUrls.set(key, await blobToDataUrl(blob));
    } catch {
      // Una imagen ilegible no invalida el respaldo: queda sin ella.
    }
  }

  const resolve = (value: string | undefined): string | undefined => {
    if (!value?.startsWith(BLOB_PREFIX)) return value;
    const dataUrl = dataUrls.get(value.slice(BLOB_PREFIX.length));
    return dataUrl ?? '';
  };

  return {
    id: record.id,
    savedAt: record.savedAt ?? 0,
    book: {
      ...record.book,
      coverUrl: resolve(record.book.coverUrl) ?? '',
      comicPages: record.book.comicPages?.map((page) => ({
        ...page,
        imageUrl: resolve(page.imageUrl) ?? '',
      })),
    },
  };
}

/** Registro listo para IndexedDB: deshace la conversión a `data:`. */
async function backupBookToRecord(entry: BackupBook): Promise<StoredBookRecord> {
  const blobs: Record<string, Blob> = {};
  let coverUrl = entry.book.coverUrl;

  if (coverUrl?.startsWith('data:')) {
    const blob = await dataUrlToBlob(coverUrl);
    if (blob) {
      blobs.cover = blob;
      coverUrl = `${BLOB_PREFIX}cover`;
    }
  }

  const comicPages = entry.book.comicPages
    ? await Promise.all(
        entry.book.comicPages.map(async (page, index) => {
          if (!page.imageUrl.startsWith('data:')) return page;
          const blob = await dataUrlToBlob(page.imageUrl);
          if (!blob) return page;
          const key = `comic-${index}`;
          blobs[key] = blob;
          return { ...page, imageUrl: `${BLOB_PREFIX}${key}` };
        })
      )
    : undefined;

  return {
    id: entry.id,
    savedAt: entry.savedAt || Date.now(),
    book: { ...entry.book, coverUrl, comicPages, isUserImported: true },
    blobs,
  };
}

export function backupFileName(date = new Date()): string {
  const stamp = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(
    date.getDate()
  ).padStart(2, '0')}`;
  return `papelvivo-respaldo-${stamp}.json`;
}

/** Arma el objeto del respaldo con lo que hay ahora en el equipo. */
export async function buildBackup(state: BackupState): Promise<BackupPayload> {
  const records = await readStoredBookRecords();
  const books: BackupBook[] = [];
  for (const record of records) books.push(await recordToBackupBook(record));

  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion: state.appVersion,
    library: { books },
    progress: state.progress,
    bookmarks: state.bookmarks,
    highlights: state.highlights,
    collections: state.collections,
    stats: state.stats,
    settings: state.settings,
  };
}

export function serializeBackup(backup: BackupPayload): string {
  return `${JSON.stringify(backup, null, 2)}\n`;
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
      lastReadAt: isFiniteNumber(raw.lastReadAt) ? raw.lastReadAt : Date.now(),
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
      color: isString(raw.color) && HIGHLIGHT_COLORS.has(raw.color) ? (raw.color as BookHighlight['color']) : 'amber',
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

function validateBooks(value: unknown, errors: string[]): BackupBook[] {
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
    books.push({
      id: raw.id,
      savedAt: isFiniteNumber(raw.savedAt) ? raw.savedAt : 0,
      book: { ...book, id: raw.id, isUserImported: true },
    });
  }
  return books;
}

/** Valida el texto de un archivo; no escribe nada. */
export function validateBackup(text: string): BackupValidation {
  if (text.length > MAX_BACKUP_BYTES) {
    return { ok: false, errors: [`el archivo pasa de ${Math.round(MAX_BACKUP_BYTES / 1024 / 1024)} MiB`] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['no es JSON'] };
  }
  if (!isObject(parsed)) return { ok: false, errors: ['no es un objeto JSON'] };
  if (parsed.format !== BACKUP_FORMAT) {
    return { ok: false, errors: ['el encabezado «format» no es de PapelVivo'] };
  }
  if (!isFiniteNumber(parsed.formatVersion) || !Number.isInteger(parsed.formatVersion)) {
    return { ok: false, errors: ['«formatVersion» no es un entero'] };
  }
  if (parsed.formatVersion < 1) {
    return { ok: false, errors: ['«formatVersion» no es válida'] };
  }
  if (parsed.formatVersion > BACKUP_VERSION) {
    return {
      ok: false,
      errors: [`el respaldo es de una versión más nueva (${parsed.formatVersion}); esta app lee hasta ${BACKUP_VERSION})`],
    };
  }

  const errors: string[] = [];
  const library = isObject(parsed.library) ? parsed.library : {};
  const books = validateBooks(library.books, errors);
  const progress = validateProgress(parsed.progress, errors);
  const bookmarks = validateBookmarks(parsed.bookmarks, errors);
  const highlights = validateHighlights(parsed.highlights, errors);
  const collections = validateCollections(parsed.collections, errors);
  const stats = validateStats(parsed.stats, errors);
  const settings = validateSettings(parsed.settings);

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    backup: {
      format: BACKUP_FORMAT,
      formatVersion: parsed.formatVersion,
      exportedAt: isString(parsed.exportedAt) ? parsed.exportedAt : '',
      appVersion: isString(parsed.appVersion) ? parsed.appVersion : undefined,
      library: { books },
      progress,
      bookmarks,
      highlights,
      collections,
      stats: stats ?? { dailyGoalMinutes: 30, logs: {}, monthlyHistory: [] },
      settings,
    },
  };
}

/** Junta dos listas por id: lo importado pisa lo que ya estaba con ese id. */
function mergeById<T extends { id: string }>(current: T[], incoming: T[]): T[] {
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) byId.set(item.id, item);
  return [...byId.values()];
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
 * notas y progresos que no vienen en el archivo se conservan, y lo importado
 * gana cuando comparte id. Devuelve el estado nuevo para que la app lo fije.
 */
export async function applyBackup(
  backup: BackupPayload,
  current: BackupState
): Promise<ApplyBackupResult> {
  const records: StoredBookRecord[] = [];
  for (const entry of backup.library.books) records.push(await backupBookToRecord(entry));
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

  const collections: LibraryCollectionsState = {
    customNames: [
      ...current.collections.customNames,
      ...backup.collections.customNames.filter(
        (name) => !current.collections.customNames.includes(name)
      ),
    ],
    assignments: { ...current.collections.assignments },
  };
  for (const [bookId, names] of Object.entries(backup.collections.assignments)) {
    const existing = collections.assignments[bookId] ?? [];
    collections.assignments[bookId] = [...new Set([...existing, ...names])];
  }

  const progress = { ...current.progress, ...backup.progress };
  const bookmarks = mergeById(current.bookmarks, backup.bookmarks);
  const highlights = mergeById(current.highlights, backup.highlights);
  const stats = mergeStats(current.stats, backup.stats);
  const settings: ReaderSettings = { ...current.settings, ...backup.settings };

  return {
    summary: {
      books: written,
      progress: Object.keys(backup.progress).length,
      notes: backup.bookmarks.length + backup.highlights.length,
    },
    progress,
    bookmarks,
    highlights,
    collections,
    stats,
    settings,
    books: importedBooks,
  };
}
