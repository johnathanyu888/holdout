/**
 * Plays the way out of the topmost popup (its `.modal-wrap`), then runs `then`, which takes it away.
 * Twice in a row (a double tap) only closes it once.
 */
export function outro(then: () => void): void {
  const wraps = document.querySelectorAll('#ui .modal-wrap');
  const el = wraps[wraps.length - 1] as HTMLElement | undefined;
  if (el?.classList.contains('leaving')) return;
  if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return then();
  el.classList.add('leaving');
  setTimeout(() => {
    then();
    // (if that wasn't the one that closed, it comes back)
    requestAnimationFrame(() => el.isConnected && el.classList.remove('leaving'));
  }, 200);
}

/** The same for a full-screen card that isn't a `.modal-wrap`: it gets `leaving` (see ui.css), then `then` takes it away. */
export function leaveCard(selector: string, then: () => void): void {
  const el = document.querySelector(selector);
  if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return then();
  if (el.classList.contains('leaving')) return;
  el.classList.add('leaving');
  setTimeout(then, 280);
}
