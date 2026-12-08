// The inline post's opening: parts drop onto a blueprint, the wire draws itself, the paper
// wipes away to tonight's lawn, then tonight's zombies walk the lane into the traps, on a loop.

const ICON = (t: string) => `./assets/icons/${t}.svg`;
const SPRING = CSS.supports('animation-timing-function', 'linear(0, 1)')
  ? 'linear(0, .22 6%, .66 14%, 1.06 24%, 1.14 30%, 1.07 40%, .98 54%, 1.005 70%, 1)'
  : 'cubic-bezier(.34, 1.56, .64, 1)';
const OUT = 'cubic-bezier(.2, .8, .2, 1)';
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

type Walk = { type: string; tough: boolean };
let walkers: Walk[] = [{ type: 'shambler', tough: false }];
let started = false;

/** Who walks the lane: a couple of tonight's zombies, then its toughest. */
export function setSceneZombies(types: string[], lead?: string): void {
  const plain = types.filter((t) => t !== lead);
  const a = plain[0] ?? lead ?? 'shambler';
  const b = plain.find((t) => t !== a) ?? a;
  walkers = [{ type: a, tough: false }, { type: b, tough: false }, { type: lead ?? a, tough: true }];
  for (const w of walkers) new Image().src = ICON(w.type);
}

function add(parent: HTMLElement, cls: string, css: Partial<CSSStyleDeclaration> = {}, src?: string): HTMLElement {
  const e = document.createElement(src ? 'img' : 'div');
  e.className = cls;
  if (src) (e as HTMLImageElement).src = src;
  if (src) (e as HTMLImageElement).alt = '';
  Object.assign(e.style, css);
  parent.append(e);
  return e;
}

export function startScene(stage: HTMLElement, paper: HTMLElement): void {
  if (started || stage.hidden) {
    paper.hidden = true;
    return;
  }
  started = true;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  stage.replaceChildren();
  const W = Math.min(stage.clientWidth, 380);
  const H = stage.clientHeight;
  const x0 = (stage.clientWidth - W) / 2;
  // (the whole circuit, 2.4 tiles tall, sits in the middle of the stage, never taller than it, so it can't reach the text)
  // (and between the last line of the header and the first of the footer: those are the texts to keep clear)
  const sr = stage.getBoundingClientRect();
  const lastHead = document.querySelector('.splash header')?.lastElementChild?.getBoundingClientRect();
  const firstFoot = document.querySelector('.splash footer')?.firstElementChild?.getBoundingClientRect();
  const lo = lastHead && lastHead.height ? Math.max(0, lastHead.bottom - sr.top) + 6 : 0;
  const hi = firstFoot && firstFoot.height ? Math.min(H, firstFoot.top - sr.top) - 6 : H;
  const [from, to] = hi - lo > 60 ? [lo, hi] : [0, H];
  const T = Math.min(W / 5.4, (to - from) / 2.4);
  const BY = (from + to) / 2 - T * 0.7;
  const y = BY + T * 1.4;
  const PL = x0 + W * 0.24;
  const SAW = x0 + W * 0.5;
  const SP = x0 + W * 0.76;
  // (square icons get their height up front: before they load a bare img is 0 tall and sits off-centre, then jumps)
  const at = (x: number, yy: number, w: number) => ({ left: `${x}px`, top: `${yy}px`, width: `${w}px`, height: `${w}px` });

  const wire = add(stage, 'sc-wire', { left: `${SAW}px`, top: `${BY}px`, width: `${T * 0.14}px`, height: `${y - BY}px` });
  const parts = ([['pressure_plate', PL, y], ['saw_blade', SAW, y], ['spike_floor', SP, y], ['battery', SAW, BY]] as const).map(([t, x, yy]) =>
    add(stage, 'sc-part', at(x, yy, T), ICON(t)),
  );
  const [plate, saw, spikes] = parts as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const live = () => {
    saw.animate([{ rotate: '0deg' }, { rotate: '360deg' }], { duration: 320, iterations: Infinity });
    saw.animate([{ filter: 'none' }, { filter: 'drop-shadow(0 0 9px #ffd34d)' }], { duration: 400, direction: 'alternate', iterations: Infinity });
  };
  if (still) {
    paper.hidden = true;
    live();
    return;
  }

  // the blueprint
  wire.animate([{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], { duration: 700, delay: 1900, easing: OUT, fill: 'backwards' });
  parts.forEach((p, i) => {
    p.animate([{ transform: 'translateY(-160px) rotate(-25deg) scale(1.3)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 850, delay: 500 + i * 300, easing: SPRING, fill: 'backwards' });
    p.animate([{ filter: 'brightness(0) invert(1) opacity(.85)' }, { filter: 'none' }], { duration: 400, delay: 3000 + i * 120, fill: 'backwards' });
  });
  const cx = ((SAW / stage.clientWidth) * 100).toFixed(1);
  const cy = (((stage.offsetTop + y) / (paper.clientHeight || 1)) * 100).toFixed(1);

  const pop = (x: number, n: string, dies: boolean) => {
    if (dies)
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const d = T * (0.4 + (i % 3) * 0.15);
        const b = add(stage, `sc-bit ${i % 2 ? 'green' : ''}`, { left: `${x}px`, top: `${y}px` });
        b.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) scale(.3)`, opacity: 0 }], { duration: 520, easing: OUT, fill: 'forwards' }).onfinish = () => b.remove();
      }
    const t = add(stage, 'sc-num', { left: `${x}px`, top: `${y - T * 0.45}px` });
    t.textContent = n;
    t.animate([{ transform: 'scale(.6)', opacity: 0 }, { transform: 'translateY(-14px) scale(1.15)', opacity: 1, offset: 0.25 }, { transform: 'translateY(-34px)', opacity: 0 }], { duration: 900, easing: OUT, fill: 'forwards' }).onfinish = () => t.remove();
  };
  const leg = async (type: string, a: number, b: number, size: number, fast: boolean) => {
    const z = add(stage, 'sc-zombie', at(a, y, size), ICON(type));
    z.animate([{ rotate: '-7deg' }, { rotate: '7deg' }], { duration: 300, direction: 'alternate', iterations: Infinity, easing: 'ease-in-out' });
    const ms = ((b - a) / (W / 2600)) * (fast ? 0.55 : 1);
    await z.animate([{ left: `${a}px` }, { left: `${b}px` }], { duration: ms, fill: 'forwards' }).finished;
    z.remove();
  };
  const one = async ({ type, tough }: Walk, delay: number) => {
    await wait(delay);
    const size = T * (tough ? 0.95 : 0.78);
    const fast = type === 'sprinter';
    await leg(type, x0 - T, PL, size, fast);
    plate.animate([{ transform: 'scale(.86)', filter: 'brightness(1.5)' }, { transform: 'none', filter: 'none' }], { duration: 380, easing: OUT });
    await leg(type, PL, SAW - T * 0.38, size, fast);
    saw.animate([{ transform: 'scale(1.18)' }, { transform: 'none' }], { duration: 260, easing: OUT });
    pop(SAW - T * 0.2, '-24', !tough);
    if (!tough) return;
    await leg(type, SAW - T * 0.38, SP - T * 0.3, size, fast);
    spikes.animate([{ transform: 'scale(1.25)', filter: 'brightness(1.6)' }, { transform: 'none', filter: 'none' }], { duration: 320, easing: OUT });
    pop(SP - T * 0.15, '-40', true);
  };

  void (async () => {
    await wait(3200);
    paper.animate([{ clipPath: `circle(150% at ${cx}% ${cy}%)` }, { clipPath: `circle(0% at ${cx}% ${cy}%)` }], { duration: 900, easing: 'cubic-bezier(.6, 0, .3, 1)', fill: 'forwards' }).onfinish = () => (paper.hidden = true);
    await wait(600);
    live();
    for (;;) {
      await Promise.all(walkers.map((w, i) => one(w, i * 950)));
      await wait(1600);
    }
  })();
}
