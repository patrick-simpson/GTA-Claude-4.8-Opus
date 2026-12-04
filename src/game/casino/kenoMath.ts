// Keno's pure maths (no DOM): 80 numbers, 20 drawn, pick 1 to 10 spots. The pay table is "for 1" (multiples of the stake,
// the stake is lost on a play), tuned so every spot count returns 70-75% (a house edge near 25-30%, as keno runs).
// Shared by keno.ts and tools/casino/rtp.mjs.

export const NUMBERS = 80;
export const DRAWN = 20;
export const MAX_SPOTS = 10;

/** PAYTABLE[spots][hits] = multiple of the stake paid (stake is not returned on top). */
export const PAYTABLE: Record<number, Record<number, number>> = {
  1: { 1: 3 },
  2: { 2: 12 },
  3: { 2: 1, 3: 42 },
  4: { 2: 1, 3: 3, 4: 120 },
  5: { 3: 2, 4: 20, 5: 500 },
  6: { 3: 1, 4: 8, 5: 60, 6: 1500 },
  7: { 3: 1, 4: 4, 5: 20, 6: 100, 7: 4000 },
  8: { 4: 2, 5: 15, 6: 70, 7: 400, 8: 15000 },
  9: { 4: 2, 5: 6, 6: 30, 7: 120, 8: 1000, 9: 25000 },
  10: { 0: 1, 5: 3, 6: 20, 7: 120, 8: 500, 9: 4000, 10: 50000 },
};

export const payMultiple = (spots: number, hits: number): number => PAYTABLE[spots]?.[hits] ?? 0;

const choose = (n: number, k: number): number => { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return r; };
/** P(exactly `hits` of your `spots` numbers are among the 20 drawn): hypergeometric. */
export const hitProbability = (spots: number, hits: number): number => (hits < 0 || hits > spots || DRAWN - hits > NUMBERS - spots ? 0 : (choose(spots, hits) * choose(NUMBERS - spots, DRAWN - hits)) / choose(NUMBERS, DRAWN));
/** Exact return to player for a spot count (0.75 = 75%). */
export function exactRtp(spots: number): number {
  let r = 0;
  for (let k = 0; k <= spots; k++) r += hitProbability(spots, k) * payMultiple(spots, k);
  return r;
}

/** 20 distinct numbers 1..80. */
export function drawNumbers(rng: () => number): number[] {
  const a = Array.from({ length: NUMBERS }, (_, i) => i + 1);
  for (let i = 0; i < DRAWN; i++) { const j = i + Math.min(NUMBERS - 1 - i, Math.floor(rng() * (NUMBERS - i))); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, DRAWN);
}
/** `n` distinct numbers for a quick pick, sorted. */
export function quickPick(n: number, rng: () => number): number[] { return drawNumbers(rng).slice(0, n).sort((a, b) => a - b); }
export const countHits = (picks: number[], drawn: number[]): number => { const s = new Set(drawn); let h = 0; for (const p of picks) if (s.has(p)) h++; return h; };
/** Cash returned for a play (0 for a loss). */
export const settle = (picks: number[], drawn: number[], stake: number): number => stake * payMultiple(picks.length, countHits(picks, drawn));
