// The nights' places. Night 1's meadow is the hand-drawn map as it is; every other
// scene is the same clearing somewhere else: its own ground and lawn, and its own
// things standing where the meadow has trees, bushes, rocks, logs and flowers.
//
// The map's trees give the positions and sizes (so the clearing, the paths in and the
// density all stay as designed); what stands there is drawn from the scene's props.
// A prop is drawn round (0, 0), about 40 units in radius, top-down, light from the top
// left, in the game's flat style: dark outline, flat fills, one shade, one highlight.

import { FOREST_MAX, FOREST_MIN, MAP_PX } from '../src/shared/grid';
import { glade, surroundings, taken } from './landmarks';

const LAWN = 'x="256" y="256" width="1024" height="1024"';

export interface SceneArt {
  /** Ground round the lawn. */
  ground: string;
  /** Soft patches on that ground, [colour, opacity]. */
  patches: [string, number][];
  /** Lawn: two tones of checker, and the grid line's colour and strength. */
  lawn: [string, string];
  grid: [string, number];
  /** Little things scattered over the lawn, each drawn round (0, 0). */
  lawnBits: string[];
  /** Shadow under the tall things. */
  shadow: [string, number];
  outline: string;
  /** Tall things (over the zombies), by tier: small ones first. Each [weight, svg]. `turn`: may face any way. */
  tall: { weight: number; svg: string; turn?: boolean; scale?: number }[];
  /** Standing in for the map's small props (on the ground, under the zombies). */
  bush: string;
  rock: string;
  log: string;
  flower: string;
  flowerY: string;
  tuft: string;
}

const sparkle = (c: string) => `<g fill="${c}"><circle cx="-18" cy="-18" r="5"/><circle cx="-6" cy="-24" r="3.4"/><circle cx="-25" cy="-6" r="3"/></g>`;
const LOBES = '<circle r="26"/><circle cx="-20" cy="-12" r="18"/><circle cx="16" cy="-18" r="18"/><circle cx="22" cy="8" r="18"/><circle cx="-16" cy="16" r="18"/><circle cx="4" cy="22" r="16"/>';
const STAR = '0,-40 12,-26 30,-30 26,-12 40,0 26,12 30,30 12,26 0,40 -12,26 -30,30 -26,12 -40,0 -26,-12 -30,-30 -12,-26';
/** A leafy tree in three tones. */
const leafy = (o: string, a: string, b: string, c: string, hi: string) =>
  `<g fill="${o}" stroke="${o}" stroke-width="8">${LOBES}</g><g fill="${a}">${LOBES}</g><g fill="${b}" transform="translate(-4 -5) scale(.86)">${LOBES}</g><g fill="${c}" transform="translate(-9 -11) scale(.58)">${LOBES}</g>${sparkle(hi)}`;
/** A conifer from above: stacked stars. */
const pine = (o: string, a: string, b: string, c: string, tip: string) =>
  `<polygon points="${STAR}" fill="${o}" stroke="${o}" stroke-width="8" stroke-linejoin="round"/><polygon points="${STAR}" fill="${a}"/><polygon points="${STAR}" fill="${b}" transform="rotate(22) scale(.74)"/><polygon points="${STAR}" fill="${c}" transform="rotate(8) scale(.48)"/><circle r="7" fill="${tip}"/>`;
const boulder = (o: string, a: string, b: string, c: string, extra = '') =>
  `<path d="M-30 6 L-24 -18 L-4 -28 L20 -22 L31 -2 L24 20 L2 27 L-20 22 Z" fill="${a}" stroke="${o}" stroke-width="4.5" stroke-linejoin="round"/><path d="M-30 6 L-20 22 L2 27 L24 20 L31 -2 L14 8 L-8 12 Z" fill="${c}"/><path d="M-22 -15 L-4 -24 L12 -19 L0 -8 L-14 -6 Z" fill="${b}"/><path d="M-30 6 L-24 -18 L-4 -28 L20 -22 L31 -2 L24 20 L2 27 L-20 22 Z" fill="none" stroke="${o}" stroke-width="4" stroke-linejoin="round"/>${extra}`;
const DARK = '#1E2328';

export const SCENES: Record<string, SceneArt> = {
  // an orchard in autumn: red, orange and gold, pumpkins and hay
  orchard: {
    ground: '#B98A45',
    patches: [['#A87738', 0.55], ['#CFA157', 0.5], ['#C4632E', 0.22]],
    lawn: ['#C9A24F', '#C19846'],
    grid: ['#5A3A16', 0.13],
    lawnBits: [
      '<path d="M-8 0 Q-1 -7 8 0 Q-1 7 -8 0 Z" fill="#D8702F"/><path d="M-10 0 H6" stroke="#8A3F14" stroke-width="1.5" stroke-linecap="round"/>',
      '<path d="M-8 0 Q-1 -7 8 0 Q-1 7 -8 0 Z" fill="#B23A28"/><path d="M-10 0 H6" stroke="#6E1C16" stroke-width="1.5" stroke-linecap="round"/>',
      '<path d="M-8 0 Q-1 -7 8 0 Q-1 7 -8 0 Z" fill="#EBC04A"/><path d="M-10 0 H6" stroke="#8A6414" stroke-width="1.5" stroke-linecap="round"/>',
      '<path d="M-7 5 L-3 -6 L0 4 L4 -8 L7 5" fill="none" stroke="#A67C34" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
    ],
    shadow: ['#3A2410', 0.32],
    outline: '#4A2413',
    tall: [
      { weight: 4, svg: leafy('#5A2A12', '#B8471F', '#DE6F26', '#F29A3C', '#FFD27A') },
      { weight: 3, svg: leafy('#5A1C18', '#932A22', '#C23E2E', '#E0614A', '#FFA48A') },
      { weight: 3, svg: leafy('#5F4210', '#B5851D', '#DDB02F', '#F3D158', '#FFF0A8') },
      { weight: 1, svg: pine('#22381F', '#3C5A30', '#50733B', '#6A8F49', '#88AC5E') },
    ],
    bush: `<g fill="${DARK}" stroke="${DARK}" stroke-width="6"><circle r="17"/></g><circle r="17" fill="#E07A22"/><path d="M0 -17 C-7 -8 -7 8 0 17 M0 -17 C7 -8 7 8 0 17" fill="none" stroke="#B4551A" stroke-width="3"/><path d="M-15 -6 C-13 -12 -9 -14 -6 -15" stroke="#FFB867" stroke-width="3" fill="none" stroke-linecap="round"/><rect x="-3.5" y="-5" width="7" height="9" rx="2.5" fill="#5F7A2E" stroke="${DARK}" stroke-width="2.4"/>`,
    rock: boulder('#3A2A1C', '#8B7A66', '#AA9A84', '#6E5E4C'),
    log: `<rect x="-26" y="-12" width="52" height="24" rx="4" fill="#D9B45A" stroke="${DARK}" stroke-width="3"/><path d="M-20 -6 H20 M-20 0 H20 M-20 6 H20" stroke="#B99442" stroke-width="2"/><path d="M-10 -12 V12 M10 -12 V12" stroke="#8C5A2A" stroke-width="3.4"/>`,
    flower: '<g transform="rotate(20)"><ellipse rx="5" ry="2.6" fill="#D8702F"/><path d="M-4 0 H4" stroke="#7F3614" stroke-width="1"/></g>',
    flowerY: '<g transform="rotate(-35)"><ellipse rx="5" ry="2.6" fill="#E3B23C"/><path d="M-4 0 H4" stroke="#8A6414" stroke-width="1"/></g>',
    tuft: '#96702C',
  },

  // a graveyard: bare trees, headstones, sunken dull grass
  graveyard: {
    ground: '#4E5A52',
    patches: [['#435048', 0.6], ['#5C6A5E', 0.5], ['#5B5170', 0.25]],
    lawn: ['#6A7A66', '#637360'],
    grid: ['#1A211E', 0.16],
    lawnBits: [
      '<path d="M-7 5 L-3 -6 L0 4 L4 -8 L7 5" fill="none" stroke="#4B5A4E" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M-7 5 L-3 -6 L0 4 L4 -8 L7 5" fill="none" stroke="#7C8C76" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M-16 -3 L-6 2 L2 -4 L14 3 M2 -4 L5 -12 M-6 2 L-8 9" fill="none" stroke="#505F54" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M-5 2 L-3 -4 L3 -4 L6 1 L2 4 L-3 4 Z" fill="#7C8A86"/><path d="M-3 -2 L2 -3" stroke="#A3AFAB" stroke-width="1.6" stroke-linecap="round"/><path d="M9 5 l3 -2 l2 3 l-3 1 Z" fill="#7C8A86"/>',
    ],
    shadow: ['#0E1418', 0.4],
    outline: '#1C2124',
    tall: [
      // bare trees, bone grey
      { weight: 4, turn: true, svg: '<g fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#1C2124" stroke-width="14"><path d="M0 0 L-30 -22 M-16 -12 L-18 -36 M0 0 L26 -28 M14 -15 L36 -14 M0 0 L32 20 M0 0 L-4 38 M-2 18 L-22 32 M0 0 L-36 10"/></g><g stroke="#6F675E" stroke-width="7"><path d="M0 0 L-30 -22 M-16 -12 L-18 -36 M0 0 L26 -28 M14 -15 L36 -14 M0 0 L32 20 M0 0 L-4 38 M-2 18 L-22 32 M0 0 L-36 10"/></g></g><circle r="13" fill="#7E756B" stroke="#1C2124" stroke-width="4"/><circle r="6" fill="#5C544C"/><path d="M-9 -5 A10 10 0 0 1 -2 -10" stroke="#A79D92" stroke-width="3" fill="none" stroke-linecap="round"/>' },
      { weight: 2, svg: pine('#14201F', '#22332F', '#2E443D', '#3B564B', '#4C6A5B') },
      { weight: 2, svg: leafy('#1B2426', '#34423F', '#43544D', '#55685C', '#75887A') },
      // a tomb
      { weight: 1, scale: 0.8, svg: '<rect x="-24" y="-34" width="48" height="68" rx="5" fill="#808B92" stroke="#1C2124" stroke-width="5"/><rect x="-24" y="-34" width="48" height="68" rx="5" fill="none"/><path d="M6 -34 H19 a5 5 0 0 1 5 5 V29 a5 5 0 0 1 -5 5 H6 Z" fill="#69747B"/><path d="M0 -22 V14 M-12 -10 H12" stroke="#4B555C" stroke-width="6" stroke-linecap="round"/><path d="M-18 -28 H-4" stroke="#B5BFC5" stroke-width="3.4" stroke-linecap="round"/>' },
    ],
    bush: `<path d="M-16 14 V-8 A16 16 0 0 1 16 -8 V14 Z" fill="#8A959B" stroke="${DARK}" stroke-width="4" stroke-linejoin="round"/><path d="M6 14 V-22 A16 16 0 0 1 16 -8 V14 Z" fill="#6E7980"/><path d="M0 -14 V4 M-7 -8 H7" stroke="#4B555C" stroke-width="3.6" stroke-linecap="round"/><path d="M-11 -10 A11 11 0 0 1 -5 -17" stroke="#BAC4C9" stroke-width="2.8" fill="none" stroke-linecap="round"/><ellipse cx="0" cy="17" rx="19" ry="5" fill="#3C4841"/>`,
    rock: boulder(DARK, '#727D82', '#8E999E', '#5A656A'),
    log: `<g stroke="${DARK}" stroke-width="9" stroke-linecap="round"><path d="M-24 0 H22"/></g><path d="M-24 0 H22" stroke="#E4DFCF" stroke-width="4.6" stroke-linecap="round"/><g fill="#E4DFCF" stroke="${DARK}" stroke-width="2.4"><circle cx="-25" cy="-4" r="5"/><circle cx="-25" cy="4" r="5"/><circle cx="24" cy="-4" r="5"/><circle cx="24" cy="4" r="5"/></g>`,
    flower: '<g fill="#9C8BC0"><circle cx="-2" r="2"/><circle cx="2" r="2"/><circle cy="-2" r="2"/><circle cy="2" r="2"/></g><circle r="1.3" fill="#E7DFF6"/>',
    flowerY: '<circle r="2.6" fill="#7C8A86"/><circle cx="4" cy="2" r="1.7" fill="#96A29E"/>',
    tuft: '#3F4D44',
  },

  // a desert canyon: sand, saguaros, red rock, bones
  canyon: {
    ground: '#D3A15F',
    patches: [['#C48F4E', 0.55], ['#E0B878', 0.5], ['#B7693C', 0.25]],
    lawn: ['#E5C588', '#DEBC7C'],
    grid: ['#7A4A1E', 0.13],
    lawnBits: [
      '<path d="M-16 -3 L-6 2 L2 -4 L14 3 M2 -4 L5 -12 M-6 2 L-8 9" fill="none" stroke="#C39A58" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M-5 2 L-3 -4 L3 -4 L6 1 L2 4 L-3 4 Z" fill="#B98D50"/><path d="M-3 -2 L2 -3" stroke="#E8CB92" stroke-width="1.6" stroke-linecap="round"/><path d="M9 5 l3 -2 l2 3 l-3 1 Z" fill="#B98D50"/>',
      '<path d="M-16 -3 L-6 2 L2 -4 L14 3 M2 -4 L5 -12 M-6 2 L-8 9" fill="none" stroke="#CBA463" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M-7 5 L-3 -6 L0 4 L4 -8 L7 5" fill="none" stroke="#B08A4A" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
    ],
    shadow: ['#5A2E12', 0.34],
    outline: '#4E2A16',
    tall: [
      // saguaro from above: a ribbed crown with arms
      { weight: 3, turn: true, svg: '<g stroke="#1E3A22" stroke-width="7" stroke-linejoin="round" fill="#4E8C46"><circle cx="-26" cy="8" r="12"/><circle cx="25" cy="-10" r="12"/><path d="M-26 8 L0 0 L25 -10" fill="none" stroke-width="24" stroke-linecap="round"/><circle r="20"/></g><path d="M-26 8 L0 0 L25 -10" fill="none" stroke="#4E8C46" stroke-width="16" stroke-linecap="round"/><g fill="#4E8C46"><circle r="20"/><circle cx="-26" cy="8" r="11"/><circle cx="25" cy="-10" r="11"/></g><g fill="#6BAA57"><circle cx="-3" cy="-3" r="14"/><circle cx="-28" cy="6" r="7"/><circle cx="23" cy="-12" r="7"/></g><g stroke="#37703A" stroke-width="2.6" stroke-linecap="round"><path d="M-14 0 H8 M-3 -14 V12 M-11 -9 L6 6 M6 -10 L-11 7"/></g><circle cx="-3" cy="-3" r="5" fill="#F28CA8"/><circle cx="-3" cy="-3" r="2" fill="#FFE07A"/>' },
      // red rock stacks
      { weight: 5, svg: '<path d="M-38 4 L-32 -24 L-8 -38 L22 -32 L38 -6 L32 24 L4 37 L-26 30 Z" fill="#8F4526" stroke="#4E2A16" stroke-width="7" stroke-linejoin="round"/><path d="M-30 0 L-25 -20 L-5 -31 L18 -25 L30 -4 L24 18 L2 28 L-20 22 Z" fill="#B75F34"/><path d="M-24 -4 L-18 -18 L-3 -24 L14 -19 L21 -4 L15 10 L0 17 L-15 13 Z" fill="#D47F48"/><path d="M-17 -10 L-5 -18 L9 -14 L4 -4 L-9 -2 Z" fill="#EBA468"/>' },
      { weight: 3, svg: '<path d="M-40 -6 L-18 -30 L14 -34 L38 -16 L40 12 L16 32 L-20 30 L-38 14 Z" fill="#A3562F" stroke="#4E2A16" stroke-width="7" stroke-linejoin="round"/><path d="M-30 -6 L-14 -23 L11 -26 L28 -12 L29 8 L11 22 L-15 20 L-28 9 Z" fill="#C8743F"/><path d="M-22 -8 L-10 -18 L8 -20 L18 -8 L6 2 L-12 4 Z" fill="#E2965A"/><path d="M6 8 L16 2 M-16 12 L-6 10" stroke="#8F4526" stroke-width="3.4" stroke-linecap="round"/>' },
      // dry scrub
      { weight: 1, svg: leafy('#4A4418', '#7C7A33', '#979446', '#B5B05F', '#D6D08A') },
    ],
    bush: `<g fill="${DARK}" stroke="${DARK}" stroke-width="6"><circle r="13"/><circle cx="-12" cy="6" r="9"/><circle cx="12" cy="5" r="9"/></g><g fill="#5E9A4C"><circle r="13"/><circle cx="-12" cy="6" r="9"/><circle cx="12" cy="5" r="9"/></g><g stroke="#F2E6B8" stroke-width="1.7" stroke-linecap="round"><path d="M-4 -5 l-3 -3 M4 -6 l3 -3 M0 4 l0 4 M-13 5 l-4 -1 M13 4 l4 -1"/></g><circle cx="-4" cy="-4" r="4" fill="#82BC68"/><circle cx="4" cy="-8" r="4" fill="#E8577F"/>`,
    rock: boulder('#4E2A16', '#B75F34', '#DD9058', '#8F4526'),
    log: `<path d="M-22 4 C-18 -10 6 -14 14 -6 C24 -8 28 2 22 8 C16 16 -2 14 -8 10 C-16 14 -22 10 -22 4 Z" fill="#EFE6CE" stroke="${DARK}" stroke-width="3" stroke-linejoin="round"/><circle cx="14" cy="0" r="3.6" fill="${DARK}"/><circle cx="4" cy="4" r="3" fill="${DARK}"/><path d="M-20 2 C-30 -4 -32 -14 -24 -18 M-16 -4 C-18 -16 -10 -22 -4 -20" fill="none" stroke="${DARK}" stroke-width="7" stroke-linecap="round"/><path d="M-20 2 C-30 -4 -32 -14 -24 -18 M-16 -4 C-18 -16 -10 -22 -4 -20" fill="none" stroke="#D9CBA6" stroke-width="3.4" stroke-linecap="round"/>`,
    flower: '<circle r="2.6" fill="#B98D50"/><circle cx="5" cy="2" r="1.7" fill="#A67B42"/>',
    flowerY: '<g fill="#F28CA8"><circle cx="-2" r="2"/><circle cx="2" r="2"/><circle cy="-2" r="2"/><circle cy="2" r="2"/></g><circle r="1.4" fill="#FFE07A"/>',
    tuft: '#B08A4A',
  },

  // a snowfield: snow-laden pines, ice, drifts
  snow: {
    ground: '#C9DCE8',
    patches: [['#B6CEDF', 0.6], ['#DDEAF2', 0.7], ['#9FC0D6', 0.3]],
    lawn: ['#E3EEF5', '#DAE8F1'],
    grid: ['#33566E', 0.14],
    lawnBits: [
      '<path d="M-6 0 H6 M-3 -5.2 L3 5.2 M3 -5.2 L-3 5.2" stroke="#B9D3E3" stroke-width="2" stroke-linecap="round"/>',
      '<path d="M0 -8 L2 -2 L8 0 L2 2 L0 8 L-2 2 L-8 0 L-2 -2 Z" fill="#FFFFFF"/>',
      '<path d="M-14 2 Q-6 -5 2 0 Q8 3 14 -2" fill="none" stroke="#C3D8E6" stroke-width="3" stroke-linecap="round"/>',
      '<path d="M-7 5 L-3 -6 L0 4 L4 -8 L7 5" fill="none" stroke="#A9C4D4" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
    ],
    shadow: ['#1E3A52', 0.28],
    outline: '#1E3340',
    tall: [
      { weight: 6, svg: pine('#1E3340', '#2E5A54', '#DCEAF2', '#F3F9FC', '#FFFFFF') },
      { weight: 3, svg: pine('#1E3340', '#386A60', '#4D8375', '#E4F0F6', '#FFFFFF') },
      { weight: 2, svg: leafy('#24404F', '#A9C6D6', '#CFE2EC', '#EDF6FA', '#FFFFFF') },
      { weight: 1, svg: '<path d="M0 -38 L14 -14 L36 -6 L20 12 L24 34 L0 24 L-24 34 L-20 12 L-36 -6 L-14 -14 Z" fill="#7FBFE0" stroke="#1E3340" stroke-width="6" stroke-linejoin="round"/><path d="M0 -38 L14 -14 L0 0 L-14 -14 Z" fill="#C4E8F8"/><path d="M-36 -6 L-14 -14 L0 0 L-20 12 Z" fill="#A4D8F0"/><path d="M0 0 L20 12 L24 34 L0 24 Z" fill="#5FA6CC"/><path d="M-18 -10 L-6 -20" stroke="#fff" stroke-width="3.6" stroke-linecap="round"/>' },
    ],
    bush: `<g fill="${DARK}" stroke="${DARK}" stroke-width="6"><circle r="15"/><circle cx="-13" cy="5" r="10"/><circle cx="13" cy="5" r="10"/></g><g fill="#BFD6E3"><circle r="15"/><circle cx="-13" cy="5" r="10"/><circle cx="13" cy="5" r="10"/></g><g fill="#F3F9FC"><circle cx="-3" cy="-4" r="11"/><circle cx="-14" cy="2" r="6"/><circle cx="10" cy="1" r="6"/></g>`,
    rock: boulder('#24363F', '#7D92A0', '#F3F9FC', '#62788A', '<path d="M-26 -12 L-5 -27 L19 -21 L8 -11 L-6 -14 L-14 -5 Z" fill="#F3F9FC"/>'),
    log: `<rect x="-28" y="-7" width="56" height="14" rx="7" fill="#7A5A42" stroke="${DARK}" stroke-width="3"/><path d="M-26 -6 C-14 -13 16 -13 24 -6 C16 -2 -14 -1 -26 -6 Z" fill="#F3F9FC" stroke="${DARK}" stroke-width="2"/><circle cx="24" cy="1" r="6.4" fill="#D9B98F" stroke="${DARK}" stroke-width="2.5"/>`,
    flower: '<g stroke="#8DB4CC" stroke-width="1.5" stroke-linecap="round"><path d="M-4 0 H4 M-2 -3.4 L2 3.4 M2 -3.4 L-2 3.4"/></g>',
    flowerY: '<path d="M0 -6 L1.6 -1.6 L6 0 L1.6 1.6 L0 6 L-1.6 1.6 L-6 0 L-1.6 -1.6 Z" fill="#FFFFFF"/>',
    tuft: '#A5C2D4',
  },

  // a swamp: murk, mangrove, reeds, lily pads
  swamp: {
    ground: '#4C5B36',
    patches: [['#3B4B35', 0.6], ['#5F7042', 0.5], ['#2F5A56', 0.45]],
    lawn: ['#6F8148', '#687A43'],
    grid: ['#1B2612', 0.15],
    lawnBits: [
      '<path d="M-7 5 L-3 -6 L0 4 L4 -8 L7 5" fill="none" stroke="#4F6030" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M-7 5 L-3 -6 L0 4 L4 -8 L7 5" fill="none" stroke="#8A9C58" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<g fill="#5E9A60"><circle cx="-4" r="2.6"/><circle cx="2" cy="-4" r="2.6"/><circle cx="3" cy="3" r="2.6"/></g>',
      '<path d="M0 8 V-6" stroke="#4F6030" stroke-width="2.4" stroke-linecap="round"/><rect x="-2.4" y="-13" width="4.8" height="9" rx="2.4" fill="#7A4A2A"/>',
    ],
    shadow: ['#10180C', 0.4],
    outline: '#1C2814',
    tall: [
      { weight: 4, svg: leafy('#1C2814', '#39512B', '#4B6836', '#668345', '#93AE62') + '<g fill="none" stroke="#8FA65A" stroke-width="3" stroke-linecap="round" opacity=".9"><path d="M-30 4 q-4 12 2 18"/><path d="M24 12 q6 10 0 18"/><path d="M-4 26 q-2 9 3 14"/></g>' },
      { weight: 3, svg: leafy('#16251F', '#2B4A3C', '#396050', '#4F7B62', '#7DA685') },
      // mangrove roots
      { weight: 3, turn: true, svg: '<g fill="none" stroke-linecap="round"><g stroke="#1C2814" stroke-width="13"><path d="M0 0 C-14 -10 -24 -22 -36 -20 M0 0 C10 -14 14 -28 28 -32 M0 0 C16 6 26 12 38 6 M0 0 C4 16 14 28 10 38 M0 0 C-12 10 -24 20 -34 26"/></g><g stroke="#6B5A3C" stroke-width="6.5"><path d="M0 0 C-14 -10 -24 -22 -36 -20 M0 0 C10 -14 14 -28 28 -32 M0 0 C16 6 26 12 38 6 M0 0 C4 16 14 28 10 38 M0 0 C-12 10 -24 20 -34 26"/></g></g><g fill="#1C2814"><circle r="24"/></g><circle r="20" fill="#48623A"/><circle cx="-4" cy="-5" r="14" fill="#62804A"/><circle cx="-7" cy="-9" r="7" fill="#84A35C"/>' },
      // giant lily pads
      { weight: 1, turn: true, scale: 0.85, svg: '<path d="M0 0 L32 -16 A36 36 0 1 0 32 16 Z" fill="#4E8F5A" stroke="#1C2814" stroke-width="6" stroke-linejoin="round"/><path d="M0 0 L-28 -16 M0 0 L-32 4 M0 0 L-20 24 M0 0 L-6 -32 M0 0 L8 30" stroke="#3B7448" stroke-width="3" stroke-linecap="round"/><path d="M-26 -18 A32 32 0 0 1 -6 -31" stroke="#84C088" stroke-width="3.6" fill="none" stroke-linecap="round"/><g fill="#F4C6DA" stroke="#1C2814" stroke-width="1.6"><circle cx="-8" cy="-6" r="5"/><circle cx="-1" cy="-9" r="5"/><circle cx="-2" cy="-1" r="5"/></g><circle cx="-4" cy="-5" r="3" fill="#FFE07A"/>' },
    ],
    bush: `<g stroke="${DARK}" stroke-width="6" stroke-linecap="round"><path d="M-10 14 L-14 -14 M0 15 L0 -20 M10 14 L14 -12 M-5 14 L-6 -8 M6 14 L7 -6"/></g><g stroke="#7C9A4A" stroke-width="3" stroke-linecap="round"><path d="M-10 14 L-14 -14 M0 15 L0 -20 M10 14 L14 -12 M-5 14 L-6 -8 M6 14 L7 -6"/></g><g fill="#7A4A2A" stroke="${DARK}" stroke-width="2"><rect x="-17" y="-20" width="6" height="13" rx="3"/><rect x="-3" y="-26" width="6" height="13" rx="3"/><rect x="11" y="-18" width="6" height="13" rx="3"/></g>`,
    rock: boulder(DARK, '#5E6B58', '#7A8A68', '#47533F', '<path d="M-24 -14 L-4 -25 L10 -21 L-6 -12 L-16 -4 Z" fill="#6F9A4C"/>'),
    log: `<rect x="-28" y="-8" width="56" height="16" rx="8" fill="#6B5138" stroke="${DARK}" stroke-width="3"/><path d="M-24 -6 C-12 -12 4 -10 12 -6 C4 -2 -12 -2 -24 -6 Z" fill="#6F9A4C"/><circle cx="23" cy="0" r="6.6" fill="#B79A6C" stroke="${DARK}" stroke-width="2.5"/>`,
    flower: '<path d="M0 0 L6 -2.6 A6.5 6.5 0 1 0 6 2.6 Z" fill="#5E9A60"/>',
    flowerY: '<circle r="3" fill="#7FB86A"/><circle r="1.2" fill="#F4C6DA"/>',
    tuft: '#46572A',
  },

  // the blight: violet ground, giant glowing mushrooms and crystals
  blight: {
    ground: '#3B2E58',
    patches: [['#2F2449', 0.6], ['#4B3B70', 0.5], ['#2E6A72', 0.3]],
    lawn: ['#57477E', '#504175'],
    grid: ['#E7D9FF', 0.1],
    lawnBits: [
      '<path d="M-16 -3 L-6 2 L2 -4 L14 3 M2 -4 L5 -12 M-6 2 L-8 9" fill="none" stroke="#3E3060" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
      '<circle r="6" fill="#7FE6F0" opacity=".18"/><circle r="2.4" fill="#BDF6FF"/>',
      '<circle r="6" fill="#E57DB8" opacity=".2"/><circle r="2.2" fill="#FFD0EA"/>',
      '<path d="M0 6 V0" stroke="#D9C8F0" stroke-width="2.6"/><path d="M-6 0 Q0 -9 6 0 Z" fill="#C9549A"/>',
      '<path d="M-7 5 L-3 -6 L0 4 L4 -8 L7 5" fill="none" stroke="#7A66B0" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
    ],
    shadow: ['#0C0718', 0.45],
    outline: '#1A1030',
    tall: [
      // mushroom caps from above
      { weight: 5, svg: '<circle r="38" fill="#1A1030"/><circle r="34" fill="#A33C7C"/><circle cx="-4" cy="-5" r="27" fill="#C9549A"/><circle cx="-9" cy="-11" r="16" fill="#E57DB8"/><g fill="#FFE6F5"><circle cx="-14" cy="-16" r="6"/><circle cx="10" cy="-16" r="5"/><circle cx="17" cy="6" r="6"/><circle cx="-18" cy="10" r="5"/><circle cx="2" cy="19" r="5"/><circle cx="0" cy="0" r="4"/></g>' },
      { weight: 4, svg: '<circle r="38" fill="#1A1030"/><circle r="34" fill="#2A7C86"/><circle cx="-4" cy="-5" r="27" fill="#3CA6AE"/><circle cx="-9" cy="-11" r="16" fill="#6FD6DA"/><g fill="#E4FFFF"><circle cx="-14" cy="-14" r="5"/><circle cx="8" cy="-19" r="4"/><circle cx="18" cy="2" r="5"/><circle cx="-18" cy="9" r="4"/><circle cx="5" cy="18" r="5"/></g>' },
      // crystals
      { weight: 3, turn: true, svg: '<path d="M-6 -40 L10 -34 L16 -4 L2 14 L-14 2 Z" fill="#8E6BE0" stroke="#1A1030" stroke-width="5" stroke-linejoin="round"/><path d="M-6 -40 L10 -34 L2 14 Z" fill="#B79BFF"/><path d="M10 -6 L36 -14 L38 2 L18 22 L4 14 Z" fill="#7253C4" stroke="#1A1030" stroke-width="5" stroke-linejoin="round"/><path d="M10 -6 L36 -14 L18 22 Z" fill="#9C7BF0"/><path d="M-14 0 L2 14 L-4 38 L-26 34 L-32 14 Z" fill="#6A49BC" stroke="#1A1030" stroke-width="5" stroke-linejoin="round"/><path d="M-14 0 L-4 38 L-26 34 Z" fill="#8E6BE0"/><path d="M-2 -32 L2 -12" stroke="#EFE6FF" stroke-width="3" stroke-linecap="round"/>' },
      { weight: 1, svg: leafy('#1A1030', '#3C2C66', '#4E3B82', '#6A54A4', '#9C86D8') },
    ],
    bush: `<g stroke="${DARK}" stroke-width="3"><circle cx="-9" cy="4" r="11" fill="#C9549A"/><circle cx="9" cy="7" r="8" fill="#3CA6AE"/><circle cx="4" cy="-9" r="9" fill="#E57DB8"/></g><g fill="#FFE6F5"><circle cx="-12" cy="1" r="2.6"/><circle cx="-6" cy="6" r="2"/><circle cx="2" cy="-11" r="2.4"/><circle cx="7" cy="5" r="1.8"/></g>`,
    rock: boulder('#1A1030', '#5A4A86', '#7C6AAE', '#43356A', '<path d="M4 -4 L14 -16 L20 0 L12 12 Z" fill="#8E6BE0" stroke="#1A1030" stroke-width="2.6" stroke-linejoin="round"/>'),
    log: `<rect x="-28" y="-7" width="56" height="14" rx="7" fill="#4A3A66" stroke="${DARK}" stroke-width="3"/><g stroke="${DARK}" stroke-width="2.2"><circle cx="-12" cy="-6" r="7" fill="#3CA6AE"/><circle cx="3" cy="-7" r="5.4" fill="#6FD6DA"/><circle cx="15" cy="5" r="6" fill="#C9549A"/></g>`,
    flower: '<circle r="4.6" fill="#7FE6F0" opacity=".25"/><circle r="2.2" fill="#BDF6FF"/>',
    flowerY: '<circle r="4.2" fill="#E57DB8" opacity=".3"/><circle r="2" fill="#FFD0EA"/>',
    tuft: '#7A66B0',
  },
};

/** Parts of the hand-drawn map a scene is built from. */
const TRANSLATE = /translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*\)/g;

interface Spot {
  x: number;
  y: number;
  scale: number;
  tier: number;
}

/** A repeatable number in 0..1 for a spot. */
function rand(x: number, y: number, salt: number): number {
  const v = Math.sin(x * 12.9898 + y * 78.233 + salt * 37.719) * 43758.5453;
  return v - Math.floor(v);
}

/** Every tree of the wide map: the outline layer's line of each tier (its place and size). */
function treeSpots(wide: string): Spot[] {
  const lines = wide.split(/\r?\n/);
  const out: Spot[] = [];
  let tier = -1;
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*<g fill="#16301A" opacity="[.\d]+">\s*$/.test(lines[i] as string)) continue;
    tier++;
    while (!/^\s*<\/g>\s*$/.test(lines[i] as string)) i++; // past the shadows
    i++;
    while (!/^\s*<g[\s>]/.test(lines[i] as string)) i++; // the outline layer
    i++;
    for (; !/^\s*<\/g>\s*$/.test(lines[i] as string); i++) {
      const l = lines[i] as string;
      let x = 0;
      let y = 0;
      for (const m of l.matchAll(TRANSLATE)) {
        x += Number(m[1]);
        y += Number(m[2]);
      }
      const s = /scale\(\s*([\d.]+)/.exec(l);
      if (s) out.push({ x, y, scale: Number(s[1]), tier });
    }
  }
  if (!out.length) throw new Error('scenes: no trees found in the map');
  return out;
}

/** The meadow's small props, by kind: their transforms. */
function smallProps(svg: string): { kind: string; t: string }[] {
  const body = svg.slice(svg.indexOf('</defs>'));
  return [...body.matchAll(/<use href="#(bush|rock|log|flower|flowerY|t[123])"[^>]*?transform="([^"]+)"/g)].map((m) => ({ kind: m[1] as string, t: m[2] as string }));
}

/** More bushes, rocks, logs and tufts in the woods round the map, so its glades aren't bare. */
function undergrowth(name: string): { kind: string; t: string }[] {
  const salt = name.length * 7;
  const kinds = ['bush', 'rock', 'log', 't1', 't2', 't3', 'flower', 'flowerY', 't1', 'bush'];
  const out: { kind: string; t: string }[] = [];
  for (let i = 0; i < 520; i++) {
    const x = FOREST_MIN + rand(i, 11, salt) * (FOREST_MAX - FOREST_MIN);
    const y = FOREST_MIN + rand(i, 12, salt) * (FOREST_MAX - FOREST_MIN);
    if (x > 236 && x < 1300 && y > 236 && y < 1300) continue;
    const kind = kinds[Math.floor(rand(i, 13, salt) * kinds.length)] as string;
    out.push({ kind, t: `translate(${x.toFixed(0)} ${y.toFixed(0)}) rotate(${Math.round((rand(i, 14, salt) - 0.5) * 60)}) scale(${(0.8 + rand(i, 15, salt) * 0.8).toFixed(2)})` });
  }
  return out;
}

/** The lawn's texture: some tiles a touch lighter or darker, and little things scattered (never in a pattern). */
function lawnDetail(a: SceneArt, seed: number): string[] {
  const out: string[] = [];
  for (let x = 0; x < 16; x++)
    for (let y = 0; y < 16; y++) {
      const r = rand(x, y, 21 + seed);
      const tile = (fill: string, o: number) => `<rect x="${256 + x * 64}" y="${256 + y * 64}" width="64" height="64" fill="${fill}" opacity="${o}"/>`;
      if (r < 0.14) out.push(tile('#fff', 0.05));
      else if (r > 0.86) out.push(tile('#000', 0.028));
      if (rand(x, y, 22 + seed) > 0.3) continue;
      const bit = a.lawnBits[Math.floor(rand(x, y, 23 + seed) * a.lawnBits.length)] as string;
      const px = 256 + (x + 0.2 + rand(x, y, 24) * 0.6) * 64;
      const py = 256 + (y + 0.2 + rand(x, y, 25) * 0.6) * 64;
      // leaves and cracks lie any way; the rest stay upright
      const any = bit.includes('M-8 0 Q') || bit.includes('M-16 -3');
      const turn = any ? rand(x, y, 26) * 360 : (rand(x, y, 26) - 0.5) * 20;
      out.push(`<g transform="translate(${px.toFixed(0)} ${py.toFixed(0)}) rotate(${turn.toFixed(0)}) scale(${(0.8 + rand(x, y, 27) * 0.5).toFixed(2)})">${bit}</g>`);
    }
  return out;
}

/** A scene's ground (everything under the zombies) and canopy (the tall things), in the wide map's coordinates. */
export function buildScene(name: string, wide: string): { ground: string; canopy: string } {
  const a = SCENES[name];
  if (!a) throw new Error(`no scene "${name}"`);
  const span = FOREST_MAX - FOREST_MIN;
  const open = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${FOREST_MIN} ${FOREST_MIN} ${span} ${span}" width="${span}" height="${span}">`;

  const round = surroundings(name);
  // the map's trees and props, turned or mirrored, so no two places have the same woods
  // (the lawn is in the middle, so it stays clear however they turn)
  const turned = Object.keys(SCENES).indexOf(name) + 1;
  const turn = (x: number, y: number): [number, number] => {
    const [a1, b1] = turned & 4 ? [y, x] : [x, y];
    return [turned & 1 ? MAP_PX - a1 : a1, turned & 2 ? MAP_PX - b1 : b1];
  };

  // ---- the ground
  const defs = [
    `<pattern id="check" width="128" height="128" patternUnits="userSpaceOnUse"><rect width="128" height="128" fill="${a.lawn[0]}"/><rect width="64" height="64" fill="${a.lawn[1]}"/><rect x="64" y="64" width="64" height="64" fill="${a.lawn[1]}"/></pattern>`,
    `<pattern id="grid" width="64" height="64" patternUnits="userSpaceOnUse"><path d="M64 0 V64 H0" fill="none" stroke="${a.grid[0]}" stroke-width="1.5" opacity="${a.grid[1]}"/></pattern>`,
    ...(['bush', 'rock', 'log', 'flower', 'flowerY'] as const).map((k) => `<g id="${k}">${a[k]}</g>`),
    '<g id="t1"><path d="M-6 4 L-3 -5 L0 3 L3 -6 L6 4" fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></g>',
    '<g id="t2"><path d="M-5 4 L-1 -6 L2 3 L5 -4" fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></g>',
    '<g id="t3"><path d="M-3 4 L0 -6 L3 4" fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></g>',
  ].join('');
  const patches: string[] = [];
  for (let i = 0; i < 260; i++) {
    const x = FOREST_MIN + rand(i, 1, 1) * span;
    const y = FOREST_MIN + rand(i, 2, 2) * span;
    const rx = 40 + rand(i, 3, 3) * 120;
    const [c, o] = a.patches[i % a.patches.length] as [string, number];
    patches.push(`<ellipse cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" rx="${rx.toFixed(0)}" ry="${(rx * (0.45 + rand(i, 4, 4) * 0.35)).toFixed(0)}" fill="${c}" opacity="${o}"/>`);
  }
  // (rocks, logs and bushes keep upright enough to agree with the light: small turns only)
  const small = [...smallProps(wide), ...undergrowth(name)].flatMap(({ kind, t }) => {
    const m = /translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*\)/.exec(t);
    if (!m) return [];
    const [x, y] = turn(Number(m[1]), Number(m[2]));
    return taken(name, x, y, 10) ? [] : [{ kind, t: t.replace(m[0], `translate(${x} ${y})`) }];
  });
  const props = small.map(({ kind, t }) => {
    const upright = kind === 'bush' || kind === 'rock' ? t.replace(/rotate\([^)]*\)/, '') : t;
    const stroke = kind.startsWith('t') ? ` stroke="${a.tuft}"` : '';
    const sh = kind === 'bush' || kind === 'rock' || kind === 'log' ? `<ellipse rx="26" ry="20" cx="4" cy="7" fill="${a.shadow[0]}" opacity="${a.shadow[1]}" transform="${upright}"/>` : '';
    return `${sh}<use href="#${kind}"${stroke} transform="${upright}"/>`;
  });
  const ground = [
    open,
    `<defs>${defs}</defs>`,
    `<rect x="${FOREST_MIN}" y="${FOREST_MIN}" width="${span}" height="${span}" fill="${a.ground}"/>`,
    ...patches,
    `<rect ${LAWN} rx="10" fill="url(#check)"/>`,
    ...lawnDetail(a, turned),
    round.ground,
    ...props,
    `<rect ${LAWN} fill="url(#grid)"/>`,
    '</svg>',
  ].join('\n');

  // ---- the canopy: what stands where the trees were, smallest tier first, top to bottom within it
  const total = a.tall.reduce((n, p) => n + p.weight, 0);
  // (what grows where follows broad patches, so kinds stand in groves)
  const pick = (s: Spot) => {
    const patch = (Math.sin(s.x * 0.0052 + s.y * 0.0031 + 1) + Math.sin(s.y * 0.0067 - s.x * 0.0023 + 2.4) + 2) / 4;
    let r = (rand(s.x, s.y, 5) < 0.6 ? Math.min(0.999, Math.max(0, patch * 1.5 - 0.25)) : rand(s.x, s.y, 9)) * total;
    for (let i = 0; i < a.tall.length; i++) {
      r -= (a.tall[i] as { weight: number }).weight;
      if (r <= 0) return i;
    }
    return 0;
  };
  const spots = treeSpots(wide)
    .map((s) => {
      const [x, y] = turn(s.x, s.y);
      return { ...s, x, y };
    })
    .filter((s) => !taken(name, s.x, s.y, 40 * s.scale) && !glade(s.x, s.y, turned))
    .sort((p, q) => p.tier - q.tier || p.y - q.y);
  const tallDefs = a.tall.map((p, i) => `<g id="p${i}">${p.svg}</g>`).join('');
  const body: string[] = [];
  for (const tier of [...new Set(spots.map((s) => s.tier))]) {
    const mine = spots.filter((s) => s.tier === tier);
    body.push(`<g fill="${a.shadow[0]}" opacity="${a.shadow[1]}">`);
    for (const s of mine) body.push(`<ellipse cx="${(s.x + 11 * s.scale).toFixed(1)}" cy="${(s.y + 15 * s.scale).toFixed(1)}" rx="${(40 * s.scale).toFixed(1)}" ry="${(35 * s.scale).toFixed(1)}"/>`);
    body.push('</g>');
    for (const s of mine) {
      const i = pick(s);
      const p = a.tall[i] as SceneArt['tall'][number];
      const k = (s.scale * (p.scale ?? 1) * (0.78 + rand(s.x, s.y, 6) * 0.42)).toFixed(3);
      const turn = p.turn ? ` rotate(${Math.round(rand(s.x, s.y, 7) * 360)})` : ` rotate(${Math.round((rand(s.x, s.y, 8) - 0.5) * 24)})`;
      body.push(`<use href="#p${i}" transform="translate(${s.x.toFixed(1)} ${s.y.toFixed(1)}) scale(${k})${turn}"/>`);
    }
  }
  const canopy = [open, `<defs>${tallDefs}</defs>`, ...body, round.canopy, '</svg>'].join('\n');
  if (MAP_PX <= 0) throw new Error('map size');
  return { ground, canopy };
}

/** Ground and canopy in one picture (the far ring). */
export function joinScene(s: { ground: string; canopy: string }): string {
  const inner = (svg: string) => svg.slice(svg.indexOf('>') + 1, svg.lastIndexOf('</svg>'));
  return s.ground.replace(/<\/svg>\s*$/, `${inner(s.canopy)}</svg>`);
}

/** The gameplay obstacle art of a scene: its tree (1 x 1 and 2 x 2 share one picture), on a 96 canvas. */
export function obstacleSvg(name: string): string {
  const a = SCENES[name] as SceneArt;
  const p = (a.tall[0] as SceneArt['tall'][number]).svg;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96"><ellipse cx="52" cy="54" rx="38" ry="34" fill="#000" opacity=".25"/><g transform="translate(48 48) scale(.98)">${p}</g></svg>`;
}

/** Its rock, w x h tiles (96 units a tile): one boulder, or a big one and a small one along the block. */
export function obstacleRockSvg(name: string, w: number, h: number): string {
  const r = (SCENES[name] as SceneArt).rock;
  const W = 96 * w;
  const H = 96 * h;
  const one = (x: number, y: number, k: number) =>
    `<ellipse cx="${x + 5}" cy="${y + 10}" rx="${30 * k}" ry="${24 * k}" fill="#000" opacity=".26"/><g transform="translate(${x} ${y}) scale(${k})">${r}</g>`;
  const body = w === h ? one(W / 2, H / 2, 1.34) : w > h ? one(W * 0.72, H * 0.56, 1.2) + one(W * 0.34, H * 0.48, 1.52) : one(W * 0.56, H * 0.72, 1.2) + one(W * 0.48, H * 0.34, 1.52);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${body}</svg>`;
}
