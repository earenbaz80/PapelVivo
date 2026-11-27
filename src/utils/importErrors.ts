/**
 * Errores de importación con código estable: la interfaz traduce el código y el
 * importador sólo aporta el detalle técnico. Sin red y sin telemetría: todo se
 * resuelve con el archivo que eligió el usuario.
 */
export type ImportErrorCode =
  | 'too-large'
  | 'not-zip'
  | 'not-epub'
  | 'drm'
  | 'corrupt'
  | 'empty'
  | 'no-text'
  | 'unsupported';

export class ImportError extends Error {
  readonly code: ImportErrorCode;
  /** Dato técnico corto (nombre de la entrada que falló, tamaño real, etc.). */
  readonly detail?: string;

  constructor(code: ImportErrorCode, message: string, detail?: string) {
    super(message);
    this.name = 'ImportError';
    this.code = code;
    this.detail = detail;
  }
}

/** Límites de los importadores ZIP (EPUB/CBZ): se comprueban antes de descomprimir nada. */
export const EPUB_LIMITS = {
  /** Tamaño máximo del archivo tal como está en disco. */
  maxFileBytes: 100 * 1024 * 1024,
  /** Tope de entradas del ZIP (un EPUB normal ronda 200-600). */
  maxEntries: 5000,
  /** Tope de una sola entrada ya descomprimida. */
  maxEntryBytes: 60 * 1024 * 1024,
  /** Tope de la suma declarada de todas las entradas (anti zip-bomb). */
  maxTotalUncompressedBytes: 500 * 1024 * 1024,
} as const;

export type ImportZipKind = 'EPUB' | 'CBZ';

/** Tamaño del archivo tal cual, antes de leerlo o descomprimirlo. */
export function assertImportFileSize(file: File, kind: ImportZipKind): void {
  if (file.size > EPUB_LIMITS.maxFileBytes) {
    throw new ImportError(
      'too-large',
      `El ${kind} pesa ${describeBytes(file.size)} y el límite es ${formatMegabytes(
        EPUB_LIMITS.maxFileBytes
      )} MB. Comprime las imágenes o divide el libro y vuelve a intentarlo.`,
      `file.size=${file.size}`
    );
  }
}

/** Comprueba la firma ZIP sin cargar el archivo completo en memoria. */
export async function hasZipSignature(file: File): Promise<boolean> {
  const header = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return (
    header.length === 4 &&
    header[0] === 0x50 &&
    header[1] === 0x4b &&
    (header[2] === 0x03 || header[2] === 0x05) &&
    (header[3] === 0x04 || header[3] === 0x06)
  );
}

/**
 * Límites del contenedor ZIP compartidos por EPUB y CBZ: cantidad de entradas,
 * tamaño declarado por entrada y suma total antes de extraer contenido.
 */
export function assertZipWithinLimits(
  zip: { files: Record<string, unknown> },
  kind: ImportZipKind
): void {
  const entries = Object.keys(zip.files);
  if (entries.length > EPUB_LIMITS.maxEntries) {
    throw new ImportError(
      'too-large',
      `El ${kind} contiene ${entries.length} archivos y el límite es ${EPUB_LIMITS.maxEntries}. Reduce la cantidad de archivos o usa una edición más liviana.`
    );
  }

  let declaredBytes = 0;
  for (const name of entries) {
    const data = (zip.files[name] as { _data?: { uncompressedSize?: number } })._data;
    const size = data?.uncompressedSize ?? 0;
    if (size > EPUB_LIMITS.maxEntryBytes) {
      throw new ImportError(
        'too-large',
        `Una parte del ${kind} (${name}) pesa ${describeBytes(size)} al descomprimirse y el límite por archivo es ${formatMegabytes(
          EPUB_LIMITS.maxEntryBytes
        )} MB.`,
        name
      );
    }
    declaredBytes += size;
  }

  if (declaredBytes > EPUB_LIMITS.maxTotalUncompressedBytes) {
    throw new ImportError(
      'too-large',
      `El ${kind} ocuparía ${describeBytes(declaredBytes)} al descomprimirse y el límite total es ${formatMegabytes(
        EPUB_LIMITS.maxTotalUncompressedBytes
      )} MB. Reduce las imágenes o divide el archivo.`
    );
  }
}

export function formatMegabytes(bytes: number): string {
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10}`;
}

export function describeBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${formatMegabytes(bytes)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}
