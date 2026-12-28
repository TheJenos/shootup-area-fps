import { settings } from './settings';
import { TOUCH } from './device';
import { rumble } from './gamepad';

/* Small comforts on phones: a buzz when it matters (in a controller too), and a screen that doesn't go dark mid-match. */

/** Whether this device can buzz (no iPhone browser can) */
export const CAN_VIBRATE = TOUCH && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

/** ms of buzzing (and pauses between) */
export const BUZZ = { hurt: 35, kill: [25, 40, 25], death: 160 };

export function buzz(pattern: number | number[]): void {
  rumble(Array.isArray(pattern) ? pattern.reduce((a, b) => a + b, 0) : pattern * 2);
  if (!CAN_VIBRATE || !settings.get().vibration) return;
  try {
    navigator.vibrate(pattern);
  } catch { /* blocked (an embedding page can forbid it): play on without */ }
}

/**
 * Keep a phone's screen on until `signal` aborts. The browser lets go of it whenever the page is hidden,
 * so it's asked for again on coming back. Where it isn't supported or allowed, nothing happens.
 */
export function keepScreenOn(signal: AbortSignal): void {
  if (!TOUCH || typeof navigator === 'undefined' || !navigator.wakeLock) return;
  let lock: WakeLockSentinel | null = null;
  const hold = async () => {
    if (signal.aborted || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
    try {
      const got = await navigator.wakeLock.request('screen');
      if (signal.aborted) void got.release().catch(() => {});
      else lock = got;
    } catch { /* refused (low battery, or the embedding page forbids it) */ }
  };
  document.addEventListener('visibilitychange', () => void hold(), { signal });
  signal.addEventListener('abort', () => void lock?.release().catch(() => {}), { once: true });
  void hold();
}
