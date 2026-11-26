// "???", the mad wizard who designed every trap and circuit. A head-and-shoulders
// bust in the game's flat .io style: bold dark outlines, flat fills with one
// darker shade on the side away from the light (top left), simple round shapes.
// A tall crooked hat with a lightning bolt and goggles on its brim, wild white
// hair, a big wavy beard, one wide mad eye, and a robe with a gold collar and
// a glowing amulet.

const INK = '#1a1f24';
const ROBE = '#6a4fd0';
const ROBE_DARK = '#5440b0';
const GOLD = '#f2c14e';
const SKIN = '#f0c19a';
const SKIN_DARK = '#dfa47c';
const WHITE = '#f4f1ea';
const WHITE_DARK = '#d8d3c8';

export function Wizard() {
  return (
    <svg viewBox="0 0 200 210" aria-hidden="true" class="wizard">
      <g stroke={INK} stroke-width="4.5" stroke-linejoin="round" stroke-linecap="round">
        {/* robe: rounded shoulders */}
        <path d="M14 214 C14 176 40 154 76 148 L124 148 C160 154 186 176 186 214 Z" fill={ROBE} />
        <path d="M124 148 C160 154 186 176 186 214 L150 214 C148 186 138 166 118 156 Z" fill={ROBE_DARK} stroke="none" />
        {/* collar: two lapels with gold edges */}
        <path d="M72 148 L100 196 L82 200 L58 158 Z" fill={ROBE_DARK} />
        <path d="M128 148 L100 196 L118 200 L142 158 Z" fill={ROBE_DARK} />
        <path d="M72 148 L100 196 L128 148" fill="none" stroke={GOLD} stroke-width="5" />
        {/* hair: wild tufts out from under the hat */}
        <path d="M66 70 C46 66 36 80 42 92 C34 98 40 112 52 110 C48 120 58 128 68 120 Z" fill={WHITE} />
        <path d="M134 70 C154 66 164 80 158 92 C166 98 160 112 148 110 C152 120 142 128 132 120 Z" fill={WHITE} />
        {/* ears */}
        <ellipse cx="66" cy="98" rx="7" ry="10" fill={SKIN} />
        <ellipse cx="134" cy="98" rx="7" ry="10" fill={SKIN} />
        {/* face */}
        <circle cx="100" cy="96" r="34" fill={SKIN} />
        <path d="M120 70 C132 80 136 98 130 114 C126 104 124 88 112 76 Z" fill={SKIN_DARK} stroke="none" />
        {/* beard: big and wavy, ending in three locks */}
        <path d="M66 98 C62 130 72 158 86 170 Q92 164 100 178 Q108 164 114 170 C128 158 138 130 134 98 C126 118 114 124 100 124 C86 124 74 118 66 98 Z" fill={WHITE} />
        <path d="M134 98 C138 130 128 158 114 170 Q110 166 106 168 C120 150 128 128 126 108 C130 106 132 102 134 98 Z" fill={WHITE_DARK} stroke="none" />
        {/* moustache: two curls */}
        <path d="M100 116 C92 108 78 108 72 116 C70 122 76 126 80 122 C86 120 94 122 100 122 Z" fill={WHITE} />
        <path d="M100 116 C108 108 122 108 128 116 C130 122 124 126 120 122 C114 120 106 122 100 122 Z" fill={WHITE} />
        {/* nose */}
        <ellipse cx="100" cy="106" rx="8" ry="7" fill={SKIN_DARK} />
        {/* hat: a tall cone leaning and flopping to the right */}
        <path d="M62 64 C70 40 80 22 96 10 C110 0 132 -2 152 8 C134 10 122 20 118 36 C114 50 124 58 138 64 Z" fill={ROBE} />
        <path d="M118 36 C122 20 134 10 152 8 C140 2 124 2 110 10 C116 22 116 44 112 64 L138 64 C124 58 114 50 118 36 Z" fill={ROBE_DARK} stroke="none" />
        <path d="M66 58 C88 64 112 64 134 58 L136 66 C112 72 88 72 64 66 Z" fill={GOLD} />
        <ellipse cx="100" cy="68" rx="60" ry="10" fill={ROBE_DARK} />
        <path d="M100 18 L90 36 H98 L92 52 L110 30 H101 Z" fill={GOLD} stroke-width="3.5" />
        {/* goggles pushed up on the brim */}
        <path d="M70 76 C84 72 116 72 130 76" fill="none" stroke-width="6" />
        <circle cx="86" cy="76" r="10" fill={GOLD} stroke-width="4" />
        <circle cx="114" cy="76" r="10" fill={GOLD} stroke-width="4" />
        <circle cx="86" cy="76" r="5.5" fill="#7fe0f0" stroke-width="3" />
        <circle cx="114" cy="76" r="5.5" fill="#7fe0f0" stroke-width="3" />
        {/* amulet below the beard */}
        <circle cx="100" cy="190" r="9" fill={GOLD} stroke-width="4" />
        <circle cx="100" cy="190" r="4.5" fill="#7fe0f0" stroke-width="2.5" class="wiz-spark" />
      </g>
      {/* goggle glints and gold highlights */}
      <circle cx="84" cy="74" r="1.8" fill="#fff" />
      <circle cx="112" cy="74" r="1.8" fill="#fff" />
      <path d="M70 61 C86 66 98 66 110 65" stroke="#ffe39a" stroke-width="2" fill="none" stroke-linecap="round" />
      {/* brows: one cocked high in surprise */}
      <path d="M76 90 C80 86 88 85 94 88" stroke={INK} stroke-width="5" fill="none" stroke-linecap="round" />
      <path d="M106 84 C112 78 120 78 126 82" stroke={INK} stroke-width="5" fill="none" stroke-linecap="round" />
      {/* eyes: one small and squinting, one wide and staring */}
      <circle cx="86" cy="97" r="4.2" fill={INK} />
      <circle cx="87.3" cy="95.6" r="1.3" fill="#fff" />
      <circle cx="114" cy="95" r="8" fill="#fff" stroke={INK} stroke-width="4" />
      <circle cx="115" cy="96" r="3.6" fill={INK} />
      <circle cx="116.4" cy="94.4" r="1.2" fill="#fff" />
      {/* a grin peeking out under the moustache */}
      <path d="M90 126 C95 133 105 133 110 126 Z" fill="#7a2f2a" stroke={INK} stroke-width="3.5" stroke-linejoin="round" />
      {/* cheeks */}
      <circle cx="78" cy="110" r="5" fill="#e88a7a" opacity="0.45" />
      <circle cx="124" cy="108" r="5" fill="#e88a7a" opacity="0.45" />
      {/* stars on the hat and robe */}
      <g fill={GOLD}>
        <circle cx="82" cy="46" r="2.4" />
        <circle cx="130" cy="16" r="2" />
        <circle cx="40" cy="190" r="2.6" />
        <circle cx="162" cy="184" r="2.2" />
      </g>
      <path d="M152 8 L162 2 M152 8 L162 14 M152 8 L154 -2" stroke={GOLD} stroke-width="3.5" stroke-linecap="round" class="wiz-spark" />
    </svg>
  );
}
