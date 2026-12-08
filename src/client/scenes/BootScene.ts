// Loads the baked textures with a progress bar, calls /api/init, then starts the world.

import Phaser from 'phaser';
import { dayForNight, setDesign } from '@shared/demo/days';
import { ASSET_FILES, TEX, canopyChunks, farChunks, mapChunks } from '../core/assets';
import { local } from '../core/api';
import { session, setFlag, toast } from '../core/session';
import { LEAF_KEYS } from '../render/ambient';
import { WOODS_KEY } from '../render/woods';
import { needsPractice, practiceDay, tutorialKey } from '../core/practice';

/** Textures drawn in code that depend on the place. */
const PLACE_TEXTURES = [...LEAF_KEYS, WOODS_KEY];

export class BootScene extends Phaser.Scene {
  /** The place whose pictures are loaded. */
  private loaded: string | null = null;
  private opened = false;

  constructor() {
    super('Boot');
  }

  preload(): void {
    const { width, height } = this.scale;
    const barW = Math.min(width * 0.6, 480);
    const barH = Math.max(6, Math.round(height * 0.012));
    const x = (width - barW) / 2;
    const y = height / 2;
    const track = this.add.graphics();
    track.fillStyle(0x25282c, 1).fillRoundedRect(x, y, barW, barH, barH / 2);
    const fill = this.add.graphics();
    this.load.on('progress', (v: number) => {
      fill.clear().fillStyle(0xf2b544, 1).fillRoundedRect(x, y, Math.max(barH, barW * v), barH, barH / 2);
    });

    // (only tonight's place)
    const place = session.day.scene ?? 'meadow';
    const chunks = (p: string) => [...farChunks(p), ...mapChunks(p), ...canopyChunks(p)];
    if (this.loaded !== place) {
      // another place: let go of the last one's pictures (and what was drawn in its colours)
      if (this.loaded) for (const key of [...chunks(this.loaded).map((c) => c.key), ...PLACE_TEXTURES]) if (this.textures.exists(key)) this.textures.remove(key);
      for (const c of chunks(place)) this.load.image(c.key, c.file);
      this.loaded = place;
    }
    if (this.textures.exists(TEX.parts)) return;
    this.load.atlas(TEX.parts, ASSET_FILES.parts.image, ASSET_FILES.parts.json);
    this.load.atlas(TEX.structures, ASSET_FILES.structures.image, ASSET_FILES.structures.json);
  }

  async create(): Promise<void> {
    try {
      session.init ??= await session.api.init();
    } catch (e) {
      console.warn('init failed; continuing offline', e);
    }
    if (!this.opened) {
      // (once: after that it's kept up to date by each raid's answer)
      session.me.set(session.init?.me ?? null);
      session.bossQueued.set(session.canTest && !!local.load('weekly-boss-queued'));
      // A previous offline completion still counts here; retry saving it to the account.
      if (local.load(tutorialKey(session.init?.userName)) === true && session.me.value && !session.me.value.tutorialDone && !session.me.value.tutorialSkipped && !session.me.value.tutorialPending)
        void session.api.completeTutorial().catch(error => console.warn('Syncing tutorial completion failed', error));
      // (the dev server takes ?fresh to be new again)
      session.rookie = session.mode === 'demo' && (session.me.value ? session.me.value.fresh : local.load('played') === null);
      if (import.meta.env.DEV && new URLSearchParams(location.search).has('fresh')) session.rookie = true;
      session.mode === 'demo' ? session.setLevel(session.ownLevel, session.ownGot, session.ownUnlocked) : session.setLevel(session.level, session.got);
      // (the practice teaches it now)
      setFlag('coach-done');
      for (const [n, m] of Object.entries(session.init?.designs ?? {})) setDesign(Number(n), m);
      const assigned = session.me.value?.assignedNight;
      if (session.mode === 'demo' && assigned && session.tonight !== assigned) {
        session.tonight = assigned;
        if (session.init?.variant !== undefined) session.settleTonight(session.init.variant);
        session.loadNight(assigned, dayForNight(assigned), false);
        session.openingPending = true;
        this.scene.restart();
        return;
      }
      if (session.init?.variant !== undefined && !session.watching.value) session.settleTonight(session.init.variant);
      // (a night a player made can be in another place than the one loaded before the answer came)
      if (this.loaded && (session.day.scene ?? 'meadow') !== this.loaded) {
        this.scene.restart();
        return;
      }
      session.vote.set(session.init?.vote ?? null);
      session.make.set(session.init?.make ?? null);
      if (session.init?.win && session.night === session.tonight) session.haveWon(session.init.win);
      session.clock.reset(session.buildTime);
    }
    // opened to watch a build (a Watch button, or a link to one): that, instead of tonight
    if (!this.opened && session.mode === 'demo') {
      this.opened = true;
      // (a boss post's Watch: its raid)
      if (session.init?.post?.kind === 'boss') {
        const b = await session.api.boss().catch(() => null);
        if (b?.ok && b.raid) {
          session.loadBoss(b.raid);
          this.scene.restart();
          return;
        }
      }
      // (an open challenge's post: its wave, with its maker's kit)
      if (session.init?.post?.kind === 'challenge') {
        const c = await session.api.challenge(session.init.post.challenge?.id ?? '').catch(() => null);
        if (c) {
          session.loadChallenge(c);
          this.scene.restart();
          return;
        }
        toast('That challenge is gone');
      }
      const id = await session.api.openedTo(session.init).catch(() => null);
      const got = id ? await session.api.getRun(id) : null;
      if (got?.ok) {
        session.loadRun(got.saved);
        this.scene.restart(); // (it's another place, perhaps)
        return;
      }
      if (got) toast(got.reason);
      const force = import.meta.env.DEV && new URLSearchParams(location.search).has('fresh');
      if (force || needsPractice(session.me.value, local.load('played'), local.load(tutorialKey(session.init?.userName)))) {
        if (force) {
          const url = new URL(location.href);
          url.searchParams.delete('fresh');
          history.replaceState(null, '', url);
        }
        session.practice.set('intro');
        session.loadNight(0, practiceDay(), false);
        this.scene.restart(); // load the grass field before the guided night starts
        return;
      }
    }
    this.scene.start('World');
  }
}
