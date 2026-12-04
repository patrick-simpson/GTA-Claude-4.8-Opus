// Craps' pure rules (no DOM): the table, its bets and how one roll of two dice settles them. Shared by craps.ts and
// tools/casino/rtp.mjs.  Bets: pass, don't pass (bar 12), come, don't come (bar 12), field (2 pays 2:1, 12 pays 3:1), place
// 4/5/6/8/9/10 (9:5, 7:5, 7:6, off on the come-out), and free odds behind pass and come (3x on 4/10, 4x on 5/9, 5x on 6/8).
// Whole dollars only: place bets and odds go down in the units their pay needs ($5 on 4/5/9/10, $6 on 6/8; odds $1, $2, $5).

export type CrapsKind = 'pass' | 'dontpass' | 'come' | 'dontcome' | 'field' | 'place';
export interface CrapsBet {
  id: number;
  kind: CrapsKind;
  amount: number;
  /** Place: the number. Come / don't come: its point (0 until its first roll). */
  num: number;
  /** Free odds behind a pass or come bet. */
  odds: number;
}
export const POINTS = [4, 5, 6, 8, 9, 10];
export const KIND_NAME: Record<CrapsKind, string> = { pass: 'Pass line', dontpass: "Don't pass", come: 'Come', dontcome: "Don't come", field: 'Field', place: 'Place' };

/** Smallest stake that pays whole dollars on a place bet. */
export const placeUnit = (n: number): number => (n === 6 || n === 8 ? 6 : 5);
/** Winnings on a place bet that wins. */
export const placePay = (n: number, amount: number): number => (n === 4 || n === 10 ? Math.floor((amount * 9) / 5) : n === 5 || n === 9 ? Math.floor((amount * 7) / 5) : Math.floor((amount * 7) / 6));
/** Free odds: the most you may take as a multiple of the flat bet, the step that pays whole dollars, and the true-odds win. */
export const oddsMax = (n: number): number => (n === 4 || n === 10 ? 3 : n === 5 || n === 9 ? 4 : 5);
export const oddsUnit = (n: number): number => (n === 4 || n === 10 ? 1 : n === 5 || n === 9 ? 2 : 5);
export const oddsPay = (n: number, amount: number): number => (n === 4 || n === 10 ? amount * 2 : n === 5 || n === 9 ? Math.floor((amount * 3) / 2) : Math.floor((amount * 6) / 5));
/** Field pay per unit on a total (0 = lose). */
export const fieldPay = (t: number): number => (t === 2 ? 2 : t === 12 ? 3 : [3, 4, 9, 10, 11].includes(t) ? 1 : 0);

export interface RollResult {
  total: number;
  /** Cash back to the player from this roll: stakes of resolved bets plus winnings. */
  returned: number;
  /** One line for each bet that was settled or moved. */
  lines: string[];
  pointBefore: number | null;
  pointAfter: number | null;
  /** The come-out is back (the point was made, a seven-out, or a natural / craps decided the round). */
  roundEnded: boolean;
}

export class CrapsTable {
  point: number | null = null;
  bets: CrapsBet[] = [];
  private nextId = 1;

  /** Everything the player has down on the table (flat bets and odds). */
  total(): number { let s = 0; for (const b of this.bets) s += b.amount + b.odds; return s; }
  byId(id: number): CrapsBet | undefined { return this.bets.find((b) => b.id === id); }
  /** The number a bet's odds ride on (pass: the point; come: its point), or 0. */
  oddsNum(b: CrapsBet): number { return b.kind === 'pass' ? this.point ?? 0 : b.kind === 'come' ? b.num : 0; }

  /** Why a bet cannot go down right now, or ''. */
  whyNot(kind: CrapsKind, num = 0): string {
    const comeOut = this.point === null;
    if ((kind === 'pass' || kind === 'dontpass') && !comeOut) return 'Pass and don\'t pass go down before the come-out roll.';
    if ((kind === 'come' || kind === 'dontcome') && comeOut) return 'Come bets need a point: wait for the come-out to set one.';
    if (kind === 'place' && !POINTS.includes(num)) return 'Place 4, 5, 6, 8, 9 or 10.';
    return '';
  }

  /** The stake that actually goes down for a wish of `amount` (place bets round up to their unit). */
  stakeFor(kind: CrapsKind, num: number, amount: number): number { return kind === 'place' ? Math.ceil(amount / placeUnit(num)) * placeUnit(num) : amount; }

  /** Put a bet down (the caller has already taken the cash). Same bet again adds to it. */
  add(kind: CrapsKind, amount: number, num = 0): CrapsBet {
    const same = this.bets.find((b) => b.kind === kind && ((kind === 'place' && b.num === num) || kind === 'pass' || kind === 'dontpass' || kind === 'field') );
    if (same) { same.amount += amount; return same; }
    const b: CrapsBet = { id: this.nextId++, kind, amount, num: kind === 'place' ? num : 0, odds: 0 };
    this.bets.push(b);
    return b;
  }

  /** The most odds a bet can still take, 0 when it cannot take any. */
  oddsRoom(b: CrapsBet): number {
    const n = this.oddsNum(b);
    if (!n) return 0;
    return Math.max(0, b.amount * oddsMax(n) - b.odds);
  }
  /** Add odds behind a pass or come bet. Returns the dollars added, or a reason string. */
  addOdds(id: number, amount: number): number | string {
    const b = this.byId(id);
    if (!b || (b.kind !== 'pass' && b.kind !== 'come')) return 'Odds go behind a pass or come bet.';
    const n = this.oddsNum(b);
    if (!n) return 'Odds wait for a point.';
    const unit = oddsUnit(n);
    const add = Math.min(Math.ceil(amount / unit) * unit, Math.floor(this.oddsRoom(b) / unit) * unit);
    if (add <= 0) return `Odds are full: ${oddsMax(n)}x the flat bet on ${n}.`;
    b.odds += add;
    return add;
  }

  /** Can this bet come off the table before the dice? (Pass and come bets that are already running cannot.) */
  removable(b: CrapsBet): boolean {
    if (b.kind === 'field' || b.kind === 'place') return true;
    if (b.kind === 'pass' || b.kind === 'dontpass') return this.point === null;
    return b.num === 0;
  }
  /** Take a bet (or just its odds, when `oddsOnly`) off; returns the dollars to give back. */
  takeDown(id: number, oddsOnly = false): number {
    const b = this.byId(id);
    if (!b) return 0;
    if (oddsOnly || (b.odds > 0 && !this.removable(b))) { const o = b.odds; b.odds = 0; return o; }
    if (!this.removable(b)) return 0;
    const back = b.amount + b.odds;
    this.bets = this.bets.filter((x) => x !== b);
    return back;
  }
  /** Take down everything that may come down (for Clear / standing up). */
  clearRemovable(): number {
    let back = 0;
    for (const b of [...this.bets]) back += this.takeDown(b.id);
    return back;
  }
  /** Everything, contract bets too: the player is leaving, nothing is lost for walking away. */
  clearAll(): number { const t = this.total(); this.bets = []; this.point = null; return t; }

  /** Settle one roll of the dice. */
  roll(total: number): RollResult {
    const before = this.point, comeOut = before === null;
    let returned = 0;
    const lines: string[] = [];
    const keep: CrapsBet[] = [];
    const win = (b: CrapsBet, flat: number, extra: number, what: string): void => { returned += b.amount + flat + b.odds + extra; lines.push(`${what} wins ${flat + extra}`); };
    const lose = (b: CrapsBet, what: string): void => { lines.push(`${what} loses ${b.amount + b.odds}`); };
    for (const b of this.bets) {
      const name = KIND_NAME[b.kind] + (b.num && b.kind !== 'pass' ? ' ' + b.num : '');
      switch (b.kind) {
        case 'field': {
          const p = fieldPay(total);
          if (p) { returned += b.amount * (p + 1); lines.push(`Field wins ${b.amount * p}`); } else lines.push(`Field loses ${b.amount}`);
          break;
        }
        case 'place':
          if (comeOut) { keep.push(b); break; }
          if (total === b.num) { const w = placePay(b.num, b.amount); returned += w; lines.push(`Place ${b.num} wins ${w}`); keep.push(b); } else if (total === 7) lose(b, name); else keep.push(b);
          break;
        case 'pass':
          if (comeOut) {
            if (total === 7 || total === 11) win(b, b.amount, 0, name); else if (total === 2 || total === 3 || total === 12) lose(b, name); else keep.push(b);
          } else if (total === before) win(b, b.amount, oddsPay(before as number, b.odds), name); else if (total === 7) lose(b, name); else keep.push(b);
          break;
        case 'dontpass':
          if (comeOut) {
            if (total === 2 || total === 3) win(b, b.amount, 0, name); else if (total === 7 || total === 11) lose(b, name);
            else if (total === 12) { returned += b.amount; lines.push("Don't pass pushes (bar 12)"); } else keep.push(b);
          } else if (total === 7) win(b, b.amount, 0, name); else if (total === before) lose(b, name); else keep.push(b);
          break;
        case 'come':
          if (b.num === 0) {
            if (total === 7 || total === 11) win(b, b.amount, 0, 'Come');
            else if (total === 2 || total === 3 || total === 12) lose(b, 'Come');
            else { b.num = total; lines.push(`Come moves to ${total}`); keep.push(b); }
          } else if (total === b.num) {
            if (comeOut) { returned += b.odds; b.odds = 0; }
            win(b, b.amount, oddsPay(b.num, b.odds), name);
          } else if (total === 7) {
            if (comeOut) { returned += b.odds; b.odds = 0; }
            lose(b, name);
          } else keep.push(b);
          break;
        case 'dontcome':
          if (b.num === 0) {
            if (total === 2 || total === 3) win(b, b.amount, 0, "Don't come");
            else if (total === 7 || total === 11) lose(b, "Don't come");
            else if (total === 12) { returned += b.amount; lines.push("Don't come pushes (bar 12)"); } else { b.num = total; lines.push(`Don't come moves to ${total}`); keep.push(b); }
          } else if (total === 7) win(b, b.amount, 0, name); else if (total === b.num) lose(b, name); else keep.push(b);
          break;
      }
    }
    this.bets = keep;
    if (comeOut) { if (POINTS.includes(total)) this.point = total; } else if (total === before || total === 7) this.point = null;
    return { total, returned, lines, pointBefore: before, pointAfter: this.point, roundEnded: this.point === null };
  }
}

/** Two dice from the rng. */
export const rollDice = (rng: () => number): [number, number] => [1 + Math.min(5, Math.floor(rng() * 6)), 1 + Math.min(5, Math.floor(rng() * 6))];
