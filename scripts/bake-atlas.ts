// Bakes the SVG art into textures the game loads.
//   npm run bake            (skips when outputs are newer than every SVG)
//   npm run bake -- --force
//
// Outputs to src/client/public/assets/:
//   <scene>/map_<x>_<y>.webp  (one folder per place: scripts/scenes.ts) the map area at 2x, in overlapping chunks (layout: client/core/assets.ts)
//   far_<x>_<y>.webp         the generated forest ring at 1x (scripts/forest.ts)
//   parts.png / parts.json   parts, wire pieces, walls, materials at 2x (Phaser JSON-hash atlas)
//   structures.png / .json   home, power inlet, entry edge at 2x
//
// Frames are keyed by file name without extension (e.g. "wall_wood_ew_a", "saw_blade").
// Sprites are baked at ART_SCALE (2x), so the game draws them at scale 1/2.

import { Resvg } from '@resvg/resvg-js';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { FAR_SCALE, MAP_SCALE, type MapChunk, canopyChunks, farChunks, mapChunks } from '../src/client/core/assets';
import { FOREST_MAX, FOREST_MIN, MAP_PX } from '../src/shared/grid';
import { buildWideMap, cropSvg, splitCanopy } from './forest';
import { glade, taken, withSurroundings } from './landmarks';
import { SCENES, buildScene, joinScene, obstacleRockSvg, obstacleSvg } from './scenes';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ART = join(ROOT, 'art');
const OUT = join(ROOT, 'src/client/public/assets');
const ART_SCALE = 2;
const PAD = 2; // transparent gap between frames so filtering never bleeds
const MAX_W = 2048;

interface AtlasSpec {
  name: string;
  files: string[];
  /** Frames drawn in code (scene obstacles): name and SVG. */
  drawn?: { name: string; svg: string }[];
}

/** The yard picture's size, in world px. */
const YARD_W = 1360;
const YARD_H = 620;
const SCENE_NAMES = Object.keys(SCENES);
/** Each place's own tree and rocks. */
const obstacles = SCENE_NAMES.flatMap((n) => [
  { name: `obs_${n}_tree`, svg: obstacleSvg(n) },
  ...([[1, 1], [2, 1], [1, 2]] as const).map(([w, h]) => ({ name: `obs_${n}_rock_${w}x${h}`, svg: obstacleRockSvg(n, w, h) })),
]);

function svgsIn(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.svg'))
    .sort()
    .map((f) => join(dir, f));
}

// Structures kept for the demo. Frozen Lake / Volcano terrain and salvage machines are cut.
const STRUCTURES = ['home', 'power_inlet', 'entry_edge'];

const atlases: AtlasSpec[] = [
  {
    name: 'parts',
    files: [
      ...svgsIn(join(ART, 'parts')),
      ...svgsIn(join(ART, 'parts/walls')),
      ...svgsIn(join(ART, 'materials')),
      ...svgsIn(join(ART, 'zombies')),
    ],
  },
  { name: 'structures', files: STRUCTURES.map((n) => join(ART, 'structures', `${n}.svg`)), drawn: obstacles },
];
const MAP_SVG = join(ART, 'maps/wilderness_map.svg');

function newestMtime(files: string[]): number {
  return Math.max(...files.map((f) => statSync(f).mtimeMs));
}

function outMtime(file: string): number {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}

function rasterize(svg: string, scale: number): { png: Buffer; w: number; h: number } {
  const r = new Resvg(svg, { fitTo: { mode: 'zoom', value: scale }, font: { loadSystemFonts: false } });
  const img = r.render();
  return { png: Buffer.from(img.asPng()), w: img.width, h: img.height };
}

interface Placed {
  name: string;
  png: Buffer;
  w: number;
  h: number;
  x: number;
  y: number;
}

/** Shelf packing: sort by height, fill rows left to right. */
function pack(items: Omit<Placed, 'x' | 'y'>[]): { placed: Placed[]; w: number; h: number } {
  const sorted = [...items].sort((a, b) => b.h - a.h || b.w - a.w || a.name.localeCompare(b.name));
  const placed: Placed[] = [];
  let x = PAD;
  let y = PAD;
  let rowH = 0;
  let usedW = 0;
  for (const it of sorted) {
    if (x + it.w + PAD > MAX_W) {
      x = PAD;
      y += rowH + PAD;
      rowH = 0;
    }
    placed.push({ ...it, x, y });
    x += it.w + PAD;
    rowH = Math.max(rowH, it.h);
    usedW = Math.max(usedW, x);
  }
  // WebGL handles non-power-of-two textures without mipmaps, so only round to 4px
  // instead of doubling GPU memory with a power-of-two height.
  const round4 = (n: number) => Math.ceil(n / 4) * 4;
  return { placed, w: round4(usedW), h: round4(y + rowH + PAD) };
}

async function bakeAtlas(spec: AtlasSpec, force: boolean): Promise<void> {
  const pngOut = join(OUT, `${spec.name}.png`);
  const jsonOut = join(OUT, `${spec.name}.json`);
  const sources = spec.drawn ? [...spec.files, join(ROOT, 'scripts/scenes.ts')] : spec.files;
  if (!force && Math.min(outMtime(pngOut), outMtime(jsonOut)) > newestMtime(sources)) {
    console.log(`  ${spec.name}: up to date`);
    return;
  }
  const items = [
    ...spec.files.map((f) => ({ name: basename(f, '.svg'), ...rasterize(readFileSync(f, 'utf8'), ART_SCALE) })),
    ...(spec.drawn ?? []).map((d) => ({ name: d.name, ...rasterize(d.svg, ART_SCALE) })),
  ];
  const names = new Set<string>();
  for (const it of items) {
    if (names.has(it.name)) throw new Error(`duplicate frame name: ${it.name}`);
    names.add(it.name);
  }
  const { placed, w, h } = pack(items);
  await sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(placed.map((p) => ({ input: p.png, left: p.x, top: p.y })))
    .png({ compressionLevel: 9 })
    .toFile(pngOut);
  const frames: Record<string, unknown> = {};
  for (const p of placed.sort((a, b) => a.name.localeCompare(b.name))) {
    frames[p.name] = {
      frame: { x: p.x, y: p.y, w: p.w, h: p.h },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: p.w, h: p.h },
      sourceSize: { w: p.w, h: p.h },
    };
  }
  const meta = { image: `${spec.name}.png`, size: { w, h }, scale: String(ART_SCALE), app: 'holdout bake-atlas' };
  writeFileSync(jsonOut, JSON.stringify({ frames, meta }, null, 1));
  console.log(`  ${spec.name}: ${placed.length} frames -> ${w}x${h}`);
}

// The map: the original SVG plus a generated forest ring (scripts/forest.ts).
//  - the 2048 map area at 2x (MAP_SCALE), so it stays sharp at max zoom
//  - the whole ring at FAR_SCALE (0.5x), drawn underneath; only seen zoomed out,
//    and the game shades it into dark woods
// Both come from the same wide SVG, so trees crossing the old canvas edge match.
// Chunk layouts live in the client's assets.ts so the game and this script agree.
async function bakeMap(force: boolean, scene: string): Promise<void> {
  const near = mapChunks(scene);
  const canopy = canopyChunks(scene);
  const far = farChunks(scene);
  const dir = join(OUT, scene);
  mkdirSync(dir, { recursive: true });
  const all = [...near, ...canopy, ...far];
  const yard = join(dir, 'yard.webp');
  const outs = [...all.map((c) => join(dir, basename(c.file))), yard];
  const sig = JSON.stringify({
    v: 4,
    near: near.map((c) => [c.left, c.top, c.width, c.height]),
    far: far.map((c) => [c.left, c.top, c.width, c.height]),
    ring: [FOREST_MIN, FOREST_MAX],
  });
  const sigFile = join(dir, 'map.layout.json');
  let same = false;
  try {
    same = readFileSync(sigFile, 'utf8') === sig;
  } catch {
    // no previous bake
  }
  const inputs = [MAP_SVG, join(ROOT, 'scripts/forest.ts'), join(ROOT, 'scripts/landmarks.ts'), ...(scene === 'meadow' ? [] : [join(ROOT, 'scripts/scenes.ts')])];
  if (!force && same && Math.min(...outs.map(outMtime)) > newestMtime(inputs)) {
    console.log(`  ${scene}: up to date`);
    return;
  }
  // Remove chunks from an older layout.
  for (const f of readdirSync(dir)) if (/^(map|far|canopy)(_\d+_\d+)?\.webp$/.test(f) && !outs.includes(join(dir, f))) rmSync(join(dir, f));

  // (the meadow's trees keep off its landmarks and thin out in glades; the others' do that themselves)
  const wide = buildWideMap(readFileSync(MAP_SVG, 'utf8'), scene === 'meadow' ? (x, y) => taken('meadow', x, y, 44) || glade(x, y) : undefined);
  // Ground and tall things as separate layers (zombies walk between them).
  const art = scene === 'meadow' ? withSurroundings('meadow', splitCanopy(wide)) : buildScene(scene, wide);
  const whole = joinScene(art);
  const render = (svg: string, scale: number) => {
    const img = new Resvg(svg, { fitTo: { mode: 'zoom', value: scale }, font: { loadSystemFonts: false } }).render();
    return Buffer.from(img.asPng());
  };
  const cut = async (png: Buffer, chunks: MapChunk[], quality: number) => {
    let bytes = 0;
    for (const c of chunks) {
      const out = join(dir, basename(c.file));
      await sharp(png)
        .extract({ left: c.left, top: c.top, width: c.width, height: c.height })
        .webp({ quality, effort: 6 })
        .toFile(out);
      bytes += statSync(out).size;
    }
    return bytes;
  };
  const groundPng = render(cropSvg(art.ground, 0, 0, MAP_PX, MAP_PX), MAP_SCALE);
  const canopyPng = render(cropSvg(art.canopy, 0, 0, MAP_PX, MAP_PX), MAP_SCALE);
  const nearBytes = await cut(groundPng, near, 90);
  const canopyBytes = await cut(canopyPng, canopy, 90);
  // The ring is mostly in the game's dark distance shade, so lower quality is invisible.
  const farBytes = await cut(render(whole, FAR_SCALE), far, 80);
  // the middle of the place, wide: the briefing's little scene plays on it
  const flat = await sharp(groundPng).composite([{ input: canopyPng }]).png({ compressionLevel: 1 }).toBuffer();
  await sharp(flat)
    .extract({ left: ((MAP_PX - YARD_W) / 2) * MAP_SCALE, top: ((MAP_PX - YARD_H) / 2) * MAP_SCALE, width: YARD_W * MAP_SCALE, height: YARD_H * MAP_SCALE })
    .resize({ width: 1020 })
    .webp({ quality: 82, effort: 6 })
    .toFile(yard);
  writeFileSync(sigFile, sig);
  const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`;
  console.log(`  ${scene}: ground ${kb(nearBytes)}, canopy ${kb(canopyBytes)}, ring ${kb(farBytes)}`);
}

/** UI icons: the SVGs themselves, served as-is for crisp DOM images at any size. */
function copyIcons(): void {
  const dir = join(OUT, 'icons');
  mkdirSync(dir, { recursive: true });
  const files = [
    ...svgsIn(join(ART, 'parts')),
    ...svgsIn(join(ART, 'materials')),
    ...svgsIn(join(ART, 'zombies')),
    join(ART, 'structures/home.svg'),
    join(ART, 'structures/power_inlet.svg'),
    join(ART, 'parts/walls/wall_wood_ew_a.svg'),
    join(ART, 'parts/walls/wall_stone_ew_a.svg'),
  ];
  for (const f of files) copyFileSync(f, join(dir, basename(f)));
  // each place's tree and rock, for their cards
  for (const n of SCENE_NAMES) {
    writeFileSync(join(dir, `obs_${n}_tree.svg`), obstacleSvg(n));
    writeFileSync(join(dir, `obs_${n}_rock.svg`), obstacleRockSvg(n, 1, 1));
  }
  console.log(`  icons: ${files.length} svgs`);
}

async function main(): Promise<void> {
  const force = process.argv.includes('--force');
  mkdirSync(OUT, { recursive: true });
  console.log('Baking art...');
  // (the old layout kept the meadow's chunks at the top)
  for (const f of readdirSync(OUT)) if (/^(map|far|canopy)_\d+_\d+\.webp$|^map\.layout\.json$/.test(f)) rmSync(join(OUT, f));
  for (const scene of ['meadow', ...SCENE_NAMES]) await bakeMap(force, scene);
  for (const a of atlases) await bakeAtlas(a, force);
  copyIcons();
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
