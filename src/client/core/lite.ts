// Lite mode for weak devices: the page drops its decoration (glows and blurs, endlessly looping animations, the sunburst, the
// confetti, the heartbeat flash) and the world its drifting leaves. It turns on when the device looks weak, or when frames come
// slowly (core/quality.ts), and stays on for later visits.

const KEY = 'holdout:lite';

export const isLite = (): boolean => document.documentElement.classList.contains('lite');

export function setLite(on: boolean, remember = false): void {
  document.documentElement.classList.toggle('lite', on);
  if (!on || !remember) return;
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    // not remembered: it'll work it out again
  }
}

/** On from the start: a phone that says it's small (4 GB or less, or four cores or fewer, or data saver), or one that was slow before. */
export function startLite(): void {
  const n = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  let before = false;
  try {
    before = localStorage.getItem(KEY) === '1';
  } catch {
    // no storage
  }
  setLite(before || (n.deviceMemory ?? 8) <= 4 || (n.hardwareConcurrency ?? 8) <= 4 || n.connection?.saveData === true);
}
