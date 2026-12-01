// A player's picture: their Reddit avatar, or (if they've none, or it won't load) a survivor
// drawn from their name, the same one every time.

import { useState } from 'preact/hooks';

const BACKS = ['#3f6f8f', '#8a4f3d', '#5b6b3a', '#6a4f86', '#9a7430', '#3d7a6b', '#8c3f55', '#4c5a7a'];
const SKINS = ['#f0c19a', '#dfa47c', '#b97a52', '#8a5636', '#f4d3b5'];
const HAIRS = ['#2b2522', '#5a3820', '#a5642c', '#d9b35a', '#8e959c', '#8f2f24'];
const COATS = ['#59636d', '#7a5a34', '#40573a', '#8f3b30', '#35506b', '#a9822f'];
const LINE = '#1a1f24';

function numberOf(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return h >>> 0;
}

function Survivor(p: { name: string }) {
  let n = numberOf(p.name.toLowerCase());
  const next = <T,>(list: readonly T[]): T => {
    const v = list[n % list.length] as T;
    n = Math.floor(n / list.length) ^ Math.imul(n, 2654435761) >>> 5;
    n >>>= 0;
    return v;
  };
  const back = next(BACKS);
  const skin = next(SKINS);
  const hair = next(HAIRS);
  const coat = next(COATS);
  const top = next(['short', 'long', 'cap', 'helmet', 'hood', 'bald', 'bun'] as const);
  const eyes = next(['dots', 'goggles', 'tired', 'patch', 'dots'] as const);
  const face = next(['none', 'beard', 'mask', 'plaster', 'none', 'smile'] as const);
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" fill={back} />
      <path d="M0 44 L64 12 V64 H0 Z" fill="#000" opacity=".13" />
      <g stroke={LINE} stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round">
        {top === 'long' && <path d="M15 30 C13 12 51 12 49 30 L51 52 H13 Z" fill={hair} />}
        {top === 'hood' && <path d="M11 56 C8 14 56 14 53 56 Z" fill={coat} />}
        <path d="M9 66 C9 50 21 47 32 47 C43 47 55 50 55 66 Z" fill={coat} />
        <path d="M26 42 H38 V50 C36 54 28 54 26 50 Z" fill={skin} />
        <ellipse cx="32" cy="32" rx="14" ry="15.5" fill={skin} />
        {top === 'short' && <path d="M17.5 30 C16 12 48 12 46.5 30 C43 24 39 23 32 24 C26 24.6 21 25 17.5 30 Z" fill={hair} />}
        {top === 'long' && <path d="M17.5 31 C17 14 47 14 46.5 31 C43 25 37 21 31 22 C25 23 20 25 17.5 31 Z" fill={hair} />}
        {top === 'bun' && (
          <>
            <circle cx="32" cy="12" r="6.5" fill={hair} />
            <path d="M17.5 30 C17 13 47 13 46.5 30 C42 22 22 22 17.5 30 Z" fill={hair} />
          </>
        )}
        {top === 'cap' && (
          <>
            <path d="M17 26 C17 11 47 11 47 26 Z" fill={coat} />
            <path d="M16 26 H53 C53 30 46 30 42 29 H17 Z" fill={coat} />
          </>
        )}
        {top === 'helmet' && (
          <>
            <path d="M15 28 C15 9 49 9 49 28 Z" fill="#8e98a2" />
            <path d="M12.5 28 H51.5" stroke-width="5" />
            <path d="M32 14 V23" stroke="#ffd34d" />
          </>
        )}
        {top === 'hood' && <path d="M18 34 C17 16 47 16 46 34 C42 24 22 24 18 34 Z" fill={coat} />}
      </g>
      <g stroke={LINE} stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none">
        {eyes === 'dots' && (
          <>
            <circle cx="26.5" cy="33" r="1.7" fill={LINE} />
            <circle cx="37.5" cy="33" r="1.7" fill={LINE} />
          </>
        )}
        {eyes === 'tired' && <path d="M23.5 33 H29 M35 33 H40.5 M24 36.5 H28.5 M35.5 36.5 H40" />}
        {eyes === 'goggles' && (
          <>
            <path d="M18 31 H46" stroke-width="4" />
            <circle cx="26" cy="32" r="5" fill="#7fe6f0" />
            <circle cx="38" cy="32" r="5" fill="#7fe6f0" />
          </>
        )}
        {eyes === 'patch' && (
          <>
            <path d="M18.5 25 L45 35" />
            <path d="M33 30 H42 C42 37 33 37 33 30 Z" fill={LINE} />
            <circle cx="26.5" cy="33" r="1.7" fill={LINE} />
          </>
        )}
        {face === 'beard' && <path d="M19 35 C20 52 44 52 45 35 C41 41 38 40 32 40 C26 40 23 41 19 35 Z" fill={hair} />}
        {face === 'mask' && <path d="M19.5 38 C26 35.5 38 35.5 44.5 38 C43 49 21 49 19.5 38 Z" fill="#c9d0d8" />}
        {face === 'plaster' && <path d="M36 40.5 L42 37.5" stroke="#f4efe2" stroke-width="4.5" />}
        {(face === 'smile' || face === 'plaster') && <path d="M28 41 C30 43 33 43 35 41.5" />}
        {face === 'none' && <path d="M28.5 41.5 H35.5" />}
      </g>
    </svg>
  );
}

export function Face(p: { name: string; src?: string; skin?: string }) {
  const [bad, setBad] = useState<string | null>(null);
  return <span class={`face ${p.skin ? 'boss-ring' : ''}`}>{p.src && bad !== p.src ? <img src={p.src} alt="" loading="lazy" onError={() => setBad(p.src as string)} /> : <Survivor name={p.name} />}</span>;
}
