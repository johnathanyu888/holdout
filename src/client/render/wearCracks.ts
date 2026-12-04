/** The cracks spread from the center as a part wears. */
export function wearCrack(i: number, id: number, radius: number) {
  const angle = (i * 2.4 + id * 0.7) % (Math.PI * 2);
  const length = radius * (0.55 + 0.4 * ((i * 37 + id * 13) % 10) / 10);
  const x = Math.cos(angle) * length * 0.55;
  const y = Math.sin(angle) * length * 0.55;
  const bend = angle + (i % 2 ? 0.45 : -0.45);
  return [Math.cos(angle) * radius / 5.44, Math.sin(angle) * radius / 5.44,
    x, y, x + Math.cos(bend) * length * 0.45, y + Math.sin(bend) * length * 0.45] as const;
}
