// The hotbar's slots, in order. Number keys 1..9, 0 pick them (WorldScene).
// There's no Select slot: with no tool active the world selects whatever you tap,
// and placement tools select a placed part when you tap it.

import type { DayConfig } from '@shared/types/day';
import { hasPartDef, partDef } from '@shared/sim';

/** The hotbar's sections, left to right. */
export const SLOT_GROUPS = ['Tools', 'Power', 'Logic', 'Traps', 'Steer'] as const;
export type SlotGroup = (typeof SLOT_GROUPS)[number];

/** Which section a slot sits in. */
export function slotGroup(id: string): SlotGroup {
  if (id === 'select' || id === 'erase' || id === 'house') return 'Tools';
  // wire carries the logic; wood and stone blocks steer zombies like pistons do
  if (id === 'wire') return 'Logic';
  if (id.startsWith('wall:')) return 'Steer';
  const type = id.slice(5);
  const kind = hasPartDef(type) ? partDef(type).kind : 'action';
  if (kind === 'trigger') return 'Power';
  if (kind === 'chip') return 'Logic';
  return type === 'piston' ? 'Steer' : 'Traps';
}

/** The slots grouped into sections (empty sections left out), in hotbar order. */
export function hotbarGroups(day: DayConfig, mode: 'demo' | 'sandbox' = 'demo'): { name: SlotGroup; ids: string[] }[] {
  const ids = hotbarTools(day, mode);
  return SLOT_GROUPS.map((name) => ({ name, ids: ids.filter((id) => slotGroup(id) === name) })).filter((g) => g.ids.length);
}

export function hotbarTools(day: DayConfig, mode: 'demo' | 'sandbox' = 'demo'): string[] {
  return sortByGroup([
    // The sandbox gets an explicit Select slot (the demo selects with no tool active).
    ...(mode === 'sandbox' ? ['select'] : []),
    'erase',
    'house',
    ...Object.keys(day.kit).map((t) => `part:${t}`),
    'wire',
    ...(day.materials.wood > 0 ? ['wall:wood'] : []),
    ...(day.materials.stone > 0 ? ['wall:stone'] : []),
  ]);
}

/** Sections in order, so the number keys run left to right across them. */
function sortByGroup(ids: string[]): string[] {
  return ids
    .map((id, i) => ({ id, i, g: SLOT_GROUPS.indexOf(slotGroup(id)) }))
    .sort((a, b) => a.g - b.g || a.i - b.i)
    .map((x) => x.id);
}

/** Hotbar key for slot i: 1..9 then 0. */
export function slotKey(i: number): string {
  return String((i + 1) % 10);
}
