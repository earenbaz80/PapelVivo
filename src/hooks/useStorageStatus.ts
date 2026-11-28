/**
 * Estado del almacenamiento del equipo: si el sistema se compromete a no
 * borrar los datos (`persist`) y cuánto espacio hay usado y disponible
 * (`estimate`). Sirve para mostrarlo en Ajustes y para pedir la persistencia
 * al arrancar, que es lo que evita perder la biblioteca cuando el sistema
 * necesita espacio.
 */
import { useCallback, useEffect, useState } from 'react';

export interface StorageStatus {
  /** El navegador expone `navigator.storage`; si no, no hay nada que informar. */
  supported: boolean;
  /** `null` cuando el navegador no responde o no lo soporta. */
  persisted: boolean | null;
  usage: number | null;
  quota: number | null;
  persist: () => Promise<boolean | null>;
  refresh: () => Promise<void>;
}

function storageApi(): StorageManager | null {
  try {
    if (typeof navigator === 'undefined') return null;
    return navigator.storage ?? null;
  } catch {
    return null;
  }
}

/**
 * Pide la persistencia si todavía no está concedida. No abre diálogos: los
 * navegadores deciden solos, y si dicen que no, la app sigue funcionando.
 */
export async function requestPersistentStorage(): Promise<boolean | null> {
  const storage = storageApi();
  if (!storage?.persist) return null;
  try {
    if (storage.persisted && (await storage.persisted())) return true;
    return await storage.persist();
  } catch {
    return null;
  }
}

/** «12,4 MB» en la unidad que corresponda; `null` si no hay dato. */
export function formatBytes(bytes: number | null, locale = 'es'): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return null;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const decimals = unit === 0 || value >= 100 ? 0 : 1;
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
  return `${formatted} ${units[unit]}`;
}

export function useStorageStatus(): StorageStatus {
  const supported = storageApi() !== null;
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [usage, setUsage] = useState<number | null>(null);
  const [quota, setQuota] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    const storage = storageApi();
    if (!storage) return;
    try {
      if (storage.persisted) setPersisted(await storage.persisted());
      if (storage.estimate) {
        const estimate = await storage.estimate();
        setUsage(typeof estimate.usage === 'number' ? estimate.usage : null);
        setQuota(typeof estimate.quota === 'number' ? estimate.quota : null);
      }
    } catch {
      // Sin datos de espacio: la interfaz dice que no se informa.
    }
  }, []);

  const persist = useCallback(async () => {
    const granted = await requestPersistentStorage();
    if (granted !== null) setPersisted(granted);
    return granted;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { supported, persisted, usage, quota, persist, refresh };
}
