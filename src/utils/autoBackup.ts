/**
 * Respaldo automático a una carpeta elegida.
 *
 * Se corre una vez por día hábil de la app (al abrir la biblioteca), escribe un
 * `.pvbackup` de datos —kilobytes— en la carpeta elegida con SAF y deja los
 * últimos `keep` archivos: los más viejos se borran. Si algo falla, no se
 * reintenta en cada apertura y queda el motivo guardado, además del aviso del
 * sistema.
 *
 * La rotación se decide acá, sobre los nombres, y no en el lado nativo: los
 * nombres llevan la fecha y la hora (`papelvivo-respaldo-AAAAMMDD-HHmmss`), así
 * que ordenarlos como texto ya es ordenarlos en el tiempo.
 */
import type { BackupState } from './libraryBackup';
import { exportBackup } from './libraryBackup';
import {
  deleteBackupFiles,
  listBackupFiles,
  notifyBackupFailure,
  supportsAutoBackupFolder,
  writeBackupFile,
  type BackupFolderRef,
} from './backupFolderNative';

/** Cuántos respaldos se conservan por defecto. */
export const AUTO_BACKUP_KEEP = 5;
/** Un respaldo por día alcanza; abrir la app diez veces no escribe diez veces. */
export const AUTO_BACKUP_INTERVAL_MS = 20 * 60 * 60 * 1000;

const STORAGE_KEY = 'papelvivo_auto_backup_v1';
const FILE_PATTERN = /^papelvivo-respaldo-\d{8}-\d{6}\.pvbackup$/;

export interface AutoBackupSettings {
  enabled: boolean;
  folder: BackupFolderRef | null;
  /** Cuántos archivos se conservan, contando el recién escrito. */
  keep: number;
  /** Último respaldo exitoso. */
  lastRunAt: number;
  /** Último intento, salga bien o mal: evita reintentar en cada apertura. */
  lastAttemptAt: number;
  lastFileName: string;
  lastError: string | null;
}

export type AutoBackupStatus = 'done' | 'failed' | 'skipped';

export interface AutoBackupResult {
  status: AutoBackupStatus;
  fileName?: string;
  /** Motivo del fallo, para mostrarlo tal cual. */
  reason?: string;
  deleted?: number;
  notified?: boolean;
}

export function defaultAutoBackupSettings(): AutoBackupSettings {
  return {
    enabled: false,
    folder: null,
    keep: AUTO_BACKUP_KEEP,
    lastRunAt: 0,
    lastAttemptAt: 0,
    lastFileName: '',
    lastError: null,
  };
}

export function loadAutoBackupSettings(): AutoBackupSettings {
  const fallback = defaultAutoBackupSettings();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<AutoBackupSettings>;
    const folder = parsed.folder;
    const valid =
      folder && typeof folder.uri === 'string' && folder.uri !== '' &&
      typeof folder.name === 'string';
    return {
      enabled: parsed.enabled === true,
      folder: valid ? { uri: folder!.uri, name: folder!.name } : null,
      keep:
        typeof parsed.keep === 'number' && parsed.keep >= 1
          ? Math.floor(parsed.keep)
          : fallback.keep,
      lastRunAt: typeof parsed.lastRunAt === 'number' ? parsed.lastRunAt : 0,
      lastAttemptAt: typeof parsed.lastAttemptAt === 'number' ? parsed.lastAttemptAt : 0,
      lastFileName: typeof parsed.lastFileName === 'string' ? parsed.lastFileName : '',
      lastError: typeof parsed.lastError === 'string' ? parsed.lastError : null,
    };
  } catch {
    return fallback;
  }
}

export function saveAutoBackupSettings(
  patch: Partial<AutoBackupSettings>
): AutoBackupSettings {
  const next = { ...loadAutoBackupSettings(), ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Sin almacenamiento el ajuste dura la sesión; el respaldo manual sigue.
  }
  return next;
}

const two = (value: number): string => String(value).padStart(2, '0');

/** Nombre con fecha y hora: dos respaldos del mismo día no se pisan. */
export function autoBackupFileName(date = new Date()): string {
  const stamp = `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(
    date.getHours()
  )}${two(date.getMinutes())}${two(date.getSeconds())}`;
  return `papelvivo-respaldo-${stamp}.pvbackup`;
}

export function autoBackupDue(settings: AutoBackupSettings, now = Date.now()): boolean {
  if (!settings.enabled || !settings.folder) return false;
  const last = Math.max(settings.lastRunAt, settings.lastAttemptAt);
  return now - last >= AUTO_BACKUP_INTERVAL_MS;
}

/** Archivos que sobran: se quedan los `keep` más nuevos y el resto se borra. */
export function filesToDelete(files: Array<{ name: string }>, keep: number): string[] {
  const limit = Math.max(1, Math.floor(keep));
  const ours = files
    .filter((file) => FILE_PATTERN.test(file.name))
    .map((file) => file.name)
    .sort((a, b) => a.localeCompare(b));
  return ours.slice(0, Math.max(0, ours.length - limit));
}

const BASE64_CHUNK = 0x8000;

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let index = 0; index < bytes.length; index += BASE64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(index, index + BASE64_CHUNK));
  }
  return btoa(binary);
}

export interface AutoBackupOptions {
  /** Corre aunque no toque por horario (botón «Respaldar ahora»). */
  force?: boolean;
  now?: number;
  /** Textos del aviso del sistema, en el idioma de la app. */
  notify: { title: string; body: (reason: string) => string };
}

/**
 * Escribe el respaldo de datos en la carpeta elegida y rota los viejos. Nunca
 * lanza: el resultado dice si salió, si se salteó o por qué falló.
 */
export async function runAutoBackup(
  state: BackupState,
  options: AutoBackupOptions
): Promise<AutoBackupResult> {
  const settings = loadAutoBackupSettings();
  if (!settings.folder) return { status: 'skipped' };
  if (!settings.enabled && !options.force) return { status: 'skipped' };
  if (!supportsAutoBackupFolder()) return { status: 'skipped' };

  const now = options.now ?? Date.now();
  if (!options.force && !autoBackupDue(settings, now)) return { status: 'skipped' };

  try {
    const { blob } = await exportBackup(state, { includeBooks: false });
    const name = autoBackupFileName(new Date(now));
    const written = await writeBackupFile(settings.folder.uri, name, await blobToBase64(blob));
    const doomed = filesToDelete(await listBackupFiles(settings.folder.uri), settings.keep);
    if (doomed.length > 0) await deleteBackupFiles(settings.folder.uri, doomed);
    saveAutoBackupSettings({
      lastRunAt: now,
      lastAttemptAt: now,
      lastFileName: written.name,
      lastError: null,
    });
    return { status: 'done', fileName: written.name, deleted: doomed.length };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    saveAutoBackupSettings({ lastAttemptAt: now, lastError: reason });
    const notified = await notifyBackupFailure(options.notify.title, options.notify.body(reason));
    return { status: 'failed', reason, notified };
  }
}
