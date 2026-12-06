// A player's yard: their house (the usual one, or what a boss left them) with their badges round
// it, and how far they've got.

import { useEffect, useState } from 'preact/hooks';
import { outro } from './outro';
import { BADGES, badgeEarned } from '@shared/badges';
import { bossName } from '@shared/boss';
import type { Profile } from '@shared/types/api';
import { useObs } from '../core/observable';
import { session } from '../core/session';
import { Face } from './Face';
import { IconClose, icon } from './icons';

/** Where the badges stand, round the house (per cent across and down). */
const SPOTS: readonly [number, number][] = Array.from({ length: BADGES.length }, (_, i) => {
  const a = (-90 + (360 * i) / BADGES.length) * (Math.PI / 180);
  return [Math.round(50 + 39 * Math.cos(a)), Math.round(50 + 37 * Math.sin(a))];
});

export function Yard() {
  const whose = useObs(session.yard);
  const revision = useObs(session.me)?.adminRevision;
  const [p, setP] = useState<Profile | null | 'no'>(null);
  const [at, setAt] = useState<string | null>(null);
  const close = () => outro(() => session.yard.set(null));
  useEffect(() => {
    setP(null);
    setAt(null);
    if (whose === null) return;
    let on = true;
    void session.api.profile(whose || undefined).then((r) => on && setP(r ?? 'no'));
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      on = false;
      window.removeEventListener('keydown', onKey, true);
    };
  }, [whose, revision]);
  if (whose === null) return null;
  const f = p && p !== 'no' ? p.feats : null;
  const badge = BADGES.find((b) => b.id === at);
  const got = f ? BADGES.filter((b) => badgeEarned(b, f)).length : 0;
  const week = f?.bosses[f.bosses.length - 1];
  return (
    <div class="modal-wrap watch-wrap" onClick={(e) => e.target === e.currentTarget && close()}>
      <div class="yard-card" role="dialog" aria-label={p && p !== 'no' ? `u/${p.name}` : 'A player'}>
        <button class="watch-x" aria-label="Close" onClick={close}>
          <IconClose />
        </button>
        {!f || !p || p === 'no' ? (
          <p class="yard-wait">{p === 'no' ? "That yard didn't load. Try again in a moment" : 'Looking...'}</p>
        ) : (
          <>
            <div class="yard-lawn">
              <img class={`yard-house ${p.skin ? 'skin-boss' : ''}`} src={icon('home')} alt="" />
              {BADGES.map((b, i) => {
                const has = badgeEarned(b, f);
                const [x, y] = SPOTS[i] as [number, number];
                return (
                  <button
                    key={b.id}
                    class={`yard-badge ${has ? '' : 'off'} ${at === b.id ? 'on' : ''}`}
                    style={{ left: `${x}%`, top: `${y}%`, '--c': b.colour, animationDelay: `${200 + i * 140}ms` }}
                    aria-label={`${b.name}: ${has ? 'earned' : b.how}`}
                    onClick={() => setAt(at === b.id ? null : b.id)}
                  >
                    <img src={icon(b.icon)} alt="" />
                    {b.id === 'maker' && has && (f.made ?? 0) > 1 && <i class="yard-count">{f.made}</i>}
                  </button>
                );
              })}
            </div>
            <div class="yard-foot">
              <div class="yard-who">
                <Face name={p.name} src={p.avatar} skin={p.skin} />
                <div>
                  <b>u/{p.name}</b>
                  <span>
                    {badge ? (
                      <>
                        <em>{badge.name}.</em> {badgeEarned(badge, f) ? (badge.id === 'boss' && week ? `Brought down ${bossName(week)}` : badge.id === 'maker' ? `Made ${f.made} ${f.made === 1 ? 'night' : 'nights'}` : badge.id === 'fair' ? `${Math.round((f.beatRate ?? 0) * 100)}% beat their nights` : badge.how.replace(/^Hold/, 'Held').replace(/^Earn/, 'Earned').replace(/^Win/, 'Won').replace(/^Find/, 'Found').replace(/^Help/, 'Helped')) : badge.id === 'maker' && f.made ? `Made ${f.made} of 5` : badge.how}
                      </>
                    ) : (
                      `${got} of ${BADGES.length} badges`
                    )}
                  </span>
                </div>
              </div>
              <div class="yard-stats">
                <div>
                  <b>{f.streak}</b>
                  <span>night streak</span>
                </div>
                <div>
                  <b>{f.wins}</b>
                  <span>nights held</span>
                </div>
                <div>
                  <b>{f.daysPlayed ?? 0}</b>
                  <span>days played</span>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
