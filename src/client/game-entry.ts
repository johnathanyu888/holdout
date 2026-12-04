import { sfx } from './core/audio';

// Install the audio unlock before loading Phaser and its assets.
const unlock = (event: Event) => { if (event.isTrusted) sfx.unlock(); };
window.addEventListener('pointerdown', event => { if (event.pointerType === 'mouse') unlock(event); }, { capture: true });
window.addEventListener('pointerup', unlock, { capture: true });
window.addEventListener('touchend', unlock, { capture: true, passive: true });
window.addEventListener('click', unlock, { capture: true });
window.addEventListener('keydown', unlock, { capture: true });
if (navigator.userActivation?.hasBeenActive) sfx.unlock();

void import('./main');
