// While a card that has to be seen is on its way (a chest, the streak), nothing under it can be
// tapped or typed into.

import { useEffect } from 'preact/hooks';

export function Hold() {
  useEffect(() => {
    const stop = (e: KeyboardEvent) => e.stopPropagation();
    window.addEventListener('keydown', stop, true);
    return () => window.removeEventListener('keydown', stop, true);
  }, []);
  return <div class="input-hold" aria-hidden="true" />;
}
