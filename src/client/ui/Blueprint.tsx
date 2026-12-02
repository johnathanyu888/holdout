// A new part's blueprint: it unrolls, white lines draw the part, then it turns real and gets
// its stamp. The lines are the part's own art, stroked instead of filled.

import { useEffect, useRef } from 'preact/hooks';
import { icon } from './icons';

const SHAPES = 'path, rect, circle, ellipse, line, polyline, polygon';
/** When the first line's drawn, how long all of them take, and when it's real (ms). */
const FIRST = 520;
const DRAWING = 1500;
export const REAL_AT = 2250;

/** `part`: only this much of it found (per cent): the rest stays lines. */
export function Blueprint(p: { type: string; part?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    let on = true;
    void fetch(icon(p.type))
      .then((r) => r.text())
      .then((text) => {
        if (!on || !el) return;
        const svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement as unknown as SVGSVGElement;
        if (svg.nodeName !== 'svg') return;
        svg.removeAttribute('width');
        svg.removeAttribute('height');
        // (its shadow isn't part of it)
        svg.querySelectorAll('g[fill="#000"], [fill="#000"][opacity]').forEach((s) => s.remove());
        const real = svg.cloneNode(true) as SVGSVGElement;
        real.setAttribute('class', 'bp-real');
        const lines = svg;
        lines.setAttribute('class', 'bp-lines');
        const shapes = [...lines.querySelectorAll<SVGElement>(SHAPES)].filter((s) => !s.closest('defs'));
        shapes.forEach((s, i) => {
          s.setAttribute('pathLength', '1');
          s.style.animationDelay = `${FIRST + (i / Math.max(1, shapes.length)) * (DRAWING - 400)}ms`;
        });
        el.append(lines, real);
        // in the middle of the sheet, as big as it goes
        const b = lines.getBBox();
        const side = Math.max(b.width, b.height) * 1.12;
        const box = `${b.x + b.width / 2 - side / 2} ${b.y + b.height / 2 - side / 2} ${side} ${side}`;
        lines.setAttribute('viewBox', box);
        real.setAttribute('viewBox', box);
      })
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [p.type]);
  return (
    <div class={`bp ${p.part === undefined ? '' : 'partial'}`} style={p.part === undefined ? undefined : { '--p': `${p.part}%` }}>
      <div class="bp-art" ref={ref} />
      <i class="bp-flash" />
      <b class="bp-stamp">{p.part === undefined ? 'New part' : `${p.part}%`}</b>
    </div>
  );
}
