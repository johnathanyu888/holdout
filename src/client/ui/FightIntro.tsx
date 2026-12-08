// The page's half of the raid's opening (the scene's half is WorldScene.playFightIntro): letterbox bars,
// the red vignette, 3 2 1, a flash and HOLD!. It lives for 5.3 seconds, a tap before the flash skips it.

import { useObs } from '../core/observable';
import { session } from '../core/session';

export function FightIntro() {
  const at = useObs(session.fightIntro);
  if (at === null) return null;
  return (
    <div class="fi" key={at} aria-hidden="true" onClick={() => session.actions.skipFightIntro()}>
      <div class="fi-dim" />
      <div class="fi-vig" />
      <div class="fi-bar t" />
      <div class="fi-bar b" />
      <p class="fi-skip">Tap to skip</p>
      <b class="fi-num n3">3</b>
      <b class="fi-num n2">2</b>
      <b class="fi-num n1">1</b>
      <div class="fi-flash" />
      <b class="fi-words">HOLD!</b>
    </div>
  );
}
