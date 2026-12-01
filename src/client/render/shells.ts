// What a trap fires: under each one that's loaded with a material (a mortar, with stone),
// a tag with how many it has left during the raid, and a red not-loaded badge in its place
// when there are none (while building too, so it isn't left empty).

import Phaser from 'phaser';
import { TILE, tileToWorld } from '@shared/grid';
import type { SimState } from '@shared/sim';
import type { PlacedPart } from '@shared/types/build';
import { DEPTH } from './layers';

const EMPTY_KEY = 'not-loaded-badge';
const TAG_KEY = 'shell-tag';

/** The traps that fire a material, and how many shots each has left. */
export function shotsLeft(parts: readonly PlacedPart[], sim: SimState | null): { part: PlacedPart; left: number; worn: boolean }[] {
  return parts
    .filter((p) => p.type === 'mortar')
    .map((part) => {
      const sp = sim?.parts.find((q) => q.id === part.id);
      return { part, left: sp ? (sp.s.ammo ?? 0) : (part.config?.ammo ?? 0), worn: !!sp?.s.worn };
    });
}

interface Tag {
  root: Phaser.GameObjects.Container;
  tag: Phaser.GameObjects.Image;
  empty: Phaser.GameObjects.Image;
  text: Phaser.GameObjects.Text;
  shown: number;
  /** When the number last changed (it bumps). */
  at: number;
}

export class ShellLayer {
  private readonly tags = new Map<number, Tag>();

  constructor(private readonly scene: Phaser.Scene) {
    if (scene.textures.exists(EMPTY_KEY)) return;
    const g = scene.add.graphics();
    // a grey stone block
    const stone = (x: number, y: number, s: number) => {
      g.fillStyle(0x25282c, 1).fillRoundedRect(x - s - 3, y - s * 0.8 - 3, s * 2 + 6, s * 1.6 + 6, 7);
      g.fillStyle(0x9aa3ad, 1).fillRoundedRect(x - s, y - s * 0.8, s * 2, s * 1.6, 5);
      g.fillStyle(0xc9d0d8, 1).fillRoundedRect(x - s + 3, y - s * 0.8 + 3, s * 1.1, 4, 2);
    };
    g.fillStyle(0x25282c, 1).fillCircle(32, 32, 31);
    g.fillStyle(0xe8394a, 1).fillCircle(32, 32, 26);
    stone(32, 32, 13);
    g.lineStyle(8, 0x25282c, 1).lineBetween(14, 14, 50, 50);
    g.lineStyle(4, 0xffffff, 1).lineBetween(15, 15, 49, 49);
    g.generateTexture(EMPTY_KEY, 64, 64);
    g.clear();
    g.fillStyle(0x0d1116, 0.92).fillRoundedRect(0, 0, 104, 56, 28);
    stone(33, 28, 14);
    g.generateTexture(TAG_KEY, 104, 56);
    g.destroy();
  }

  private make(): Tag {
    const s = this.scene;
    const tag = s.add.image(0, 0, TAG_KEY).setScale(0.42);
    const empty = s.add.image(0, 0, EMPTY_KEY).setScale(24 / 64);
    const text = s.add
      .text(8, 0, '', { fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif', fontSize: '28px', fontStyle: '900', color: '#ffffff' })
      .setOrigin(0.5)
      .setScale(0.5);
    return { root: s.add.container(0, 0, [tag, empty, text]).setDepth(DEPTH.fx + 8600), tag, empty, text, shown: -1, at: -9999 };
  }

  update(parts: readonly PlacedPart[], sim: SimState | null, on: boolean): void {
    const list = on ? shotsLeft(parts, sim).filter((m) => !m.worn && (sim || m.left <= 0)) : [];
    for (const [id, t] of this.tags)
      if (!list.some((m) => m.part.id === id)) {
        t.root.destroy();
        this.tags.delete(id);
      }
    const now = this.scene.time.now;
    const dpr = (this.scene.registry.get('viewport') as { dpr?: number } | undefined)?.dpr ?? 1;
    const u = Math.min(1.7, dpr / this.scene.cameras.main.zoom);
    for (const m of list) {
      let t = this.tags.get(m.part.id);
      if (!t) {
        t = this.make();
        this.tags.set(m.part.id, t);
      }
      if (t.shown !== m.left) {
        t.shown = m.left;
        t.at = now;
        t.text.setText(String(m.left));
        t.text.setVisible(m.left > 0);
        t.tag.setVisible(m.left > 0);
        t.empty.setVisible(m.left <= 0);
      }
      const c = tileToWorld(m.part.x, m.part.y);
      const k = Math.min(1, (now - t.at) / 260);
      const bump = 1 + 0.35 * (1 - k) * Math.sin(k * Math.PI);
      const call = m.left <= 0 ? 1 + 0.07 * Math.sin(now / 160) : 1;
      t.root.setPosition(c.x, c.y + TILE * 0.5).setScale(u * bump * call);
    }
  }

  destroy(): void {
    for (const t of this.tags.values()) t.root.destroy();
    this.tags.clear();
  }
}
