// A stand-in for the part of Redis the server uses (see server/nights.ts Store).

import type { Store } from '../src/server/nights';

export function fakeDb(): Store {
  const s = new Map<string, string>();
  const h = new Map<string, Map<string, string>>();
  const z = new Map<string, Map<string, number>>();
  const of = <T>(m: Map<string, Map<string, T>>, k: string) => m.get(k) ?? m.set(k, new Map()).get(k)!;
  return {
    get: async (k) => s.get(k),
    set: async (k, v) => s.set(k, v),
    del: async (...ks) => ks.forEach((k) => { s.delete(k); h.delete(k); z.delete(k); }),
    incrBy: async (k, n) => (s.set(k, String(Number(s.get(k) ?? 0) + n)), Number(s.get(k))),
    expire: async () => {},
    hGet: async (k, f) => of(h, k).get(f),
    hSet: async (k, fs) => (Object.entries(fs).forEach(([f, v]) => of(h, k).set(f, v)), 1),
    hSetNX: async (k, f, v) => (of(h, k).has(f) ? 0 : (of(h, k).set(f, v), 1)),
    hDel: async (k, fs) => (fs.forEach((f) => of(h, k).delete(f)), fs.length),
    hGetAll: async (k) => Object.fromEntries(of(h, k)),
    // (two pages, with a repeat, as a scan can)
    hScan: async (k, cursor) => {
      const all = [...of(h, k)].map(([field, value]) => ({ field, value }));
      return cursor === 0 ? { cursor: 7, fieldValues: all.slice(0, 2) } : { cursor: 0, fieldValues: all.slice(1) };
    },
    zAdd: async (k, ...ms) => (ms.forEach((m) => of(z, k).set(m.member, m.score)), ms.length),
    zRange: async (k, a, b, o) => {
      const l = [...of(z, k)].map(([member, score]) => ({ member, score })).sort((p, q) => p.score - q.score || (p.member < q.member ? -1 : 1));
      if (o?.reverse) l.reverse();
      return l.slice(a, b + 1);
    },
    zScore: async (k, m) => of(z, k).get(m),
    zRank: async (k, m) => {
      const i = [...of(z, k)].sort((p, q) => p[1] - q[1]).findIndex(([x]) => x === m);
      return i < 0 ? undefined : i;
    },
    zCard: async (k) => of(z, k).size,
    zRem: async (k, ms) => (ms.forEach((m) => of(z, k).delete(m)), ms.length),
  };
}
