// Keno (casino unit 4): 80 numbers, 20 drawn, pick 1 to 10 spots, quick pick, the draw revealed ball by ball. Maths in kenoMath.ts.
import '../../ui/casinoGames.css';
import type { CasinoCtx, CasinoGame } from '../casinoFloor';
import { DRAWN, MAX_SPOTS, NUMBERS, PAYTABLE, countHits, drawNumbers, payMultiple, quickPick, settle } from './kenoMath';
import { $, Timers, esc } from './common';

const CHIPS = [1, 5, 25, 100, 500];

class Keno implements CasinoGame {
  readonly kind = 'keno' as const;
  readonly title = 'Keno';
  private ctx!: CasinoCtx;
  private root!: HTMLElement;
  private t = new Timers();
  private picks: number[] = [];
  private bet = 5;
  private drawn: number[] = [];
  private shown = 0;
  private busy = false;
  private stake = 0;
  private hitsNow = -1;
  private msg = '';
  private msgCls = '';
  private buf = '';
  private bufT = 0;

  open(panel: HTMLElement, ctx: CasinoCtx): void {
    this.ctx = ctx;
    this.drawn = []; this.shown = 0; this.busy = false; this.hitsNow = -1; this.buf = '';
    this.bet = Math.min(this.bet, ctx.limits.max);
    this.msg = `Pick 1 to ${MAX_SPOTS} numbers, or Quick pick. Twenty of the 80 are drawn.`; this.msgCls = '';
    panel.innerHTML = '<div class="cg kn"></div>';
    this.root = panel.firstElementChild as HTMLElement;
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
      if (b && !(b as HTMLButtonElement).disabled) this.act(b.dataset.a as string, Number(b.dataset.v ?? 0));
    });
    this.draw();
  }

  close(): void {
    if (this.busy) this.finish();
    this.t.clearAll();
  }

  key(e: KeyboardEvent): boolean {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return false;
    const c = e.code, onBtn = !!(e.target as HTMLElement)?.closest?.('button');
    if (c === 'Space' || c === 'Enter') { if (onBtn && !this.busy) return false; this.act('play'); return true; }
    if (this.busy) return false;
    if (/^(Digit|Numpad)\d$/.test(c)) {
      this.t.clear(this.bufT); this.buf += c.slice(-1);
      if (this.buf.length >= 2 || Number(this.buf) > 8) this.commitBuf(); else this.bufT = this.t.after(700, () => this.commitBuf());
      return true;
    }
    if (c === 'KeyQ') { this.act('quick', this.picks.length || 5); return true; }
    if (c === 'KeyC') { this.act('clear'); return true; }
    if (c === 'ArrowUp' || c === 'ArrowRight') { this.act('bet', CHIPS[Math.min(CHIPS.length - 1, CHIPS.indexOf(this.bet) + 1)] ?? this.bet); return true; }
    if (c === 'ArrowDown' || c === 'ArrowLeft') { this.act('bet', CHIPS[Math.max(0, CHIPS.indexOf(this.bet) - 1)] ?? this.bet); return true; }
    return false;
  }
  private commitBuf(): void {
    const n = Number(this.buf); this.buf = ''; this.t.clear(this.bufT);
    if (n >= 1 && n <= NUMBERS) this.act('num', n);
  }

  private act(a: string, v = 0): void {
    if (a === 'play') { if (this.busy) this.skip(); else this.play(); return; }
    if (this.busy) return;
    if (a === 'num') {
      const i = this.picks.indexOf(v);
      if (i >= 0) this.picks.splice(i, 1);
      else if (this.picks.length >= MAX_SPOTS) { this.msg = `At most ${MAX_SPOTS} spots.`; this.msgCls = 'lose'; this.draw(); return; } else this.picks.push(v);
      this.picks.sort((x, y) => x - y); this.clearResult(); this.draw(); return;
    }
    if (a === 'quick') { this.picks = quickPick(Math.max(1, Math.min(MAX_SPOTS, v)), this.ctx.rng); this.clearResult(); this.msg = `Quick pick: ${this.picks.length} spots.`; this.msgCls = ''; this.draw(); return; }
    if (a === 'clear') { this.picks = []; this.clearResult(); this.msg = 'Card cleared.'; this.msgCls = ''; this.draw(); return; }
    if (a === 'bet') { this.bet = Math.max(this.ctx.limits.min, Math.min(this.ctx.limits.max, v)); this.draw(); }
  }
  private clearResult(): void { this.drawn = []; this.shown = 0; this.hitsNow = -1; }

  private play(): void {
    const ctx = this.ctx;
    if (!this.picks.length) { this.msg = 'Pick at least one number.'; this.msgCls = 'lose'; this.draw(); return; }
    const stake = this.bet;
    if (stake < ctx.limits.min || stake > ctx.limits.max) { this.msg = `Bets run ${$(ctx.limits.min)} to ${$(ctx.limits.max)}.`; this.msgCls = 'lose'; this.draw(); return; }
    if (ctx.cash() < stake) { this.msg = `You have ${$(ctx.cash())}: use a smaller bet.`; this.msgCls = 'lose'; this.draw(); return; }
    if (!ctx.pay(-stake, 'keno bet')) return;
    this.stake = stake;
    this.drawn = drawNumbers(ctx.rng); this.shown = 0; this.busy = true; this.hitsNow = 0;
    this.msg = 'And the numbers are...'; this.msgCls = '';
    this.draw();
    this.tick();
  }
  private tick(): void {
    this.t.after(150, () => {
      this.shown++;
      this.hitsNow = countHits(this.picks, this.drawn.slice(0, this.shown));
      this.paintBoard();
      if (this.shown >= DRAWN) this.t.after(350, () => this.finish()); else this.tick();
    });
  }
  private skip(): void { this.t.clearAll(); this.finish(); }

  private finish(): void {
    if (!this.busy) return;
    this.busy = false; this.shown = DRAWN; this.t.clearAll();
    const ctx = this.ctx;
    const hits = countHits(this.picks, this.drawn); this.hitsNow = hits;
    const back = settle(this.picks, this.drawn, this.stake);
    if (back > 0) ctx.pay(back, 'keno win');
    const net = back - this.stake;
    ctx.report(net, `Keno: ${hits} of ${this.picks.length}`);
    this.msg = back > 0 ? `${hits} of ${this.picks.length} hit: you win ${$(back)} (${payMultiple(this.picks.length, hits)} for 1).` : `${hits} of ${this.picks.length} hit. No win.`;
    this.msgCls = back > this.stake ? 'win' : back > 0 ? '' : 'lose';
    this.draw();
  }

  private paintBoard(): void {
    const b = this.root.querySelector('.kn-grid');
    if (b) b.innerHTML = this.gridHtml();
    const h = this.root.querySelector('.kn-hits');
    if (h) h.innerHTML = this.hitsHtml();
    const pt = this.root.querySelector('.kn-pt');
    if (pt) pt.innerHTML = this.ptHtml();
  }
  private gridHtml(): string {
    const dr = new Set(this.drawn.slice(0, this.shown)), pk = new Set(this.picks);
    let s = '';
    for (let n = 1; n <= NUMBERS; n++) {
      const cls = (pk.has(n) ? ' pick' : '') + (dr.has(n) ? ' drawn' : '') + (pk.has(n) && dr.has(n) ? ' hit' : '');
      s += `<button class="kn-n${cls}" data-a="num" data-v="${n}" ${this.busy ? 'disabled' : ''} aria-label="${n}${pk.has(n) ? ', picked' : ''}${dr.has(n) ? ', drawn' : ''}">${n}</button>`;
    }
    return s;
  }
  private hitsHtml(): string { return this.picks.length ? `<b>${this.hitsNow < 0 ? 0 : this.hitsNow}</b> of ${this.picks.length} hit` : '&nbsp;'; }
  private ptHtml(): string {
    const n = this.picks.length;
    if (!n) return '<small>Pick spots to see what they pay.</small>';
    const t = PAYTABLE[n];
    const ks = Object.keys(t).map(Number).sort((a, b) => b - a);
    return `<table class="kn-t"><tr>${ks.map((k) => `<th class="${k === this.hitsNow ? 'lit' : ''}">${k}</th>`).join('')}</tr><tr>${ks.map((k) => `<td class="${k === this.hitsNow ? 'lit' : ''}">${t[k] * this.bet >= 100000 ? Math.round(t[k] * this.bet / 1000) + 'k' : $(t[k] * this.bet)}</td>`).join('')}</tr></table>`;
  }

  private draw(): void {
    const ctx = this.ctx;
    const dis = this.busy ? 'disabled' : '';
    const chips = CHIPS.filter((c) => c <= ctx.limits.max).map((c) => `<button class="rl-chip c${c}${c === this.bet ? ' on' : ''}" data-a="bet" data-v="${c}" ${dis} aria-label="Bet ${$(c)}">${c}</button>`).join('');
    this.root.innerHTML = `<div class="kn-top"><div class="kn-hits">${this.hitsHtml()}</div><div class="kn-pt">${this.ptHtml()}</div></div>
      <div class="kn-grid">${this.gridHtml()}</div>
      <div class="cg-msg ${this.msgCls}">${esc(this.msg)}</div>
      <div class="rl-ctl"><div class="rl-chips">${chips}</div>
        <div class="cg-bar"><div class="cg-stat"><small>Spots</small><b>${this.picks.length}</b></div>
        <button class="cg-btn alt" data-a="quick" data-v="${this.picks.length || 5}" ${dis}>Quick pick <span class="cg-key">Q</span></button><button class="cg-btn alt" data-a="clear" ${dis}>Clear <span class="cg-key">C</span></button><button class="cg-btn big" data-a="play">${this.busy ? 'Skip' : 'Play ' + $(this.bet)}</button></div></div>
      <div class="cg-fine">Pays are "for 1" at your bet, shown above for your spot count &middot; type a number to pick it &middot; <span class="cg-key">Space</span> play</div>`;
  }
}

export const kenoGame = new Keno();
