// Small inline icons for UI controls (the game's own art is used for parts).

const S = { fill: 'none', stroke: 'currentColor', 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;

export const IconSelect = () => (
  <svg viewBox="0 0 24 24" {...S}>
    <path d="M5 3 L19 12 L12.5 13.5 L9 20 Z" fill="currentColor" />
  </svg>
);
export const IconErase = () => (
  <svg viewBox="0 0 24 24" {...S}>
    <path d="M4 7 H20 M9 7 V4 H15 V7 M6.5 7 L7.5 20 H16.5 L17.5 7 M10.5 11 V16 M13.5 11 V16" />
  </svg>
);
export const IconUndo = () => (
  <svg viewBox="0 0 24 24" {...S}>
    <path d="M9 6 L4 11 L9 16 M4 11 H14 A6 6 0 0 1 14 23" transform="translate(0 -2)" />
  </svg>
);
export const IconRedo = () => (
  <svg viewBox="0 0 24 24" {...S}>
    <path d="M15 6 L20 11 L15 16 M20 11 H10 A6 6 0 0 0 10 23" transform="translate(0 -2)" />
  </svg>
);
export const IconPlus = () => (
  <svg viewBox="0 0 24 24" {...S}>
    <path d="M12 5 V19 M5 12 H19" />
  </svg>
);
export const IconMinus = () => (
  <svg viewBox="0 0 24 24" {...S}>
    <path d="M5 12 H19" />
  </svg>
);
export const IconFit = () => (
  <svg viewBox="0 0 24 24" {...S}>
    <path d="M4 9 V4 H9 M15 4 H20 V9 M20 15 V20 H15 M9 20 H4 V15" />
  </svg>
);
export const IconShare = () => (
  <svg viewBox="0 0 24 24" {...S}>
    <path d="M12 15 V4 M7.5 8 L12 3.5 L16.5 8 M5 13 V20 H19 V13" />
  </svg>
);
/** A wrench. */
export const IconParts = () => (
  <svg viewBox="0 0 24 24" {...S}>
    <path d="M14.5 6.5 A4.6 4.6 0 0 0 8.6 12.1 L3.6 17.1 A2.3 2.3 0 0 0 6.9 20.4 L11.9 15.4 A4.6 4.6 0 0 0 17.5 9.5 L14.6 12.2 L11.8 9.4 Z" transform="translate(2.2 -1)" />
  </svg>
);
export const IconClose = () => (
  <svg viewBox="0 0 24 24" {...S} aria-hidden="true">
    <path d="M6 6 L18 18 M18 6 L6 18" />
  </svg>
);
/** Two saws, crossed. */
export const IconSkull = () => (
  <svg viewBox="0 0 24 24" fill="currentColor">
    <path
      fill-rule="evenodd"
      d="M12 2a9 9 0 0 0-9 9c0 3.4 1.9 5.4 4 6.6V21h3v-2h1.200v2h1.600v-2H14v2h3v-3.400c2.100-1.200 4-3.200 4-6.600a9 9 0 0 0-9-9ZM8.600 13.700a2.200 2.200 0 1 1 0-4.400 2.200 2.200 0 0 1 0 4.400Zm6.800 0a2.200 2.200 0 1 1 0-4.400 2.200 2.200 0 0 1 0 4.400Z"
    />
  </svg>
);
export const IconClockFace = () => (
  <svg viewBox="0 0 24 24" {...S}>
    <circle cx="12" cy="13" r="8" />
    <path d="M12 8.500V13l3 2M9.500 2.500h5" />
  </svg>
);
export const IconDuel = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M4 4 L14.5 14.5 M20 4 L9.5 14.5 M12.6 17.4 L17.4 12.6 M6.6 12.6 L11.4 17.4 M15.6 15.6 L20 20 M8.4 15.6 L4 20" />
  </svg>
);
export const IconHome = () => (
  <svg viewBox="0 0 24 24" {...S}>
    <path d="M3.5 11.5 L12 4 L20.5 11.5 M6 10 V20 H18 V10 M10 20 V14 H14 V20" />
  </svg>
);
export const IconCrown = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M3.5 18.5 L2 7 L8 11.5 L12 4 L16 11.5 L22 7 L20.5 18.5 Z" fill="#ffd34d" stroke="#25282c" stroke-width="1.6" stroke-linejoin="round" />
  </svg>
);
/** A ballot box. */
export const IconVote = () => (
  <svg viewBox="0 0 24 24" {...S}>
    <path d="M4 12 V20 H20 V12 M2.5 12 H21.5 M8 12 V4 H16 V12 M10.3 7.8 L11.6 9.1 L14 6.6" />
  </svg>
);
/** A speaker, with sound waves (on) or a cross (muted). */
export const IconSound = (p: { muted: boolean }) => (
  <svg viewBox="0 0 24 24" {...S}>
    <path d="M4 9.5 H8 L13 5 V19 L8 14.5 H4 Z" fill="currentColor" />
    {p.muted ? <path d="M16.5 9.5 L21.5 14.5 M21.5 9.5 L16.5 14.5" /> : <path d="M16.5 9 A4.5 4.5 0 0 1 16.5 15 M19 6.5 A8 8 0 0 1 19 17.5" />}
  </svg>
);
export const IconHand = () => (
  <svg viewBox="0 0 24 24" {...S}>
    <path d="M8 12 V5.5 a1.5 1.5 0 0 1 3 0 V11 M11 10 V4 a1.5 1.5 0 0 1 3 0 V11 M14 10 V5.5 a1.5 1.5 0 0 1 3 0 V13 c0 4 -2.5 7 -6 7 c-3 0 -4.5 -1.5 -6 -4.5 L3.5 12 a1.5 1.5 0 0 1 2.6 -1.5 L8 13" />
  </svg>
);
export const IconRotate = () => (
  <svg viewBox="0 0 24 24" {...S}>
    <path d="M20 12 A8 8 0 1 1 15.5 4.8 M15 2 L16 5.2 L12.8 6.2" />
  </svg>
);
export const IconPause = () => (
  <svg viewBox="0 0 24 24" {...S}>
    <path d="M8 5 V19 M16 5 V19" stroke-width="3.4" />
  </svg>
);
export const IconTrophy = () => (
  <svg viewBox="0 0 24 24" {...S}>
    <path d="M7 4 H17 V10 a5 5 0 0 1 -10 0 Z M7 6 H4 a3 3 0 0 0 3.4 4.4 M17 6 H20 a3 3 0 0 1 -3.4 4.4 M12 15 V18 M8 20.5 H16 M9.5 18 H14.5" />
  </svg>
);
export const IconPlay = () => (
  <svg viewBox="0 0 24 24" {...S}>
    <path d="M7 4.5 L19 12 L7 19.5 Z" fill="currentColor" />
  </svg>
);

/** Menu icons that differ from the lawn sprite (the piston's plate and the wrecking ball's ball are drawn by the game on the lawn). */
const MENU_ICON: Record<string, string> = { piston: 'piston_icon', wrecking_ball: 'wrecking_ball_icon' };
export const icon = (name: string) => `assets/icons/${MENU_ICON[name] ?? name}.svg`;
