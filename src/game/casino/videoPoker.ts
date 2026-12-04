// Video poker (casino unit 3): Jacks or Better 9/6 full pay, 1 to 5 coins, deal / hold / draw. Maths in videoPokerMath.ts.
import '../../ui/casinoGames.css';
import type { CasinoCtx, CasinoGame } from '../casinoFloor';
import { HAND_NAME, PAY_ORDER, RANK_TEXT, SUIT_TEXT, evaluate, payout, shuffled, type PokerCard, type PokerHand } from './videoPokerMath';
import { $, esc, Timers } from './common';

const COIN_VALUES = [1, 5, 25, 100];

class VideoPoker implements CasinoGame {
  readonly kind = 'videopoker' as const;
  readonly title = 'Video poker';
  private ctx!: CasinoCtx;
  private root!: HTMLElement;
  private t = new Timers();
  private coins = 5;
  private cv = 1;
  private deck: PokerCard[] = [];
  private hand: PokerCard[] = [];
  private held = [false, false, false, false, false];
  private phase: 'bet' | 'hold' = 'bet';
  private staked = 0;
  private result: PokerHand | null = null;
  private won = 0;
  private fresh: boolean[] = [];
  private msg = '';
  private msgCls = '';

  open(panel: HTMLElement, ctx: CasinoCtx): void {
    this.ctx = ctx;
    this.phase = 'bet'; this.hand = []; this.held = [false, false, false, false, false]; this.result = null; this.won = 0; this.fresh = [];
    while (this.cv > 1 && this.cv * this.coins > ctx.limits.max) this.cv = COIN_VALUES[COIN_VALUES.indexOf(this.cv) - 1];
    this.msg = 'Pick coins and deal. Jacks or Better, 9/6 full pay.'; this.msgCls = '';
    panel.innerHTML = '<div class="cg vp"></div>';
    this.root = panel.firstElementChild as HTMLElement;
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
      if (b && !(b as HTMLButtonElement).disabled) this.act(b.dataset.a as string, Number(b.dataset.v ?? 0));
    });
    this.draw();
  }

  close(): void {
    // Stood up with a hand showing: draw with what is held, so the stake is settled.
    if (this.phase === 'hold') this.drawCards();
    this.t.clearAll();
  }

  key(e: KeyboardEvent): boolean {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return false;
    const c = e.code;
    if (c === 'Space' || c === 'Enter') { if ((e.target as HTMLElement)?.closest?.('button')) return false; this.act('go'); return true; }
    if (this.phase === 'hold' && /^(Digit|Numpad)[1-5]$/.test(c)) { this.act('hold', Number(c.slice(-1)) - 1); return true; }
    if (this.phase === 'bet') {
      if (c === 'ArrowUp' || c === 'KeyB') { this.act('coins', this.coins >= 5 ? 1 : this.coins + 1); return true; }
      if (c === 'ArrowDown') { this.act('coins', Math.max(1, this.coins - 1)); return true; }
      if (c === 'KeyM') { this.act('coins', 5); return true; }
    }
    return false;
  }

  private act(a: string, v = 0): void {
    if (a === 'go') { if (this.phase === 'bet') this.deal(); else this.drawCards(); return; }
    if (a === 'hold') { if (this.phase !== 'hold') return; this.held[v] = !this.held[v]; this.fresh = []; this.draw(); return; }
    if (this.phase !== 'bet') return;
    if (a === 'coins') { this.coins = Math.max(1, Math.min(5, v)); this.fit(); }
    if (a === 'value') { this.cv = v; this.fit(); }
    this.draw();
  }
  /** Keep the stake inside the table limits. */
  private fit(): void {
    while (this.cv > 1 && this.cv * this.coins > this.ctx.limits.max) this.cv = COIN_VALUES[COIN_VALUES.indexOf(this.cv) - 1];
    while (this.coins > 1 && this.cv * this.coins > this.ctx.limits.max) this.coins--;
  }

  private deal(): void {
    const ctx = this.ctx, stake = this.coins * this.cv;
    if (stake < ctx.limits.min || stake > ctx.limits.max) { this.msg = `Bets run ${$(ctx.limits.min)} to ${$(ctx.limits.max)}.`; this.msgCls = 'lose'; this.draw(); return; }
    if (ctx.cash() < stake) { this.msg = `You have ${$(ctx.cash())}: use fewer coins.`; this.msgCls = 'lose'; this.draw(); return; }
    if (!ctx.pay(-stake, 'video poker bet')) return;
    this.staked = stake;
    this.deck = shuffled(ctx.rng);
    this.hand = this.deck.splice(0, 5);
    this.held = [false, false, false, false, false];
    this.phase = 'hold'; this.result = null; this.won = 0;
    this.fresh = [true, true, true, true, true];
    const hint = evaluate(this.hand);
    this.msg = hint !== 'nothing' ? `You were dealt ${HAND_NAME[hint].toLowerCase()}. Hold cards, then draw.` : 'Tap the cards to keep (or keys 1-5), then draw.'; this.msgCls = '';
    this.draw();
  }

  private drawCards(): void {
    if (this.phase !== 'hold') return;
    this.fresh = this.held.map((h) => !h);
    for (let i = 0; i < 5; i++) if (!this.held[i]) this.hand[i] = this.deck.shift() as PokerCard;
    const res = evaluate(this.hand);
    const coins = this.staked / this.cv;
    const pay = payout(res, coins) * this.cv;
    this.phase = 'bet'; this.result = res; this.won = pay;
    if (pay > 0) this.ctx.pay(pay, 'video poker win');
    this.ctx.report(pay - this.staked, `Video poker: ${HAND_NAME[res]}`);
    this.msg = pay > 0 ? `${HAND_NAME[res]}! You win ${$(pay)}.` : 'No win. Deal again?';
    this.msgCls = pay > 0 ? 'win' : 'lose';
    this.draw();
  }

  private cardHtml(c: PokerCard | null, i: number): string {
    const red = c && (c.s === 1 || c.s === 2);
    const cls = `vp-card${red ? ' red' : ''}${!c ? ' back' : ''}${this.held[i] && this.phase === 'hold' ? ' held' : ''}${this.fresh[i] ? ' new' : ''}`;
    const style = this.fresh[i] ? ` style="--d:${(i * 0.06).toFixed(2)}s"` : '';
    return c ? `<button class="${cls}" data-a="hold" data-v="${i}"${style} aria-label="Card ${i + 1}: ${RANK_TEXT[c.r]} of ${['spades', 'hearts', 'diamonds', 'clubs'][c.s]}"><span class="r">${RANK_TEXT[c.r]}</span><span class="s">${SUIT_TEXT[c.s]}</span></button>` : `<button class="${cls}" disabled aria-label="Face down card"></button>`;
  }

  private draw(): void {
    const ctx = this.ctx;
    const lit: PokerHand | null = this.result && this.won > 0 ? this.result : this.phase === 'hold' ? null : null;
    let pt = '<table class="vp-pt">';
    for (const h of PAY_ORDER) {
      pt += `<tr class="${lit === h ? 'lit' : ''}"><td>${HAND_NAME[h]}</td>${[1, 2, 3, 4, 5].map((n) => `<td class="${n === this.coins ? 'col' : ''}">${payout(h, n)}</td>`).join('')}</tr>`;
    }
    pt += '</table>';
    const cards = [0, 1, 2, 3, 4].map((i) => `<div class="vp-slot">${this.cardHtml(this.hand[i] ?? null, i)}<button class="vp-hold ${this.held[i] && this.phase === 'hold' ? 'on' : ''}" data-a="hold" data-v="${i}" tabindex="-1">${this.phase === 'hold' ? (this.held[i] ? 'HELD' : '&nbsp;') : '&nbsp;'}</button></div>`).join('');
    const stake = this.coins * this.cv;
    const bet = this.phase === 'bet';
    const valBtns = COIN_VALUES.filter((v) => v <= ctx.limits.max).map((v) => `<button class="cg-btn ${v === this.cv ? '' : 'alt'}" data-a="value" data-v="${v}" ${bet ? '' : 'disabled'}>${$(v)}</button>`).join('');
    this.root.innerHTML = `<div class="vp-screen">${pt}
        <div class="vp-cards">${cards}</div>
        <div class="vp-hand">${this.result ? (this.won > 0 ? HAND_NAME[this.result] : '') : '&nbsp;'}</div></div>
      <div class="cg-msg ${this.msgCls}">${esc(this.msg)}</div>
      <div class="cg-bar">
        <div class="cg-stat"><small>Coin</small><span class="cg-bar" style="gap:.2em">${valBtns}</span></div>
      </div>
      <div class="cg-bar">
        <button class="cg-btn alt" data-a="coins" data-v="${this.coins >= 5 ? 1 : this.coins + 1}" ${bet ? '' : 'disabled'}>Bet one <span class="cg-key">B</span></button>
        <div class="cg-stat"><small>Coins</small><b>${this.coins}</b></div>
        <div class="cg-stat"><small>Stake</small><b>${$(stake)}</b></div>
        <button class="cg-btn alt" data-a="coins" data-v="5" ${bet ? '' : 'disabled'}>Max <span class="cg-key">M</span></button>
        <button class="cg-btn big" data-a="go">${bet ? 'Deal' : 'Draw'}</button>
      </div>
      <div class="cg-fine">Jacks or Better 9/6 &middot; royal flush pays 800 at 5 coins &middot; <span class="cg-key">1-5</span> hold &middot; <span class="cg-key">Space</span> deal / draw</div>`;
    this.fresh = [];
  }
}

export const videoPokerGame = new VideoPoker();
