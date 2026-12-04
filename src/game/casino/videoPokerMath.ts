// Video poker's pure maths (no DOM): the deck, the hand evaluator and the Jacks or Better 9/6 full-pay table.
// Shared by videoPoker.ts and tools/casino/rtp.mjs.

export interface PokerCard { r: number; s: number }   // r 2..14 (11 J, 12 Q, 13 K, 14 A); s 0 spades, 1 hearts, 2 diamonds, 3 clubs
export type PokerHand = 'royal' | 'straightflush' | 'four' | 'fullhouse' | 'flush' | 'straight' | 'three' | 'twopair' | 'jacks' | 'nothing';

export const HAND_NAME: Record<PokerHand, string> = {
  royal: 'Royal flush', straightflush: 'Straight flush', four: 'Four of a kind', fullhouse: 'Full house', flush: 'Flush',
  straight: 'Straight', three: 'Three of a kind', twopair: 'Two pair', jacks: 'Jacks or better', nothing: 'No win',
};
/** Pay per coin, best hand first (the royal pays 800 for five coins, 250 per coin otherwise). */
export const PAY_ORDER: PokerHand[] = ['royal', 'straightflush', 'four', 'fullhouse', 'flush', 'straight', 'three', 'twopair', 'jacks'];
const PER_COIN: Record<PokerHand, number> = { royal: 250, straightflush: 50, four: 25, fullhouse: 9, flush: 6, straight: 4, three: 3, twopair: 2, jacks: 1, nothing: 0 };

/** Coins paid for a hand at 1..5 coins bet. */
export function payout(h: PokerHand, coins: number): number {
  if (h === 'royal' && coins === 5) return 4000;
  return PER_COIN[h] * coins;
}

const RANKS: Record<string, number> = { '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, J: 11, Q: 12, K: 13, A: 14 };
const SUITS: Record<string, number> = { S: 0, H: 1, D: 2, C: 3 };
/** "AS", "10H", "7D" -> card. */
export function parseCard(t: string): PokerCard { return { r: RANKS[t.slice(0, -1)], s: SUITS[t.slice(-1)] }; }
export const RANK_TEXT = ['', '', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const SUIT_TEXT = ['♠', '♥', '♦', '♣'];

export function evaluate(h: PokerCard[]): PokerHand {
  const rs = h.map((c) => c.r).sort((a, b) => a - b);
  const flush = h.every((c) => c.s === h[0].s);
  const counts = new Map<number, number>();
  for (const r of rs) counts.set(r, (counts.get(r) ?? 0) + 1);
  const groups = [...counts.values()].sort((a, b) => b - a);
  const uniq = counts.size === 5;
  const wheel = uniq && rs[0] === 2 && rs[1] === 3 && rs[2] === 4 && rs[3] === 5 && rs[4] === 14;
  const straight = uniq && (rs[4] - rs[0] === 4 || wheel);
  if (straight && flush) return rs[0] === 10 ? 'royal' : 'straightflush';
  if (groups[0] === 4) return 'four';
  if (groups[0] === 3 && groups[1] === 2) return 'fullhouse';
  if (flush) return 'flush';
  if (straight) return 'straight';
  if (groups[0] === 3) return 'three';
  if (groups[0] === 2 && groups[1] === 2) return 'twopair';
  if (groups[0] === 2) { for (const [r, n] of counts) if (n === 2 && r >= 11) return 'jacks'; }
  return 'nothing';
}

export function freshDeck(): PokerCard[] {
  const d: PokerCard[] = [];
  for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) d.push({ r, s });
  return d;
}
/** A full shuffled deck (Fisher-Yates with the supplied rng). */
export function shuffled(rng: () => number): PokerCard[] {
  const d = freshDeck();
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  return d;
}
