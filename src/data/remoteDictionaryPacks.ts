import type { DictionaryCode } from '../types/reader';
import type { DownloadedPackRecord, PackEntries } from './dictionaryCatalog';
import { normalizeWordKey } from './offlineDictionaries';

/**
 * Packs de vocabulario real (Wikcionario, CC BY-SA 4.0).
 *
 * No viajan en el bundle: el archivo se pide por HTTP la primera vez que el
 * usuario lo instala y después queda en el almacenamiento local. Así el arranque
 * offline no carga léxico que nadie pidió.
 */
export interface RemotePackMeta {
  id: string;
  lang: DictionaryCode;
  title: string;
  subtitle: string;
  entryCount: number;
  bytes: number;
  url: string;
  license: string;
  attribution: string;
}

const DOWNLOAD_TIMEOUT_MS = 20000;

export function formatPackSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function downloadRemotePack(meta: RemotePackMeta): Promise<DownloadedPackRecord> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);

  try {
    const response = await fetch(`${import.meta.env.BASE_URL}${meta.url}`, {
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`El pack no está disponible (HTTP ${response.status}).`);
    }

    const raw: unknown = await response.json();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('El pack descargado no tiene el formato esperado.');
    }

    const entries: PackEntries = {};
    for (const [word, value] of Object.entries(raw as Record<string, unknown>)) {
      const key = normalizeWordKey(word);
      if (!key || !value || typeof value !== 'object') continue;
      const record = value as {
        pos?: unknown;
        phonetic?: unknown;
        definitions?: unknown;
        sourceLabel?: unknown;
      };
      const definitions = Array.isArray(record.definitions)
        ? record.definitions.filter(
            (definition): definition is string =>
              typeof definition === 'string' && definition.trim().length > 0
          )
        : [];
      if (definitions.length === 0) continue;
      entries[key] = {
        pos: typeof record.pos === 'string' ? record.pos : 'léxico',
        ...(typeof record.phonetic === 'string' ? { phonetic: record.phonetic } : {}),
        definitions,
        sourceLabel:
          typeof record.sourceLabel === 'string' ? record.sourceLabel : meta.attribution,
      };
    }

    if (Object.keys(entries).length === 0) {
      throw new Error('El pack llegó vacío. Prueba de nuevo más tarde.');
    }

    return {
      id: meta.id,
      lang: meta.lang,
      title: meta.title,
      installedAt: new Date().toISOString(),
      entries,
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('La descarga tardó demasiado. Revisá la conexión e intentá otra vez.');
    }
    if (error instanceof TypeError) {
      throw new Error(
        'No hay conexión para descargar el pack. Se baja una sola vez y queda guardado en el dispositivo.'
      );
    }
    throw error instanceof Error ? error : new Error('No se pudo descargar el pack.');
  } finally {
    clearTimeout(timer);
  }
}
