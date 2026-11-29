// Minimal observable value, shared by the Phaser side and the Preact UI.

import { useEffect, useState } from 'preact/hooks';

export class Obs<T> {
  private subs = new Set<(v: T) => void>();

  constructor(private v: T) {}

  get value(): T {
    return this.v;
  }

  set(v: T): void {
    if (Object.is(v, this.v)) return;
    this.v = v;
    for (const fn of [...this.subs]) fn(v);
  }

  /** Calls fn on every change (not immediately). Returns an unsubscribe. */
  subscribe(fn: (v: T) => void): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }
}

/**
 * Preact hook: re-render when the observable changes. The subscription starts in
 * an effect, after the first paint, so a change in between would be missed: the
 * effect checks for one and re-renders if the value moved meanwhile.
 */
export function useObs<T>(o: Obs<T>): T {
  const [, force] = useState(0);
  const seen = o.value;
  useEffect(() => {
    const off = o.subscribe(() => force((n) => n + 1));
    if (!Object.is(o.value, seen)) force((n) => n + 1);
    return off;
  }, [o]);
  return seen;
}
