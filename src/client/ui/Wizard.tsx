// "???", the mad wizard who designed every trap and circuit. Drawn as a shaded,
// half-length figure (soft gradients and painted highlights rather than flat
// icon shapes), so he stands apart from the flat top-down game art the way a
// Clash-style advisor does: a tall crooked starry hat with a lightning bolt,
// brass goggles pushed up on the brim, wild white hair, bushy brows (one
// cocked), wide mad eyes, a bulbous nose, a long flowing beard, and one hand
// raised with a spark crackling between his fingers.

export function Wizard() {
  return (
    <svg viewBox="0 0 200 260" aria-hidden="true" class="wizard">
      <defs>
        <radialGradient id="wz-skin" cx="45%" cy="40%" r="70%">
          <stop offset="0" stop-color="#f6d2b4" />
          <stop offset="0.6" stop-color="#e2a985" />
          <stop offset="1" stop-color="#b9785a" />
        </radialGradient>
        <radialGradient id="wz-nose" cx="40%" cy="35%" r="70%">
          <stop offset="0" stop-color="#f4b99b" />
          <stop offset="1" stop-color="#c47a5f" />
        </radialGradient>
        <linearGradient id="wz-robe" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#6d52d6" />
          <stop offset="0.55" stop-color="#46309e" />
          <stop offset="1" stop-color="#241760" />
        </linearGradient>
        <linearGradient id="wz-hat" x1="0" y1="0" x2="1" y2="0.4">
          <stop offset="0" stop-color="#3a2788" />
          <stop offset="0.45" stop-color="#6a4fd0" />
          <stop offset="1" stop-color="#2a1b66" />
        </linearGradient>
        <linearGradient id="wz-brim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#5a42bb" />
          <stop offset="1" stop-color="#22165a" />
        </linearGradient>
        <linearGradient id="wz-beard" x1="0" y1="0" x2="0.3" y2="1">
          <stop offset="0" stop-color="#ffffff" />
          <stop offset="0.6" stop-color="#e4e6ea" />
          <stop offset="1" stop-color="#b9bdc6" />
        </linearGradient>
        <linearGradient id="wz-brass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#ffe39a" />
          <stop offset="0.5" stop-color="#d9a441" />
          <stop offset="1" stop-color="#8f5f1e" />
        </linearGradient>
        <radialGradient id="wz-lens" cx="35%" cy="30%" r="75%">
          <stop offset="0" stop-color="#e9fdff" />
          <stop offset="0.35" stop-color="#7fe0f0" />
          <stop offset="1" stop-color="#1f6e86" />
        </radialGradient>
        <radialGradient id="wz-iris" cx="40%" cy="40%" r="60%">
          <stop offset="0" stop-color="#ffe07a" />
          <stop offset="1" stop-color="#b8661c" />
        </radialGradient>
        <radialGradient id="wz-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0" stop-color="#d8fbff" stop-opacity="0.95" />
          <stop offset="0.4" stop-color="#3fd8ff" stop-opacity="0.5" />
          <stop offset="1" stop-color="#3fd8ff" stop-opacity="0" />
        </radialGradient>
      </defs>

      {/* robe and shoulders */}
      <path d="M14 262 C18 214 44 190 82 182 L118 182 C156 190 182 214 186 262 Z" fill="url(#wz-robe)" stroke="#1b1240" stroke-width="2" />
      <path d="M60 196 C56 220 56 240 58 262 M142 196 C146 220 146 240 144 262" stroke="#20145a" stroke-width="3" fill="none" opacity="0.55" />
      <path d="M40 214 C46 206 54 202 62 200" stroke="#8f78ee" stroke-width="3" fill="none" opacity="0.5" stroke-linecap="round" />
      <g fill="#f2c14e" opacity="0.9">
        <path d="M44 236 l2.4 5 5.4.6-4 3.7 1.1 5.3-4.9-2.7-4.8 2.7 1-5.3-4-3.7 5.4-.6z" />
        <path d="M156 226 l1.8 3.8 4.1.4-3 2.8.8 4-3.7-2-3.6 2 .8-4-3-2.8 4-.4z" />
        <circle cx="70" cy="252" r="1.8" />
        <circle cx="136" cy="250" r="1.5" />
      </g>
      {/* gold collar under the beard */}
      <path d="M66 188 C80 204 120 204 134 188" stroke="url(#wz-brass)" stroke-width="7" fill="none" stroke-linecap="round" />

      {/* raised arm: sleeve, hand, and a spark between the fingers */}
      <path d="M146 196 C162 186 172 170 172 148 L192 152 C192 180 180 204 160 216 Z" fill="url(#wz-robe)" stroke="#1b1240" stroke-width="2" />
      <path d="M168 146 C170 140 194 142 194 150 C194 156 172 158 168 152 Z" fill="#8f78ee" stroke="#1b1240" stroke-width="1.5" />
      <g fill="url(#wz-skin)" stroke="#8a4f38" stroke-width="1.4">
        <rect x="174" y="104" width="7" height="26" rx="3.5" transform="rotate(-8 177 117)" />
        <rect x="183" y="110" width="7" height="22" rx="3.5" transform="rotate(6 186 121)" />
        <ellipse cx="181" cy="136" rx="13" ry="12" />
        <rect x="164" y="122" width="7" height="16" rx="3.5" transform="rotate(-40 167 130)" />
      </g>
      <circle cx="180" cy="98" r="16" fill="url(#wz-glow)" class="wiz-spark" />
      <path d="M176 104 L180 94 L176 92 L182 82 M182 104 L186 96 L190 98 L194 88" stroke="#d8fbff" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round" class="wiz-spark" />

      {/* wild hair flaring out under the hat */}
      <g fill="url(#wz-beard)" stroke="#9aa0aa" stroke-width="1.4" stroke-linejoin="round">
        <path d="M72 94 C56 88 42 96 40 112 C48 106 52 110 48 120 C56 114 60 120 56 132 C62 124 68 124 72 130 Z" />
        <path d="M128 94 C144 88 158 96 160 112 C152 106 148 110 152 120 C144 114 140 120 144 132 C138 124 132 124 128 130 Z" />
      </g>
      <path d="M50 108 C56 104 64 104 70 108 M54 120 C60 116 66 118 70 122 M150 108 C144 104 136 104 130 108 M146 120 C140 116 134 118 130 122" stroke="#b5bac3" stroke-width="1.2" fill="none" />

      {/* ears */}
      <ellipse cx="69" cy="122" rx="7" ry="11" fill="url(#wz-skin)" stroke="#8a4f38" stroke-width="1.4" />
      <ellipse cx="131" cy="122" rx="7" ry="11" fill="url(#wz-skin)" stroke="#8a4f38" stroke-width="1.4" />

      {/* face */}
      <path d="M72 102 C72 82 84 74 100 74 C116 74 128 82 128 102 L128 124 C128 146 116 160 100 160 C84 160 72 146 72 124 Z" fill="url(#wz-skin)" stroke="#8a4f38" stroke-width="1.5" />
      {/* the hat's shadow across the brow, cheeks, wrinkles */}
      <ellipse cx="100" cy="94" rx="28" ry="7" fill="#5a2c1c" opacity="0.28" />
      <ellipse cx="81" cy="132" rx="8" ry="5" fill="#e3796a" opacity="0.35" />
      <ellipse cx="119" cy="132" rx="8" ry="5" fill="#e3796a" opacity="0.35" />
      <path d="M86 100 C92 98 108 98 114 100 M74 118 C76 121 76 124 75 127 M126 116 C124 119 124 122 125 125" stroke="#a86549" stroke-width="1.1" fill="none" opacity="0.7" />

      {/* eyes: the left narrowed, the right wide and staring */}
      <ellipse cx="86" cy="116" rx="7.5" ry="5.5" fill="#fbf7ef" stroke="#5a2c1c" stroke-width="1.3" />
      <circle cx="87" cy="116.5" r="3.8" fill="url(#wz-iris)" />
      <circle cx="87" cy="116.5" r="1.8" fill="#1a1010" />
      <circle cx="88.3" cy="115.2" r="1" fill="#fff" />
      <ellipse cx="115" cy="114" rx="9" ry="8.5" fill="#fbf7ef" stroke="#5a2c1c" stroke-width="1.3" />
      <circle cx="113.5" cy="114.5" r="4.6" fill="url(#wz-iris)" />
      <circle cx="113.5" cy="114.5" r="2" fill="#1a1010" />
      <circle cx="115.2" cy="112.8" r="1.2" fill="#fff" />
      <path d="M78 120 C82 123 90 123 94 120 M106 122 C110 125 120 125 124 121" stroke="#a86549" stroke-width="1" fill="none" opacity="0.6" />

      {/* bushy brows, one cocked high */}
      <path d="M74 110 C78 100 90 100 97 106 C90 104 82 105 76 112 Z" fill="url(#wz-beard)" stroke="#9aa0aa" stroke-width="1.2" />
      <path d="M103 102 C108 92 122 90 130 100 C122 96 112 97 105 106 Z" fill="url(#wz-beard)" stroke="#9aa0aa" stroke-width="1.2" />

      {/* beard, long and flowing over the robe */}
      <path d="M72 126 C66 160 74 198 92 228 C96 236 104 236 108 228 C126 198 134 160 128 126 C124 148 114 156 100 156 C86 156 76 148 72 126 Z" fill="url(#wz-beard)" stroke="#9aa0aa" stroke-width="1.5" />
      <path d="M86 160 C84 180 88 200 96 220 M100 160 C100 182 101 204 102 224 M114 160 C116 180 112 200 106 218 M78 150 C76 168 80 184 86 196 M122 150 C124 168 120 184 114 196" stroke="#c2c6ce" stroke-width="1.2" fill="none" />

      {/* a mad grin under the moustache */}
      <path d="M86 146 C92 156 108 156 114 146 C106 149 94 149 86 146 Z" fill="#5c1c1c" stroke="#3a1010" stroke-width="1.2" />
      <path d="M90 147.5 C96 149 104 149 110 147.5 L109 150 C103 151 97 151 91 150 Z" fill="#fbf7ef" />

      {/* bulbous nose */}
      <path d="M98 112 C94 124 89 132 94 137 C98 141 106 140 108 135 C111 128 104 121 102 112 Z" fill="url(#wz-nose)" stroke="#8a4f38" stroke-width="1.3" />
      <ellipse cx="101" cy="130" rx="3" ry="2.2" fill="#fff" opacity="0.45" />

      {/* curling moustache */}
      <path d="M100 138 C92 134 80 134 74 142 C70 148 72 154 78 152 C76 148 80 144 86 145 C92 146 96 146 100 143 C104 146 108 146 114 145 C120 144 124 148 122 152 C128 154 130 148 126 142 C120 134 108 134 100 138 Z" fill="url(#wz-beard)" stroke="#9aa0aa" stroke-width="1.3" />

      {/* hat: a tall crooked cone with its tip flopping right */}
      <path d="M66 82 C72 56 82 36 94 22 C104 10 124 0 152 8 C134 12 122 24 118 42 C114 58 126 70 136 82 Z" fill="url(#wz-hat)" stroke="#1b1240" stroke-width="2" stroke-linejoin="round" />
      <path d="M96 30 C104 24 114 22 122 24 M88 52 C96 48 104 48 112 52" stroke="#8f78ee" stroke-width="2" fill="none" opacity="0.5" />
      <path d="M103 36 L94 52 H101 L96 64 L110 46 H102 Z" fill="url(#wz-brass)" stroke="#5a3a10" stroke-width="1.2" stroke-linejoin="round" />
      <g fill="#ffe39a">
        <circle cx="84" cy="62" r="1.6" />
        <circle cx="124" cy="62" r="1.4" />
        <circle cx="116" cy="16" r="1.2" />
      </g>
      <ellipse cx="100" cy="84" rx="62" ry="12" fill="url(#wz-brim)" stroke="#1b1240" stroke-width="2" />
      <path d="M66 78 C88 86 112 86 134 78 L135 84 C112 92 88 92 65 84 Z" fill="url(#wz-brass)" stroke="#5a3a10" stroke-width="1" />

      {/* brass goggles pushed up against the brim */}
      <path d="M72 94 C84 90 116 90 128 94" stroke="#4a2e1c" stroke-width="4" fill="none" />
      <g stroke="#5a3a10" stroke-width="1.3">
        <circle cx="88" cy="94" r="10" fill="url(#wz-brass)" />
        <circle cx="112" cy="94" r="10" fill="url(#wz-brass)" />
        <circle cx="88" cy="94" r="6.8" fill="url(#wz-lens)" />
        <circle cx="112" cy="94" r="6.8" fill="url(#wz-lens)" />
      </g>
      <rect x="97" y="92" width="6" height="4" rx="1.5" fill="url(#wz-brass)" stroke="#5a3a10" stroke-width="1" />
      <path d="M84 90 L87 89 M108 90 L111 89" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity="0.85" />

      {/* a spark crackling off the hat's tip */}
      <path d="M152 8 L160 2 M152 8 L162 12 M152 8 L150 -2" stroke="#ffe39a" stroke-width="2.2" stroke-linecap="round" class="wiz-spark" />
    </svg>
  );
}
