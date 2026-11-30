// The post as it sits in the feed (inline): a light title card. Play opens the game
// itself (the "game" entrypoint in devvit.json) expanded, so Phaser and the art only
// load once someone chooses to play.

import { context, requestExpandedMode } from '@devvit/web/client';
import { dayForNight, nightNumber } from '@shared/demo/days';

const night = nightNumber(Date.now());
(document.getElementById('tonight') as HTMLParagraphElement).textContent = `Night ${night}: ${dayForNight(night).mutationName}`;

const play = document.getElementById('play') as HTMLButtonElement;
play.addEventListener('click', (e) => requestExpandedMode(e, 'game'));

// (outside Reddit there's no Devvit context, so this is best-effort)
const hello = document.getElementById('hello') as HTMLParagraphElement;
try {
  if (context?.username) hello.textContent = `Ready, u/${context.username}?`;
} catch {
  // no Devvit context
}

// The footage: plays muted as soon as it can (phones only autoplay muted video), rests
// while the post isn't visible, and stays on its poster for anyone who prefers less motion.
const trailer = document.getElementById('trailer') as HTMLVideoElement;
const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const roll = () => {
  if (still || document.hidden) return trailer.pause();
  trailer.muted = true;
  void trailer.play().catch(() => {
    // autoplay blocked: the poster stays up
  });
};
document.addEventListener('visibilitychange', roll);
roll();
