// Baccarat, punto banco (casino unit 4): eight-deck shoe, player 1:1, banker 1:1 less 5% commission (kept in a commission box
// and collected in whole dollars, as live tables do), tie 8:1, and the full third-card tableau. Rules are baccaratRules.ts.
import '../../ui/casinoGames.css';
import type { CasinoCtx, CasinoGame } from '../casinoFloor';
import { RANK_GLYPH, SUIT_GLYPH, Shoe, cardValue, handTotal, playCoup, settle, type BacBets, type BacCard, type Coup } from './baccaratRules';
import { $, Timers, esc, whyNot } from './common';

const CHIPS = [1, 5, 25, 100, 500];
type Spot = 'player' | 'banker' | 'tie';
const SPOT_NAME: Record<Spot, string> = { player: 'Player', banker: 'Banker', tie: 'Tie' };

class Baccarat implements CasinoGame {
  readonly kind = 'baccarat' as const;
  readonly title = 'Baccarat';
  private ctx!: CasinoCtx;
  private root!: HTMLElement;
  private t = new Timers();
  private shoe!: Shoe;
  private chip = 5;
  private bets: BacBets = { player: 0, banker: 0, tie: 0 };
  private last: BacBets | null = null;
  private coup: Coup | null = null;
  private shown = 0;
  private seq: ('P' | 'B')[] = [];
  private stake = 0;
  private owed = 0;
  private hist: ('P' | 'B' | 'T')[] = [];
  private msg = '';
  private msgCls = '';
  private note = '';
  private busy = false;

  open(panel: HTMLElement, ctx: CasinoCtx): void {
    this.ctx = ctx;
    this.shoe = new Shoe(ctx.rng);
    this.bets = { player: 0, banker: 0, tie: 0 }; this.coup = null; this.busy = false; this.owed = 0; this.shown = 0;
    this.msg = 'Bet on Player, Banker or Tie, then deal. Eight decks.'; this.msgCls = ''; this.note = '';
    panel.innerHTML = '<div class="cg bc"></div>';
    this.root = panel.firstElementChild as HTMLElement;
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
      if (b && !(b as HTMLButtonElement).disabled) this.act(b.dataset.a as string, b.dataset.v ?? '');
    });
    this.draw();
  }

  close(): void {
    if (this.busy) this.finish();
    this.t.clearAll();
    // Chips not yet dealt come back; the commission box is settled (rounded up to the dollar).
    const back = this.total();
    if (back > 0) this.ctx.pay(back, 'baccarat chips taken back');
    this.bets = { player: 0, banker: 0, tie: 0 };
    if (this.owed > 0) { const due = Math.ceil(this.owed - 1e-9); if (this.ctx.cash() >= due) this.ctx.pay(-due, 'baccarat commission'); this.owed = 0; }
  }

  key(e: KeyboardEvent): boolean {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return false;
    const c = e.code, onBtn = !!(e.target as HTMLElement)?.closest?.('button');
    if (this.busy) return c === 'Space' || c === 'Enter';
    if (c === 'Space' || c === 'Enter') { if (onBtn) return false; this.act('deal'); return true; }
    if (c === 'KeyP') { this.act('bet', 'player'); return true; }
    if (c === 'KeyB') { this.act('bet', 'banker'); return true; }
    if (c === 'KeyT') { this.act('bet', 'tie'); return true; }
    if (c === 'KeyC') { this.act('clear'); return true; }
    if (c === 'KeyA') { this.act('rebet'); return true; }
    if (c === 'ArrowUp' || c === 'ArrowRight') { this.act('chip', String(CHIPS[Math.min(CHIPS.length - 1, CHIPS.indexOf(this.chip) + 1)])); return true; }
    if (c === 'ArrowDown' || c === 'ArrowLeft') { this.act('chip', String(CHIPS[Math.max(0, CHIPS.indexOf(this.chip) - 1)])); return true; }
    return false;
  }

  private total(): number { return this.bets.player + this.bets.banker + this.bets.tie; }

  private act(a: string, v = ''): void {
    if (this.busy) { if (a === 'deal') this.skip(); return; }
    if (a === 'chip') { this.chip = Number(v); this.draw(); return; }
    if (a === 'bet') { this.place(v as Spot); return; }
    if (a === 'clear') { const t = this.total(); if (t > 0) this.ctx.pay(t, 'baccarat chips taken back'); this.bets = { player: 0, banker: 0, tie: 0 }; this.msg = 'Chips back in your hand.'; this.msgCls = ''; this.draw(); return; }
    if (a === 'rebet') { this.rebet(); return; }
    if (a === 'deal') this.deal();
  }

  private place(s: Spot): void {
    const why = whyNot(this.ctx, this.total(), this.chip);
    if (why) { this.msg = why; this.msgCls = 'lose'; this.draw(); return; }
    if (!this.ctx.pay(-this.chip, 'baccarat bet')) return;
    this.bets[s] += this.chip;
    this.msg = `${$(this.chip)} on ${SPOT_NAME[s]}.`; this.msgCls = '';
    this.draw();
  }
  private rebet(): void {
    const l = this.last;
    if (!l) { this.msg = 'Nothing to repeat yet.'; this.msgCls = ''; this.draw(); return; }
    const t = this.total(); if (t > 0) this.ctx.pay(t, 'baccarat chips taken back');
    this.bets = { player: 0, banker: 0, tie: 0 };
    for (const s of ['player', 'banker', 'tie'] as Spot[]) {
      if (!l[s]) continue;
      if (whyNot(this.ctx, this.total(), l[s]) || !this.ctx.pay(-l[s], 'baccarat bet')) { this.msg = 'Could not repeat all of it.'; this.msgCls = 'lose'; continue; }
      this.bets[s] = l[s];
    }
    this.draw();
  }

  private deal(): void {
    if (this.total() < this.ctx.limits.min) { this.msg = 'Put a chip on Player, Banker or Tie first.'; this.msgCls = 'lose'; this.draw(); return; }
    const reshuffled = this.shoe.maybeShuffle();
    this.note = reshuffled ? 'Fresh shoe: the cut card came out.' : '';
    this.coup = playCoup(() => this.shoe.draw());
    this.stake = this.total(); this.last = { ...this.bets };
    const c = this.coup;
    this.seq = ['P', 'B', 'P', 'B'];
    if (c.player.length === 3) this.seq.push('P');
    if (c.banker.length === 3) this.seq.push('B');
    this.shown = 0; this.busy = true;
    this.msg = 'No more bets.'; this.msgCls = '';
    this.draw();
    this.step();
  }
  private step(): void {
    this.t.after(this.shown === 0 ? 250 : 520, () => {
      this.shown++;
      this.draw();
      if (this.shown >= this.seq.length) this.t.after(500, () => this.finish()); else this.step();
    });
  }
  /** Tap Deal again while cards are coming: show everything at once. */
  private skip(): void { this.t.clearAll(); this.shown = this.seq.length; this.finish(); }

  private shownCards(): { P: BacCard[]; B: BacCard[] } {
    const out = { P: [] as BacCard[], B: [] as BacCard[] };
    const c = this.coup; if (!c) return out;
    const idx = { P: 0, B: 0 };
    for (let i = 0; i < Math.min(this.shown, this.seq.length); i++) { const w = this.seq[i]; out[w].push((w === 'P' ? c.player : c.banker)[idx[w]++]); }
    return out;
  }

  private finish(): void {
    const c = this.coup;
    if (!c || !this.busy) return;
    this.busy = false; this.shown = this.seq.length; this.t.clearAll();
    const ctx = this.ctx;
    const { back, commission } = settle(this.bets, c.winner);
    if (back > 0) ctx.pay(back, 'baccarat win');
    let net = back - this.stake;
    if (commission > 0) {
      this.owed += commission;
      const due = Math.floor(this.owed + 1e-9);
      if (due >= 1 && ctx.pay(-due, 'baccarat commission')) { this.owed -= due; net -= due; }
    }
    this.hist.unshift(c.winner); if (this.hist.length > 36) this.hist.pop();
    const wname = c.winner === 'P' ? 'Player' : c.winner === 'B' ? 'Banker' : 'Tie';
    ctx.report(net, `Baccarat: ${wname} ${c.winner === 'T' ? c.pTotal : `${Math.max(c.pTotal, c.bTotal)}-${Math.min(c.pTotal, c.bTotal)}`}`);
    this.msg = `${c.winner === 'T' ? 'Tie' : wname + ' wins'}: ${c.pTotal} to ${c.bTotal}. ` + (net > 0 ? `You win ${$(net)}.` : net < 0 ? `You lose ${$(-net)}.` : 'Your bets push.');
    this.msgCls = net > 0 ? 'win' : net < 0 ? 'lose' : '';
    this.bets = { player: 0, banker: 0, tie: 0 };
    this.draw();
  }

  private cardHtml(c: BacCard, i: number): string {
    const red = c.s === 1 || c.s === 2;
    return `<span class="vp-card bc-card${red ? ' red' : ''} new" style="--d:${(i * 0.04).toFixed(2)}s"><span class="r">${RANK_GLYPH[c.r]}</span><span class="s">${SUIT_GLYPH[c.s]}</span></span>`;
  }

  private tableau(): string {
    const c = this.coup;
    if (!c || this.busy) return '';
    if (c.natural) return `Natural ${Math.max(c.pTotal, c.bTotal)}: no more cards.`;
    const p = c.player, b = c.banker;
    const p0 = handTotal(p.slice(0, 2)), b0 = handTotal(b.slice(0, 2));
    const p3 = p.length === 3 ? cardValue(p[2].r) : null;
    const pTxt = p3 !== null ? `Player drew on ${p0} and got a ${p3}` : `Player stood on ${p0}`;
    const bTxt = b.length === 3 ? `Banker drew on ${b0}${p3 !== null ? ` against the player's ${p3}` : ''}` : `Banker stood on ${b0}${p3 !== null ? ` against the player's ${p3}` : ''}`;
    return `${pTxt}. ${bTxt}.`;
  }
  private spotBtn(s: Spot, sub: string): string {
    const amt = this.bets[s];
    return `<button class="bc-spot ${s}${amt ? ' has' : ''}" data-a="bet" data-v="${s}" ${this.busy ? 'disabled' : ''}><b>${SPOT_NAME[s].toUpperCase()}</b><small>${sub}</small>${amt ? `<i class="rl-stack c5">${amt}</i>` : ''}</button>`;
  }

  private draw(): void {
    const ctx = this.ctx, c = this.coup, sh = this.shownCards();
    const dis = this.busy ? 'disabled' : '';
    const chipBtns = CHIPS.filter((x) => x <= ctx.limits.max).map((x) => `<button class="rl-chip c${x}${x === this.chip ? ' on' : ''}" data-a="chip" data-v="${x}" ${dis} aria-label="Chip ${$(x)}">${x}</button>`).join('');
    const tot = (cards: BacCard[]): string => (cards.length ? String(cards.reduce((s, k) => s + (k.r >= 10 ? 0 : k.r), 0) % 10) : '');
    const hand = (w: 'P' | 'B', label: string): string => {
      const cards = sh[w];
      const win = c && !this.busy && (c.winner === w);
      return `<div class="bc-hand${win ? ' win' : ''}"><div class="bj-tag">${label}<i>${tot(cards) || '-'}</i></div><div class="bc-cards">${cards.map((k, i) => this.cardHtml(k, i)).join('') || '<span class="bc-empty"></span>'}</div></div>`;
    };
    const road = this.hist.map((w) => `<i class="bc-dot ${w}">${w}</i>`).join('') || '<small>No coups yet</small>';
    this.root.innerHTML = `<div class="bc-felt">
        <div class="bc-hands">${hand('P', 'Player')}${hand('B', 'Banker')}</div>
        <div class="bc-note">${esc(this.tableau() || this.note)}</div>
      </div>
      <div class="bc-spots">${this.spotBtn('player', 'pays 1:1')}${this.spotBtn('tie', 'pays 8:1')}${this.spotBtn('banker', 'pays 1:1 less 5%')}</div>
      <div class="cg-msg ${this.msgCls}">${esc(this.msg)}</div>
      <div class="bc-road">${road}</div>
      <div class="rl-ctl"><div class="rl-chips">${chipBtns}</div>
        <div class="cg-bar"><div class="cg-stat"><small>Bet</small><b>${$(this.total())}</b></div><div class="cg-stat"><small>Commission owed</small><b>$${this.owed.toFixed(2)}</b></div>
        <button class="cg-btn alt" data-a="clear" ${dis}>Clear <span class="cg-key">C</span></button><button class="cg-btn alt" data-a="rebet" ${dis}>Rebet <span class="cg-key">A</span></button><button class="cg-btn big" data-a="deal">${this.busy ? 'Skip' : 'Deal'}</button></div></div>
      <div class="cg-fine">Eight decks, ${this.shoe.left} cards left &middot; <span class="cg-key">P</span> player <span class="cg-key">B</span> banker <span class="cg-key">T</span> tie &middot; <span class="cg-key">Space</span> deal &middot; limit ${$(ctx.limits.max)} on the table</div>`;
  }
}

export const baccaratGame = new Baccarat();
