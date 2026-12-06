// The game's background music: "Castle gates", a slow brass and strings theme (D minor, 76 bpm) that loops quietly
// under the build and the raid. Synthesized, scheduled a half second ahead, and stopped while the page is hidden.

const mtof = (m: number): number => 440 * 2 ** ((m - 69) / 12);

/** How loud it is at level 1 (the sound effects sit well above it). */
const BASE = 0.07;
const BPM = 76;
const STEP = 60 / BPM / 2;
const STEPS = 64;

export interface Music {
  /** Starts it (or changes its level, 0 to 1 of its usual quiet). */
  play(level: number): void;
  /** Fades it out. */
  stop(): void;
}

/** What each section of the tune sounds: strings pad chord, and the brass line (step: [note, length in steps]). */
const CHORDS = [
  [50, 57, 62, 65],
  [46, 53, 58, 62],
  [53, 57, 60, 65],
  [45, 52, 57, 61],
] as const;
const TUNE: Record<number, [number, number]> = {
  0: [74, 6], 6: [77, 2], 8: [81, 8],
  16: [82, 6], 22: [81, 2], 24: [79, 8],
  32: [81, 6], 38: [84, 2], 40: [89, 8],
  48: [88, 4], 52: [86, 4], 56: [85, 8],
};

export function createMusic(c: AudioContext, dest: AudioNode): Music {
  let bus: GainNode | null = null;
  let timer = 0;
  let next = 0;
  let i = 0;
  let noise: AudioBuffer | null = null;

  const makeNoise = (): AudioBuffer => {
    if (!noise) {
      noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const d = noise.getChannelData(0);
      for (let k = 0; k < d.length; k++) d[k] = Math.random() * 2 - 1;
    }
    return noise;
  };
  /** A hall: a fresh convolver each time it starts, over an echo buffer made once. */
  let echo: AudioBuffer | null = null;
  const makeReverb = (): ConvolverNode => {
    if (!echo) {
      const len = Math.floor(c.sampleRate * 2.2);
      echo = c.createBuffer(2, len, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = echo.getChannelData(ch);
        for (let k = 0; k < len; k++) d[k] = (Math.random() * 2 - 1) * (1 - k / len) ** 2.6;
      }
    }
    const rv = c.createConvolver();
    rv.buffer = echo;
    return rv;
  };

  const wobble = (o: OscillatorNode, rate: number, cents: number, t: number): OscillatorNode => {
    const l = c.createOscillator();
    l.frequency.value = rate;
    const g = c.createGain();
    g.gain.value = cents;
    l.connect(g).connect(o.detune);
    l.start(t);
    return l;
  };

  /** Strings: three slightly detuned saws, bowed in slowly with a little vibrato. */
  const strings = (m: number, t: number, dur: number, out: AudioNode, v: number): void => {
    for (const d of [-9, 0, 9]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = mtof(m);
      o.detune.value = d;
      const l = wobble(o, 5.2, 7, t);
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 1500;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(v, t + Math.min(0.18, dur * 0.4));
      g.gain.setValueAtTime(v, t + dur * 0.7);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(f).connect(g).connect(out);
      o.start(t);
      o.stop(t + dur + 0.05);
      l.stop(t + dur + 0.05);
    }
  };

  /** Brass: two saws, a bright attack settling down, a light wobble once the note is held. */
  const brass = (m: number, t: number, dur: number, out: AudioNode, v: number): void => {
    for (const d of [-5, 5]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = mtof(m);
      o.detune.value = d;
      const l = wobble(o, 5.5, 5, t + 0.25);
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = 1.2;
      f.frequency.setValueAtTime(500, t);
      f.frequency.exponentialRampToValueAtTime(2600, t + 0.07);
      f.frequency.exponentialRampToValueAtTime(1100, t + Math.max(0.2, dur * 0.8));
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(v, t + 0.035);
      g.gain.setValueAtTime(v * 0.85, t + dur * 0.75);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(f).connect(g).connect(out);
      o.start(t);
      o.stop(t + dur + 0.05);
      l.stop(t + dur + 0.05);
    }
  };

  const timpani = (m: number, t: number, out: AudioNode, v: number): void => {
    const f = mtof(m);
    const o = c.createOscillator();
    o.frequency.setValueAtTime(f * 1.35, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.7);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.75);
    // the skin's thump
    const n = c.createBufferSource();
    n.buffer = makeNoise();
    const nf = c.createBiquadFilter();
    nf.type = 'lowpass';
    nf.frequency.value = 260;
    const ng = c.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(v * 0.35, t + 0.002);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    n.connect(nf).connect(ng).connect(out);
    n.start(t);
    n.stop(t + 0.1);
  };

  const harp = (m: number, t: number, out: AudioNode, v: number): void => {
    const f = mtof(m);
    for (const [mul, vol, dur] of [[1, v, 0.9], [2, v * 0.3, 0.35]] as const) {
      const o = c.createOscillator();
      o.type = mul === 1 ? 'triangle' : 'sine';
      o.frequency.value = f * mul;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3500;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(lp).connect(g).connect(out);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  };

  /** One eighth-note step of the tune. */
  const step = (k: number, t: number, out: AudioNode): void => {
    const sec = Math.floor(k / 16);
    const j = k % 16;
    const ch = CHORDS[sec] as readonly number[];
    if (j === 0) ch.forEach((n, q) => strings(n, t, STEP * 16, out, 0.032 - q * 0.003));
    const tune = TUNE[k];
    if (tune) brass(tune[0], t, STEP * tune[1] * 0.95, out, 0.07);
    if (k % 8 === 0) timpani(38, t, out, 0.34);
    if (j % 2 === 0) harp((ch[(j / 2) % 4] as number) + 12 + (j >= 8 ? 12 : 0), t, out, 0.06);
  };

  const pump = (out: AudioNode): void => {
    // (back from a hidden page: don't play the notes it missed all at once)
    if (next < c.currentTime) next = c.currentTime + 0.1;
    while (next < c.currentTime + 0.5) {
      step(i % STEPS, next, out);
      next += STEP;
      i++;
    }
  };

  const onVisible = (): void => {
    if (!bus) return;
    if (document.hidden) {
      window.clearInterval(timer);
      timer = 0;
    } else if (!timer) {
      const b = bus;
      timer = window.setInterval(() => pump(b), 150);
    }
  };

  return {
    play(level) {
      const t = c.currentTime;
      if (bus) {
        bus.gain.setTargetAtTime(BASE * level, t, 0.4);
        return;
      }
      bus = c.createGain();
      bus.gain.setValueAtTime(0.0001, t);
      bus.gain.setTargetAtTime(BASE * level, t, 0.8);
      bus.connect(dest);
      // (a dry line, and one through a hall)
      const wet = c.createGain();
      wet.gain.value = 0.45;
      const rv = makeReverb();
      rv.connect(wet).connect(bus);
      const out = c.createGain();
      out.connect(bus);
      out.connect(rv);
      next = t + 0.2;
      i = 0;
      pump(out);
      timer = window.setInterval(() => pump(out), 150);
      document.addEventListener('visibilitychange', onVisible);
    },
    stop() {
      if (!bus) return;
      const b = bus;
      bus = null;
      window.clearInterval(timer);
      timer = 0;
      document.removeEventListener('visibilitychange', onVisible);
      b.gain.setTargetAtTime(0.0001, c.currentTime, 0.3);
      // (what's already scheduled dies away under the fade)
      window.setTimeout(() => b.disconnect(), 2500);
    },
  };
}
