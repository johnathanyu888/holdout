// "???", the mad wizard who designed every trap and circuit, drawn the way the
// zombies are: seen from above, facing right, on one tile's worth of canvas, with
// the same outline and soft shadow. A violet robe, a pointed hat seen from the top
// (its tip a little spiral with a gold stud), a white beard poking out in front,
// one hand out and the other gripping a copper rod that sparks.

const INK = '#1E2328';

export function Wizard() {
  return (
    <svg viewBox="0 0 96 96" aria-hidden="true" class="wizard">
      <defs>
        <filter id="wz-sh" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="2.5" />
        </filter>
      </defs>
      <g transform="translate(44 48)">
        <ellipse cx="4" cy="6" rx="22" ry="25" fill="#000" opacity=".25" filter="url(#wz-sh)" />
        {/* the arm holding the rod */}
        <rect x="2" y="-17.5" width="24" height="9" rx="4.5" fill="#6A4FD0" stroke={INK} stroke-width="2.6" />
        <rect x="20" y="-28" width="5" height="28" rx="2" fill="#D9823B" stroke={INK} stroke-width="2" transform="rotate(70 24 -13)" />
        <circle cx="27" cy="-13" r="5.4" fill="#F0C19A" stroke={INK} stroke-width="2.6" />
        {/* the other arm, reaching */}
        <rect x="2" y="8.5" width="20" height="9" rx="4.5" fill="#6A4FD0" stroke={INK} stroke-width="2.6" />
        <circle cx="23" cy="13" r="5.4" fill="#F0C19A" stroke={INK} stroke-width="2.6" />
        {/* robe, with a gold hem stripe */}
        <ellipse cx="-4" cy="0" rx="17" ry="22" fill="#6A4FD0" stroke={INK} stroke-width="3" />
        <path d="M-17 -12 A17 22 0 0 0 -17 12" fill="none" stroke="#5440B0" stroke-width="6" />
        <path d="M-19 -6 A17 22 0 0 0 -19 6" fill="none" stroke="#F2C14E" stroke-width="2" />
        {/* the beard, poking forward from under the hat */}
        <path d="M8 -6 q15 6 0 12 z" fill="#F4F1EA" stroke={INK} stroke-width="2.4" />
        {/* the hat from above: a wide brim and the cone's spiral to its tip */}
        <circle cx="4" cy="0" r="15" fill="#5440B0" stroke={INK} stroke-width="3" />
        <path d="M4 0 m-9 0 a9 9 0 1 1 9 9 a6 6 0 1 1 6 -6 a3 3 0 1 1 -3 3" fill="none" stroke="#8F78EE" stroke-width="2" />
        <path d="M-6 -9 a13 13 0 0 1 8 -4" fill="none" stroke="#A996F5" stroke-width="2.5" stroke-linecap="round" />
        <circle cx="4" cy="0" r="2.4" fill="#F2C14E" stroke={INK} stroke-width="1.5" />
      </g>
      {/* the rod's spark */}
      <path class="wiz-spark" d="M86 20 l-4 6 h5 l-5 7" stroke="#7FE6F0" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round" />
      <circle class="wiz-spark" cx="84" cy="25" r="7" fill="#7FE6F0" opacity=".25" />
    </svg>
  );
}
