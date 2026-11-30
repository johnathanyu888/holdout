// What stands round each night's lawn besides its trees: buildings, roads, rails, water,
// wrecks and odds and ends that fit the place. Everything is drawn round (0, 0) in world
// px (a tile is 64), top-down, light from the top left, in the game's flat style.
//
// A landmark's `clear` radius keeps the trees off it. Things with `tall` draw over the
// zombies (like the trees); the rest lie on the ground.

export interface Landmark {
  x: number;
  y: number;
  svg: string;
  clear: number;
  tall?: boolean;
  rot?: number;
  scale?: number;
}
/** A line on the ground: a road, rails, water, a fence or a glowing crack; or a cable overhead. Trees keep off it. */
export interface Track {
  kind: 'road' | 'rail' | 'river' | 'fence' | 'crack' | 'cable';
  points: [number, number][];
  width: number;
  /** [edge, fill, detail] */
  colours: [string, string, string];
}
export interface Surroundings {
  tracks: Track[];
  marks: Landmark[];
}

const O = '#1E2328';

// ---- drawing helpers -------------------------------------------------------------------
const shadow = (w: number, h: number, r = 6) => `<rect x="${-w / 2 + 12}" y="${-h / 2 + 15}" width="${w}" height="${h}" rx="${r}" fill="#000" opacity=".28"/>`;
const steps = (from: number, to: number, by: number) => Array.from({ length: Math.max(0, Math.floor((to - from) / by) + 1) }, (_, i) => from + i * by);
const chimney = (x: number, y: number) =>
  `<rect x="${x - 9}" y="${y - 9}" width="18" height="18" rx="2" fill="#9A5A44" stroke="${O}" stroke-width="3"/><rect x="${x - 4.5}" y="${y - 4.5}" width="9" height="9" fill="#2A1C18"/>`;

/** A gabled roof from above, the ridge running across: a lit side and a shaded side, with boards. */
function gable(w: number, h: number, [lit, dark, line]: readonly [string, string, string], extra = ''): string {
  const x = -w / 2;
  const y = -h / 2;
  const boards = steps(x + 15, x + w - 8, 15)
    .map((bx) => `M${bx} ${y} V${y + h}`)
    .join(' ');
  return `${shadow(w, h)}<rect x="${x}" y="${y}" width="${w}" height="${h / 2}" fill="${lit}"/><rect x="${x}" y="0" width="${w}" height="${h / 2}" fill="${dark}"/><path d="${boards}" stroke="${line}" stroke-width="2" opacity=".55"/><rect x="${x}" y="-3.5" width="${w}" height="7" fill="${line}"/><path d="M${x + 7} ${y + 7} H${x + w - 14}" stroke="#fff" stroke-width="3.4" opacity=".4" stroke-linecap="round"/><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="none" stroke="${O}" stroke-width="5" stroke-linejoin="round"/>${extra}`;
}
/** A hipped roof: four slopes. */
function hip(w: number, h: number, [a, b, c, d]: readonly [string, string, string, string], extra = ''): string {
  const x = w / 2;
  const y = h / 2;
  const r = Math.max(0, x - y);
  return `${shadow(w, h)}<path d="M${-x} ${-y} H${x} L${r} 0 H${-r} Z" fill="${a}"/><path d="M${-x} ${-y} L${-r} 0 L${-x} ${y} Z" fill="${b}"/><path d="M${x} ${-y} L${r} 0 L${x} ${y} Z" fill="${c}"/><path d="M${-x} ${y} H${x} L${r} 0 H${-r} Z" fill="${d}"/><path d="M${-x} ${-y} L${-r} 0 L${-x} ${y} M${x} ${-y} L${r} 0 L${x} ${y} M${-r} 0 H${r}" fill="none" stroke="${O}" stroke-width="3" opacity=".6"/><rect x="${-x}" y="${-y}" width="${w}" height="${h}" rx="4" fill="none" stroke="${O}" stroke-width="5" stroke-linejoin="round"/>${extra}`;
}
/** A round roof in slices (a silo, a tower, a hut). */
function cone(r: number, [a, b]: readonly [string, string], n = 10, top = '#EEF2F5'): string {
  const p = (i: number) => `${(Math.cos((i / n) * Math.PI * 2) * r).toFixed(1)} ${(Math.sin((i / n) * Math.PI * 2) * r).toFixed(1)}`;
  const slices = Array.from({ length: n }, (_, i) => `<path d="M0 0 L${p(i)} A${r} ${r} 0 0 1 ${p(i + 1)} Z" fill="${i % 2 ? a : b}"/>`).join('');
  return `<circle cx="10" cy="13" r="${r}" fill="#000" opacity=".28"/>${slices}<path d="M0 0 L${p(0)} A${r} ${r} 0 0 1 ${p(n / 2)} Z" fill="#000" opacity=".13"/><circle r="${r}" fill="none" stroke="${O}" stroke-width="5"/><circle r="${r * 0.16}" fill="${top}" stroke="${O}" stroke-width="3"/>`;
}
const deck = (w: number, h: number, a: string, line: string) =>
  `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="2" fill="${a}" stroke="${O}" stroke-width="4"/><path d="${steps(-w / 2 + 11, w / 2 - 6, 11)
    .map((x) => `M${x} ${-h / 2} V${h / 2}`)
    .join(' ')}" stroke="${line}" stroke-width="2"/>`;
/** A pool with an uneven edge. */
const pool = (rx: number, ry: number, edge: string, fill: string, light: string) => {
  const d = (k: number) =>
    `M${-rx * k} 0 C${-rx * k} ${-ry * 0.8 * k} ${-rx * 0.5 * k} ${-ry * 1.1 * k} 0 ${-ry * 0.9 * k} C${rx * 0.5 * k} ${-ry * 1.15 * k} ${rx * 1.05 * k} ${-ry * 0.5 * k} ${rx * k} ${ry * 0.1 * k} C${rx * 0.95 * k} ${ry * k} ${rx * 0.3 * k} ${ry * 0.85 * k} ${-rx * 0.1 * k} ${ry * k} C${-rx * 0.7 * k} ${ry * 1.1 * k} ${-rx * k} ${ry * 0.6 * k} ${-rx * k} 0 Z`;
  return `<path d="${d(1.12)}" fill="${edge}"/><path d="${d(1)}" fill="${fill}" stroke="${O}" stroke-width="3" stroke-opacity=".5"/><path d="M${-rx * 0.6} ${-ry * 0.35} q${rx * 0.2} ${-ry * 0.2} ${rx * 0.45} ${-ry * 0.12} M${rx * 0.1} ${ry * 0.3} q${rx * 0.2} ${-ry * 0.14} ${rx * 0.42} 0" fill="none" stroke="${light}" stroke-width="4" stroke-linecap="round"/>`;
};
const car = (a: string, b: string, rust: string) =>
  `<rect x="-42" y="-19" width="100" height="50" rx="14" fill="#000" opacity=".25"/><rect x="-50" y="-25" width="100" height="50" rx="14" fill="${a}" stroke="${O}" stroke-width="4.5"/><path d="M-50 5 H50 V11 a14 14 0 0 1 -14 14 H-36 a14 14 0 0 1 -14 -14 Z" fill="${b}"/><path d="M14 -19 Q26 0 14 19 L2 15 V-15 Z M-26 -18 L-34 0 L-26 18 L-18 14 V-14 Z" fill="#2A343C" stroke="${O}" stroke-width="2.5"/><path d="M18 -12 L10 6" stroke="#8AA3B0" stroke-width="2.6" stroke-linecap="round"/><path d="M30 -20 l8 6 l8 -2 v12 l-9 -3 Z M-44 8 l10 4 l-2 8 l-9 -3 Z" fill="${rust}"/><rect x="-50" y="-25" width="100" height="50" rx="14" fill="none" stroke="${O}" stroke-width="4.5"/>`;
const tent = (a: string, b: string, c: string) =>
  `<path d="M-30 -24 H48 V44 H-30 Z" fill="#000" opacity=".25"/><path d="M-42 -34 H38 L30 0 H-34 Z" fill="${a}"/><path d="M-42 34 H38 L30 0 H-34 Z" fill="${b}"/><path d="M38 -34 L30 0 L38 34 L18 0 Z" fill="${c}"/><path d="M-42 -34 H38 V34 H-42 Z M-34 0 H30" fill="none" stroke="${O}" stroke-width="4.5" stroke-linejoin="round"/><path d="M-42 -34 l-12 -8 M38 -34 l12 -8 M-42 34 l-12 8 M38 34 l12 8" stroke="${O}" stroke-width="2.4"/>`;
const fire = `<g fill="#7E8892" stroke="${O}" stroke-width="2.6"><circle cx="-18" cy="0" r="6"/><circle cx="-9" cy="-16" r="6"/><circle cx="9" cy="-16" r="6"/><circle cx="18" cy="0" r="6"/><circle cx="9" cy="16" r="6"/><circle cx="-9" cy="16" r="6"/></g><circle r="12" fill="#3A2A20"/><path d="M-8 -6 L8 6 M-8 6 L8 -6" stroke="#7A4A2A" stroke-width="5" stroke-linecap="round"/><path d="M0 -11 C9 -4 8 6 0 8 C-8 6 -9 -3 0 -11 Z" fill="#F29A3C"/><path d="M0 -5 C5 -1 4 5 0 6 C-4 5 -5 0 0 -5 Z" fill="#FFE07A"/>`;
const hay = `<circle cx="5" cy="7" r="24" fill="#000" opacity=".25"/><circle r="24" fill="#D9B45A" stroke="${O}" stroke-width="4"/><path d="M14 0 A14 14 0 1 1 0 -14 A9 9 0 1 1 -7 2" fill="none" stroke="#A67F34" stroke-width="3.4" stroke-linecap="round"/><path d="M-17 -8 A19 19 0 0 1 -6 -18" stroke="#F3DA90" stroke-width="3" fill="none" stroke-linecap="round"/>`;
const barrel = (a: string, b: string) =>
  `<circle cx="3" cy="4" r="13" fill="#000" opacity=".25"/><circle r="13" fill="${a}" stroke="${O}" stroke-width="3.4"/><circle r="8" fill="${b}"/><path d="M-8 -5 A9 9 0 0 1 -3 -9" stroke="#fff" opacity=".5" stroke-width="2.4" fill="none" stroke-linecap="round"/>`;
const crate = (s = 30) =>
  `<rect x="${-s / 2 + 4}" y="${-s / 2 + 5}" width="${s}" height="${s}" fill="#000" opacity=".25"/><rect x="${-s / 2}" y="${-s / 2}" width="${s}" height="${s}" rx="2" fill="#B5824A" stroke="${O}" stroke-width="3.4"/><path d="M${-s / 2} ${-s / 2} L${s / 2} ${s / 2} M${s / 2} ${-s / 2} L${-s / 2} ${s / 2}" stroke="#7F552A" stroke-width="3.4"/><rect x="${-s / 2}" y="${-s / 2}" width="${s}" height="${s}" rx="2" fill="none" stroke="${O}" stroke-width="3.4"/>`;
const group = (...parts: [number, number, string, number?][]) => parts.map(([x, y, s, r]) => `<g transform="translate(${x} ${y})${r ? ` rotate(${r})` : ''}">${s}</g>`).join('');
/** Rows of something. */
const rows = (n: number, m: number, gapX: number, gapY: number, one: (i: number, j: number) => string) =>
  Array.from({ length: n }, (_, i) =>
    Array.from({ length: m }, (_, j) => `<g transform="translate(${(i - (n - 1) / 2) * gapX} ${(j - (m - 1) / 2) * gapY})">${one(i, j)}</g>`).join(''),
  ).join('');
const soil = (w: number, h: number, a: string, line: string, gap: number) =>
  `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="10" fill="${a}" stroke="${O}" stroke-opacity=".35" stroke-width="3"/><path d="${steps(-h / 2 + gap / 2, h / 2 - 4, gap)
    .map((y) => `M${-w / 2 + 8} ${y} H${w / 2 - 8}`)
    .join(' ')}" stroke="${line}" stroke-width="6" stroke-linecap="round"/>`;
const well = `<circle cx="5" cy="7" r="27" fill="#000" opacity=".25"/><circle r="27" fill="#8E98A2" stroke="${O}" stroke-width="4.5"/><circle r="17" fill="#25455C" stroke="${O}" stroke-width="3.4"/><path d="M-10 -6 q6 -6 13 -3" stroke="#7FBFE0" stroke-width="3" fill="none" stroke-linecap="round"/><g stroke="${O}" stroke-width="2"><path d="M0 -27 V-17 M19 -19 L12 -12 M27 0 H17 M19 19 L12 12 M0 27 V17 M-19 19 L-12 12 M-27 0 H-17 M-19 -19 L-12 -12"/></g><rect x="-34" y="-4" width="68" height="8" rx="3" fill="#7A5A3A" stroke="${O}" stroke-width="3"/>`;
const windmill = `${cone(40, ['#B5493C', '#9A3A30'], 8, '#C9D0D8')}<g transform="rotate(20)"><g stroke="${O}" stroke-width="3"><g fill="#E8E2D2">${[0, 90, 180, 270].map((r) => `<path transform="rotate(${r})" d="M5 -10 H24 V-84 H8 Z"/>`).join('')}</g><g fill="#7A5A3A">${[0, 90, 180, 270].map((r) => `<rect transform="rotate(${r})" x="-4" y="-86" width="8" height="86"/>`).join('')}</g></g><circle r="9" fill="#5E4630" stroke="${O}" stroke-width="3"/></g>`;
const grave = (c = '#8A959B') =>
  `<path d="M-13 10 H13 V46 Q0 54 -13 46 Z" fill="#3A3128" opacity=".6"/><path d="M-13 8 V-8 A13 13 0 0 1 13 -8 V8 Z" fill="${c}" stroke="${O}" stroke-width="3.6" stroke-linejoin="round"/><path d="M0 -12 V2 M-5 -7 H5" stroke="#4B555C" stroke-width="3" stroke-linecap="round"/>`;
const openGrave = `<path d="M-20 -32 H20 V32 H-20 Z" fill="#17120E" stroke="#5C4A38" stroke-width="7" stroke-linejoin="round"/><path d="M28 -26 C46 -22 50 18 30 30 C24 14 24 -10 28 -26 Z" fill="#6B5642" stroke="${O}" stroke-width="3"/><path d="M-13 -25 V25" stroke="#000" stroke-width="8" opacity=".4"/>`;
const RIBS = 'M-70 0 H62 M-44 0 C-46 -22 -34 -36 -24 -40 M-14 0 C-16 -26 -4 -42 8 -46 M18 0 C16 -22 26 -34 38 -38 M-44 0 C-46 22 -34 36 -24 40 M-14 0 C-16 26 -4 42 8 46 M18 0 C16 22 26 34 38 38';
const ribs = `<g fill="none" stroke-linecap="round"><path d="${RIBS}" stroke="${O}" stroke-width="13"/><path d="${RIBS}" stroke="#EFE6CE" stroke-width="7"/></g><path d="M58 -18 C82 -22 98 -8 98 0 C98 8 82 22 58 18 Z" fill="#EFE6CE" stroke="${O}" stroke-width="4"/><circle cx="74" cy="-7" r="4.5" fill="${O}"/><circle cx="74" cy="7" r="4.5" fill="${O}"/>`;
const cart = `<rect x="-22" y="-14" width="54" height="40" rx="5" fill="#000" opacity=".25"/><rect x="-27" y="-20" width="54" height="40" rx="5" fill="#6B7580" stroke="${O}" stroke-width="4.5"/><rect x="-19" y="-12" width="38" height="24" fill="#3A2A1C"/><g fill="#E0A83C" stroke="${O}" stroke-width="2"><circle cx="-8" cy="-2" r="7"/><circle cx="5" cy="3" r="8"/><circle cx="10" cy="-6" r="5"/></g>`;
const snowman = `<circle cx="6" cy="9" r="26" fill="#1E3A52" opacity=".2"/><circle r="25" fill="#EDF6FA" stroke="${O}" stroke-width="4"/><circle cx="-3" cy="-4" r="15" fill="#fff" stroke="${O}" stroke-width="3.4"/><circle cx="-3" cy="-5" r="8" fill="#3A4250" stroke="${O}" stroke-width="2.6"/><path d="M6 2 L20 9 L8 8 Z" fill="#F08A3C" stroke="${O}" stroke-width="2"/><path d="M-22 -8 L-40 -20 M22 8 L40 22" stroke="#6B4A32" stroke-width="4" stroke-linecap="round"/>`;
const igloo = `<circle cx="10" cy="13" r="52" fill="#1E3A52" opacity=".22"/><path d="M34 -20 H76 V20 H34 Z" fill="#C4DCEA" stroke="${O}" stroke-width="4.5"/><circle r="52" fill="#E3F0F7" stroke="${O}" stroke-width="5"/><g fill="none" stroke="#9FC0D6" stroke-width="3"><circle r="36"/><circle r="19"/><path d="M0 -52 V-36 M45 -26 L31 -18 M45 26 L31 18 M0 52 V36 M-45 26 L-31 18 M-45 -26 L-31 -18 M25 -25 L13 -13 M25 25 L13 13 M-25 25 L-13 13 M-25 -25 L-13 -13"/></g><path d="M-38 -18 A42 42 0 0 1 -12 -40" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M76 -12 V12" stroke="#25455C" stroke-width="7"/>`;
const boat = `<path d="M-52 10 Q-20 44 50 20 Q68 10 50 -2 Z" fill="#000" opacity=".22"/><path d="M-58 0 Q-24 -34 44 -14 Q64 0 44 14 Q-24 34 -58 0 Z" fill="#8A6238" stroke="${O}" stroke-width="4.5"/><path d="M-42 0 Q-18 -21 38 -8 Q48 0 38 8 Q-18 21 -42 0 Z" fill="#5E4228"/><path d="M-18 -15 V15 M18 -12 V12" stroke="#B5824A" stroke-width="9"/><path d="M-30 30 L40 -34" stroke="${O}" stroke-width="7" stroke-linecap="round"/><path d="M-30 30 L40 -34" stroke="#D9B98F" stroke-width="3.6" stroke-linecap="round"/>`;
const gator = `<g fill="#3E572E" stroke="${O}" stroke-width="3"><path d="M18 -16 l12 -14 l8 4 l-8 14 Z M18 16 l12 14 l8 -4 l-8 -14 Z M-34 -14 l-10 -14 l-8 4 l6 14 Z M-34 14 l-10 14 l-8 -4 l6 -14 Z"/></g><path d="M-86 4 C-60 -14 -30 -18 -4 -16 C18 -22 40 -16 52 -9 L92 -6 Q98 0 92 6 L52 9 C40 16 18 22 -4 16 C-30 18 -60 14 -86 4 Z" fill="#4F6B3A" stroke="${O}" stroke-width="4"/><path d="M-56 0 H40" stroke="#33492A" stroke-width="7" stroke-dasharray="8 6"/><g fill="#FFE07A" stroke="${O}" stroke-width="2"><circle cx="44" cy="-8" r="4.5"/><circle cx="44" cy="8" r="4.5"/></g>`;
const dish = `<circle cx="12" cy="16" r="62" fill="#000" opacity=".3"/><circle r="62" fill="#8E98A2" stroke="${O}" stroke-width="5"/><circle r="50" fill="#B4BDC6"/><circle cx="-4" cy="-5" r="34" fill="#C9D0D8"/><circle cx="-8" cy="-9" r="16" fill="#E3E8EC"/><path d="M0 -62 V62 M-62 0 H62 M-44 -44 L44 44 M44 -44 L-44 44" stroke="#7E8892" stroke-width="2"/><path d="M-40 34 L0 0 L40 30 M0 0 L4 -46" fill="none" stroke="${O}" stroke-width="7"/><path d="M-40 34 L0 0 L40 30 M0 0 L4 -46" fill="none" stroke="#6B7580" stroke-width="3"/><circle r="9" fill="#E8574A" stroke="${O}" stroke-width="3.4"/><path d="M36 -56 L66 -22 L46 -10 L26 -30 Z" fill="#3B2E58"/>`;
const dome = (a: string, b: string, c: string) =>
  `<circle cx="12" cy="16" r="66" fill="#000" opacity=".3"/><circle r="66" fill="#6B7580" stroke="${O}" stroke-width="5"/><circle r="54" fill="${a}" stroke="${O}" stroke-width="3.4"/><circle cx="-6" cy="-7" r="40" fill="${b}"/><circle cx="-13" cy="-15" r="20" fill="${c}"/><path d="M0 -54 C-26 -20 -26 20 0 54 M0 -54 C26 -20 26 20 0 54 M-54 0 H54 M-46 -28 H46 M-46 28 H46" fill="none" stroke="${O}" stroke-width="2.6" opacity=".55"/><g fill="#FFD34D" stroke="${O}" stroke-width="2">${[0, 60, 120, 180, 240, 300].map((d) => `<circle cx="${(Math.cos((d * Math.PI) / 180) * 60).toFixed(1)}" cy="${(Math.sin((d * Math.PI) / 180) * 60).toFixed(1)}" r="3.4"/>`).join('')}</g>`;
const crater = `<path d="M-82 -8 C-84 -50 -38 -74 4 -70 C50 -72 88 -36 84 4 C88 46 46 74 0 70 C-48 74 -84 40 -82 -8 Z" fill="#5E4C8C" stroke="${O}" stroke-width="4"/><path d="M-62 -4 C-62 -36 -28 -54 4 -52 C38 -54 64 -26 62 4 C64 34 34 54 0 52 C-36 54 -62 30 -62 -4 Z" fill="#241A3A"/><path d="M-46 4 C-46 -20 -22 -36 4 -34 C28 -36 46 -16 44 6 C44 26 24 38 0 36 C-26 38 -46 24 -46 4 Z" fill="#1F6A74"/><path d="M-24 -12 L2 -26 L24 -10 L20 14 L-4 22 L-24 10 Z" fill="#4A3A66" stroke="${O}" stroke-width="4" stroke-linejoin="round"/><path d="M-16 -8 L0 -18 L10 -6 L-2 2 Z" fill="#7C6AAE"/><path d="M-10 12 L2 2 L14 8 M2 2 V-8" stroke="#7FE6F0" stroke-width="4" fill="none" stroke-linecap="round"/>`;
const tanks = `${group(
  [-34, 0, `<circle cx="8" cy="10" r="30" fill="#000" opacity=".3"/><circle r="30" fill="#8E98A2" stroke="${O}" stroke-width="4.5"/><circle r="20" fill="#7FE6A0" stroke="${O}" stroke-width="3"/><circle cx="-5" cy="-6" r="9" fill="#C8FFD8"/>`],
  [38, 6, `<circle cx="8" cy="10" r="30" fill="#000" opacity=".3"/><circle r="30" fill="#8E98A2" stroke="${O}" stroke-width="4.5"/><circle r="20" fill="#3A4250" stroke="${O}" stroke-width="3"/><path d="M-14 -14 L2 2 L-6 12 L14 18" stroke="#7FE6A0" stroke-width="3.4" fill="none"/>`],
)}<path d="M-6 0 H10" stroke="${O}" stroke-width="13"/><path d="M-6 0 H10" stroke="#AEB6BF" stroke-width="7"/>`;
const mine = `<path d="M-90 40 C-96 -20 -60 -70 -4 -72 C56 -72 96 -24 88 40 L50 52 H-52 Z" fill="#8F4526" stroke="${O}" stroke-width="6" stroke-linejoin="round"/><path d="M-72 22 C-74 -22 -46 -54 -4 -56 C40 -56 70 -22 68 20 L40 28 H-42 Z" fill="#B75F34"/><path d="M-50 -4 C-46 -30 -26 -42 -2 -42 C20 -42 34 -32 38 -18 C10 -26 -26 -22 -50 -4 Z" fill="#D47F48"/><rect x="-34" y="2" width="68" height="58" fill="#17100A" stroke="${O}" stroke-width="4"/><path d="M-36 60 V0 M36 60 V0" stroke="#7A5230" stroke-width="12"/><rect x="-46" y="-8" width="92" height="15" rx="2" fill="#9A6A3C" stroke="${O}" stroke-width="4"/>`;
const tower = `<g stroke-linecap="round"><path d="M-46 -46 L46 46 M46 -46 L-46 46" stroke="${O}" stroke-width="10"/><path d="M-46 -46 L46 46 M46 -46 L-46 46" stroke="#7A5A3A" stroke-width="5"/></g>`;
const waterTower = group([0, 0, tower], [0, 0, cone(46, ['#B5824A', '#9A6A3C'], 12, '#6E4826')]);
const pads = (n: number) =>
  Array.from({ length: n }, (_, i) => `<g transform="translate(${[-40, 20, 46, -8, -52][i]} ${[14, -22, 18, 30, -20][i]}) rotate(${i * 70})"><path d="M0 0 L11 -5 A12 12 0 1 0 11 5 Z" fill="#4E8F5A" stroke="${O}" stroke-width="2.4"/></g>`).join('');
const scarecrow = `<path d="M-40 4 H40" stroke="${O}" stroke-width="9" stroke-linecap="round"/><path d="M-40 4 H40" stroke="#9A6A3C" stroke-width="5" stroke-linecap="round"/><path d="M-22 -8 H22 L18 14 H-18 Z" fill="#4A6FA3" stroke="${O}" stroke-width="3.4"/><circle r="17" fill="#D9A83C" stroke="${O}" stroke-width="3.6"/><circle r="9" fill="#B5842A" stroke="${O}" stroke-width="2.4"/>`;
const picnic = `<rect x="-36" y="-30" width="80" height="72" fill="#000" opacity=".2"/><rect x="-42" y="-38" width="80" height="14" fill="#A87B4C" stroke="${O}" stroke-width="3.4"/><rect x="-42" y="24" width="80" height="14" fill="#A87B4C" stroke="${O}" stroke-width="3.4"/><rect x="-42" y="-18" width="80" height="36" fill="#C4945E" stroke="${O}" stroke-width="3.6"/><path d="M-42 -6 H38 M-42 6 H38" stroke="#8A6238" stroke-width="2"/>`;
const wagon = `<rect x="-44" y="-22" width="104" height="60" rx="10" fill="#000" opacity=".25"/><g fill="#5E4228" stroke="${O}" stroke-width="3.4"><rect x="-38" y="-36" width="26" height="9" rx="4"/><rect x="14" y="-36" width="26" height="9" rx="4"/><rect x="-38" y="27" width="26" height="9" rx="4"/><rect x="14" y="27" width="26" height="9" rx="4"/></g><rect x="-52" y="-28" width="104" height="56" rx="12" fill="#EFE6CE" stroke="${O}" stroke-width="4.5"/><path d="M-50 4 H50 V16 a12 12 0 0 1 -12 10 H-38 a12 12 0 0 1 -12 -10 Z" fill="#D3C6A2"/><path d="M-26 -26 V26 M0 -26 V26 M26 -26 V26" stroke="#B3A37A" stroke-width="3.4"/><path d="M52 -8 L84 -2 M52 8 L84 2" stroke="${O}" stroke-width="5"/>`;
const sled = `<path d="M-40 -16 H34 Q48 -16 46 -4 M-40 16 H34 Q48 16 46 4" fill="none" stroke="${O}" stroke-width="8" stroke-linecap="round"/><path d="M-40 -16 H34 Q48 -16 46 -4 M-40 16 H34 Q48 16 46 4" fill="none" stroke="#E0483A" stroke-width="4" stroke-linecap="round"/><g fill="#B5824A" stroke="${O}" stroke-width="3"><rect x="-32" y="-18" width="60" height="9"/><rect x="-32" y="-4.5" width="60" height="9"/><rect x="-32" y="9" width="60" height="9"/></g>`;
const liftTower = `<rect x="-20" y="0" width="60" height="26" rx="5" fill="#1E3A52" opacity=".2"/><rect x="-34" y="-10" width="68" height="20" rx="5" fill="#E8574A" stroke="${O}" stroke-width="4"/><circle r="14" fill="#AEB6BF" stroke="${O}" stroke-width="4"/><circle cx="-24" r="6" fill="#3A4250"/><circle cx="24" r="6" fill="#3A4250"/>`;
const chair = `<rect x="-6" y="4" width="28" height="22" rx="5" fill="#1E3A52" opacity=".2"/><rect x="-16" y="-11" width="32" height="22" rx="5" fill="#E8B83C" stroke="${O}" stroke-width="3.4"/><path d="M0 -11 V11" stroke="${O}" stroke-width="2.4"/>`;
const ice = `${pool(104, 74, '#EAF4FA', '#9FD2EA', '#E4F6FF')}<path d="M-40 -10 L-10 4 L4 -20 M-10 4 L-4 34 M30 -6 L50 14 L72 8" fill="none" stroke="#E4F6FF" stroke-width="3" stroke-linecap="round"/>`;
const derrick = `<rect x="-38" y="-28" width="96" height="80" fill="#000" opacity=".22"/>${deck(88, 78, '#9A6A3C', '#6E4826')}<path d="M-34 -30 L34 30 M34 -30 L-34 30" stroke="${O}" stroke-width="11"/><path d="M-34 -30 L34 30 M34 -30 L-34 30" stroke="#8E98A2" stroke-width="6"/><circle r="15" fill="#4A5260" stroke="${O}" stroke-width="4"/><circle r="6" fill="#17100A"/>`;
const mausoleum = `${shadow(132, 110)}<rect x="-66" y="-55" width="132" height="110" rx="3" fill="#7E8892" stroke="${O}" stroke-width="5"/><path d="M-50 -42 H50 L0 0 Z" fill="#B4BDC6"/><path d="M-50 -42 L0 0 L-50 42 Z" fill="#9AA3AD"/><path d="M50 -42 L0 0 L50 42 Z" fill="#737D87"/><path d="M-50 42 H50 L0 0 Z" fill="#646E78"/><rect x="-50" y="-42" width="100" height="84" fill="none" stroke="${O}" stroke-width="3"/><path d="M0 -18 V14 M-10 -8 H10" stroke="#EEF2F5" stroke-width="7" stroke-linecap="round"/><g fill="#C9D0D8" stroke="${O}" stroke-width="3"><circle cx="-58" cy="-47" r="8"/><circle cx="58" cy="-47" r="8"/><circle cx="-58" cy="47" r="8"/><circle cx="58" cy="47" r="8"/></g>`;
const chapel = `${gable(190, 104, ['#5B6E86', '#42536A', '#33425A'])}<g transform="translate(64 0)">${hip(72, 72, ['#75899F', '#647A92', '#3E4F66', '#344458'])}<path d="M0 -17 V17 M-11 -6 H11" stroke="#E8D9A0" stroke-width="7" stroke-linecap="round"/></g><path d="M-70 -34 l22 8 l-4 20 l-18 -6 Z" fill="#17120E" stroke="${O}" stroke-width="3"/>`;
const fountain = `<circle cx="6" cy="9" r="46" fill="#000" opacity=".28"/><circle r="46" fill="#8E98A2" stroke="${O}" stroke-width="5"/><circle r="35" fill="#2F4A44" stroke="${O}" stroke-width="3.4"/><circle r="16" fill="#AEB6BF" stroke="${O}" stroke-width="4"/><circle r="7" fill="#6B7580"/><path d="M-26 -10 q4 -9 13 -13 M18 20 q8 -3 11 -10" stroke="#7DA685" stroke-width="3.4" fill="none" stroke-linecap="round"/>`;
const stump = (a = '#C49A66') =>
  `<circle cx="5" cy="6" r="20" fill="#000" opacity=".25"/><path d="M-22 4 L-18 -14 L-2 -22 L16 -16 L22 2 L14 18 L-4 22 L-18 16 Z" fill="#6B4A32" stroke="${O}" stroke-width="4" stroke-linejoin="round"/><circle r="13" fill="${a}"/><circle r="8" fill="none" stroke="#8A6238" stroke-width="2"/><circle r="3.4" fill="none" stroke="#8A6238" stroke-width="2"/>`;
const vent = `${shadow(60, 60)}<rect x="-30" y="-30" width="60" height="60" rx="6" fill="#8E98A2" stroke="${O}" stroke-width="4.5"/><path d="M-18 -18 H18 M-18 -6 H18 M-18 6 H18 M-18 18 H18" stroke="#4A5260" stroke-width="5"/>`;

type Three = readonly [string, string, string];
const RED: Three = ['#C4503F', '#983A2E', '#6E281F'];
const SLATE: Three = ['#7E93A8', '#5F7389', '#47586C'];
const WOOD: Three = ['#B5824A', '#8F6336', '#6A4724'];
const STRAW: Three = ['#DDB85A', '#B8923C', '#8F6E28'];
const SNOW: Three = ['#FAFDFE', '#BCD3E2', '#8FB2C8'];
const MOSS: Three = ['#7A8A4A', '#5E6E38', '#46542A'];
const TIN: Three = ['#B9876A', '#96664C', '#6E4630'];
const LAB = ['#AEB6BF', '#8E98A2', '#6B7580', '#5E6670'] as const;
const WATER = ['#8AB05A', '#4FA3C7', '#A8DDF0'] as [string, string, string];
const MURK = ['#39482A', '#3F6B66', '#7FB0A4'] as [string, string, string];
const IRON = ['#14181B', '#3A4250', '#5E6670'] as [string, string, string];
const RAIL = ['#C48F4E', '#6E4826', '#AEB6BF'] as [string, string, string];
const PLANKS = [O, '#C4945E', '#8A6238'] as [string, string, string];
const rust = barrel('#A85A34', '#C4743F');
const pump = (i: number, j: number) =>
  (i * 3 + j * 5) % 7 === 0
    ? '<path d="M-8 4 q8 -14 16 0" stroke="#6F8F3A" stroke-width="5" fill="none" stroke-linecap="round"/>'
    : `<circle r="${11 + ((i + j) % 3) * 2.4}" fill="#E07A22" stroke="${O}" stroke-width="3"/><path d="M0 -10 C-5 -4 -5 4 0 10 M0 -10 C5 -4 5 4 0 10" stroke="#B4551A" stroke-width="2" fill="none"/><circle r="3" fill="#5F7A2E"/>`;
const corn = () => '<path d="M0 8 V-8 M0 0 L-8 -7 M0 0 L8 -7" stroke="#E3C04A" stroke-width="4.4" stroke-linecap="round"/>';
const stones = ['#8A959B', '#97A1A6', '#7B868C'];
const aGrave = (i: number, j = 0) => grave(stones[(i + j) % 3]);

// ---- the places -------------------------------------------------------------------------
// (the lawn is 256..1280; what's outside about -100..1640 is in the shade of the distance)
export const AROUND: Record<string, Surroundings> = {
  meadow: {
    tracks: [
      { kind: 'river', points: [[1040, -760], [1000, -300], [1110, -60], [1300, 70], [1560, 40], [2300, -60]], width: 70, colours: WATER },
      { kind: 'road', points: [[130, 200], [60, 400], [-120, 520], [-760, 560]], width: 60, colours: ['#8F7A45', '#C9AE72', '#B39657'] },
      { kind: 'road', points: [[1276, 1010], [1430, 1060], [1600, 1010], [2300, 1080]], width: 60, colours: ['#8F7A45', '#C9AE72', '#B39657'] },
    ],
    marks: [
      { x: 118, y: 118, svg: gable(176, 124, RED, chimney(52, -34)), clear: 140, tall: true, rot: -5 },
      { x: 1440, y: 340, svg: tent('#E0A83C', '#B5802A', '#7A5418'), clear: 80, tall: true, rot: 150 },
      { x: 1400, y: 450, svg: fire, clear: 46 },
      { x: 1430, y: 1180, svg: car('#6E8FB0', '#567391', '#A8663A'), clear: 80, rot: 24 },
      { x: 120, y: 1415, svg: pool(88, 62, ...WATER) + pads(3), clear: 120 },
      { x: 1418, y: 1420, svg: windmill, clear: 110, tall: true },
      { x: 560, y: 1430, svg: picnic, clear: 66, rot: 12 },
      { x: 100, y: 820, svg: group([-30, 0, stump()], [26, 34, stump()], [30, -30, stump('#D9B98F')]), clear: 80 },
      { x: 620, y: 110, svg: well, clear: 56 },
      { x: -260, y: 1000, svg: hip(200, 140, ['#D9823B', '#B5682E', '#8F5024', '#7A431E'], chimney(40, 20)), clear: 150, tall: true, rot: 6 },
      { x: 1780, y: 760, svg: gable(190, 130, SLATE, chimney(-50, 30)), clear: 150, tall: true, rot: -8 },
      { x: 1000, y: 1760, svg: gable(190, 120, WOOD), clear: 150, tall: true, rot: 4 },
    ],
  },
  orchard: {
    tracks: [
      { kind: 'road', points: [[1276, 420], [1420, 380], [1560, 260], [1620, -120], [1700, -760]], width: 62, colours: ['#7F5A2A', '#D0A566', '#B98C4E'] },
      { kind: 'road', points: [[420, 1276], [400, 1440], [300, 1640], [260, 2300]], width: 62, colours: ['#7F5A2A', '#D0A566', '#B98C4E'] },
      { kind: 'fence', points: [[-30, 320], [204, 320], [214, 700], [-30, 716]], width: 9, colours: PLANKS },
      { kind: 'fence', points: [[690, 1330], [1012, 1330], [1020, 1540]], width: 9, colours: PLANKS },
    ],
    marks: [
      { x: 1428, y: 108, svg: gable(190, 134, RED, `<path d="M-60 -6 H60" stroke="#F1E9DA" stroke-width="5"/><rect x="-20" y="-58" width="40" height="30" fill="#F1E9DA" stroke="${O}" stroke-width="3.4"/><path d="M-20 -58 L20 -28 M20 -58 L-20 -28" stroke="#C4503F" stroke-width="4"/>`), clear: 140, tall: true, rot: 3 },
      { x: 1250, y: 96, svg: cone(44, ['#B4BDC6', '#9AA3AD'], 12), clear: 62, tall: true },
      { x: 96, y: 520, svg: soil(190, 300, '#8A5C30', '#744A24', 50) + rows(3, 6, 58, 49, pump), clear: 180 },
      { x: 105, y: 830, svg: scarecrow, clear: 60 },
      { x: 112, y: 130, svg: gable(150, 110, STRAW, chimney(40, -28)), clear: 115, tall: true, rot: -8 },
      { x: 1430, y: 700, svg: group([-20, -22, hay], [34, 4, hay], [-14, 36, hay]), clear: 80 },
      { x: 850, y: 1440, svg: soil(270, 160, '#9A6A34', '#7F5528', 32) + rows(9, 5, 28, 32, corn), clear: 165 },
      { x: 1425, y: 1425, svg: windmill, clear: 110, tall: true },
      { x: 1430, y: 1050, svg: group([-24, 0, crate(36)], [18, -10, crate(30)], [14, 26, crate(28)], [-26, 38, rust]), clear: 74, rot: 10 },
      { x: 120, y: 1420, svg: wagon, clear: 90, rot: -30 },
      { x: 640, y: 110, svg: group([-40, 0, hay], [22, -8, hay], [72, 14, rust]), clear: 84 },
      { x: -260, y: 1080, svg: gable(200, 130, WOOD), clear: 150, tall: true, rot: 8 },
      { x: 1790, y: 1120, svg: gable(190, 130, RED), clear: 150, tall: true, rot: -10 },
      { x: 820, y: -240, svg: cone(56, ['#B4BDC6', '#9AA3AD'], 12), clear: 90, tall: true },
      { x: 600, y: 1780, svg: gable(170, 120, STRAW), clear: 140, tall: true },
    ],
  },
  graveyard: {
    tracks: [
      { kind: 'road', points: [[770, 260], [760, 120], [700, -60], [720, -760]], width: 64, colours: ['#3C463F', '#7C837E', '#656C68'] },
      { kind: 'road', points: [[1276, 830], [1430, 850], [1640, 800], [2300, 860]], width: 58, colours: ['#3C463F', '#7C837E', '#656C68'] },
      { kind: 'fence', points: [[-60, 30], [690, 30]], width: 7, colours: IRON },
      { kind: 'fence', points: [[830, 30], [1600, 30]], width: 7, colours: IRON },
      { kind: 'fence', points: [[-60, 1510], [1600, 1510]], width: 7, colours: IRON },
    ],
    marks: [
      { x: 125, y: 150, svg: chapel, clear: 150, tall: true, rot: 4 },
      { x: 1420, y: 150, svg: mausoleum, clear: 110, tall: true, rot: -4 },
      { x: 1430, y: 480, svg: rows(3, 3, 62, 92, aGrave), clear: 150, rot: 3 },
      { x: 110, y: 640, svg: rows(3, 4, 60, 90, (i, j) => ((i * 2 + j) % 5 === 3 ? '' : aGrave(i, j))), clear: 190, rot: -3 },
      { x: 1420, y: 1100, svg: openGrave, clear: 66, rot: 10 },
      { x: 120, y: 1030, svg: openGrave, clear: 66, rot: -14 },
      { x: 130, y: 1390, svg: fountain, clear: 80 },
      { x: 1410, y: 1395, svg: mausoleum, clear: 110, tall: true, rot: 8, scale: 0.9 },
      { x: 560, y: 1400, svg: rows(5, 1, 66, 0, aGrave), clear: 120 },
      { x: 980, y: 1400, svg: group([-50, 0, grave()], [14, 8, openGrave, 90], [96, -4, grave('#97A1A6')]), clear: 110 },
      { x: 420, y: 130, svg: rows(4, 1, 64, 0, aGrave), clear: 115 },
      { x: 1060, y: 130, svg: rows(4, 1, 64, 0, aGrave), clear: 115 },
      { x: -240, y: 420, svg: mausoleum, clear: 130, tall: true },
      { x: 1790, y: 1240, svg: chapel, clear: 170, tall: true, rot: -20 },
      { x: -230, y: 1180, svg: rows(4, 4, 62, 92, aGrave), clear: 210 },
      { x: 1780, y: 420, svg: rows(4, 4, 62, 92, aGrave), clear: 210 },
    ],
  },
  canyon: {
    tracks: [
      { kind: 'rail', points: [[1660, -760], [1500, -300], [1430, 100], [1410, 560], [1430, 1000], [1520, 1500], [1660, 2300]], width: 46, colours: RAIL },
      { kind: 'rail', points: [[-760, 210], [-300, 200], [-60, 150], [60, 150]], width: 40, colours: RAIL },
      { kind: 'road', points: [[520, 1276], [500, 1430], [380, 1640], [300, 2300]], width: 68, colours: ['#B58548', '#EBD09A', '#D3AE70'] },
      { kind: 'crack', points: [[-760, 1260], [-200, 1190], [20, 1240], [110, 1190], [170, 1210]], width: 26, colours: ['#B5743F', '#4E2A16', '#8F4526'] },
    ],
    marks: [
      { x: 130, y: 130, svg: mine, clear: 120, tall: true, rot: 80 },
      { x: 1411, y: 640, svg: cart, clear: 60, rot: 90 },
      { x: 1450, y: 1130, svg: cart, clear: 60, rot: 80 },
      { x: 800, y: 106, svg: gable(190, 108, WOOD, `<rect x="-60" y="38" width="120" height="30" fill="#D9A860" stroke="${O}" stroke-width="4"/>`), clear: 130, tall: true, rot: 2 },
      { x: 1010, y: 100, svg: waterTower, clear: 84, tall: true },
      { x: 1270, y: 130, svg: group([-16, 0, rust], [16, -6, rust], [4, 24, crate(26)]), clear: 56 },
      { x: 110, y: 560, svg: ribs, clear: 110, rot: -35 },
      { x: 110, y: 880, svg: wagon, clear: 90, rot: 22 },
      { x: 120, y: 1420, svg: derrick, clear: 90, tall: true, rot: 10 },
      { x: 860, y: 1425, svg: group([0, 0, tent('#EFE6CE', '#D3C6A2', '#7A5418')], [90, 20, fire]), clear: 110, rot: -6 },
      { x: 1270, y: 1410, svg: ribs, clear: 90, scale: 0.75, rot: 60 },
      { x: 1640, y: 380, svg: gable(170, 120, TIN), clear: 130, tall: true, rot: 8 },
      { x: 1740, y: 980, svg: waterTower, clear: 110, tall: true, scale: 1.2 },
      { x: -240, y: 700, svg: gable(180, 120, WOOD), clear: 140, tall: true, rot: -14 },
      { x: 640, y: -230, svg: mine, clear: 140, tall: true },
      { x: 800, y: 1760, svg: gable(190, 130, TIN), clear: 140, tall: true, rot: 5 },
    ],
  },
  snow: {
    tracks: [
      { kind: 'road', points: [[260, 560], [120, 600], [-80, 560], [-760, 640]], width: 58, colours: ['#AFC9DA', '#EEF6FA', '#D3E4EE'] },
      { kind: 'road', points: [[1000, 1276], [1020, 1420], [1180, 1600], [1260, 2300]], width: 58, colours: ['#AFC9DA', '#EEF6FA', '#D3E4EE'] },
      { kind: 'cable', points: [[1300, -760], [1380, -60], [1420, 300], [1440, 900], [1500, 1500], [1560, 2300]], width: 4, colours: ['#24363F', '#24363F', '#24363F'] },
    ],
    marks: [
      { x: 124, y: 130, svg: gable(184, 128, SNOW, chimney(54, -32)), clear: 140, tall: true, rot: 4 },
      { x: 110, y: 340, svg: group([-20, 0, stump()], [24, 12, stump('#D9B98F')]), clear: 66 },
      { x: 1380, y: -60, svg: liftTower, clear: 56, tall: true, rot: -8 },
      { x: 1420, y: 300, svg: liftTower, clear: 56, tall: true },
      { x: 1430, y: 600, svg: chair, clear: 40, tall: true },
      { x: 1440, y: 900, svg: liftTower, clear: 56, tall: true, rot: 4 },
      { x: 1468, y: 1180, svg: chair, clear: 40, tall: true },
      { x: 1500, y: 1500, svg: liftTower, clear: 56, tall: true },
      { x: 120, y: 1410, svg: ice, clear: 130 },
      { x: 700, y: 110, svg: igloo, clear: 90, tall: true, rot: 90 },
      { x: 900, y: 120, svg: snowman, clear: 50 },
      { x: 110, y: 940, svg: snowman, clear: 50, rot: -20 },
      { x: 560, y: 1425, svg: group([0, 0, tent('#E8574A', '#B93E34', '#7A241E')], [88, 16, fire]), clear: 105, rot: 8 },
      { x: 1290, y: 1410, svg: sled, clear: 60, rot: -24 },
      { x: 1640, y: 560, svg: hip(170, 130, ['#F3F9FC', '#DCEAF2', '#BFD6E3', '#AFC9DA'], chimney(-40, 20)), clear: 140, tall: true, rot: -6 },
      { x: -240, y: 1040, svg: gable(190, 130, SNOW, chimney(40, 30)), clear: 150, tall: true, rot: -8 },
      { x: 420, y: -240, svg: ice, clear: 160, scale: 1.3 },
      { x: 720, y: 1770, svg: gable(190, 130, SNOW), clear: 150, tall: true, rot: 6 },
    ],
  },
  swamp: {
    tracks: [
      { kind: 'river', points: [[-760, 1120], [-240, 1010], [40, 1060], [110, 1290], [60, 1500], [180, 1760], [120, 2300]], width: 100, colours: MURK },
      { kind: 'river', points: [[1180, -760], [1240, -200], [1440, 40], [1450, 330], [1640, 520], [2300, 560]], width: 92, colours: MURK },
    ],
    marks: [
      { x: 118, y: 128, svg: group([0, 0, deck(206, 160, '#8A6A44', '#6A4E30')], [-8, -10, gable(150, 104, MOSS, chimney(44, 24))]), clear: 150, tall: true, rot: -6 },
      { x: 120, y: 1060, svg: deck(150, 40, '#9A7A50', '#6A4E30'), clear: 60, rot: -14 },
      { x: 84, y: 1190, svg: boat, clear: 60, rot: 70 },
      { x: 1446, y: 190, svg: gator, clear: 60, rot: 82 },
      { x: 1410, y: 700, svg: pool(92, 78, ...MURK) + pads(5), clear: 115 },
      { x: 1430, y: 1010, svg: `${car('#7F6A4A', '#665438', '#A8552A')}<path d="M-58 -2 C-30 10 20 2 60 8 L56 38 H-54 Z" fill="${MURK[1]}" opacity=".8"/>`, clear: 84, rot: -38 },
      { x: 1415, y: 1410, svg: group([0, 0, deck(170, 150, '#8A6A44', '#6A4E30')], [0, 0, cone(62, ['#A8924A', '#8F7A3A'], 14, '#5E4E24')]), clear: 125, tall: true, rot: 5 },
      { x: 640, y: 110, svg: group([0, 0, pool(110, 66, ...MURK)], [0, 0, pads(4)], [56, 10, gator, 160]), clear: 130 },
      { x: 560, y: 1425, svg: group([-30, 0, barrel('#5E7A4A', '#7A9A5E')], [6, -8, barrel('#7F6A4A', '#9A8460')], [0, 28, crate(30)], [48, 10, stump()]), clear: 80 },
      { x: 960, y: 1425, svg: group([0, 0, pool(100, 60, ...MURK)], [0, 0, pads(3)], [10, 4, boat, 10]), clear: 120 },
      { x: 110, y: 620, svg: pool(78, 90, ...MURK) + pads(3), clear: 105 },
      { x: 1640, y: 820, svg: group([0, 0, deck(180, 150, '#8A6A44', '#6A4E30')], [0, 0, gable(140, 100, WOOD)]), clear: 150, tall: true, rot: 12 },
      { x: -260, y: 520, svg: gable(170, 120, MOSS), clear: 140, tall: true },
      { x: 780, y: 1780, svg: pool(180, 110, ...MURK), clear: 210 },
      { x: 420, y: -240, svg: pool(190, 100, ...MURK), clear: 210 },
    ],
  },
  blight: {
    tracks: [
      { kind: 'river', points: [[-760, 300], [-240, 380], [50, 340], [130, 620], [50, 900], [-200, 1120], [-760, 1160]], width: 58, colours: ['#241A3A', '#3CCB8E', '#BDFFD8'] },
      { kind: 'crack', points: [[1290, 1120], [1420, 1060], [1480, 920], [1700, 860], [2300, 700]], width: 16, colours: ['#241A3A', '#7FE6F0', '#E4FFFF'] },
      { kind: 'crack', points: [[860, 1290], [900, 1420], [820, 1600], [900, 2300]], width: 16, colours: ['#241A3A', '#E57DB8', '#FFE6F5'] },
      { kind: 'road', points: [[900, 260], [930, 110], [1120, -100], [1140, -760]], width: 64, colours: ['#241A3A', '#5E6670', '#FFD34D'] },
    ],
    marks: [
      { x: 130, y: 120, svg: dish, clear: 100, tall: true, rot: 10 },
      { x: 1425, y: 130, svg: dome('#2A7C86', '#3CA6AE', '#8FE6EA'), clear: 105, tall: true },
      { x: 1290, y: 110, svg: vent, clear: 50, tall: true },
      { x: 1425, y: 560, svg: crater, clear: 110 },
      { x: 1415, y: 1400, svg: hip(180, 140, LAB, `<rect x="-34" y="-24" width="68" height="48" rx="4" fill="#3A4250" stroke="${O}" stroke-width="4"/><path d="M0 -16 L15 10 H-15 Z" fill="#FFD34D" stroke="${O}" stroke-width="3" stroke-linejoin="round"/><path d="M0 -6 V2" stroke="${O}" stroke-width="3.4" stroke-linecap="round"/>`), clear: 135, tall: true, rot: -5 },
      { x: 130, y: 1400, svg: tanks, clear: 95, tall: true, rot: 20 },
      { x: 570, y: 120, svg: car('#8E98A2', '#6B7580', '#7253C4'), clear: 80, rot: -16 },
      { x: 520, y: 1420, svg: group([-40, 0, barrel('#E0B83C', '#7FE6A0')], [-8, -18, barrel('#E0B83C', '#3A4250')], [0, 22, barrel('#E0B83C', '#7FE6A0')], [44, 0, crate(36)]), clear: 84 },
      { x: 1110, y: 1420, svg: tent('#F1E9DA', '#CFC6B4', '#5E6670'), clear: 80, rot: 14, tall: true },
      { x: 1770, y: 420, svg: dome('#A33C7C', '#C9549A', '#F0A8D2'), clear: 120, tall: true },
      { x: 1770, y: 1200, svg: crater, clear: 120, scale: 1.2 },
      { x: -260, y: 760, svg: hip(190, 140, LAB), clear: 150, tall: true, rot: 8 },
      { x: 500, y: -240, svg: dome('#2A7C86', '#3CA6AE', '#8FE6EA'), clear: 120, tall: true },
      { x: 400, y: 1770, svg: tanks, clear: 120, tall: true, scale: 1.2 },
    ],
  },
};

// ---- drawing a place's surroundings -------------------------------------------------------
/** A smooth line through the points. */
function curve(p: [number, number][]): string {
  const at = (i: number) => p[Math.max(0, Math.min(p.length - 1, i))] as [number, number];
  let d = `M${at(0)[0]} ${at(0)[1]}`;
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += ` C${(b[0] + (c[0] - a[0]) / 6).toFixed(1)} ${(b[1] + (c[1] - a[1]) / 6).toFixed(1)} ${(c[0] - (e[0] - b[0]) / 6).toFixed(1)} ${(c[1] - (e[1] - b[1]) / 6).toFixed(1)} ${c[0]} ${c[1]}`;
  }
  return d;
}

/** A crack: the line broken into short uneven steps, with a split off it here and there. */
function jagged(p: [number, number][]): string {
  let d = '';
  let n = 0;
  for (let i = 0; i < p.length - 1; i++) {
    const [ax, ay] = p[i] as [number, number];
    const [bx, by] = p[i + 1] as [number, number];
    const len = Math.hypot(bx - ax, by - ay);
    const [nx, ny] = [-(by - ay) / len, (bx - ax) / len];
    for (let k = 0; k < len; k += 46) {
      const off = k === 0 && i === 0 ? 0 : Math.sin(++n * 2.4) * 17;
      const x = ax + ((bx - ax) * k) / len + nx * off;
      const y = ay + ((by - ay) * k) / len + ny * off;
      d += `${d ? 'L' : 'M'}${x.toFixed(0)} ${y.toFixed(0)} `;
      if (n % 4 === 3) d += `l${(nx * off * 2.2).toFixed(0)} ${(ny * off * 2.2 + 8).toFixed(0)} M${x.toFixed(0)} ${y.toFixed(0)} `;
    }
  }
  return d;
}

function track(t: Track): string {
  const straight = `M${t.points.map((p) => p.join(' ')).join(' L')}`;
  const bent = curve(t.points);
  const [edge, fill, detail] = t.colours;
  const line = (path: string, c: string, w: number, more = '') => `<path d="${path}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" ${more}/>`;
  const R = 'stroke-linecap="round"';
  const w = t.width;
  switch (t.kind) {
    case 'road':
      return (
        line(bent, edge, w + 12, 'opacity=".75"') +
        line(bent, fill, w) +
        (detail === '#FFD34D'
          ? line(bent, detail, 4, 'stroke-dasharray="26 22"')
          : line(bent, detail, w * 0.15, 'stroke-dasharray="46 30" transform="translate(-9 -9)"') + line(bent, detail, w * 0.15, 'stroke-dasharray="60 26" transform="translate(10 9)"'))
      );
    case 'rail':
      // ties, then the two rails (a wide line with its middle cut back to ties and ground)
      return (
        line(bent, O, w + 5, 'stroke-dasharray="14 14"') +
        line(bent, fill, w, 'stroke-dasharray="10 18" stroke-dashoffset="-2"') +
        line(bent, O, w * 0.7) +
        line(bent, detail, w * 0.7 - 4) +
        line(bent, O, w * 0.7 - 12) +
        line(bent, edge, w * 0.7 - 16) +
        line(bent, fill, w * 0.7 - 16, 'stroke-dasharray="10 18" stroke-dashoffset="-2"')
      );
    case 'river':
      return (
        line(bent, edge, w + 26, `${R} opacity=".85"`) +
        line(bent, O, w + 6, `${R} opacity=".5"`) +
        line(bent, fill, w, R) +
        line(bent, detail, 4, `stroke-dasharray="34 130 14 90" ${R} opacity=".8" transform="translate(-12 -8)"`) +
        line(bent, detail, 4, `stroke-dasharray="20 170 30 110" ${R} opacity=".7" transform="translate(13 10)"`)
      );
    case 'crack':
      return line(jagged(t.points), edge, w + 12, R) + line(jagged(t.points), fill, w * 0.8, R) + line(jagged(t.points), detail, w * 0.28, R);
    case 'cable':
      return line(bent, '#1E3A52', w, 'opacity=".2" transform="translate(10 14)"') + line(bent, fill, w);
    case 'fence':
      return (
        line(straight, '#000', w, 'opacity=".2" transform="translate(5 8)"') +
        line(straight, edge, w + 5) +
        line(straight, fill, w) +
        line(straight, edge, w + 15, `stroke-dasharray="${w + 8} 40"`) +
        line(straight, detail, w + 9, `stroke-dasharray="${w + 2} 46" stroke-dashoffset="-3"`)
      );
  }
}

const place = (m: Landmark) => `<g transform="translate(${m.x} ${m.y})${m.rot ? ` rotate(${m.rot})` : ''}${m.scale ? ` scale(${m.scale})` : ''}">${m.svg}</g>`;

/** What a place's surroundings add to its ground and to its canopy. */
export function surroundings(name: string): { ground: string; canopy: string } {
  const s = AROUND[name] as Surroundings;
  return {
    ground: s.tracks.filter((t) => t.kind !== 'cable').map(track).join('\n') + s.marks.filter((m) => !m.tall).map(place).join('\n'),
    canopy: s.tracks.filter((t) => t.kind === 'cable').map(track).join('\n') + s.marks.filter((m) => m.tall).map(place).join('\n'),
  };
}

/** A hand-drawn map's two layers with its surroundings added. */
export function withSurroundings(name: string, art: { ground: string; canopy: string }): { ground: string; canopy: string } {
  const s = surroundings(name);
  const add = (svg: string, more: string) => svg.replace(/<\/svg>\s*$/, () => `${more}</svg>`);
  // (its own bushes, rocks and flowers keep off them)
  const head = art.ground.indexOf('</defs>');
  const clear = art.ground.slice(head).replace(/<use href="#\w+"[^>]*?transform="translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)[^>]*\/>/g, (all, x, y) => (taken(name, Number(x), Number(y), 10) ? '' : all));
  return { ground: add(art.ground.slice(0, head) + clear, s.ground), canopy: add(art.canopy, s.canopy) };
}

/** Whether something of radius `r` at (x, y) would stand on a landmark or a track. */
export function taken(name: string, x: number, y: number, r: number): boolean {
  const s = AROUND[name] as Surroundings;
  for (const m of s.marks) if (Math.hypot(x - m.x, y - m.y) < m.clear + r * 0.45) return true;
  for (const t of s.tracks) {
    const room = t.kind === 'fence' || t.kind === 'cable' ? 14 : t.width / 2 + r * 0.7;
    for (let i = 0; i < t.points.length - 1; i++) {
      const [ax, ay] = t.points[i] as [number, number];
      const [bx, by] = t.points[i + 1] as [number, number];
      const k = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
      if (Math.hypot(x - ax - (bx - ax) * k, y - ay - (by - ay) * k) < room) return true;
    }
  }
  return false;
}

/** Glades: the trees thin out in patches, so the woods aren't one even carpet. Near the lawn they all stay. */
export function glade(x: number, y: number, seed = 0): boolean {
  const out = Math.max(256 - x, 256 - y, x - 1280, y - 1280);
  if (out < 70) return false;
  const n = Math.sin(x * 0.0061 + 1.3 + seed * 1.7) + Math.sin(y * 0.0073 + 0.4 + seed * 2.9) + Math.sin((x + y) * 0.0043 + 2.1 + seed) + Math.sin((x - y) * 0.0091 + seed * 4.1);
  return n > 1.35;
}
