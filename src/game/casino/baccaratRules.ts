// Punto banco baccarat's pure rules (no DOM): the eight-deck shoe, card values, the full third-card tableau, one coup and the
// settlement. Shared by baccarat.ts and tools/casino/rtp.mjs.

export interface BacCard { r: number; s: number }   // r 1..13 (1 ace), s 0..3
export const DECKS = 8;
/** Reshuffle before a coup when this few cards are left (a real cut card sits about here). */
export const CUT_REMAINING = 16;
export const RANK_GLYPH = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUIT_GLYPH = ['♠', '♥', '♦', '♣'];
/** Ace 1, 2-9 face value, tens and courts 0. */
export const cardValue = (r: number): number => (r >= 10 ? 0 : r);
export const handTotal = (cards: BacCard[]): number => cards.reduce((s, c) => s + cardValue(c.r), 0) % 10;

export class Shoe {
  cards: BacCard[] = [];
  constructor(private readonly rng: () => number) { this.shuffle(); }
  shuffle(): void {
    const a: BacCard[] = [];
    for (let d = 0; d < DECKS; d++) for (let s = 0; s < 4; s++) for (let r = 1; r <= 13; r++) a.push({ r, s });
    for (let i = a.length - 1; i > 0; i--) { const j = Math.min(i, Math.floor(this.rng() * (i + 1))); [a[i], a[j]] = [a[j], a[i]]; }
    this.cards = a;
  }
  get left(): number { return this.cards.length; }
  /** True (and the shoe is fresh) when the cut card came out. */
  maybeShuffle(): boolean { if (this.cards.length < CUT_REMAINING) { this.shuffle(); return true; } return false; }
  draw(): BacCard { return this.cards.pop() as BacCard; }
}

/** Does the banker draw a third card? `p3` is the value of the player's third card, or null when the player stood. */
export function bankerDraws(bankerTotal: number, p3: number | null): boolean {
  if (bankerTotal >= 7) return false;
  if (p3 === null) return bankerTotal <= 5;
  switch (bankerTotal) {
    case 0: case 1: case 2: return true;
    case 3: return p3 !== 8;
    case 4: return p3 >= 2 && p3 <= 7;
    case 5: return p3 >= 4 && p3 <= 7;
    default: return p3 === 6 || p3 === 7;   // 6
  }
}
/** The player draws on 0-5 unless either hand has a natural. */
export const playerDraws = (playerTotal: number): boolean => playerTotal <= 5;

export interface Coup { player: BacCard[]; banker: BacCard[]; pTotal: number; bTotal: number; winner: 'P' | 'B' | 'T'; natural: boolean }

/** Deal one coup from the shoe: two cards each (player, banker, player, banker), then the tableau. */
export function playCoup(draw: () => BacCard): Coup {
  const player = [draw()], banker = [draw()];
  player.push(draw()); banker.push(draw());
  let pt = handTotal(player), bt = handTotal(banker);
  const natural = pt >= 8 || bt >= 8;
  if (!natural) {
    let p3: number | null = null;
    if (playerDraws(pt)) { const c = draw(); player.push(c); p3 = cardValue(c.r); pt = handTotal(player); }
    if (bankerDraws(bt, p3)) { banker.push(draw()); bt = handTotal(banker); }
  }
  return { player, banker, pTotal: pt, bTotal: bt, winner: pt > bt ? 'P' : bt > pt ? 'B' : 'T', natural };
}

export const PAY = { player: 1, banker: 1, tie: 8 } as const;
export const COMMISSION = 0.05;
export interface BacBets { player: number; banker: number; tie: number }

/** Cash back (stakes of winners and pushes plus winnings, before commission) and the commission now owed on a banker win. */
export function settle(b: BacBets, w: 'P' | 'B' | 'T'): { back: number; commission: number } {
  let back = 0, commission = 0;
  if (w === 'P') back += b.player * 2;
  else if (w === 'B') { back += b.banker * 2; commission += b.banker * COMMISSION; }
  else { back += b.player + b.banker; back += b.tie * (PAY.tie + 1); }
  return { back, commission };
}
