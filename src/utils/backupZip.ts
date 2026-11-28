/**
 * Capa ZIP del respaldo: armar y leer el contenedor. La usan el hilo principal y
 * el worker, así que el resultado tiene que ser el mismo por los dos caminos;
 * la validación del contenido vive en `libraryBackup`.
 */
export type JSZipConstructor = typeof import('jszip');

export const MANIFEST_NAME = 'backup.json';
const IMAGES_DIR = 'images/';

let jsZipPromise: Promise<JSZipConstructor> | null = null;

/** JSZip pesa y no hace falta para leer un libro: se carga bajo demanda. */
export async function loadJSZip(): Promise<JSZipConstructor> {
  if (!jsZipPromise) {
    jsZipPromise = import('jszip').then((mod) => {
      const interop = mod as unknown as { default?: JSZipConstructor };
      return interop.default ?? (mod as unknown as JSZipConstructor);
    });
    jsZipPromise.catch(() => {
      jsZipPromise = null;
    });
  }
  return jsZipPromise;
}

/**
 * Sólo se aceptan imágenes dentro de `images/<libro>/<archivo>`, sin `..` ni
 * barras invertidas: el resto de las entradas del ZIP no se extrae.
 */
export function isSafeImagePath(value: unknown): value is string {
  if (typeof value !== 'string' || !value.startsWith(IMAGES_DIR)) return false;
  const rest = value.slice(IMAGES_DIR.length);
  if (rest.includes('..') || rest.includes('\\')) return false;
  return /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(rest);
}

export interface ZipFileEntry {
  path: string;
  blob: Blob;
}

/** Avance de una tarea larga, en elementos terminados sobre el total. */
export interface ZipProgress {
  done: number;
  total: number;
}

export type ProgressReporter = (progress: ZipProgress) => void;

/** Arma el contenedor: manifiesto más imágenes, sin recomprimir nada. */
export async function buildZip(
  manifest: string,
  files: ZipFileEntry[],
  loadZip: () => Promise<JSZipConstructor> = loadJSZip,
  onProgress?: ProgressReporter
): Promise<ArrayBuffer> {
  const JSZip = await loadZip();
  const zip = new JSZip();
  zip.file(MANIFEST_NAME, manifest, { compression: 'STORE' });
  for (const file of files) {
    zip.file(file.path, file.blob, { compression: 'STORE' });
  }
  // JSZip informa el porcentaje mientras comprime y escribe.
  return zip.generateAsync({ type: 'arraybuffer', compression: 'STORE' }, (metadata) => {
    onProgress?.({ done: Math.round(metadata.percent), total: 100 });
  });
}

export interface ZipContents {
  /** Manifiesto en texto, o `null` si el contenedor no lo trae. */
  manifest: string | null;
  /** Sólo las imágenes válidas; el resto de las entradas se descarta. */
  images: ZipFileEntry[];
  /** Entradas totales del ZIP, para el tope de archivos. */
  entries: number;
}

/** Lee el contenedor: manifiesto y las imágenes, sin tocar el disco. */
export async function readZip(
  data: ArrayBuffer,
  loadZip: () => Promise<JSZipConstructor> = loadJSZip,
  onProgress?: ProgressReporter
): Promise<ZipContents> {
  const JSZip = await loadZip();
  const zip = await JSZip.loadAsync(data);
  const entries = Object.values(zip.files).filter((entry) => !entry.dir);
  const manifestEntry = zip.file(MANIFEST_NAME);
  const manifest = manifestEntry ? await manifestEntry.async('string') : null;
  const pending = entries.filter((entry) => isSafeImagePath(entry.name));
  const images: ZipFileEntry[] = [];
  for (const [index, entry] of pending.entries()) {
    images.push({ path: entry.name, blob: await entry.async('blob') });
    onProgress?.({ done: index + 1, total: pending.length });
  }
  return { manifest, images, entries: entries.length };
}

/**
 * Peticiones del worker. `readFile` manda el archivo tal cual: los `Blob` se
 * clonan por referencia, así que el hilo principal no lo materializa.
 */
export type BackupZipRequest =
  | { id: number; kind: 'build'; manifest: string; files: ZipFileEntry[] }
  | { id: number; kind: 'readFile'; file: Blob }
  | { id: number; kind: 'readBytes'; data: ArrayBuffer };

export type BackupZipResponse =
  | { id: number; kind: 'progress'; done: number; total: number }
  | { id: number; kind: 'built'; data: ArrayBuffer }
  | { id: number; kind: 'read'; contents: ZipContents }
  | { id: number; kind: 'error'; message: string };

/**
 * Resuelve una petición. El worker sólo conecta esto a `postMessage`, y el
 * check lo llama directo para comparar el resultado con el camino sin worker.
 */
export async function runBackupZipRequest(
  request: BackupZipRequest,
  loadZip: () => Promise<JSZipConstructor> = loadJSZip,
  onProgress?: ProgressReporter
): Promise<BackupZipResponse> {
  try {
    if (request.kind === 'build') {
      return {
        id: request.id,
        kind: 'built',
        data: await buildZip(request.manifest, request.files, loadZip, onProgress),
      };
    }
    const data =
      request.kind === 'readFile' ? await request.file.arrayBuffer() : request.data;
    return {
      id: request.id,
      kind: 'read',
      contents: await readZip(data, loadZip, onProgress),
    };
  } catch (error) {
    return {
      id: request.id,
      kind: 'error',
      message: error instanceof Error ? error.message : String(error),
    };
  }
}
