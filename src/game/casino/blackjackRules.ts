// Blackjack's pure rules (no DOM): the six-deck shoe with a cut card, the round state machine and a basic-strategy
// chooser (used by the hint button and by the simulation in tools/casino/rtp.mjs).
//
// Rules: dealer stands on all 17s (soft 17 too), dealer peeks for blackjack under an ace or ten, blackjack pays 3:2
// (odd bets round the half dollar down), double on any two cards (also after a split), split any pair of the same
// value up to four hands (three splits), split aces take one card each and cannot be re-split, no surrender,
// insurance (half the bet, pays 2:1) when the dealer shows an ace.

export interface BJCard { r: number; s: number }   // r 1..13 (1 ace), s 0..3
export const SUIT_GLYPH = ['♠', '♥', '♦', '♣'];
export const RANK_GLYPH = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const cardValue = (c: BJCard): number => (c.r > 10 ? 10 : c.r);

export function total(cards: BJCard[]): { total: number; soft: boolean } {
  let t = 0, aces = 0;
  for (const c of cards) { t += cardValue(c); if (c.r === 1) aces++; }
  let soft = false;
  if (aces > 0 && t + 10 <= 21) { t += 10; soft = true; }
  return { total: t, soft };
}
export const isBlackjack = (cards: BJCard[]): boolean => cards.length === 2 && total(cards).total === 21;

export const DECKS = 6;
/** The cut card sits 3/4 of the way through: when fewer than this many cards remain, the next round reshuffles. */
export const CUT_REMAINING = Math.floor(52 * DECKS * 0.25);

export class Shoe {
  cards: BJCard[] = [];
  constructor(private readonly rng: () => number) { this.shuffle(); }
  shuffle(): void {
    const d: BJCard[] = [];
    for (let k = 0; k < DECKS; k++) for (let s = 0; s < 4; s++) for (let r = 1; r <= 13; r++) d.push({ r, s });
    for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
    this.cards = d;
  }
  /** Time to reshuffle before the next round (the cut card has come out). */
  needsShuffle(): boolean { return this.cards.length < CUT_REMAINING; }
  draw(): BJCard { if (!this.cards.length) this.shuffle(); return this.cards.pop() as BJCard; }
  get left(): number { return this.cards.length; }
}

export interface BJHand { cards: BJCard[]; bet: number; doubled: boolean; fromSplit: boolean; aces: boolean; done: boolean; bust: boolean; outcome?: 'blackjack' | 'win' | 'push' | 'lose'; back: number }
export type BJPhase = 'insurance' | 'play' | 'done';

export class BJRound {
  hands: BJHand[] = [];
  dealer: BJCard[] = [];
  active = 0;
  phase: BJPhase = 'play';
  insurance = 0;
  insuranceBack = 0;
  dealerBJ = false;
  /** Everything staked this round (bet, doubles, splits, insurance) and everything paid back. */
  staked = 0;
  returned = 0;
  holeShown = false;
  constructor(private readonly shoe: Shoe, readonly bet: number) {}

  private hand(cards: BJCard[], bet: number, fromSplit: boolean): BJHand { return { cards, bet, doubled: false, fromSplit, aces: false, done: false, bust: false, back: 0 }; }
  get up(): BJCard { return this.dealer[0]; }
  get cur(): BJHand { return this.hands[this.active]; }

  /** Deal: player, dealer, player, dealer (the dealer's second card is the hole card). */
  start(): void {
    this.staked = this.bet;
    const h = this.hand([], this.bet, false);
    this.hands = [h];
    h.cards.push(this.shoe.draw()); this.dealer.push(this.shoe.draw()); h.cards.push(this.shoe.draw()); this.dealer.push(this.shoe.draw());
    if (this.up.r === 1 && Math.floor(this.bet / 2) >= 1) { this.phase = 'insurance'; return; }
    this.afterInsurance();
  }
  insuranceCost(): number { return Math.floor(this.bet / 2); }
  /** Answer the insurance question, then the dealer peeks. */
  takeInsurance(yes: boolean): void {
    if (this.phase !== 'insurance') return;
    if (yes) { this.insurance = this.insuranceCost(); this.staked += this.insurance; }
    this.afterInsurance();
  }
  private afterInsurance(): void {
    const peek = this.up.r === 1 || cardValue(this.up) === 10;
    this.dealerBJ = peek && isBlackjack(this.dealer);
    if (this.dealerBJ || isBlackjack(this.hands[0].cards)) { this.hands[0].done = true; this.finish(); return; }
    this.phase = 'play';
  }

  canDouble(): boolean { const h = this.cur; return this.phase === 'play' && !!h && !h.done && h.cards.length === 2 && !h.aces; }
  canSplit(): boolean {
    const h = this.cur;
    return this.phase === 'play' && !!h && !h.done && h.cards.length === 2 && this.hands.length < 4 && !h.aces && cardValue(h.cards[0]) === cardValue(h.cards[1]);
  }
  /** The extra stake a double or a split needs. */
  extra(): number { return this.cur.bet; }

  hit(): void {
    const h = this.cur;
    h.cards.push(this.shoe.draw());
    const t = total(h.cards).total;
    if (t > 21) { h.bust = true; h.done = true; } else if (t === 21) h.done = true;
    this.advance();
  }
  stand(): void { this.cur.done = true; this.advance(); }
  double(): void {
    const h = this.cur;
    this.staked += h.bet; h.bet *= 2; h.doubled = true;
    h.cards.push(this.shoe.draw());
    if (total(h.cards).total > 21) h.bust = true;
    h.done = true;
    this.advance();
  }
  split(): void {
    const h = this.cur;
    this.staked += h.bet;
    const second = this.hand([h.cards.pop() as BJCard], h.bet, true);
    h.fromSplit = true;
    h.cards.push(this.shoe.draw()); second.cards.push(this.shoe.draw());
    if (h.cards[0].r === 1) { h.aces = second.aces = true; h.done = second.done = true; }
    this.hands.splice(this.active + 1, 0, second);
    for (const x of [h, second]) if (!x.done && total(x.cards).total === 21) x.done = true;
    this.advance();
  }
  private advance(): void {
    while (this.active < this.hands.length && this.hands[this.active].done) this.active++;
    if (this.active >= this.hands.length) { this.active = this.hands.length - 1; this.finish(); }
  }

  /** The dealer plays out (stands on every 17) and every hand is settled. */
  private finish(): void {
    this.phase = 'done'; this.holeShown = true;
    const live = this.hands.some((h) => !h.bust) && !this.dealerBJ && !(this.hands.length === 1 && isBlackjack(this.hands[0].cards));
    if (live) while (total(this.dealer).total < 17) this.dealer.push(this.shoe.draw());
    const dt = total(this.dealer).total;
    for (const h of this.hands) {
      const pt = total(h.cards).total;
      const natural = !h.fromSplit && isBlackjack(h.cards);
      if (natural && !this.dealerBJ) { h.outcome = 'blackjack'; h.back = h.bet + Math.floor(h.bet * 1.5); }
      else if (natural && this.dealerBJ) { h.outcome = 'push'; h.back = h.bet; }
      else if (h.bust) { h.outcome = 'lose'; h.back = 0; }
      else if (this.dealerBJ) { h.outcome = 'lose'; h.back = 0; }
      else if (dt > 21 || pt > dt) { h.outcome = 'win'; h.back = h.bet * 2; }
      else if (pt === dt) { h.outcome = 'push'; h.back = h.bet; }
      else { h.outcome = 'lose'; h.back = 0; }
      this.returned += h.back;
    }
    if (this.insurance && this.dealerBJ) { this.insuranceBack = this.insurance * 3; this.returned += this.insuranceBack; }
  }
  get net(): number { return this.returned - this.staked; }
}

export type BJMove = 'H' | 'S' | 'D' | 'P';
/** Basic strategy for six decks, dealer stands on 17, double after split. up is the dealer's up card value (11 = ace). */
export function basicMove(cards: BJCard[], upRank: number, canDouble: boolean, canSplit: boolean): BJMove {
  const up = upRank === 1 ? 11 : Math.min(10, upRank);
  const { total: t, soft } = total(cards);
  if (canSplit) {
    const v = cardValue(cards[0]) === 1 ? 11 : cardValue(cards[0]);
    const split = v === 11 || v === 8 ? true
      : v === 9 ? ![7, 10, 11].includes(up)
      : v === 7 ? up <= 7
      : v === 6 ? up <= 6
      : v === 4 ? up === 5 || up === 6
      : v === 3 || v === 2 ? up <= 7
      : false;
    if (split) return 'P';
  }
  const dbl = (m: BJMove): BJMove => (canDouble ? 'D' : m);
  if (soft) {
    if (t >= 20) return 'S';
    if (t === 19) return up === 6 ? dbl('S') : 'S';
    if (t === 18) return up >= 3 && up <= 6 ? dbl('S') : up <= 8 ? 'S' : 'H';
    if (t === 17) return up >= 3 && up <= 6 ? dbl('H') : 'H';
    if (t === 16 || t === 15) return up >= 4 && up <= 6 ? dbl('H') : 'H';
    return up >= 5 && up <= 6 ? dbl('H') : 'H';
  }
  if (t >= 17) return 'S';
  if (t >= 13) return up <= 6 ? 'S' : 'H';
  if (t === 12) return up >= 4 && up <= 6 ? 'S' : 'H';
  if (t === 11) return dbl('H');
  if (t === 10) return up <= 9 ? dbl('H') : 'H';
  if (t === 9) return up >= 3 && up <= 6 ? dbl('H') : 'H';
  return 'H';
}

/** One whole round by basic strategy, never taking insurance (the simulation). unit is the stake, a multiple of 2. */
export function playBasic(shoe: Shoe, unit = 10): { net: number; staked: number; bj: boolean } {
  if (shoe.needsShuffle()) shoe.shuffle();
  const r = new BJRound(shoe, unit);
  r.start();
  if (r.phase === 'insurance') r.takeInsurance(false);
  while (r.phase === 'play') {
    const m = basicMove(r.cur.cards, r.up.r, r.canDouble(), r.canSplit());
    if (m === 'P') r.split(); else if (m === 'D') r.double(); else if (m === 'H') r.hit(); else r.stand();
  }
  return { net: r.net / unit, staked: r.staked / unit, bj: isBlackjack(r.hands[0].cards) && r.hands.length === 1 };
}
