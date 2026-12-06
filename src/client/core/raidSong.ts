// The raid's song: "Dragon Fire" by Makai Symphony (free to use, credit them), a 64 second cut from its body that
// loops while the night is on. It is 128 beats on the dot, plus 0.4s of lead-out; each pass starts 64s after the
// last one and the two overlap on the lead-out, so the seam is a beat-matched crossfade whatever the decoder trims.

import type { Music } from './music';

const URL_ = 'music/raid.mp3';
const LOOP = 64;
const BLEND = 0.4;

export function createRaidSong(c: AudioContext, dest: AudioNode): Music {
  let buf: AudioBuffer | null = null;
  let loading = false;
  let bus: GainNode | null = null;
  let level = 0;
  let nextAt = 0;
  let timer = 0;

  const load = (): void => {
    if (buf || loading) return;
    loading = true;
    fetch(URL_)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((d) => c.decodeAudioData(d))
      .then((b) => {
        buf = b;
        if (bus) start();
      })
      .catch(() => {
        loading = false; // (no song: the other music carries on being quiet; try again next time)
      });
  };

  /** One pass of the song at `nextAt`, faded in and out over the blend, then the next one queued. */
  const pass = (): void => {
    if (!buf || !bus) return;
    const t = Math.max(nextAt, c.currentTime + 0.05);
    const src = c.createBufferSource();
    src.buffer = buf;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(1, t + BLEND);
    g.gain.setValueAtTime(1, t + LOOP);
    g.gain.linearRampToValueAtTime(0.0001, t + LOOP + BLEND);
    src.connect(g).connect(bus);
    src.start(t);
    src.stop(t + LOOP + BLEND + 0.1);
    nextAt = t + LOOP;
  };

  const start = (): void => {
    window.clearInterval(timer);
    nextAt = c.currentTime + 0.05;
    pass();
    // (queue the next pass shortly before this one ends; a hidden page's timers are slow, so a few seconds ahead)
    timer = window.setInterval(() => {
      if (document.hidden && c.currentTime < nextAt - 3) return;
      if (c.currentTime > nextAt - 5) pass();
    }, 1000);
  };

  return {
    play(l) {
      level = l;
      load();
      if (bus) {
        bus.gain.setTargetAtTime(0.01 * level, c.currentTime, 0.4);
        return;
      }
      bus = c.createGain();
      bus.gain.setValueAtTime(0.0001, c.currentTime);
      bus.gain.setTargetAtTime(0.01 * level, c.currentTime, 0.8);
      bus.connect(dest);
      if (buf) start();
    },
    stop() {
      if (!bus) return;
      const b = bus;
      bus = null;
      window.clearInterval(timer);
      b.gain.setTargetAtTime(0.0001, c.currentTime, 0.3);
      window.setTimeout(() => b.disconnect(), 2500);
    },
  };
}
