// American roulette's pure maths (no DOM): 38 pockets (0 and 00), every bet's cover list, the pay table and the settlement.
// Shared by roulette.ts and tools/casino/rtp.mjs. Pocket 37 is the double zero.

export const DOUBLE_ZERO = 37;
export const POCKETS = 38;
/** Wheel order clockwise from 0, as on a real American wheel (37 = 00). */
export const WHEEL_ORDER = [0, 28, 9, 26, 30, 11, 7, 20, 32, 17, 5, 22, 34, 15, 3, 24, 36, 13, 1, 37, 27, 10, 25, 29, 12, 8, 19, 31, 18, 6, 21, 33, 16, 4, 23, 35, 14, 2];
export const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const pocketName = (n: number): string => (n === DOUBLE_ZERO ? '00' : String(n));
export const pocketColor = (n: number): 'red' | 'black' | 'green' => (n === 0 || n === DOUBLE_ZERO ? 'green' : RED.has(n) ? 'red' : 'black');

export type RouletteKind = 'straight' | 'split' | 'street' | 'trio' | 'corner' | 'five' | 'line' | 'dozen' | 'column' | 'red' | 'black' | 'odd' | 'even' | 'low' | 'high';
/** Winnings per unit staked (the stake comes back as well). */
export const PAYS: Record<RouletteKind, number> = {
  straight: 35, split: 17, street: 11, trio: 11, corner: 8, five: 6, line: 5, dozen: 2, column: 2, red: 1, black: 1, odd: 1, even: 1, low: 1, high: 1,
};
export const KIND_NAME: Record<RouletteKind, string> = {
  straight: 'Straight up', split: 'Split', street: 'Street', trio: 'Trio', corner: 'Corner', five: 'Five number', line: 'Line', dozen: 'Dozen', column: 'Column',
  red: 'Red', black: 'Black', odd: 'Odd', even: 'Even', low: '1-18', high: '19-36',
};

export interface RouletteBet { key: string; kind: RouletteKind; nums: number[] }

const range = (a: number, b: number): number[] => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const nums36 = range(1, 36);

/** The numbers an outside bet covers (dozen/column take 1..3). */
export function outsideNums(kind: RouletteKind, idx = 1): number[] {
  switch (kind) {
    case 'red': return nums36.filter((n) => RED.has(n));
    case 'black': return nums36.filter((n) => !RED.has(n));
    case 'odd': return nums36.filter((n) => n % 2 === 1);
    case 'even': return nums36.filter((n) => n % 2 === 0);
    case 'low': return range(1, 18);
    case 'high': return range(19, 36);
    case 'dozen': return range(idx * 12 - 11, idx * 12);
    case 'column': return nums36.filter((n) => n % 3 === idx % 3);
    default: return [];
  }
}

/** Build a bet; its key is the same for the same bet wherever it was clicked. */
export function makeBet(kind: RouletteKind, nums: number[]): RouletteBet {
  const s = [...nums].sort((a, b) => a - b);
  return { key: kind + ':' + s.join(','), kind, nums: s };
}
export const outsideBet = (kind: RouletteKind, idx = 1): RouletteBet => makeBet(kind, outsideNums(kind, idx));
export const FIVE_NUMBER = makeBet('five', [0, 1, 2, 3, DOUBLE_ZERO]);

export const covers = (b: RouletteBet, pocket: number): boolean => b.nums.includes(pocket);

/** Total returned (winnings plus the stake back) for the bets on the table when the ball lands on `pocket`. */
export function settle(bets: { bet: RouletteBet; amount: number }[], pocket: number): number {
  let back = 0;
  for (const { bet, amount } of bets) if (covers(bet, pocket)) back += amount * (PAYS[bet.kind] + 1);
  return back;
}

/** The ball's pocket: 0..37 equally likely. */
export const spinPocket = (rng: () => number): number => Math.min(POCKETS - 1, Math.floor(rng() * POCKETS));

/** Exact house edge of one bet by enumerating the 38 pockets (as a fraction of the stake; 0.0526 = 5.26%). */
export function exactEdge(b: RouletteBet): number {
  let ev = 0;
  for (let p = 0; p < POCKETS; p++) ev += covers(b, p) ? PAYS[b.kind] : -1;
  return -ev / POCKETS;
}

/** Layout geometry shared by the panel's hit zones. Number n sits in column c = floor((n-1)/3) and row r = 2 - ((n-1) % 3) (row 0 on top: 3, 6, 9...). */
export const numAt = (c: number, r: number): number => 3 * c + 3 - r;
