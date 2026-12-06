// Big moments, drawn over a card: a canvas of sparks, dust, confetti and fireworks, a screen shake,
// and words that slam in a letter at a time (the best build, the win and the loss share these).

type Kind = 'dot' | 'sq' | 'line' | 'smoke';
interface P { x: number; y: number; vx: number; vy: number; gr: number; dr: number; d: number; l: number; r: number; c: string; kind: Kind }

export interface Fx {
  burst(x: number, y: number, n: number, cols: string[], speed?: number, r?: number): void;
  sparks(x: number, y: number, n: number, cols?: string[]): void;
  dust(x: number, y: number, n: number): void;
  confetti(n: number, from?: 'top' | 'corners'): void;
  firework(x: number, y: number, cols: string[]): void;
  stop(): void;
}

const CONFETTI = ['#ffd34d', '#8fe89d', '#7fe6f0', '#ff8a7a', '#c7a6ff', '#fff'];

/** A canvas over `host` (which must be positioned) that draws until stopped. */
export function fxOn(host: HTMLElement): Fx {
  const c = document.createElement('canvas');
  c.className = 'fx-canvas';
  host.appendChild(c);
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const ps: P[] = [];
  let w = 0;
  let h = 0;
  let raf = 0;
  const size = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    w = host.clientWidth;
    h = host.clientHeight;
    c.width = w * dpr;
    c.height = h * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  size();
  const ro = new ResizeObserver(size);
  ro.observe(host);
  const loop = () => {
    g.clearRect(0, 0, w, h);
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i] as P;
      p.x += p.vx; p.y += p.vy; p.vy += p.gr; p.vx *= p.dr; p.vy *= p.dr; p.l -= p.d;
      if (p.l <= 0 || p.y > h + 40) { ps.splice(i, 1); continue; }
      g.globalAlpha = Math.min(1, p.l);
      if (p.kind === 'sq') { g.save(); g.translate(p.x, p.y); g.rotate(p.x / 9 + p.l * 6); g.fillStyle = p.c; g.fillRect(-5, -2.5, 10, 5); g.restore(); }
      else if (p.kind === 'line') { g.strokeStyle = p.c; g.lineWidth = p.r; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 3, p.y - p.vy * 3); g.stroke(); }
      else { g.fillStyle = p.c; g.beginPath(); g.arc(p.x, p.y, p.kind === 'smoke' ? p.r * (2 - p.l) : p.r, 0, 7); g.fill(); }
    }
    g.globalAlpha = 1;
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  const add = (o: Partial<P> & { x: number; y: number; c: string }) => {
    if (ps.length < 900) ps.push({ vx: 0, vy: 0, gr: 0.12, dr: 0.99, d: 0.02, l: 1, r: 3, kind: 'dot', ...o });
  };
  const rnd = Math.random;
  return {
    burst(x, y, n, cols, speed = 6, r = 3) {
      for (let i = 0; i < n; i++) { const a = rnd() * 6.283, s = (0.3 + rnd()) * speed; add({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, c: cols[i % cols.length] as string, r, d: 0.014 + rnd() * 0.016 }); }
    },
    sparks(x, y, n, cols = ['#fff', '#ffd34d', '#ffb347']) {
      for (let i = 0; i < n; i++) { const a = rnd() * 6.283, s = 3 + rnd() * 8; add({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 2, c: cols[i % cols.length] as string, r: 2, kind: 'line', gr: 0.25, d: 0.03 }); }
    },
    dust(x, y, n) {
      for (let i = 0; i < n; i++) add({ x: x + (rnd() - 0.5) * 30, y, vx: (rnd() - 0.5) * 5, vy: -rnd() * 2, c: 'rgba(230,220,200,.5)', r: 4 + rnd() * 4, kind: 'smoke', gr: -0.01, dr: 0.95, d: 0.025 });
    },
    confetti(n, from = 'top') {
      for (let i = 0; i < n; i++) {
        const c = CONFETTI[i % CONFETTI.length] as string;
        if (from === 'top') add({ x: rnd() * w, y: -10 - rnd() * 300, vx: (rnd() - 0.5) * 2, vy: 2 + rnd() * 2.5, gr: 0.02, d: 0.004, l: 3, c, kind: 'sq' });
        else { const left = i % 2 === 0; add({ x: left ? 0 : w, y: h - 40, vx: (left ? 1 : -1) * (4 + rnd() * 6), vy: -9 - rnd() * 8, gr: 0.22, dr: 0.985, d: 0.006, l: 3, c, kind: 'sq' }); }
      }
    },
    firework(x, y, cols) {
      for (let i = 0; i < 70; i++) { const a = (i / 70) * 6.283, s = 3 + rnd() * 3.5; add({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, c: cols[i % cols.length] as string, r: 2.2, gr: 0.06, dr: 0.97, d: 0.012 }); }
    },
    stop() { cancelAnimationFrame(raf); ro.disconnect(); c.remove(); },
  };
}

/** Where an element's middle is, inside `host`. */
export function midOf(el: Element, host: Element): { x: number; y: number; bottom: number } {
  const r = el.getBoundingClientRect();
  const p = host.getBoundingClientRect();
  return { x: r.left - p.left + r.width / 2, y: r.top - p.top + r.height / 2, bottom: r.bottom - p.top };
}

export function shake(el: HTMLElement, n = 10, ms = 420): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const frames: Keyframe[] = Array.from({ length: 10 }, (_, i) => ({ transform: `translate(${(i % 2 ? -1 : 1) * n * (1 - i / 10)}px, ${((i % 3) - 1) * n * 0.7 * (1 - i / 10)}px)` }));
  el.animate([...frames, { transform: 'none' }], { duration: ms, easing: 'linear' });
}

export const wait = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

export const pop = (el: Element, kf: Keyframe[], o: KeyframeAnimationOptions) =>
  el.animate(kf, { fill: 'forwards', easing: 'cubic-bezier(.2,.9,.3,1.25)', ...o });

/** Counts a number up into `el`, easing out. */
export async function countUp(el: Element, to: number, ms: number, fmt: (v: number) => string = (v) => Math.round(v).toLocaleString('en-US')): Promise<void> {
  const t0 = performance.now();
  for (;;) {
    const k = Math.min(1, (performance.now() - t0) / ms);
    el.textContent = fmt(to * (1 - (1 - k) ** 3));
    if (k >= 1) return;
    await new Promise((ok) => requestAnimationFrame(ok));
  }
}
