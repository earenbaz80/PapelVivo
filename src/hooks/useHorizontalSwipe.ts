import { useRef, useState } from 'react';
import type { TouchEvent } from 'react';

const SWIPE_INTENT_PX = 12;
const SWIPE_NAV_PX = 44;
const CLICK_GUARD_MS = 350;

interface UseHorizontalSwipeOptions {
  canMove: boolean;
  onSwipe: (direction: -1 | 1) => void;
}

interface Gesture {
  startX: number;
  startY: number;
  horizontal: boolean;
}

interface HorizontalSwipeHandlers {
  onTouchStart: (event: TouchEvent<HTMLElement>) => void;
  onTouchMove: (event: TouchEvent<HTMLElement>) => void;
  onTouchEnd: (event: TouchEvent<HTMLElement>) => void;
  onTouchCancel: () => void;
}

interface UseHorizontalSwipeResult {
  offset: number;
  handlers: HorizontalSwipeHandlers;
  isClickSuppressed: () => boolean;
}

/**
 * Gesto horizontal para carruseles táctiles. Sólo reclama el eje horizontal
 * cuando el movimiento supera la intención mínima; el desplazamiento vertical
 * queda para el scroll nativo. El click posterior a un swipe se ignora durante
 * un breve intervalo para no abrir una tarjeta por accidente.
 */
export function useHorizontalSwipe({
  canMove,
  onSwipe,
}: UseHorizontalSwipeOptions): UseHorizontalSwipeResult {
  const [offset, setOffset] = useState(0);
  const gestureRef = useRef<Gesture | null>(null);
  const suppressClickUntilRef = useRef(0);

  const suppressClick = () => {
    suppressClickUntilRef.current = Date.now() + CLICK_GUARD_MS;
  };

  const resetGesture = () => {
    gestureRef.current = null;
    setOffset(0);
  };

  const handleTouchStart = (event: TouchEvent<HTMLElement>) => {
    if (event.touches.length !== 1) {
      resetGesture();
      return;
    }
    const touch = event.touches[0];
    gestureRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      horizontal: false,
    };
    setOffset(0);
  };

  const handleTouchMove = (event: TouchEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || event.touches.length !== 1) return;

    const touch = event.touches[0];
    const dx = touch.clientX - gesture.startX;
    const dy = touch.clientY - gesture.startY;

    if (!gesture.horizontal) {
      if (Math.abs(dx) < SWIPE_INTENT_PX || Math.abs(dx) <= Math.abs(dy)) return;
      gesture.horizontal = true;
      suppressClick();
    }

    setOffset(canMove ? dx : 0);
  };

  const handleTouchEnd = (event: TouchEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    gestureRef.current = null;
    if (!gesture) {
      setOffset(0);
      return;
    }

    const touch = event.changedTouches[0];
    const dx = touch ? touch.clientX - gesture.startX : 0;
    const dy = touch ? touch.clientY - gesture.startY : 0;
    const wasHorizontalSwipe =
      gesture.horizontal ||
      (Math.abs(dx) >= SWIPE_INTENT_PX && Math.abs(dx) > Math.abs(dy));

    if (wasHorizontalSwipe) {
      suppressClick();
      if (canMove && Math.abs(dx) >= SWIPE_NAV_PX) {
        onSwipe(dx < 0 ? 1 : -1);
      }
    }

    setOffset(0);
  };

  const handleTouchCancel = () => {
    if (gestureRef.current?.horizontal) suppressClick();
    resetGesture();
  };

  return {
    offset,
    handlers: {
      onTouchStart: handleTouchStart,
      onTouchMove: handleTouchMove,
      onTouchEnd: handleTouchEnd,
      onTouchCancel: handleTouchCancel,
    },
    isClickSuppressed: () => Date.now() < suppressClickUntilRef.current,
  };
}
