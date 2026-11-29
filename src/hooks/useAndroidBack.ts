import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { closeOpenDialog, runBackHandlers } from '../utils/backGesture';

/**
 * Escucha el gesto de volver del teléfono. Primero cierra el diálogo abierto,
 * después lo que haya en la pila (lector, política de privacidad) y, si no hay
 * nada que cerrar, deja la app en segundo plano en vez de matarla.
 */
export function useAndroidBack(): void {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let unmounted = false;
    let remove: (() => void) | undefined;

    void import('@capacitor/app')
      .then(async ({ App }) => {
        const listener = await App.addListener('backButton', () => {
          if (closeOpenDialog()) return;
          if (runBackHandlers()) return;
          void App.minimizeApp();
        });
        const off = () => {
          void listener.remove();
        };
        if (unmounted) off();
        else remove = off;
      })
      .catch(() => undefined);

    return () => {
      unmounted = true;
      remove?.();
    };
  }, []);
}
