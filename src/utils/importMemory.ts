/**
 * Guarda de memoria para abrir libros.
 *
 * El WebView arma el libro entero en memoria: el ZIP comprimido, lo que se
 * descomprime y, en los cómics, un blob por página. Un archivo de cientos de MB
 * puede pasarse de esa cuenta y el proceso muere sin decir nada. Acá no hay un
 * tope fijo de bytes —eso rechazaría libros que sí entran—: se compara el peso
 * del archivo con la memoria que el motor declara tener disponible.
 *
 * `performance.memory` es de Chromium y está en el WebView de Android; en otros
 * motores no existe. Si no está, no hay guarda: es mejor intentar abrir el libro
 * que bloquearlo por una suposición.
 */
import { ImportError, describeBytes } from './importErrors';

export type ImportMemoryKind = 'EPUB' | 'CBZ' | 'FB2' | 'PDF';

/**
 * Cuántas veces el archivo queda copiado en memoria mientras se abre: el
 * comprimido más lo descomprimido, y el texto pasa además por el DOM.
 */
const PEAK_MULTIPLIER: Record<ImportMemoryKind, number> = {
  EPUB: 3,
  CBZ: 3,
  FB2: 2,
  PDF: 2,
};

/**
 * Del heap declarado se deja un margen: el resto lo necesitan la interfaz, las
 * fuentes y el propio motor, y ahí no se puede entrar.
 */
const USABLE_SHARE = 0.8;

interface HeapInfo {
  limitBytes: number;
  usedBytes: number;
}

function heapInfo(): HeapInfo | null {
  const memory = (
    globalThis.performance as Performance & {
      memory?: { jsHeapSizeLimit?: number; usedJSHeapSize?: number };
    }
  )?.memory;
  const limitBytes = memory?.jsHeapSizeLimit ?? 0;
  if (!(limitBytes > 0)) return null;
  return { limitBytes, usedBytes: memory?.usedJSHeapSize ?? 0 };
}

/** Memoria que la app puede pedir ahora mismo, o `null` si el motor no la declara. */
export function availableMemoryBytes(): number | null {
  const heap = heapInfo();
  if (!heap) return null;
  const free = heap.limitBytes - heap.usedBytes;
  return Math.max(0, Math.round(free * USABLE_SHARE));
}

/** Lo que se estima que ocupa abrir un archivo de `bytes` de ese tipo. */
export function estimatedPeakBytes(bytes: number, kind: ImportMemoryKind): number {
  return Math.round(bytes * PEAK_MULTIPLIER[kind]);
}

/**
 * Rechaza el archivo antes de descomprimir nada si no entra en la memoria
 * disponible. El mensaje lleva tres números —lo que pesa, lo que necesita y lo
 * que hay— para que la persona decida qué hacer.
 */
export function assertFitsMemory(bytes: number, kind: ImportMemoryKind): void {
  const available = availableMemoryBytes();
  if (available === null) return;
  const needed = estimatedPeakBytes(bytes, kind);
  if (needed <= available) return;
  throw new ImportError(
    'memory',
    `Abrir este ${kind} de ${describeBytes(bytes)} necesita unos ${describeBytes(
      needed
    )} de memoria y hay ${describeBytes(available)} disponibles.`,
    `file.size=${bytes} peak=${needed} available=${available}`,
    {
      size: describeBytes(bytes),
      needed: describeBytes(needed),
      limit: describeBytes(available),
    }
  );
}
