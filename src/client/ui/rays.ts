// The sunburst behind the big moments, as two small pictures (gold, green) set as CSS variables.
// The rays and their fade-out are drawn once here at 384px and stretched over the 1400px box, so a phone
// holds a tiny image and a plain turning layer, not a masked, round-clipped 1400px one (that ran it out of memory).

function burst(rgb: string, alpha: number, solid: number, gone: number): string {
  const n = 384;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  if (!g) return 'none';
  const mid = n / 2;
  g.fillStyle = `rgba(${rgb}, ${alpha})`;
  for (let a = 0; a < 360; a += 16) {
    g.beginPath();
    g.moveTo(mid, mid);
    g.arc(mid, mid, n, (a * Math.PI) / 180, ((a + 8) * Math.PI) / 180);
    g.closePath();
    g.fill();
  }
  // (full strength out to `solid`, none from `gone`, as fractions of the half-width)
  const fade = g.createRadialGradient(mid, mid, 0, mid, mid, mid);
  fade.addColorStop(0, '#000');
  fade.addColorStop(solid, '#000');
  fade.addColorStop(gone, 'rgba(0,0,0,0)');
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = fade;
  g.fillRect(0, 0, n, n);
  return `url(${c.toDataURL('image/png')})`;
}

export function installRays(): void {
  const s = document.documentElement.style;
  s.setProperty('--rays-gold', burst('255, 211, 77', 0.26, 0.17, 0.64));
  s.setProperty('--rays-green', burst('143, 232, 157', 0.22, 0.14, 0.57));
}
