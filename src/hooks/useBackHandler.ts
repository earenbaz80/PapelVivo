import { useEffect, useRef } from 'react';
import { pushBackHandler, type BackHandler } from '../utils/backGesture';

/**
 * Atiende el gesto de volver mientras `enabled` sea cierto. El manejador se
 * guarda en un ref: las flechas nuevas de cada render no reordenan la pila.
 */
export function useBackHandler(handler: BackHandler, enabled = true): void {
  const ref = useRef(handler);
  ref.current = handler;

  useEffect(() => {
    if (!enabled) return;
    return pushBackHandler(() => ref.current());
  }, [enabled]);
}
