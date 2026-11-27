type HapticKind =
  | 'tap'
  | 'pageTurn'
  | 'toggle'
  | 'longPress'
  | 'success'
  | 'boundary'
  | 'sliderTick';

const PATTERNS: Record<HapticKind, number | number[]> = {
  tap: 10,
  pageTurn: 14,
  toggle: [12, 24, 18],
  longPress: 22,
  success: [12, 30, 20],
  boundary: [18, 25, 18],
  sliderTick: 6,
};

let lastSliderTickAt = 0;

export function isHapticsSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function'
  );
}

export function triggerHaptic(kind: HapticKind, enabled: boolean = true): void {
  if (!enabled || !isHapticsSupported()) return;

  if (kind === 'sliderTick') {
    const now = Date.now();
    if (now - lastSliderTickAt < 45) return;
    lastSliderTickAt = now;
  }

  try {
    navigator.vibrate(PATTERNS[kind]);
  } catch {
    // Ignore vibration errors in restricted contexts
  }
}
