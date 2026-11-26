// "???", the mad wizard who designed every trap and circuit. Drawn in the game's
// own flat .io style: bold dark outlines, flat fills with one shade tone each,
// simple round shapes. A tall crooked hat with a lightning bolt, goggles up on
// the brim, a big white beard, wild eyes, and a hand up with a spark.

const INK = '#1a1f24';

export function Wizard() {
  return (
    <svg viewBox="0 0 200 240" aria-hidden="true" class="wizard">
      <g stroke={INK} stroke-width="5" stroke-linejoin="round" stroke-linecap="round">
        {/* robe */}
        <path d="M22 244 C26 200 54 184 100 184 C146 184 174 200 178 244 Z" fill="#6a4fd0" />
        <path d="M100 184 C146 184 174 200 178 244 L140 244 C138 214 124 194 100 190 Z" fill="#5440b0" stroke="none" />
        {/* raised arm and hand */}
        <path d="M146 200 C162 190 170 172 170 152" fill="none" stroke-width="22" />
        <path d="M146 200 C162 190 170 172 170 152" fill="none" stroke="#6a4fd0" stroke-width="13" />
        <circle cx="171" cy="140" r="14" fill="#f0c19a" />
        <path d="M166 128 L164 114 M175 127 L178 113" fill="none" stroke-width="10" />
        <path d="M166 128 L164 114 M175 127 L178 113" fill="none" stroke="#f0c19a" stroke-width="5" />
        {/* hair */}
        <path d="M64 92 C44 90 38 108 46 118 C40 126 50 136 62 132 Z" fill="#f4f1ea" />
        <path d="M136 92 C156 90 162 108 154 118 C160 126 150 136 138 132 Z" fill="#f4f1ea" />
        {/* face */}
        <circle cx="100" cy="112" r="38" fill="#f0c19a" />
        {/* beard */}
        <path d="M64 116 C62 162 82 196 100 206 C118 196 138 162 136 116 C126 136 114 142 100 142 C86 142 74 136 64 116 Z" fill="#f4f1ea" />
        <path d="M100 206 C118 196 138 162 136 116 C132 126 128 132 122 136 C124 164 114 186 100 206 Z" fill="#d9d5cc" stroke="none" />
        {/* moustache */}
        <path d="M100 128 C90 122 74 124 72 134 C82 132 90 136 100 134 C110 136 118 132 128 134 C126 124 110 122 100 128 Z" fill="#f4f1ea" />
        {/* nose */}
        <ellipse cx="100" cy="120" rx="8" ry="7" fill="#e8a57f" />
        {/* hat */}
        <path d="M60 80 C70 52 82 30 100 14 C114 2 136 0 150 12 C132 14 122 28 120 48 C118 62 128 74 140 80 Z" fill="#6a4fd0" />
        <path d="M120 48 C122 28 132 14 150 12 C138 6 120 6 108 16 C114 30 116 52 112 80 L140 80 C128 74 118 62 120 48 Z" fill="#5440b0" stroke="none" />
        <rect x="42" y="74" width="116" height="16" rx="8" fill="#5440b0" />
        <path d="M98 30 L88 50 H97 L91 66 L108 44 H99 Z" fill="#f2c14e" stroke-width="3.5" />
        {/* goggles on the brim */}
        <circle cx="84" cy="88" r="11" fill="#f2c14e" stroke-width="4" />
        <circle cx="116" cy="88" r="11" fill="#f2c14e" stroke-width="4" />
        <circle cx="84" cy="88" r="6" fill="#7fe0f0" stroke-width="3" />
        <circle cx="116" cy="88" r="6" fill="#7fe0f0" stroke-width="3" />
      </g>
      {/* goggle glints */}
      <circle cx="82" cy="86" r="2" fill="#fff" />
      <circle cx="114" cy="86" r="2" fill="#fff" />
      {/* brows: one cocked high */}
      <path d="M78 104 L94 100" stroke={INK} stroke-width="5" stroke-linecap="round" />
      <path d="M106 98 L122 92" stroke={INK} stroke-width="5" stroke-linecap="round" />
      {/* eyes: one small, one wide and mad */}
      <circle cx="86" cy="110" r="4.5" fill={INK} />
      <circle cx="114" cy="108" r="8" fill="#fff" stroke={INK} stroke-width="4" />
      <circle cx="115" cy="109" r="3.5" fill={INK} />
      <circle cx="87.5" cy="108.5" r="1.4" fill="#fff" />
      {/* grin */}
      <path d="M88 140 C94 148 106 148 112 140 Z" fill="#7a2f2a" stroke={INK} stroke-width="4" stroke-linejoin="round" />
      {/* hat stars */}
      <circle cx="80" cy="60" r="2.5" fill="#f2c14e" />
      <circle cx="132" cy="24" r="2" fill="#f2c14e" />
      {/* the spark in his hand, and off the hat's tip */}
      <g class="wiz-spark" stroke-linecap="round" stroke-linejoin="round" fill="none">
        <circle cx="171" cy="104" r="12" fill="#7fe0f0" opacity="0.35" />
        <path d="M168 112 L174 102 L168 100 L174 90" stroke="#d8fbff" stroke-width="3.5" />
        <path d="M150 12 L160 6 M150 12 L160 16 M150 12 L152 2" stroke="#f2c14e" stroke-width="3.5" />
      </g>
    </svg>
  );
}
