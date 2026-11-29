// The post as it sits in the feed (inline): a light title card. Play opens the game
// itself (the "game" entrypoint in devvit.json) expanded, so Phaser and the art only
// load once someone chooses to play.

import { context, requestExpandedMode } from '@devvit/web/client';

const play = document.getElementById('play') as HTMLButtonElement;
play.addEventListener('click', (e) => requestExpandedMode(e, 'game'));

// (outside Reddit there's no Devvit context, so this is best-effort)
const hello = document.getElementById('hello') as HTMLParagraphElement;
try {
  if (context?.username) hello.textContent = `Ready, u/${context.username}?`;
} catch {
  // no Devvit context
}
