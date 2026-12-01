let lastTickTime = 0;

export function hapticTap(): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(12);
    } catch {
      // Ignore if vibration is blocked by browser policy
    }
  }
}

export function hapticSliderTick(): void {
  const now = performance.now();
  if (now - lastTickTime < 45) return;
  lastTickTime = now;
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(6);
    } catch {
      // Ignore
    }
  }
}

export function hapticConfirm(): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([14, 24, 20]);
    } catch {
      // Ignore
    }
  }
}
