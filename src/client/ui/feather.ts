// The soft, rounded edge of the tutorial's clear patch, as one small picture: a frame that goes from the shade's colour outside to
// nothing inside, with round corners. It's stretched round the patch as a CSS border image, so there is no blur or mask to redraw
// as the camera moves (an SVG mask and blur over the whole screen ran a phone at about 30 fps).

/** How wide the soft edge is (px). */
export const FEATHER = 16;
/** How round the clear patch's corners are (px). */
export const RADIUS = 14;
/** The picture's frame: the soft edge and the corner's curve (the CSS has the same number). */
const S = FEATHER + RADIUS;
const SHADE = 0.58;

export function installFeather(): void {
  const n = S * 2 + 2; // (a 2px middle for the edges to stretch from)
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  if (!g) return;
  const img = g.createImageData(n, n);
  const away = (v: number) => (v < S ? S - v : v >= S + 2 ? v - (S + 1) : 0);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      // (how far outside the clear patch: the distance to its middle, less the corner's radius)
      const d = Math.max(0, Math.hypot(away(x), away(y)) - RADIUS);
      const t = Math.min(1, d / FEATHER);
      const i = (y * n + x) * 4;
      img.data[i] = 12;
      img.data[i + 1] = 17;
      img.data[i + 2] = 22;
      img.data[i + 3] = Math.round(255 * SHADE * t * t * (3 - 2 * t));
    }
  }
  g.putImageData(img, 0, 0);
  document.documentElement.style.setProperty('--feather', `url(${c.toDataURL('image/png')})`);
}
