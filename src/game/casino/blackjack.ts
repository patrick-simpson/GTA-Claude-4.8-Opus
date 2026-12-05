// Blackjack (casino unit 3): six-deck shoe with a cut card, dealer stands on soft 17, 3:2, double any two, split to four
// hands (split aces one card each), insurance. The rules are blackjackRules.ts (shared with the simulation).
import '../../ui/casinoGames.css';
import type { CasinoCtx, CasinoGame } from '../casinoFloor';
import { BJRound, CUT_REMAINING, DECKS, RANK_GLYPH, SUIT_GLYPH, Shoe, basicMove, total, type BJCard, type BJHand } from './blackjackRules';
import { $, esc, Timers, cardFace, clampBet } from './common';

const CHIPS = [1, 5, 25, 100, 500];

class Blackjack implements CasinoGame {
  readonly kind = 'blackjack' as const;
  readonly title = 'Blackjack';
  private ctx!: CasinoCtx;
  private root!: HTMLElement;
  private t = new Timers();
  private shoe!: Shoe;
  private round: BJRound | null = null;
  private bet = 10;
  /** How many of the dealer's cards are face up (the hole card is index 1). */
  private dealerShown = 1;
  private settled = true;
  private revealing = false;
  private msg = '';
  private msgCls = '';
  private hint = '';
  private fresh = new Set<string>();
  private shuffledNote = '';

  open(panel: HTMLElement, ctx: CasinoCtx): void {
    this.ctx = ctx;
    this.shoe = new Shoe(ctx.rng);
    this.round = null; this.settled = true; this.revealing = false;
    this.bet = clampBet(this.bet, ctx.limits.min, ctx.limits.max, ctx.cash());
    this.msg = 'Place your bet and deal.'; this.msgCls = ''; this.hint = ''; this.shuffledNote = '';
    panel.innerHTML = '<div class="cg bj"></div>';
    this.root = panel.firstElementChild as HTMLElement;
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
      if (b && !(b as HTMLButtonElement).disabled) this.act(b.dataset.a as string, Number(b.dataset.v ?? 0));
    });
    this.draw();
  }

  close(): void {
    // Stood up mid-hand: play it out by standing, so the stake is settled and nothing is lost to the exit.
    const r = this.round;
    if (r && r.phase === 'insurance') r.takeInsurance(false);
    while (r && r.phase === 'play') r.stand();
    this.settle();
    this.t.clearAll();
  }

  key(e: KeyboardEvent): boolean {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return false;
    const r = this.round, c = e.code;
    const onBtn = !!(e.target as HTMLElement)?.closest?.('button');
    if (this.revealing) return c === 'Space' || c === 'Enter';
    if (!r || r.phase === 'done') {
      if (c === 'Space' || c === 'Enter') { if (onBtn) return false; this.act('deal'); return true; }
      if (c === 'ArrowUp') { this.act('chip', this.nextChip(1)); return true; }
      if (c === 'ArrowDown') { this.act('chip', -this.prevChip()); return true; }
      return false;
    }
    if (r.phase === 'insurance') {
      if (c === 'KeyY') { this.act('ins', 1); return true; }
      if (c === 'KeyN') { this.act('ins', 0); return true; }
      return false;
    }
    if (c === 'KeyH') { this.act('hit'); return true; }
    if (c === 'KeyS') { this.act('stand'); return true; }
    if (c === 'KeyD') { this.act('double'); return true; }
    if (c === 'KeyP') { this.act('split'); return true; }
    if (c === 'KeyT' || c === 'Slash') { this.act('hint'); return true; }
    return false;
  }
  private nextChip(_d: number): number { return CHIPS.find((c) => c > this.bet) ?? CHIPS[CHIPS.length - 1]; }
  private prevChip(): number { return [...CHIPS].reverse().find((c) => c < this.bet) ?? CHIPS[0]; }

  private act(a: string, v = 0): void {
    const ctx = this.ctx, r = this.round;
    this.hint = '';
    if (this.revealing) return;
    if (a === 'chip') {
      if (r && r.phase !== 'done') return;
      this.bet = clampBet(this.bet + v, ctx.limits.min, ctx.limits.max, ctx.cash());
      this.draw(); return;
    }
    if (a === 'clear') { this.bet = ctx.limits.min; this.draw(); return; }
    if (a === 'half') { this.bet = clampBet(this.bet / 2, ctx.limits.min, ctx.limits.max, ctx.cash()); this.draw(); return; }
    if (a === 'dbl') { this.bet = clampBet(this.bet * 2, ctx.limits.min, ctx.limits.max, ctx.cash()); this.draw(); return; }
    if (a === 'deal') {
      if (r && r.phase !== 'done') return;
      this.deal(); return;
    }
    if (!r) return;
    this.fresh.clear();
    if (a === 'ins') {
      if (r.phase !== 'insurance') return;
      if (v) {
        if (!ctx.pay(-r.insuranceCost(), 'blackjack insurance')) { this.msg = 'Not enough cash for insurance.'; this.msgCls = 'lose'; v = 0; }
      }
      const had = r.hands[0].cards.length;
      r.takeInsurance(!!v);
      void had;
      this.afterAction();
      return;
    }
    if (r.phase !== 'play') return;
    const i = r.active;
    const nCards = r.hands.map((h) => h.cards.length);
    if (a === 'hint') { const m = basicMove(r.cur.cards, r.up.r, r.canDouble() && ctx.cash() >= r.extra(), r.canSplit() && ctx.cash() >= r.extra()); this.hint = 'Basic strategy says: ' + ({ H: 'Hit', S: 'Stand', D: 'Double', P: 'Split' })[m]; this.draw(); return; }
    if (a === 'hit') r.hit();
    else if (a === 'stand') r.stand();
    else if (a === 'double') {
      if (!r.canDouble()) return;
      if (!ctx.pay(-r.extra(), 'blackjack double')) { this.msg = 'Not enough cash to double.'; this.msgCls = 'lose'; this.draw(); return; }
      r.double();
    } else if (a === 'split') {
      if (!r.canSplit()) return;
      if (!ctx.pay(-r.extra(), 'blackjack split')) { this.msg = 'Not enough cash to split.'; this.msgCls = 'lose'; this.draw(); return; }
      r.split();
    } else return;
    // Mark the cards dealt by this action so they animate in.
    if (a === 'split') { this.fresh.add(`${i}.1`); this.fresh.add(`${i + 1}.1`); } else this.fresh.add(`${i}.${nCards[i]}`);
    this.afterAction();
  }

  private deal(): void {
    const ctx = this.ctx;
    const bet = clampBet(this.bet, ctx.limits.min, ctx.limits.max, ctx.cash());
    if (ctx.cash() < ctx.limits.min) { this.msg = 'You are out of cash.'; this.msgCls = 'lose'; this.draw(); return; }
    if (bet > ctx.cash()) { this.msg = 'Not enough cash for that bet.'; this.msgCls = 'lose'; this.draw(); return; }
    if (!ctx.pay(-bet, 'blackjack bet')) return;
    this.bet = bet;
    this.shuffledNote = '';
    if (this.shoe.needsShuffle()) { this.shoe.shuffle(); this.shuffledNote = 'The cut card came out: new shoe shuffled.'; }
    this.round = new BJRound(this.shoe, bet);
    this.settled = false;
    this.round.start();
    this.dealerShown = 1;
    this.fresh.clear();
    this.fresh.add('d.0'); this.fresh.add('d.1'); this.fresh.add('0.0'); this.fresh.add('0.1');
    this.msg = this.shuffledNote; this.msgCls = '';
    this.afterAction();
  }

  private afterAction(): void {
    const r = this.round as BJRound;
    if (r.phase === 'done') { this.reveal(); return; }
    if (r.phase === 'insurance') this.msg = `Dealer shows an ace. Insurance costs ${$(r.insuranceCost())} and pays 2 to 1.`;
    else if (r.hands.length > 1) this.msg = `Hand ${r.active + 1} of ${r.hands.length}`;
    else this.msg = this.msg.startsWith('Not enough') ? this.msg : this.shuffledNote;
    this.draw();
  }

  /** Dealer turns the hole card, draws, then every hand shows its result and the money moves. */
  private reveal(): void {
    const r = this.round as BJRound;
    this.revealing = true;
    this.dealerShown = 1;
    this.draw();
    const total = r.dealer.length;
    let n = 1;
    const step = () => {
      this.dealerShown = ++n;
      this.fresh.clear(); this.fresh.add(`d.${n - 1}`);
      this.draw();
      if (n < total) this.t.after(650, step); else this.t.after(450, () => this.finishReveal());
    };
    this.t.after(550, step);
  }

  private finishReveal(): void {
    this.revealing = false;
    this.dealerShown = (this.round as BJRound).dealer.length;
    this.settle();
    this.draw();
  }

  private settle(): void {
    const r = this.round;
    if (!r || r.phase !== 'done' || this.settled) return;
    this.settled = true;
    this.revealing = false;
    this.dealerShown = r.dealer.length;
    if (r.returned > 0) this.ctx.pay(r.returned, 'blackjack payout');
    const net = r.net;
    const bj = r.hands.some((h) => h.outcome === 'blackjack');
    const dt = total(r.dealer).total;
    this.ctx.report(net, `Blackjack${bj ? ' (natural)' : ''}${r.hands.length > 1 ? `, ${r.hands.length} hands` : ''}${r.hands.some((h) => h.doubled) ? ', doubled' : ''}`);
    this.msg = net > 0 ? `You win ${$(net)}.` : net < 0 ? `You lose ${$(-net)}.` : 'Push: your bet comes back.';
    if (r.insuranceBack) this.msg += ` Insurance paid ${$(r.insuranceBack - r.insurance)}.`;
    if (dt > 21) this.msg = 'Dealer busts. ' + this.msg;
    this.msgCls = net > 0 ? 'win' : net < 0 ? 'lose' : '';
    this.bet = clampBet(this.bet, this.ctx.limits.min, this.ctx.limits.max, this.ctx.cash());
  }

  // ---- drawing ----
  private card(c: BJCard | null, key: string): string {
    const d = this.fresh.has(key) ? ' style="--d:.05s"' : ' style="animation:none"';
    if (!c) return `<div class="bj-card back"${d}></div>`;
    const red = c.s === 1 || c.s === 2;
    return `<div class="bj-card${red ? ' red' : ''}"${d}>${cardFace(RANK_GLYPH[c.r], SUIT_GLYPH[c.s])}</div>`;
  }
  private totalText(cards: BJCard[]): string {
    const t = total(cards);
    if (t.total > 21) return `${t.total} bust`;
    return t.soft && t.total < 21 ? `${t.total - 10}/${t.total}` : String(t.total);
  }

  private draw(): void {
    const r = this.round, ctx = this.ctx;
    const inPlay = !!r && r.phase !== 'done';
    // dealer
    let dealer = '<div class="bj-cards"></div>', dTag = 'Dealer';
    if (r) {
      const shown = r.phase === 'done' ? this.dealerShown : 1;
      dealer = `<div class="bj-cards">${r.dealer.map((c, i) => (i < shown ? this.card(c, `d.${i}`) : this.card(null, `d.${i}`))).join('')}</div>`;
      const up = r.dealer.slice(0, shown);
      dTag = `Dealer <i>${up.length === 1 ? (up[0].r === 1 ? 'A' : String(total(up).total)) : this.totalText(up)}</i>`;
    }
    // hands
    let hands = '';
    if (r) {
      hands = r.hands.map((h: BJHand, hi: number) => {
        const act = inPlay && r.phase === 'play' && hi === r.active && !h.done;
        const res = r.phase === 'done' && !this.revealing && h.outcome ? `<span class="bj-res ${h.outcome}">${({ blackjack: 'Blackjack 3:2', win: 'Win', push: 'Push', lose: h.bust ? 'Bust' : 'Lose' })[h.outcome]}</span>` : '';
        return `<div class="bj-hand${act ? ' act' : ''}"><div class="bj-cards">${h.cards.map((c, i) => this.card(c, `${hi}.${i}`)).join('')}</div>
          <div><span class="bj-total${h.bust ? ' bust' : ''}">${this.totalText(h.cards)}</span> <span class="bj-chip">${esc(String(h.bet))}</span></div>${res}</div>`;
      }).join('');
    } else hands = `<div class="bj-hand"><div class="bj-cards" style="min-height:calc(var(--cw)*1.4)"></div><span class="bj-chip">${esc(String(this.bet))}</span></div>`;
    const left = this.shoe.left, all = 52 * DECKS;
    const shoe = `<div class="bj-shoe">Shoe <div class="bar"><i style="width:${(left / all * 100).toFixed(1)}%"></i><u style="left:${(CUT_REMAINING / all * 100).toFixed(1)}%"></u></div> ${left} cards &middot; cut card at ${CUT_REMAINING}</div>`;
    // controls
    let ctl = '';
    if (!r || r.phase === 'done') {
      const busy = this.revealing;
      ctl = `<div class="bj-chips">${CHIPS.map((c) => `<button class="rl-chip c${c}" data-a="chip" data-v="${c}" ${busy || c > ctx.limits.max ? 'disabled' : ''} aria-label="Add ${c} to the bet">+${c}</button>`).join('')}</div>
        <div class="cg-bar"><button class="cg-btn alt" data-a="clear" ${busy ? 'disabled' : ''}>Min</button><button class="cg-btn alt" data-a="half" ${busy ? 'disabled' : ''}>&frac12;</button><button class="cg-btn alt" data-a="dbl" ${busy ? 'disabled' : ''}>x2</button>
        <div class="cg-stat"><small>Bet</small><b>${$(this.bet)}</b></div>
        <button class="cg-btn big" data-a="deal" ${busy ? 'disabled' : ''}>${r ? 'Deal again' : 'Deal'}</button></div>`;
    } else if (r.phase === 'insurance') {
      ctl = `<div class="cg-bar"><button class="cg-btn" data-a="ins" data-v="1" ${ctx.cash() < r.insuranceCost() ? 'disabled' : ''}>Insurance ${$(r.insuranceCost())} <span class="cg-key">Y</span></button><button class="cg-btn alt" data-a="ins" data-v="0">No thanks <span class="cg-key">N</span></button></div>`;
    } else {
      const can = ctx.cash() >= r.extra();
      ctl = `<div class="cg-bar"><button class="cg-btn" data-a="hit">Hit <span class="cg-key">H</span></button><button class="cg-btn" data-a="stand">Stand <span class="cg-key">S</span></button>
        <button class="cg-btn" data-a="double" ${r.canDouble() && can ? '' : 'disabled'}>Double <span class="cg-key">D</span></button>
        <button class="cg-btn" data-a="split" ${r.canSplit() && can ? '' : 'disabled'}>Split <span class="cg-key">P</span></button>
        <button class="cg-btn alt" data-a="hint">Hint</button></div>`;
    }
    this.root.innerHTML = `<div class="bj-felt">
      <div class="bj-tag">${dTag}</div><div class="bj-row">${dealer}</div>
      ${shoe}
      <div class="bj-tag">You</div><div class="bj-row">${hands}</div></div>
      <div class="bj-hint">${esc(this.hint)}</div>
      <div class="cg-msg ${this.msgCls}">${esc(this.msg)}</div>
      ${ctl}
      <div class="cg-fine">Dealer stands on all 17s &middot; blackjack pays 3:2 (odd bets round down) &middot; double any two cards &middot; split to 4 hands &middot; no surrender &middot; <span class="cg-key">Space</span> deal</div>`;
    this.fresh.clear();
  }
}

export const blackjackGame = new Blackjack();
