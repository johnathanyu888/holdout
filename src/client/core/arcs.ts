// Phaser draws every arc (a 2px dot as much as a big ring) as 101 points, and every filled one
// is then cut into triangles: with a few hundred dots and rings on the lawn that was most of a
// frame. Here an arc is as many short lines as its size needs, which looks the same.

import Phaser from 'phaser';

const TAU = Math.PI * 2;

function arc(this: Phaser.GameObjects.Graphics, x: number, y: number, radius: number, startAngle: number, endAngle: number, anticlockwise = false): Phaser.GameObjects.Graphics {
  let sweep = endAngle - startAngle;
  if (anticlockwise) {
    if (sweep < -TAU) sweep = -TAU;
    else if (sweep > 0) sweep = -TAU + (sweep % TAU);
  } else if (sweep > TAU) sweep = TAU;
  else if (sweep < 0) sweep = TAU + (sweep % TAU);
  // (about a point every 5px round the edge, never fewer than 10 for a whole circle)
  const whole = Math.min(64, Math.max(10, Math.ceil(Math.abs(radius) * 1.25)));
  const n = Math.max(2, Math.ceil((whole * Math.abs(sweep)) / TAU));
  for (let i = 0; i <= n; i++) {
    const a = startAngle + (sweep * i) / n;
    this.lineTo(x + Math.cos(a) * radius, y + Math.sin(a) * radius);
  }
  return this;
}

(Phaser.GameObjects.Graphics.prototype as unknown as { arc: typeof arc }).arc = arc;
