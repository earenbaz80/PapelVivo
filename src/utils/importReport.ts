/**
 * Último resultado de importación, guardado para la pantalla de diagnóstico.
 *
 * En el teléfono no hay consola ni adb a mano: si una relectura de carpeta no
 * trae lo que debería, lo primero que se pregunta es cuántos entraron, cuántos
 * quedaron sin cambios y qué motivo tuvo cada fallo. Eso es lo que queda
 * apuntado acá, con la hora, para mirarlo desde la app.
 *
 * Es un registro de lectura: no decide nada. Si `localStorage` no está (modo
 * privado, cuota llena) el diagnóstico simplemente muestra el anterior o nada.
 */

import type {ImportFailure} from './libraryFolderNative';

export interface ImportReport {
  /** Cuándo terminó la importación, en milisegundos. */
  at: number;
  /** De dónde vinieron los libros. */
  kind: 'folder' | 'files' | 'open-with';
  /** Nombre de la carpeta o del archivo que llegó de otra app. */
  source: string;
  imported: number;
  unchanged: number;
  failures: ImportFailure[];
}

const STORAGE_KEY = 'papelvivo_import_report_v1';

/** Deja apuntado el resultado; `at` lo pone acá salvo que venga ya calculado. */
export function saveImportReport(
  report: Omit<ImportReport, 'at'> & {at?: number}
): void {
  try {
    const payload: ImportReport = {
      at: report.at ?? Date.now(),
      kind: report.kind,
      source: report.source,
      imported: report.imported,
      unchanged: report.unchanged,
      failures: report.failures,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Sin almacenamiento queda el registro anterior: no se pierde nada más.
  }
}

/** El último resultado guardado, o `null` si nunca se importó nada. */
export function loadImportReport(): ImportReport | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ImportReport> | null;
    if (!parsed || typeof parsed.at !== 'number') return null;
    const kind =
      parsed.kind === 'folder' || parsed.kind === 'files' || parsed.kind === 'open-with'
        ? parsed.kind
        : 'folder';
    return {
      at: parsed.at,
      kind,
      source: typeof parsed.source === 'string' ? parsed.source : '',
      imported: typeof parsed.imported === 'number' ? parsed.imported : 0,
      unchanged: typeof parsed.unchanged === 'number' ? parsed.unchanged : 0,
      failures: Array.isArray(parsed.failures) ? parsed.failures : [],
    };
  } catch {
    return null;
  }
}
