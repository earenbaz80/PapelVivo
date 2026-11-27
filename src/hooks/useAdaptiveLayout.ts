import { useEffect, useState } from 'react';
import type { WindowSizeClass } from '../types/reader';

export interface AdaptiveMetrics {
  width: number;
  height: number;
  sizeClass: WindowSizeClass;
  isTouchDevice: boolean;
}

function computeMetrics(): AdaptiveMetrics {
  const width = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const height = typeof window !== 'undefined' ? window.innerHeight : 800;

  let sizeClass: WindowSizeClass = 'expanded';
  if (width < 600) {
    sizeClass = 'compact';
  } else if (width < 1024) {
    sizeClass = 'medium';
  }

  const isTouchDevice =
    typeof window !== 'undefined' &&
    ('ontouchstart' in window || navigator.maxTouchPoints > 0);

  return {
    width,
    height,
    sizeClass,
    isTouchDevice,
  };
}

/**
 * Medidas de la ventana. No decide columnas: el lector las deriva del canvas que
 * mide con `measureCanvas` (ancho real de la caja de lectura, no de la ventana).
 * La medición se hace en el acto, sin `requestAnimationFrame`: en una pestaña en
 * segundo plano el frame no llega nunca y las medidas se quedaban viejas.
 */
export function useAdaptiveLayout(): AdaptiveMetrics {
  const [metrics, setMetrics] = useState<AdaptiveMetrics>(computeMetrics);

  useEffect(() => {
    const update = () => setMetrics(computeMetrics());

    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return metrics;
}
