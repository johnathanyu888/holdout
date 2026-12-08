// Sound for the whole game, synthesised with Web Audio (no files to load): UI
// clicks, building, the circuit firing, every trap, zombies, walls breaking,
// thunder, the heartbeat, music stings, and a night ambience bed.
//
// Browsers only allow sound after a user gesture, so the context is created (or
// resumed) on the first pointer or key press. Mute is remembered across visits.
// Rapid repeats (a saw hitting every step) are throttled per sound.

import { type Music, createMusic } from './music';
import { createRaidSong } from './raidSong';

type Wave = OscillatorType;

/** Every sound the game can make. */
export type SoundId =
  | 'click'
  | 'pick'
  | 'deal'
  | 'place'
  | 'wire'
  | 'wall'
  | 'erase'
  | 'error'
  | 'select'
  | 'plate'
  | 'tripwire'
  | 'surge'
  | 'powerOn'
  | 'battery'
  | 'saw'
  | 'spike'
  | 'zap'
  | 'piston'
  | 'hit'
  | 'death'
  | 'groan'
  | 'punch'
  | 'wallBreak'
  | 'impact'
  | 'wireSnap'
  | 'worn'
  | 'thunder'
  | 'heartbeat'
  | 'raidStart'
  | 'win'
  | 'lose'
  | 'title'
  | 'whoosh'
  | 'warp'
  | 'treeFall'
  | 'rockBreak'
  | 'roar'
  | 'breath'
  | 'type'
  | 'houseDestroyed'
  | 'mortar'
  | 'blast'
  | 'scream'
  | 'freeze'
  | 'combo'
  | 'firework'
  | 'circuitBreak'
  | 'flame'
  | 'ignite'
  | 'crush'
  | 'swing'
  | 'bolt'
  | 'blink'
  | 'smash'
  | 'chew'
  | 'acid'
  | 'sizzle'
  | 'bite'
  | 'yelp'
  | 'heal'
  | 'splat'
  | 'digIn'
  | 'rearUp'
  | 'crushDrop'
  | 'collect'
  | 'starFill'
  | 'stamp'
  | 'kindle'
  | 'chestLand'
  | 'chestKnock'
  | 'chestOpen'
  | 'scribble'
  | 'leaves'
  | 'rockHit';

/** Minimum gap (ms) between two plays of the same sound. */
const THROTTLE: Partial<Record<SoundId, number>> = {
  firework: 90,
  circuitBreak: 250,
  saw: 110,
  blast: 90,
  scream: 400,
  combo: 120,
  hit: 70,
  punch: 140,
  leaves: 120,
  rockHit: 120,
  groan: 4500,
  flame: 500,
  ignite: 200,
  bolt: 200,
  blink: 150,
  smash: 250,
  chew: 400,
  acid: 200,
  sizzle: 450,
  bite: 120,
  yelp: 150,
  heal: 250,
  splat: 120,
  digIn: 220,
  rearUp: 300,
  crushDrop: 100,
  death: 60,
  zap: 60,
  spike: 50,
  plate: 60,
  surge: 80,
  click: 30,
  roar: 9000,
  breath: 1800,
  type: 35,
  wire: 60,
  place: 40,
};

class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private throatBus: DynamicsCompressorNode | null = null;
  private ambBus: GainNode | null = null;
  private last = new Map<SoundId, number>();
  private ambience: { stop(): void } | null = null;
  private ambienceKind: 'none' | 'build' | 'night' = 'none';
  private music: Music | null = null;
  private raidSong: Music | null = null;
  /** The night just ended: its song plays on until the result card is left (endMusic). */
  private keepSong = false;
  muted = false;
  /** Sound can play now (a phone only allows it after a tap). */
  get ready(): boolean {
    return this.ctx?.state === 'running';
  }

  constructor() {
    try {
      this.muted = localStorage.getItem('holdout-muted') === '1';
    } catch {
      // storage blocked: start unmuted
    }
  }

  /** Creates or resumes the audio context (call from a user gesture). */
  unlock(): void {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      // a gentle limiter so stacked hits don't clip
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      this.master.connect(comp).connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.connect(this.master);
      this.ambBus = this.ctx.createGain();
      this.ambBus.gain.value = 0.55;
      this.ambBus.connect(this.master);
      this.music = createMusic(this.ctx, this.master);
      this.raidSong = createRaidSong(this.ctx, this.master);
      if (this.ambienceKind !== 'none') this.startAmbience(this.ambienceKind, true);
      this.setMusic();
    }
    if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') void this.ctx.resume().catch(() => {});
  }

  setMuted(m: boolean): void {
    this.muted = m;
    try {
      localStorage.setItem('holdout-muted', m ? '1' : '0');
    } catch {
      // not remembered: fine
    }
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  // ---- building blocks ---------------------------------------------------------

  /** One oscillator note with an attack/decay envelope, optional pitch slide and filter. */
  private tone(
    freq: number,
    dur: number,
    o: { wave?: Wave; vol?: number; to?: number; attack?: number; delay?: number; lp?: number; vibrato?: number; bus?: GainNode | null } = {},
  ): void {
    const c = this.ctx;
    const bus = o.bus ?? this.sfxBus;
    if (!c || !bus) return;
    const t = c.currentTime + (o.delay ?? 0);
    const osc = c.createOscillator();
    osc.type = o.wave ?? 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.to), t + dur);
    const g = c.createGain();
    const vol = o.vol ?? 0.3;
    const a = o.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node: AudioNode = osc;
    if (o.lp) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.lp;
      node.connect(f);
      node = f;
    }
    if (o.vibrato) {
      const lfo = c.createOscillator();
      const lg = c.createGain();
      lfo.frequency.value = o.vibrato;
      lg.gain.value = freq * 0.06;
      lfo.connect(lg).connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + dur);
    }
    node.connect(g).connect(bus);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  /** A few takes of each zombie sound, rendered once and reused (a random take each time). */
  private zTakes = new Map<string, AudioBuffer[]>();

  /**
   * Renders one take of a zombie's voice, sample by sample, the way a real throat
   * makes it: a train of glottal pulses whose timing wanders (jitter), whose
   * loudness changes pulse to pulse (shimmer) and which now and then drops out
   * (creaky "vocal fry"), mixed with breath noise that puffs with each pulse, then
   * driven into soft clipping for rasp. Nothing in it is a steady oscillator, which
   * is what made the old one sound like a synth.
   */
  private renderThroat(kind: 'groan' | 'roar' | 'death'): AudioBuffer | null {
    const c = this.ctx;
    if (!c) return null;
    const sr = c.sampleRate;
    const dur = kind === 'roar' ? 1.5 : kind === 'death' ? 0.85 : 1.35;
    const n = Math.floor(sr * dur);
    const buf = c.createBuffer(1, n, sr);
    const d = buf.getChannelData(0);
    const base = (kind === 'roar' ? 92 : kind === 'death' ? 88 : 70) * (0.92 + Math.random() * 0.16);
    let phase = 0;
    let drift = 0;
    let amp = 1;
    let breath = 0;
    let wob = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const u = t / dur;
      // pitch contour: a moan swells then sags; a roar starts high and rough; a death falls away
      let f =
        kind === 'death'
          ? base * (1.15 - 0.55 * u)
          : kind === 'roar'
            ? base * (1.25 - 0.4 * u + 0.1 * Math.sin(Math.PI * u))
            : base * (1 + 0.14 * Math.sin(Math.PI * Math.min(1, u * 1.3)) - 0.22 * u);
      drift += (Math.random() - 0.5) * 0.0025;
      drift *= 0.9993;
      f *= 1 + drift * 3;
      phase += f / sr;
      if (phase >= 1) {
        phase -= 1 + Math.random() * 0.06; // jitter: each pulse a little late or early
        amp = 0.55 + Math.random() * 0.8; // shimmer
        if (Math.random() < (kind === 'roar' ? 0.25 : 0.15)) amp *= 0.15; // fry: a pulse drops out
      }
      const p = Math.max(0, phase);
      // a glottal pulse: opens slowly, snaps shut
      const g = p < 0.42 ? 0.5 * (1 - Math.cos((Math.PI * p) / 0.42)) : p < 0.56 ? Math.cos((Math.PI * (p - 0.42)) / 0.28) : 0;
      breath += (Math.random() * 2 - 1 - breath) * 0.35;
      let x = g * amp + breath * (0.18 + 0.55 * g);
      // a roar's growl: the whole voice rattles ~30 times a second
      if (kind === 'roar') {
        wob += (30 + Math.random() * 8) / sr;
        x *= 0.55 + 0.45 * Math.sin(2 * Math.PI * wob);
      }
      const env = Math.min(1, t / (kind === 'roar' ? 0.06 : 0.14)) * Math.min(1, (dur - t) / (kind === 'death' ? 0.45 : 0.4));
      d[i] = Math.tanh(x * 2.6) * env;
    }
    let m = 0;
    for (let i = 0; i < n; i++) m += d[i] as number;
    m /= n;
    for (let i = 0; i < n; i++) d[i] = (d[i] as number) - m;
    return buf;
  }

  /**
   * A zombie's voice: one of a few rendered takes, played a touch higher or lower,
   * through a throat (vowel formants that open "uh" to "ah" and close again) and a
   * low body. `pitch` shifts it; `delay` waits.
   */
  private voice(kind: 'groan' | 'roar' | 'death', o: { vol?: number; pitch?: number; delay?: number } = {}): void {
    const c = this.ctx;
    if (!c || !this.sfxBus) return;
    // all zombie voices share one limited bus: a crowd groaning together is no louder than a few
    if (!this.throatBus) {
      const lim = c.createDynamicsCompressor();
      // about one groan's peak: a single voice plays as is, a crowd is held to it
      lim.threshold.value = -14;
      lim.knee.value = 4;
      lim.ratio.value = 20;
      lim.attack.value = 0.003;
      lim.release.value = 0.25;
      // and the whole zombie chorus sits well under the game's other sounds
      const level = c.createGain();
      level.gain.value = 0.35;
      lim.connect(level).connect(this.sfxBus);
      this.throatBus = lim;
    }
    const bus = this.throatBus;
    let takes = this.zTakes.get(kind);
    if (!takes) {
      takes = [0, 1, 2].map(() => this.renderThroat(kind)).filter((b): b is AudioBuffer => !!b);
      this.zTakes.set(kind, takes);
    }
    const buf = takes[Math.floor(Math.random() * takes.length)];
    if (!buf) return;
    const t = c.currentTime + (o.delay ?? 0);
    const src = c.createBufferSource();
    src.buffer = buf;
    const rate = (o.pitch ?? 1) * (0.9 + Math.random() * 0.2);
    src.playbackRate.value = rate;
    const dur = buf.duration / rate;
    const out = c.createGain();
    out.gain.value = (o.vol ?? 0.4) * 1.4;
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 70;
    out.connect(hp).connect(bus);
    // the body: the voice darkened
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    const lg = c.createGain();
    lg.gain.value = 0.5;
    src.connect(lp).connect(lg).connect(out);
    // the vowel: "uh" opening to "ah" and closing to "oh"
    const vowel: [number[], number, number][] = [
      [[380, 680, 460], 5, 1],
      [[850, 1150, 820], 6, 0.6],
      [[2300, 2500, 2300], 8, 0.18],
    ];
    for (const [fs, q, g] of vowel) {
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = q;
      bp.frequency.setValueAtTime(fs[0] as number, t);
      bp.frequency.linearRampToValueAtTime(fs[1] as number, t + dur * 0.4);
      bp.frequency.linearRampToValueAtTime(fs[2] as number, t + dur);
      const fg = c.createGain();
      fg.gain.value = g * 2.2;
      src.connect(bp).connect(fg).connect(out);
    }
    src.start(t);
  }

  private noiseBuf: AudioBuffer | null = null;

  /** A burst of filtered noise (hiss, crack, crash, rumble). */
  private noise(
    dur: number,
    o: { vol?: number; type?: BiquadFilterType; freq?: number; to?: number; q?: number; attack?: number; delay?: number; crackle?: boolean; bus?: GainNode | null } = {},
  ): void {
    const c = this.ctx;
    const bus = o.bus ?? this.sfxBus;
    if (!c || !bus) return;
    if (!this.noiseBuf) {
      this.noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = c.currentTime + (o.delay ?? 0);
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = o.type ?? 'bandpass';
    f.frequency.setValueAtTime(o.freq ?? 1200, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t + dur);
    f.Q.value = o.q ?? 1;
    const g = c.createGain();
    const vol = o.vol ?? 0.3;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + (o.attack ?? 0.004));
    if (o.crackle) {
      // electric crackle: the level flickers at random
      for (let i = 1; i < 14; i++) g.gain.setValueAtTime(vol * (0.15 + Math.random() * 0.85), t + (dur * i) / 14);
    }
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(bus);
    src.start(t, Math.random());
    src.stop(t + dur + 0.02);
  }

  /** Rubbing leaves: continuous noise whose level flutters at random every 16 ms, swelling in the middle and fading out. */
  private rustle(delay: number, dur: number, vol: number, lo: number, hi: number): void {
    const c = this.ctx;
    const bus = this.sfxBus;
    if (!c || !bus) return;
    if (!this.noiseBuf) this.noise(0.01, { vol: 0.0001 });
    const t0 = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = lo;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = (lo + hi) / 2;
    bp.Q.value = 0.45;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    let lvl = 0.5;
    for (let t = 0.016; t < dur; t += 0.016) {
      lvl = Math.max(0.05, Math.min(1, lvl + (Math.random() - 0.5) * 0.9));
      const u = t / dur;
      g.gain.linearRampToValueAtTime(vol * lvl * Math.sin(Math.PI * u) ** 0.8 * (1 - 0.35 * u) + 0.0001, t0 + t);
    }
    g.gain.linearRampToValueAtTime(0.0001, t0 + dur + 0.05);
    src.connect(hp).connect(bp).connect(g).connect(bus);
    src.start(t0, Math.random());
    src.stop(t0 + dur + 0.1);
  }

  // ---- the sounds ------------------------------------------------------------------

  play(id: SoundId, opts: { vol?: number; pitch?: number } = {}): void {
    if (!this.ctx || this.muted) return;
    const now = performance.now();
    const gap = THROTTLE[id];
    if (gap && now - (this.last.get(id) ?? -1e9) < gap) return;
    this.last.set(id, now);
    const v = opts.vol ?? 1;
    const p = opts.pitch ?? 1;
    switch (id) {
      // (the field manual: the UI sounds like pencil, paper and a rubber stamp)
      case 'click':
        // a bubble pop: a soft note that rises, a hair different each press so it never tires
        {
          const q = p * (0.96 + Math.random() * 0.08);
          this.tone(380 * q, 0.07, { wave: 'sine', vol: 0.22 * v, to: 880 * q, attack: 0.002 });
          this.tone(1760 * q, 0.025, { wave: 'sine', vol: 0.02 * v, attack: 0.002 });
        }
        break;
      case 'select':
        // two quick pencil ticks, a check mark
        this.noise(0.025, { vol: 0.14 * v, type: 'bandpass', freq: 3600 * p, q: 1.4, attack: 0.002 });
        this.noise(0.05, { vol: 0.12 * v, type: 'bandpass', freq: 5200 * p, to: 3800 * p, q: 1.2, attack: 0.004, delay: 0.05 });
        break;
      case 'pick':
        // a rubber stamp coming down: a soft thud, the paper slapping under it, and a little ring
        this.tone(150 * p, 0.12, { wave: 'sine', vol: 0.32 * v, to: 70 });
        this.noise(0.07, { vol: 0.18 * v, type: 'lowpass', freq: 1400, attack: 0.002 });
        this.tone(880 * p, 0.14, { wave: 'triangle', vol: 0.05 * v, delay: 0.03 });
        break;
      case 'deal':
        // a page turning: a soft sweep of paper
        this.noise(0.24, { vol: 0.11 * v, type: 'bandpass', freq: 1300, to: 3400, q: 0.9, attack: 0.06 });
        this.noise(0.05, { vol: 0.06 * v, type: 'highpass', freq: 4000, delay: 0.2 });
        break;
      case 'whoosh':
        this.noise(0.45, { vol: 0.12 * v, type: 'bandpass', freq: 300, to: 1800, q: 0.7, attack: 0.15 });
        break;
      case 'place': {
        // a placing "thock", like setting a block down: a short knock of filtered
        // noise over a low thud, a touch higher or lower each time
        const r = 0.9 + Math.random() * 0.2;
        this.noise(0.09, { vol: 0.42 * v, type: 'bandpass', freq: 900 * r * p, q: 1.6, attack: 0.002 });
        this.noise(0.05, { vol: 0.2 * v, type: 'highpass', freq: 2600 * r, attack: 0.001 });
        this.tone(150 * r * p, 0.11, { wave: 'sine', vol: 0.45 * v, to: 70, attack: 0.002 });
        break;
      }
      case 'wire':
        // a pencil line ruled on the plan: a short scratch that rises, and a faint copper tick
        this.noise(0.09, { vol: 0.13 * v, type: 'bandpass', freq: 2600 * p, to: 4400 * p, q: 1.3, attack: 0.008 });
        this.tone(660 * p, 0.04, { wave: 'triangle', vol: 0.04 * v, delay: 0.06 });
        break;
      case 'wall':
        this.tone(140 * p, 0.14, { wave: 'triangle', vol: 0.3 * v, to: 80 });
        this.noise(0.09, { vol: 0.16 * v, type: 'lowpass', freq: 900 });
        break;
      case 'erase':
        // an eraser rubbed out: three soft rubs on paper
        [0, 0.06, 0.12].forEach((d, i) => this.noise(0.05, { vol: (0.13 - i * 0.03) * v, type: 'bandpass', freq: (1100 + i * 250) * p, q: 0.9, attack: 0.01, delay: d }));
        break;
      case 'error':
        // a "no" stamp: two dull thuds on the desk
        this.tone(120, 0.1, { wave: 'sine', vol: 0.3 * v, to: 60 });
        this.noise(0.05, { vol: 0.14 * v, type: 'lowpass', freq: 900, attack: 0.002 });
        this.tone(96, 0.12, { wave: 'sine', vol: 0.28 * v, to: 50, delay: 0.12 });
        this.noise(0.05, { vol: 0.12 * v, type: 'lowpass', freq: 800, attack: 0.002, delay: 0.12 });
        break;
      case 'plate':
        this.tone(900 * p, 0.03, { wave: 'square', vol: 0.12 * v, lp: 3000 });
        this.tone(140, 0.08, { wave: 'sine', vol: 0.25 * v, to: 70 });
        break;
      case 'tripwire':
        this.tone(660 * p, 0.25, { wave: 'triangle', vol: 0.14 * v, to: 520, vibrato: 30 });
        break;
      case 'surge':
        // "thunk-zzzt": a deep thump, then a buzz rising up the wire
        this.tone(90, 0.18, { wave: 'sine', vol: 0.45 * v, to: 45 });
        this.noise(0.28, { vol: 0.16 * v, type: 'bandpass', freq: 600, to: 3200, q: 4, delay: 0.03, crackle: true });
        this.tone(120 * p, 0.26, { wave: 'sawtooth', vol: 0.05 * v, to: 360, delay: 0.03, lp: 2200 });
        break;
      case 'powerOn':
        this.tone(110, 0.2, { wave: 'sine', vol: 0.35 * v, to: 60 });
        this.tone(330, 0.35, { wave: 'sawtooth', vol: 0.05 * v, to: 880, lp: 2400, delay: 0.04 });
        this.noise(0.3, { vol: 0.1 * v, type: 'bandpass', freq: 1200, to: 4000, q: 5, delay: 0.05, crackle: true });
        this.tone(988, 0.25, { wave: 'triangle', vol: 0.08 * v, delay: 0.24 });
        break;
      case 'battery':
        this.tone(160, 0.5, { wave: 'sawtooth', vol: 0.08 * v, to: 520, lp: 1800, attack: 0.08 });
        this.tone(880, 0.2, { wave: 'triangle', vol: 0.08 * v, delay: 0.42 });
        break;
      case 'saw': {
        // a circular saw biting: a bright metallic whine that drops in pitch as it
        // cuts, a few harmonics, and the gritty rasp of the teeth
        const w = 440 * p;
        this.tone(w, 0.22, { wave: 'sawtooth', vol: 0.09 * v, to: w * 0.8, lp: 2200 });
        this.tone(w * 2, 0.2, { wave: 'sawtooth', vol: 0.035 * v, to: w * 1.6, lp: 2600 });
        this.noise(0.18, { vol: 0.16 * v, type: 'bandpass', freq: 1100, q: 1.2, attack: 0.004 });
        this.tone(140, 0.1, { wave: 'sine', vol: 0.2 * v, to: 90 });
        break;
      }
      case 'spike':
        this.noise(0.08, { vol: 0.25 * v, type: 'highpass', freq: 2500 });
        this.tone(320 * p, 0.08, { wave: 'square', vol: 0.08 * v, to: 160, lp: 2000 });
        break;
      case 'freeze':
        // a glassy crackle as the frost forms, and a cold shimmer
        this.noise(0.4, { vol: 0.2 * v, type: 'highpass', freq: 5000, attack: 0.01, crackle: true });
        [1760, 2349, 2960].forEach((f, i) => this.tone(f, 0.6, { wave: 'sine', vol: 0.05 * v, delay: i * 0.06 }));
        break;
      case 'firework':
        // a rocket: a thin rising whistle, then a soft pop and a crackle of sparks
        this.tone(700 * p, 0.45, { wave: 'sine', vol: 0.04 * v, to: 1900, attack: 0.05 });
        this.noise(0.06, { vol: 0.32 * v, type: 'lowpass', freq: 900, delay: 0.45, attack: 0.002 });
        this.tone(90, 0.3, { wave: 'sine', vol: 0.3 * v, to: 50, delay: 0.45 });
        this.noise(0.6, { vol: 0.11 * v, type: 'highpass', freq: 3500, delay: 0.5, crackle: true });
        break;
      case 'circuitBreak':
        // the power dies: a falling buzz that sputters out
        this.tone(220 * p, 0.45, { wave: 'sawtooth', vol: 0.07 * v, to: 55, lp: 1600 });
        this.noise(0.3, { vol: 0.12 * v, type: 'bandpass', freq: 1800, to: 300, q: 3, crackle: true });
        this.tone(660 * p, 0.08, { wave: 'square', vol: 0.04 * v, delay: 0.32, lp: 2000 });
        break;
      case 'collect':
        // a part landing in the star: a tiny bright pluck (pitched up as they pile in)
        this.tone(880 * p, 0.07, { wave: 'triangle', vol: 0.07 * v });
        this.tone(1760 * p, 0.05, { wave: 'sine', vol: 0.035 * v, delay: 0.015 });
        break;
      case 'stamp':
        // a big letter slammed down: a tight thump, a clack, and a note that climbs letter by letter
        this.tone(130 * p, 0.14, { wave: 'sine', vol: 0.4 * v, to: 60, attack: 0.002 });
        this.noise(0.05, { vol: 0.16 * v, type: 'lowpass', freq: 1800, attack: 0.001 });
        this.tone(523 * p, 0.2, { wave: 'triangle', vol: 0.08 * v, delay: 0.01 });
        break;
      case 'kindle':
        // a fire catching and roaring up, and a warm chord rising with it
        this.noise(0.95, { vol: 0.3 * v, type: 'bandpass', freq: 350, to: 2400, q: 0.7, attack: 0.25 });
        this.tone(98 * p, 0.85, { wave: 'sine', vol: 0.25 * v, to: 196, attack: 0.2 });
        for (let i = 0; i < 6; i++) this.noise(0.03, { vol: 0.13 * v, type: 'highpass', freq: 3000, delay: 0.1 + i * 0.11 + Math.random() * 0.04 });
        [392, 523, 659, 784].forEach((f, i) => this.tone(f * p, 0.7, { wave: 'triangle', vol: 0.08 * v, delay: 0.35 + i * 0.07 }));
        break;
      case 'chestLand':
        // a wooden chest hitting the floor
        this.tone(85, 0.25, { wave: 'sine', vol: 0.5 * v, to: 45, attack: 0.002 });
        this.noise(0.12, { vol: 0.28 * v, type: 'lowpass', freq: 700, attack: 0.001 });
        this.noise(0.05, { vol: 0.1 * v, type: 'bandpass', freq: 2200, q: 3, delay: 0.03 });
        break;
      case 'chestKnock':
        // a fist on its lid: a hollow wooden knock (higher each time)
        this.tone(170 * p, 0.12, { wave: 'sine', vol: 0.38 * v, to: 110, attack: 0.001 });
        this.noise(0.05, { vol: 0.22 * v, type: 'bandpass', freq: 1500 * p, q: 4, attack: 0.001 });
        break;
      case 'chestOpen':
        // the lid cracking open, and a glint of what's inside
        this.noise(0.35, { vol: 0.3 * v, type: 'bandpass', freq: 900, to: 300, q: 1, attack: 0.002 });
        this.tone(70, 0.3, { wave: 'sine', vol: 0.4 * v, to: 40 });
        [1319, 1568, 2093, 2637].forEach((f, i) => this.tone(f, 0.4, { wave: 'triangle', vol: 0.07 * v, delay: 0.15 + i * 0.05 }));
        break;
      case 'scribble': {
        // a pencil drawing: short scratchy strokes, on and off, for a second and a half
        let at = 0;
        while (at < 1.45) {
          const len = 0.05 + Math.random() * 0.09;
          this.noise(len, { vol: (0.04 + Math.random() * 0.03) * v, type: 'bandpass', freq: 2600 + Math.random() * 1800, to: 2200 + Math.random() * 1600, q: 1.6, attack: 0.01, delay: at });
          at += len + 0.02 + Math.random() * 0.06;
        }
        break;
      }
      case 'starFill':
        // a star filling up: a soft thump under a quick rising chime and a sparkle
        this.tone(140 * p, 0.25, { wave: 'sine', vol: 0.3 * v, to: 70 });
        [1047, 1319, 1568, 2093].forEach((f, i) => this.tone(f * p, 0.35, { wave: 'triangle', vol: 0.1 * v, delay: i * 0.045 }));
        this.noise(0.4, { vol: 0.05 * v, type: 'highpass', freq: 5000, attack: 0.02, delay: 0.12 });
        break;
      case 'combo':
        // a bright two-note ding
        this.tone(988 * p, 0.12, { wave: 'triangle', vol: 0.14 * v });
        this.tone(1319 * p, 0.2, { wave: 'triangle', vol: 0.14 * v, delay: 0.08 });
        break;
      case 'scream':
        // a shriek: a harsh high voice sliding down, with a raw hiss on top
        this.tone(1250 * p, 0.7, { wave: 'sawtooth', vol: 0.14 * v, to: 520, lp: 3200, vibrato: 14 });
        this.tone(1650 * p, 0.6, { wave: 'square', vol: 0.07 * v, to: 700, lp: 2800, vibrato: 11 });
        this.noise(0.6, { vol: 0.16 * v, type: 'bandpass', freq: 2400, to: 900, q: 1.4, attack: 0.02 });
        break;
      case 'mortar':
        // the launch: a deep hollow thump out of the tube, then the shell's rising whistle
        this.tone(70, 0.22, { wave: 'sine', vol: 0.6 * v, to: 38 });
        this.noise(0.16, { vol: 0.3 * v, type: 'lowpass', freq: 500, to: 120, attack: 0.003 });
        this.tone(900, 0.7, { wave: 'sine', vol: 0.05 * v, to: 1500, attack: 0.1, delay: 0.08 });
        break;
      case 'blast':
        // the shell bursts: a sharp crack, a heavy low boom, and debris pattering down
        this.noise(0.05, { vol: 0.5 * v, type: 'highpass', freq: 2500, attack: 0.001 });
        this.tone(58, 0.9, { wave: 'sine', vol: 0.75 * v, to: 26, attack: 0.004 });
        this.noise(1.1, { vol: 0.55 * v, type: 'lowpass', freq: 1400, to: 90, attack: 0.004 });
        for (let i = 0; i < 5; i++) this.noise(0.05, { vol: (0.16 - i * 0.025) * v, type: 'bandpass', freq: 1500 + Math.random() * 1500, q: 3, delay: 0.25 + i * 0.09 });
        break;
      case 'flame':
        // a gas burner catching and roaring
        this.noise(0.9, { vol: 0.34 * v, type: 'lowpass', freq: 900, to: 320, attack: 0.05 });
        this.noise(0.5, { vol: 0.14 * v, type: 'bandpass', freq: 1700, to: 800, q: 0.7, attack: 0.03 });
        break;
      case 'ignite':
        this.noise(0.22, { vol: 0.14 * v, type: 'bandpass', freq: 1300 * p, to: 500, q: 0.8, attack: 0.01 });
        break;
      case 'crush':
        // a great weight landing
        this.tone(62 * p, 0.4, { wave: 'sine', vol: 0.6 * v, to: 30, attack: 0.002 });
        this.noise(0.12, { vol: 0.35 * v, type: 'lowpass', freq: 1400, to: 200, attack: 0.001 });
        this.tone(310 * p, 0.16, { wave: 'square', vol: 0.04 * v, to: 180, lp: 1500 });
        break;
      case 'swing':
        // chain rattling out, then the whoosh
        for (let i = 0; i < 4; i++) this.noise(0.03, { vol: 0.12 * v, type: 'highpass', freq: 3200, delay: i * 0.05 });
        this.noise(0.6, { vol: 0.24 * v, type: 'bandpass', freq: 300, to: 900, q: 1.2, attack: 0.2, delay: 0.1 });
        break;
      case 'bolt':
        // off it goes: a snarl, the rush of air, and feet pounding away
        this.voice('roar', { vol: 0.4 * v, pitch: 1.7 * p });
        this.noise(0.5, { vol: 0.32 * v, type: 'bandpass', freq: 500, to: 2800, q: 0.9, attack: 0.02 });
        for (let i = 0; i < 6; i++) this.tone(120, 0.07, { wave: 'sine', vol: (0.3 - i * 0.04) * v, to: 60, delay: 0.06 + i * 0.075 });
        break;
      case 'digIn':
        // a low growl winding up, and feet scraping the ground
        this.tone(70, 0.5, { wave: 'sawtooth', vol: 0.14 * v, to: 170, lp: 700, attack: 0.08, vibrato: 22 });
        for (let i = 0; i < 3; i++) this.noise(0.09, { vol: 0.18 * v, type: 'bandpass', freq: 900, to: 400, q: 1, delay: i * 0.15 });
        break;
      case 'blink':
        // sucked out of the air, and back with a ghostly chord
        this.noise(0.22, { vol: 0.22 * v, type: 'bandpass', freq: 3500, to: 300, q: 2, attack: 0.12 });
        this.tone(1300 * p, 0.2, { wave: 'sine', vol: 0.16 * v, to: 180 });
        [466, 622, 932].forEach((f, i) => this.tone(f * p, 0.7, { wave: 'sine', vol: 0.11 * v, to: f * 1.06, delay: 0.16 + i * 0.03, attack: 0.04, vibrato: 7 }));
        this.noise(0.5, { vol: 0.1 * v, type: 'highpass', freq: 3000, attack: 0.08, delay: 0.16 });
        break;
      case 'rearUp':
        // a deep breath and a rising bellow
        this.voice('roar', { vol: 0.75 * v, pitch: 0.6 * p });
        this.tone(55, 0.8, { wave: 'sawtooth', vol: 0.1 * v, to: 95, lp: 420, attack: 0.2 });
        break;
      case 'heal':
        // a soft shimmer rising, like a choir breathing in
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f * p, 0.55, { wave: 'sine', vol: 0.12 * v, delay: i * 0.07, attack: 0.05 }));
        this.tone(262, 0.8, { wave: 'triangle', vol: 0.1 * v, attack: 0.15, vibrato: 5 });
        this.noise(0.5, { vol: 0.05 * v, type: 'highpass', freq: 5000, attack: 0.1 });
        break;
      case 'bite':
        // teeth through cable: a hard crunch and a snap of copper
        this.noise(0.05, { vol: 0.5 * v, type: 'bandpass', freq: 1500 * p, q: 1.6, attack: 0.001 });
        this.tone(190, 0.08, { wave: 'square', vol: 0.12 * v, to: 90, lp: 1200 });
        this.noise(0.07, { vol: 0.25 * v, type: 'highpass', freq: 4000, attack: 0.001, delay: 0.05 });
        break;
      case 'yelp':
        this.voice('death', { vol: 0.4 * v, pitch: 2 * p });
        break;
      case 'splat':
        // bursting: a wet pop and gobs landing
        this.tone(150, 0.16, { wave: 'sine', vol: 0.55 * v, to: 45, attack: 0.002 });
        this.noise(0.16, { vol: 0.5 * v, type: 'lowpass', freq: 1500, to: 260, attack: 0.002 });
        for (let i = 0; i < 6; i++) this.noise(0.06, { vol: 0.2 * v, type: 'bandpass', freq: 400 + Math.random() * 700, q: 2, delay: 0.1 + i * 0.06 });
        break;
      case 'sizzle':
        this.noise(0.5, { vol: 0.14 * v, type: 'highpass', freq: 3600, to: 2400, attack: 0.03, crackle: true });
        break;
      case 'crushDrop':
        // the catch lets go and the chain runs out
        this.tone(700, 0.05, { wave: 'square', vol: 0.12 * v, lp: 2600 });
        for (let i = 0; i < 6; i++) this.noise(0.025, { vol: 0.16 * v, type: 'highpass', freq: 2800, delay: 0.04 + i * 0.035 });
        this.noise(0.3, { vol: 0.2 * v, type: 'bandpass', freq: 1400, to: 300, q: 1, attack: 0.1 });
        break;
      case 'smash':
        // two fists into the ground: a boom, earth breaking, rubble settling
        this.tone(46, 0.9, { wave: 'sine', vol: 0.95 * v, to: 22, attack: 0.003 });
        this.noise(0.06, { vol: 0.5 * v, type: 'bandpass', freq: 1200, q: 0.8, attack: 0.001 });
        this.noise(0.8, { vol: 0.5 * v, type: 'lowpass', freq: 1000, to: 80, attack: 0.003 });
        for (let i = 0; i < 5; i++) this.noise(0.06, { vol: 0.16 * v, type: 'bandpass', freq: 700 + Math.random() * 900, q: 2.5, delay: 0.22 + i * 0.08 });
        break;
      case 'chew':
        // gnashing at it: quick wet crunches and a snarl
        this.voice('roar', { vol: 0.22 * v, pitch: 2.1 * p });
        for (let i = 0; i < 8; i++) this.noise(0.05, { vol: 0.28 * v, type: 'bandpass', freq: 1000 + Math.random() * 900, q: 2.4, delay: i * 0.16, attack: 0.002 });
        break;
      case 'acid':
        this.noise(0.14, { vol: 0.5 * v, type: 'lowpass', freq: 800, to: 200, attack: 0.002 });
        this.noise(2.4, { vol: 0.16 * v, type: 'highpass', freq: 3200, to: 2000, attack: 0.1 });
        for (let i = 0; i < 9; i++) this.tone(240 + Math.random() * 260, 0.09, { wave: 'sine', vol: 0.09 * v, to: 620, delay: 0.3 + i * 0.22 });
        break;
      case 'zap':
        // a high-voltage arc: the snap of the strike, then a harsh crackling buzz
        // (mains-like harmonics, chopped at random) that dies away
        this.noise(0.03, { vol: 0.5 * v, type: 'highpass', freq: 4000, attack: 0.001 });
        this.tone(120 * p, 0.35, { wave: 'sawtooth', vol: 0.14 * v, lp: 5000, attack: 0.002 });
        this.tone(240 * p, 0.3, { wave: 'square', vol: 0.06 * v, lp: 4000, attack: 0.002 });
        this.noise(0.35, { vol: 0.3 * v, type: 'bandpass', freq: 2400, q: 0.8, crackle: true, attack: 0.002 });
        break;
      case 'piston':
        this.tone(70, 0.16, { wave: 'sine', vol: 0.5 * v, to: 40 });
        this.noise(0.22, { vol: 0.12 * v, type: 'highpass', freq: 2200, delay: 0.04 });
        break;
      case 'hit':
        this.noise(0.07, { vol: 0.14 * v, type: 'lowpass', freq: 700 * p });
        break;
      case 'death':
        // a choked cry falling away, bone cracking, a wet thud as the body lands, and a last breath
        this.voice('death', { vol: 0.8 * v, pitch: p });
        this.noise(0.04, { vol: 0.34 * v, type: 'bandpass', freq: 1900, q: 1.5, attack: 0.001 });
        this.noise(0.14, { vol: 0.3 * v, type: 'lowpass', freq: 900, to: 220, attack: 0.002, delay: 0.02 });
        this.tone(105, 0.2, { wave: 'sine', vol: 0.5 * v, to: 42, delay: 0.3 });
        this.noise(0.1, { vol: 0.2 * v, type: 'lowpass', freq: 500, delay: 0.3, attack: 0.002 });
        this.noise(0.45, { vol: 0.07 * v, type: 'bandpass', freq: 800, to: 350, q: 0.8, delay: 0.4, attack: 0.12 });
        break;
      case 'groan':
        // "uuuhhh": a long, low moan
        this.voice('groan', { vol: 0.16 * v, pitch: p });
        break;
      case 'leaves':
        // a tree shaken: leaves rubbing (a flutter of random levels, not a swish), a bright fizz above, a branch swaying, a twig, and the last leaves settling
        this.rustle(0, 0.75, 0.22 * v, 2400 * p, 7500 * p);
        this.rustle(0.04, 0.6, 0.1 * v, 5200 * p, 11000 * p);
        this.noise(0.55, { vol: 0.09 * v, type: 'bandpass', freq: 420, to: 950, q: 0.6, attack: 0.18 });
        this.noise(0.006, { vol: 0.16 * v, type: 'highpass', freq: 2600, attack: 0.0005, delay: 0.1 });
        this.noise(0.005, { vol: 0.1 * v, type: 'highpass', freq: 3200, attack: 0.0005, delay: 0.31 });
        for (let i = 0; i < 7; i++) this.noise(0.012 + Math.random() * 0.012, { vol: 0.12 * v * (1 - i / 8), type: 'bandpass', freq: (3500 + Math.random() * 4500) * p, q: 1, attack: 0.002, delay: 0.7 + i * 0.07 + Math.random() * 0.04 });
        break;
      case 'rockHit':
        // a fist into a boulder: a deep thump, a hard crack, and rubble settling after
        this.tone(72 * p, 0.16, { wave: 'sine', vol: 0.55 * v, to: 44 * p, attack: 0.002 });
        this.noise(0.12, { vol: 0.22 * v, type: 'lowpass', freq: 650, to: 140, attack: 0.002 });
        this.noise(0.008, { vol: 0.28 * v, type: 'bandpass', freq: 2200 * p, q: 1.6, attack: 0.0005 });
        for (let i = 0; i < 6; i++) this.noise(0.005, { vol: 0.06 * v, type: 'bandpass', freq: 900 + Math.random() * 1600, q: 2, attack: 0.0005, delay: 0.05 + Math.random() * 0.15 });
        break;
      case 'punch':
        this.tone(95, 0.09, { wave: 'sine', vol: 0.35 * v, to: 55 });
        this.noise(0.05, { vol: 0.1 * v, type: 'lowpass', freq: 900 });
        break;
      case 'impact':
        // a boom for the countdown: a sub drop that rings out, a heavy thump, a long low rumble (pitch: higher on each beat, vol: bigger)
        this.tone(72 * p, 1.2, { wave: 'sine', vol: 0.8 * v, to: 24, attack: 0.003 });
        this.tone(130 * p, 0.5, { wave: 'sine', vol: 0.55 * v, to: 40, attack: 0.002 });
        this.noise(0.06, { vol: 0.28 * v, type: 'lowpass', freq: 1800, attack: 0.001 });
        this.noise(1.5, { vol: 0.45 * v, type: 'lowpass', freq: 420, to: 50, attack: 0.01, delay: 0.01 });
        this.tone(38 * p, 1.7, { wave: 'sine', vol: 0.3 * v, to: 26, attack: 0.08, delay: 0.05 });
        break;
      case 'wallBreak':
        this.noise(0.5, { vol: 0.4 * v, type: 'lowpass', freq: 1400, to: 200 });
        this.tone(70, 0.3, { wave: 'sine', vol: 0.4 * v, to: 35 });
        this.noise(0.12, { vol: 0.2 * v, type: 'highpass', freq: 2500, delay: 0.02 });
        break;
      case 'wireSnap':
        this.noise(0.06, { vol: 0.3 * v, type: 'highpass', freq: 3500 });
        this.noise(0.2, { vol: 0.12 * v, type: 'bandpass', freq: 2500, crackle: true, delay: 0.03 });
        break;
      case 'worn':
        this.tone(260, 0.4, { wave: 'square', vol: 0.06 * v, to: 90, lp: 900 });
        this.noise(0.3, { vol: 0.12 * v, type: 'bandpass', freq: 1500, to: 400, crackle: true });
        break;
      case 'thunder':
        this.noise(0.08, { vol: 0.45 * v, type: 'highpass', freq: 1800 });
        this.noise(2.6, { vol: 0.5 * v, type: 'lowpass', freq: 900, to: 60, attack: 0.03, delay: 0.05 });
        this.tone(45, 2.2, { wave: 'sine', vol: 0.35 * v, to: 30, attack: 0.08, delay: 0.1 });
        break;
      case 'heartbeat':
        this.tone(62, 0.16, { wave: 'sine', vol: 0.6 * v, to: 40 });
        this.tone(58, 0.14, { wave: 'sine', vol: 0.45 * v, to: 38, delay: 0.17 });
        break;
      case 'raidStart':
        // a low horn swell, then a hit
        this.tone(73, 1.2, { wave: 'sawtooth', vol: 0.12 * v, lp: 700, attack: 0.25 });
        this.tone(110, 1.2, { wave: 'sawtooth', vol: 0.08 * v, lp: 900, attack: 0.3 });
        this.tone(55, 0.6, { wave: 'sine', vol: 0.4 * v, to: 35, delay: 0.9 });
        this.noise(0.5, { vol: 0.14 * v, type: 'lowpass', freq: 600, delay: 0.9 });
        break;
      case 'win':
        // the plan stamped "held", then the fanfare
        this.tone(150, 0.12, { wave: 'sine', vol: 0.3 * v, to: 70 });
        this.noise(0.07, { vol: 0.16 * v, type: 'lowpass', freq: 1400, attack: 0.002 });
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.5, { wave: 'triangle', vol: 0.16 * v, delay: i * 0.12 }));
        this.tone(1047, 1.0, { wave: 'sine', vol: 0.08 * v, delay: 0.5 });
        break;
      case 'lose':
        [392, 349, 311, 233].forEach((f, i) => this.tone(f, 0.6, { wave: 'sawtooth', vol: 0.07 * v, lp: 1200, delay: i * 0.18 }));
        this.tone(58, 1.4, { wave: 'sine', vol: 0.35 * v, delay: 0.6 });
        break;
      case 'treeFall':
        // a creak, a crack, then the crash of branches
        this.tone(220, 0.5, { wave: 'sawtooth', vol: 0.06 * v, to: 120, lp: 900, vibrato: 9 });
        this.noise(0.08, { vol: 0.4 * v, type: 'highpass', freq: 2200, delay: 0.45 });
        this.noise(0.9, { vol: 0.35 * v, type: 'bandpass', freq: 1500, to: 300, q: 0.7, delay: 0.5 });
        this.tone(60, 0.5, { wave: 'sine', vol: 0.45 * v, to: 32, delay: 0.62 });
        break;
      case 'rockBreak':
        // stone cracking apart and rubble falling
        this.noise(0.06, { vol: 0.45 * v, type: 'highpass', freq: 3000 });
        this.tone(90, 0.25, { wave: 'sine', vol: 0.45 * v, to: 40 });
        for (let i = 0; i < 6; i++) this.noise(0.05, { vol: (0.2 - i * 0.025) * v, type: 'bandpass', freq: 1200 + Math.random() * 1600, q: 3, delay: 0.08 + i * 0.06 + Math.random() * 0.03 });
        break;
      case 'roar': {
        // "uurgh-hh": a rougher, louder zombie growl in two breaths
        // "hrrr... uuurgh": a short growl, then a longer moan
        const f = (88 + Math.random() * 16) * p;
        this.voice('roar', { vol: 0.3 * v, pitch: f / 96 });
        break;
      }
      case 'type':
        // a keyboard key: a sharp little plastic tick and a soft thock under it
        this.noise(0.018, { vol: 0.12 * v, type: 'highpass', freq: 3800 + Math.random() * 1500, attack: 0.001 });
        this.noise(0.03, { vol: 0.07 * v, type: 'bandpass', freq: (700 + Math.random() * 250) * p, q: 2, attack: 0.001, delay: 0.004 });
        break;
      case 'houseDestroyed':
        // the house giving way: a deep boom, timbers cracking, debris and glass
        this.tone(55, 1.2, { wave: 'sine', vol: 0.6 * v, to: 28 });
        this.noise(1.4, { vol: 0.5 * v, type: 'lowpass', freq: 1600, to: 150, attack: 0.005 });
        for (let i = 0; i < 5; i++) this.noise(0.07, { vol: 0.3 * v, type: 'highpass', freq: 2200, delay: 0.05 + i * 0.13 + Math.random() * 0.05 });
        for (let i = 0; i < 6; i++) this.tone(2400 + Math.random() * 2400, 0.12, { wave: 'triangle', vol: 0.05 * v, delay: 0.2 + i * 0.09 });
        this.groanLater(0.9);
        break;
      case 'warp':
        // the day sweeping past: a soft rising air sweep, a little sunset chime
        // going down, then a low gong as night lands
        this.noise(1.2, { vol: 0.12 * v, type: 'bandpass', freq: 400, to: 2400, q: 0.7, attack: 0.3 });
        [784, 659, 523, 392].forEach((f, i) => this.tone(f, 0.5, { wave: 'triangle', vol: 0.07 * v, delay: 0.25 + i * 0.18 }));
        this.tone(98, 1.6, { wave: 'sine', vol: 0.32 * v, delay: 1.25, attack: 0.01 });
        this.tone(196, 1.2, { wave: 'sine', vol: 0.1 * v, delay: 1.25, attack: 0.01 });
        break;
      case 'title':
        this.tone(55, 2.4, { wave: 'sawtooth', vol: 0.1 * v, lp: 400, attack: 0.6 });
        this.tone(82, 2.4, { wave: 'sawtooth', vol: 0.06 * v, lp: 500, attack: 0.8 });
        this.noise(2.4, { vol: 0.08 * v, type: 'bandpass', freq: 400, to: 1200, q: 0.6, attack: 0.8 });
        break;
    }
  }

  // ---- up close: active parts you can hear when zoomed in near them -------------------

  private nearby: { hum: GainNode; saw: GainNode; zap: GainNode } | null = null;

  /**
   * Levels (0..1) for the three close-up loops: the hum of live wire, saw blades
   * whirring, and tesla coils crackling. The scene sets these every frame from how
   * far you're zoomed in and what's working near the middle of the view.
   */
  setNearby(hum: number, saw: number, zap: number): void {
    const c = this.ctx;
    const bus = this.sfxBus;
    if (!c || !bus) return;
    if (!this.nearby) {
      if (!this.noiseBuf) this.noise(0.01, { vol: 0.0001 });
      const mk = () => {
        const g = c.createGain();
        g.gain.value = 0;
        g.connect(bus);
        return g;
      };
      const hum = mk();
      const saw = mk();
      const zap = mk();
      // hum: mains-style buzz, two low saws through a lowpass, with a slow throb
      for (const f of [60, 120]) {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        const lp = c.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 340;
        const g = c.createGain();
        g.gain.value = f === 60 ? 0.12 : 0.05;
        o.connect(lp).connect(g).connect(hum);
        o.start();
      }
      // saw: an electric motor spinning a blade, a steady mid whine with its
      // overtone, wavering a little as the blade wobbles
      const sl = c.createOscillator();
      sl.frequency.value = 6;
      const sg = c.createGain();
      sg.gain.value = 6;
      sl.connect(sg);
      for (const [f, g] of [
        [400, 0.07],
        [800, 0.03],
      ] as const) {
        const so = c.createOscillator();
        so.type = 'sawtooth';
        so.frequency.value = f;
        sg.connect(so.frequency);
        const sb = c.createBiquadFilter();
        sb.type = 'lowpass';
        sb.frequency.value = 1800;
        const sv = c.createGain();
        sv.gain.value = g;
        so.connect(sb).connect(sv).connect(saw);
        so.start();
      }
      sl.start();
      // tesla: crackling static, noise through a highpass, chopped by a fast flutter
      const zn = c.createBufferSource();
      zn.buffer = this.noiseBuf;
      zn.loop = true;
      const zh = c.createBiquadFilter();
      zh.type = 'highpass';
      zh.frequency.value = 2600;
      const zc = c.createGain();
      zc.gain.value = 0.5;
      const zl = c.createOscillator();
      zl.type = 'square';
      zl.frequency.value = 17;
      const zlg = c.createGain();
      zlg.gain.value = 0.5;
      zl.connect(zlg).connect(zc.gain);
      const zv = c.createGain();
      zv.gain.value = 0.16;
      zn.connect(zh).connect(zc).connect(zv).connect(zap);
      zn.start();
      zl.start();
      // under the crackle, the coil's harsh 120 Hz buzz
      const zb = c.createOscillator();
      zb.type = 'sawtooth';
      zb.frequency.value = 120;
      const zbl = c.createBiquadFilter();
      zbl.type = 'lowpass';
      zbl.frequency.value = 3000;
      const zbg = c.createGain();
      zbg.gain.value = 0.06;
      zb.connect(zbl).connect(zbg).connect(zap);
      zb.start();
      this.nearby = { hum, saw, zap };
    }
    const t = c.currentTime;
    const set = (g: GainNode, v: number) => g.gain.setTargetAtTime(this.muted ? 0 : Math.max(0, Math.min(1, v)), t, 0.12);
    set(this.nearby.hum, hum);
    set(this.nearby.saw, saw);
    set(this.nearby.zap, zap);
  }

  /** A zombie's moan a moment after something (the house falling). */
  private groanLater(sec: number): void {
    window.setTimeout(() => this.play('roar', { vol: 0.5, pitch: 0.85 }), sec * 1000);
  }

  // ---- ambience ---------------------------------------------------------------

  /** A looping bed: soft wind while building; wind and a low drone at night. */
  setAmbience(kind: 'none' | 'build' | 'night'): void {
    if (kind === this.ambienceKind) return;
    this.keepSong = kind === 'none' && (this.ambienceKind === 'night' || this.keepSong);
    this.ambienceKind = kind;
    this.ambience?.stop();
    this.ambience = null;
    if (kind !== 'none') this.startAmbience(kind, false);
    this.setMusic();
  }

  /** A result card is up (including one brought back after watching a raid): the raid song plays under it. */
  holdSong(): void {
    this.keepSong = true;
    this.music?.stop();
    this.raidSong?.play(1);
  }

  /** The result card's been left: the song ends. */
  endMusic(): void {
    this.keepSong = false;
    this.raidSong?.stop();
    if (this.ambienceKind === 'none') this.music?.stop();
  }

  /** Make sure the music matches the ambience (a screen coming back to the same ambience it left). */
  refreshMusic(): void {
    this.setMusic();
  }

  /** The music follows the ambience: full (and quiet) while building, lower at night so the fight is heard; off when there's none. */
  private setMusic(): void {
    // building has the quiet castle theme; the raid (night) has Dragon Fire
    if (this.ambienceKind === 'night') {
      this.music?.stop();
      this.raidSong?.play(1);
    } else if (this.ambienceKind === 'none' && this.keepSong) {
      // (the night's over: the song carries on under the result card)
    } else {
      this.raidSong?.stop();
      if (this.ambienceKind === 'none') this.music?.stop();
      else this.music?.play(1);
    }
  }

  private startAmbience(kind: 'build' | 'night', resumed: boolean): void {
    const c = this.ctx;
    const bus = this.ambBus;
    if (!c || !bus) return;
    if (resumed) this.ambience?.stop();
    const nodes: AudioScheduledSourceNode[] = [];
    const out = c.createGain();
    out.gain.setValueAtTime(0.0001, c.currentTime);
    out.gain.exponentialRampToValueAtTime(1, c.currentTime + 1.5);
    out.connect(bus);
    // wind: looping noise through a lowpass that slowly breathes
    if (!this.noiseBuf) this.noise(0.01, { vol: 0.0001 });
    const wind = c.createBufferSource();
    wind.buffer = this.noiseBuf;
    wind.loop = true;
    const wf = c.createBiquadFilter();
    wf.type = 'lowpass';
    wf.frequency.value = kind === 'night' ? 380 : 520;
    const wg = c.createGain();
    wg.gain.value = kind === 'night' ? 0.16 : 0.1;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.08;
    const lg = c.createGain();
    lg.gain.value = 180;
    lfo.connect(lg).connect(wf.frequency);
    wind.connect(wf).connect(wg).connect(out);
    wind.start();
    lfo.start();
    nodes.push(wind, lfo);
    let timer = 0;
    if (kind === 'night') {
      // a low drone under it all
      const drone = c.createOscillator();
      drone.type = 'sawtooth';
      drone.frequency.value = 49;
      const df = c.createBiquadFilter();
      df.type = 'lowpass';
      df.frequency.value = 220;
      const dg = c.createGain();
      dg.gain.value = 0.05;
      drone.connect(df).connect(dg).connect(out);
      drone.start();
      nodes.push(drone);
    }
    this.ambience = {
      stop: () => {
        window.clearInterval(timer);
        const t = c.currentTime;
        out.gain.cancelScheduledValues(t);
        out.gain.setValueAtTime(out.gain.value, t);
        out.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
        for (const n of nodes) n.stop(t + 0.85);
      },
    };
  }
}

/** The one sound engine. */
export const sfx = new Sound();
