import { useEffect, useState } from 'react';
import type { WindowSizeClass } from '../types/reader';

export interface AdaptiveMetrics {
  width: number;
  height: number;
  sizeClass: WindowSizeClass;
  isLandscape: boolean;
  isTouchDevice: boolean;
  recommendedColumns: 1 | 2;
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

  const isLandscape = width > height;
  const isTouchDevice =
    typeof window !== 'undefined' &&
    ('ontouchstart' in window || navigator.maxTouchPoints > 0);

  // Two-column open-book spread when expanded or medium-landscape tablet
  const recommendedColumns: 1 | 2 =
    width >= 1024 || (width >= 760 && isLandscape) ? 2 : 1;

  return {
    width,
    height,
    sizeClass,
    isLandscape,
    isTouchDevice,
    recommendedColumns,
  };
}

export function useAdaptiveLayout(): AdaptiveMetrics {
  const [metrics, setMetrics] = useState<AdaptiveMetrics>(computeMetrics);

  useEffect(() => {
    let rafId = 0;
    const handleResize = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        setMetrics(computeMetrics());
      });
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  return metrics;
}
