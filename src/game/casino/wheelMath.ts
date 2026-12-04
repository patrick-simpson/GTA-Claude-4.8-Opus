// The Big Wheel (Big Six)'s pure maths (no DOM): 54 segments ($1 x24, $2 x15, $5 x7, $10 x4, $20 x2, one joker, one logo) and
// the pay table. Shared by wheel.ts and tools/casino/rtp.mjs.

export type WheelSpot = '1' | '2' | '5' | '10' | '20' | 'joker' | 'logo';
export const SPOTS: WheelSpot[] = ['1', '2', '5', '10', '20', 'joker', 'logo'];
/** Winnings per unit staked ("to 1"); the stake comes back as well. */
export const PAYS: Record<WheelSpot, number> = { '1': 1, '2': 2, '5': 5, '10': 10, '20': 20, joker: 40, logo: 40 };
export const COUNTS: Record<WheelSpot, number> = { '1': 24, '2': 15, '5': 7, '10': 4, '20': 2, joker: 1, logo: 1 };
export const SPOT_NAME: Record<WheelSpot, string> = { '1': '$1', '2': '$2', '5': '$5', '10': '$10', '20': '$20', joker: 'Joker', logo: 'Logo' };
export const SEGMENTS = 54;

/** The wheel, clockwise from the pointer: like segments spread as evenly as the counts allow. Built once, the same every run. */
export const WHEEL: WheelSpot[] = (() => {
  const out: (WheelSpot | null)[] = new Array(SEGMENTS).fill(null);
  // Rare ones first, each at its own evenly spaced places (offset so they do not collide), then $1s fill the rest.
  const order: WheelSpot[] = ['joker', 'logo', '20', '10', '5', '2', '1'];
  const offs: Record<WheelSpot, number> = { joker: 0, logo: 27, '20': 13, '10': 7, '5': 3, '2': 1, '1': 0 };
  for (const k of order) {
    const c = COUNTS[k];
    for (let i = 0; i < c; i++) {
      let p = Math.round((i * SEGMENTS) / c + offs[k]) % SEGMENTS;
      // nearest free slot, preferring one whose neighbours differ
      let best = -1, bs = -1;
      for (let d = 0; d < SEGMENTS; d++) {
        for (const q of [(p + d) % SEGMENTS, (p - d + SEGMENTS) % SEGMENTS]) {
          if (out[q]) continue;
          const sc = (out[(q + 1) % SEGMENTS] === k ? 0 : 1) + (out[(q + SEGMENTS - 1) % SEGMENTS] === k ? 0 : 1);
          if (sc > bs) { bs = sc; best = q; }
        }
        if (bs === 2) break;
      }
      p = best; out[p] = k;
    }
  }
  return out as WheelSpot[];
})();

/** Which segment the wheel stops on: uniform over the 54. */
export const spinSegment = (rng: () => number): number => Math.min(SEGMENTS - 1, Math.floor(rng() * SEGMENTS));

/** Cash back (stake plus winnings) for the bets on the table when the wheel stops on `seg`. */
export function settle(bets: Partial<Record<WheelSpot, number>>, seg: number): number {
  const w = WHEEL[seg];
  const amt = bets[w] ?? 0;
  return amt ? amt * (PAYS[w] + 1) : 0;
}

/** Exact house edge of one spot (fraction of the stake). */
export function exactEdge(s: WheelSpot): number { return -((COUNTS[s] * PAYS[s] - (SEGMENTS - COUNTS[s])) / SEGMENTS); }
