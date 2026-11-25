// Sound for the whole game, synthesised with Web Audio (no files to load): UI
// clicks, building, the circuit firing, every trap, zombies, walls breaking,
// thunder, the heartbeat, music stings, and a night ambience bed.
//
// Browsers only allow sound after a user gesture, so the context is created (or
// resumed) on the first pointer or key press. Mute is remembered across visits.
// Rapid repeats (a saw hitting every step) are throttled per sound.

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
  | 'wireSnap'
  | 'worn'
  | 'thunder'
  | 'heartbeat'
  | 'raidStart'
  | 'win'
  | 'lose'
  | 'title'
  | 'whoosh'
  | 'warp';

/** Minimum gap (ms) between two plays of the same sound. */
const THROTTLE: Partial<Record<SoundId, number>> = {
  saw: 110,
  hit: 70,
  punch: 140,
  groan: 900,
  zap: 60,
  spike: 50,
  plate: 60,
  surge: 80,
  click: 30,
  wire: 60,
  place: 40,
};

class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private ambBus: GainNode | null = null;
  private last = new Map<SoundId, number>();
  private ambience: { stop(): void } | null = null;
  private ambienceKind: 'none' | 'build' | 'night' = 'none';
  muted = false;

  constructor() {
    try {
      this.muted = localStorage.getItem('holdout-muted') === '1';
    } catch {
      // storage blocked: start unmuted
    }
    const unlock = () => this.unlock();
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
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
      if (this.ambienceKind !== 'none') this.startAmbience(this.ambienceKind, true);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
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
      case 'click':
        this.tone(1400 * p, 0.04, { wave: 'triangle', vol: 0.12 * v });
        break;
      case 'select':
        this.tone(880 * p, 0.06, { wave: 'triangle', vol: 0.12 * v });
        this.tone(1320 * p, 0.07, { wave: 'triangle', vol: 0.09 * v, delay: 0.04 });
        break;
      case 'pick':
        this.tone(523 * p, 0.12, { wave: 'triangle', vol: 0.2 * v });
        this.tone(784 * p, 0.18, { wave: 'triangle', vol: 0.18 * v, delay: 0.07 });
        this.noise(0.12, { vol: 0.08 * v, type: 'highpass', freq: 3000 });
        break;
      case 'deal':
        this.noise(0.16, { vol: 0.1 * v, type: 'bandpass', freq: 900, to: 2600, q: 0.8 });
        break;
      case 'whoosh':
        this.noise(0.45, { vol: 0.12 * v, type: 'bandpass', freq: 300, to: 1800, q: 0.7, attack: 0.15 });
        break;
      case 'place':
        this.tone(180 * p, 0.12, { wave: 'sine', vol: 0.35 * v, to: 90 });
        this.noise(0.05, { vol: 0.12 * v, type: 'bandpass', freq: 1800 });
        break;
      case 'wire':
        this.tone(220 * p, 0.07, { wave: 'square', vol: 0.06 * v, lp: 1400 });
        this.noise(0.04, { vol: 0.06 * v, type: 'highpass', freq: 4000 });
        break;
      case 'wall':
        this.tone(140 * p, 0.14, { wave: 'triangle', vol: 0.3 * v, to: 80 });
        this.noise(0.09, { vol: 0.16 * v, type: 'lowpass', freq: 900 });
        break;
      case 'erase':
        this.tone(520 * p, 0.12, { wave: 'triangle', vol: 0.14 * v, to: 220 });
        break;
      case 'error':
        this.tone(150, 0.16, { wave: 'square', vol: 0.08 * v, lp: 700 });
        this.tone(118, 0.18, { wave: 'square', vol: 0.07 * v, lp: 700, delay: 0.09 });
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
      case 'saw':
        this.tone(620 * p, 0.12, { wave: 'sawtooth', vol: 0.05 * v, lp: 3500, vibrato: 60 });
        this.noise(0.1, { vol: 0.06 * v, type: 'bandpass', freq: 5000, q: 2 });
        break;
      case 'spike':
        this.noise(0.08, { vol: 0.25 * v, type: 'highpass', freq: 2500 });
        this.tone(320 * p, 0.08, { wave: 'square', vol: 0.08 * v, to: 160, lp: 2000 });
        break;
      case 'zap':
        this.noise(0.22, { vol: 0.3 * v, type: 'highpass', freq: 1800, crackle: true });
        this.tone(1800 * p, 0.18, { wave: 'sawtooth', vol: 0.05 * v, to: 400, lp: 6000 });
        break;
      case 'piston':
        this.tone(70, 0.16, { wave: 'sine', vol: 0.5 * v, to: 40 });
        this.noise(0.22, { vol: 0.12 * v, type: 'highpass', freq: 2200, delay: 0.04 });
        break;
      case 'hit':
        this.noise(0.07, { vol: 0.14 * v, type: 'lowpass', freq: 700 * p });
        break;
      case 'death':
        this.noise(0.18, { vol: 0.22 * v, type: 'lowpass', freq: 600, to: 200 });
        this.tone(110 * p, 0.5, { wave: 'sawtooth', vol: 0.06 * v, to: 55, lp: 600, vibrato: 7 });
        break;
      case 'groan':
        this.tone((95 + Math.random() * 30) * p, 1.1, { wave: 'sawtooth', vol: 0.05 * v, to: 70, lp: 500, vibrato: 5, attack: 0.2 });
        break;
      case 'punch':
        this.tone(95, 0.09, { wave: 'sine', vol: 0.35 * v, to: 55 });
        this.noise(0.05, { vol: 0.1 * v, type: 'lowpass', freq: 900 });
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
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.5, { wave: 'triangle', vol: 0.16 * v, delay: i * 0.12 }));
        this.tone(1047, 1.0, { wave: 'sine', vol: 0.08 * v, delay: 0.5 });
        break;
      case 'lose':
        [392, 349, 311, 233].forEach((f, i) => this.tone(f, 0.6, { wave: 'sawtooth', vol: 0.07 * v, lp: 1200, delay: i * 0.18 }));
        this.tone(58, 1.4, { wave: 'sine', vol: 0.35 * v, delay: 0.6 });
        break;
      case 'warp':
        // time skipping ahead: a rising whine over a rushing sweep, then a soft thump
        this.tone(140, 1.35, { wave: 'sawtooth', vol: 0.09 * v, to: 1800, lp: 3000, attack: 0.1 });
        this.tone(210, 1.35, { wave: 'triangle', vol: 0.06 * v, to: 2600, attack: 0.1 });
        this.noise(1.4, { vol: 0.16 * v, type: 'bandpass', freq: 300, to: 5000, q: 1.2, attack: 0.2 });
        this.tone(60, 0.5, { wave: 'sine', vol: 0.45 * v, to: 35, delay: 1.35 });
        break;
      case 'title':
        this.tone(55, 2.4, { wave: 'sawtooth', vol: 0.1 * v, lp: 400, attack: 0.6 });
        this.tone(82, 2.4, { wave: 'sawtooth', vol: 0.06 * v, lp: 500, attack: 0.8 });
        this.noise(2.4, { vol: 0.08 * v, type: 'bandpass', freq: 400, to: 1200, q: 0.6, attack: 0.8 });
        break;
    }
  }

  // ---- ambience ---------------------------------------------------------------

  /** A looping bed: soft wind while building; wind, crickets and a low drone at night. */
  setAmbience(kind: 'none' | 'build' | 'night'): void {
    if (kind === this.ambienceKind) return;
    this.ambienceKind = kind;
    this.ambience?.stop();
    this.ambience = null;
    if (kind !== 'none') this.startAmbience(kind, false);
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
      // crickets: little bursts of high chirps, now and then
      const chirp = () => {
        if (this.ambienceKind !== 'night' || !this.ctx || this.muted) return;
        const base = 4200 + Math.random() * 600;
        for (let i = 0; i < 3; i++) this.tone(base, 0.035, { wave: 'sine', vol: 0.025, delay: i * 0.07, bus: this.ambBus });
      };
      timer = window.setInterval(chirp, 900);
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
