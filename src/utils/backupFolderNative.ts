/**
 * Respaldo automático en una carpeta del dispositivo (Android).
 *
 * El WebView no puede escribir en una carpeta elegida con File System Access,
 * así que la carpeta sale del selector del sistema (SAF) a través del mismo
 * plugin `LibraryFolder`, y el archivo lo escribe el lado nativo. Acá sólo se
 * envuelven las llamadas: elegir carpeta, escribir, listar, borrar y avisar.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

export interface BackupFolderRef {
  uri: string;
  name: string;
}

export interface BackupFileRef {
  name: string;
  size: number;
  /** Milisegundos según el proveedor; 0 si no lo informa. */
  modified: number;
}

interface BackupFolderPlugin {
  pickBackupFolder(): Promise<BackupFolderRef | { canceled: true }>;
  writeBackupFile(options: {
    uri: string;
    name: string;
    data: string;
  }): Promise<{ name: string; bytes: number }>;
  listBackupFiles(options: { uri: string }): Promise<{ files: BackupFileRef[] }>;
  deleteBackupFiles(options: { uri: string; names: string[] }): Promise<{ deleted: number }>;
  notifyBackupFailure(options: { title: string; body: string }): Promise<{ posted: boolean }>;
}

const BackupFolder = registerPlugin<BackupFolderPlugin>('LibraryFolder');

/** Android: hay selector de carpetas con permiso de escritura; el navegador no. */
export function supportsAutoBackupFolder(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

/** Elegir la carpeta del respaldo automático; `null` si se canceló. */
export async function pickBackupFolder(): Promise<BackupFolderRef | null> {
  if (!supportsAutoBackupFolder()) return null;
  const result = await BackupFolder.pickBackupFolder();
  return 'canceled' in result ? null : result;
}

export async function writeBackupFile(
  uri: string,
  name: string,
  data: string
): Promise<{ name: string; bytes: number }> {
  return BackupFolder.writeBackupFile({ uri, name, data });
}

/** Archivos de la carpeta, o lista vacía si el proveedor no deja leerla. */
export async function listBackupFiles(uri: string): Promise<BackupFileRef[]> {
  try {
    return (await BackupFolder.listBackupFiles({ uri })).files ?? [];
  } catch {
    return [];
  }
}

export async function deleteBackupFiles(uri: string, names: string[]): Promise<number> {
  if (names.length === 0) return 0;
  try {
    return (await BackupFolder.deleteBackupFiles({ uri, names })).deleted ?? 0;
  } catch {
    return 0;
  }
}

/** Aviso del sistema cuando el respaldo falla: si no se puede, devuelve `false`. */
export async function notifyBackupFailure(title: string, body: string): Promise<boolean> {
  if (!supportsAutoBackupFolder()) return false;
  try {
    return (await BackupFolder.notifyBackupFailure({ title, body })).posted === true;
  } catch {
    return false;
  }
}
