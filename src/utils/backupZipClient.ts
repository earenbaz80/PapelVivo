/**
 * Cliente del worker del respaldo, con vuelta al camino directo: si el
 * navegador no tiene workers de módulo —o el worker falla— se arma y se lee el
 * ZIP en el hilo principal, como antes.
 */
import {
  buildZip,
  readZip,
  type BackupZipRequest,
  type BackupZipResponse,
  type ProgressReporter,
  type ZipContents,
  type ZipFileEntry,
} from './backupZip';

let worker: Worker | null = null;
let workerBroken = false;
let nextId = 1;
const pending = new Map<
  number,
  {
    resolve: (response: BackupZipResponse) => void;
    reject: (error: Error) => void;
    onProgress?: ProgressReporter;
  }
>();

function rejectPending(error: Error) {
  for (const { reject } of pending.values()) reject(error);
  pending.clear();
}

/**
 * Fuera del navegador no hay workers de módulo que sirvan: Bun expone `Worker`
 * pero para sus propios hilos, así que ahí se usa el camino directo.
 */
function workersSupported(): boolean {
  return typeof window !== 'undefined' && typeof Worker !== 'undefined';
}

function getWorker(): Worker | null {
  if (worker) return worker;
  if (workerBroken || !workersSupported()) return null;
  try {
    const created = new Worker(new URL('../workers/backupZip.worker.ts', import.meta.url), {
      type: 'module',
    });
    created.onmessage = (event: MessageEvent<BackupZipResponse>) => {
      const response = event.data;
      const waiting = pending.get(response.id);
      if (!waiting) return;
      if (response.kind === 'progress') {
        waiting.onProgress?.({ done: response.done, total: response.total });
        return;
      }
      pending.delete(response.id);
      if (response.kind === 'error') waiting.reject(new Error(response.message));
      else waiting.resolve(response);
    };
    created.onerror = () => {
      workerBroken = true;
      worker = null;
      rejectPending(new Error('el worker del respaldo falló'));
    };
    worker = created;
    return created;
  } catch {
    workerBroken = true;
    return null;
  }
}

function send(
  target: Worker,
  request: BackupZipRequest,
  onProgress?: ProgressReporter
): Promise<BackupZipResponse> {
  return new Promise((resolve, reject) => {
    pending.set(request.id, { resolve, reject, onProgress });
    try {
      target.postMessage(request);
    } catch (error) {
      pending.delete(request.id);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/**
 * Arma el ZIP fuera del hilo principal. El resultado vuelve transferido, sin
 * copia; el `Blob` final lo crea quien llama.
 */
export async function assembleBackupZip(
  manifest: string,
  files: ZipFileEntry[],
  onProgress?: ProgressReporter
): Promise<ArrayBuffer> {
  const target = getWorker();
  if (!target) return buildZip(manifest, files, undefined, onProgress);
  try {
    const response = await send(target, { id: nextId++, kind: 'build', manifest, files }, onProgress);
    if (response.kind === 'built') return response.data;
    throw new Error('respuesta inesperada del worker');
  } catch {
    // Una vez que falla no se vuelve a intentar en esta sesión.
    workerBroken = true;
    worker = null;
    rejectPending(new Error('el worker del respaldo falló'));
    return buildZip(manifest, files, undefined, onProgress);
  }
}

/**
 * Lee el ZIP del archivo elegido. Al worker se le pasa el `Blob` tal cual: se
 * clona por referencia, así que el hilo principal nunca lo pasa a memoria.
 */
export async function readBackupZip(
  file: Blob,
  onProgress?: ProgressReporter
): Promise<ZipContents> {
  const target = getWorker();
  if (!target) return readZip(await file.arrayBuffer(), undefined, onProgress);
  try {
    const response = await send(target, { id: nextId++, kind: 'readFile', file }, onProgress);
    if (response.kind === 'read') return response.contents;
    throw new Error('respuesta inesperada del worker');
  } catch {
    workerBroken = true;
    worker = null;
    rejectPending(new Error('el worker del respaldo falló'));
    return readZip(await file.arrayBuffer(), undefined, onProgress);
  }
}

/** Sólo para la interfaz y las pruebas: dice si hay worker disponible. */
export function backupZipWorkerAvailable(): boolean {
  return workersSupported() && !workerBroken;
}
