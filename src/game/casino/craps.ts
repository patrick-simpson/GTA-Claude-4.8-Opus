// Craps (casino unit 4): pass, don't pass, come, don't come, field, place 4/5/6/8/9/10 and free odds, with a puck and rolling dice.
// Rules are crapsRules.ts (shared with the simulation). Cash goes down when a bet is placed and comes back through the roll.
import '../../ui/casinoGames.css';
import type { CasinoCtx, CasinoGame } from '../casinoFloor';
import { CrapsTable, KIND_NAME, POINTS, oddsMax, oddsUnit, placePay, rollDice, type CrapsBet, type CrapsKind } from './crapsRules';
import { $, Timers, esc, whyNot } from './common';

const CHIPS = [1, 5, 25, 100, 500];
const FACE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const PIPS: number[][] = [[], [5], [3, 7], [3, 5, 7], [1, 3, 7, 9], [1, 3, 5, 7, 9], [1, 3, 4, 6, 7, 9]];

class Craps implements CasinoGame {
  readonly kind = 'craps' as const;
  readonly title = 'Craps';
  private ctx!: CasinoCtx;
  private root!: HTMLElement;
  private t = new Timers();
  private table = new CrapsTable();
  private chip = 5;
  private dice: [number, number] = [0, 0];
  private rolling: [number, number] | null = null;
  private tumble = 0;
  private rolls: number[] = [];
  private staked = 0;
  private back = 0;
  private msg = '';
  private msgCls = '';
  private lines: string[] = [];

  open(panel: HTMLElement, ctx: CasinoCtx): void {
    this.ctx = ctx;
    this.table = new CrapsTable(); this.rolling = null; this.staked = 0; this.back = 0; this.lines = []; this.dice = [0, 0];
    this.msg = 'Pass line before the come-out roll, or pick a side. Then roll.'; this.msgCls = '';
    panel.innerHTML = '<div class="cg cr"></div>';
    this.root = panel.firstElementChild as HTMLElement;
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
      if (b && !(b as HTMLButtonElement).disabled) this.act(b.dataset.a as string, b.dataset.v ?? '');
    });
    this.draw();
  }

  close(): void {
    if (this.rolling) this.finishRoll();
    const t = this.table.clearAll();
    if (t > 0) this.ctx.pay(t, 'craps chips taken back');
    if (this.staked > 0 || this.back > 0) this.ctx.report(this.back + t - this.staked, 'Craps: left the table');
    this.staked = 0; this.back = 0;
    this.t.clearAll();
  }

  key(e: KeyboardEvent): boolean {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return false;
    const c = e.code, onBtn = !!(e.target as HTMLElement)?.closest?.('button');
    if (this.rolling) return c === 'Space' || c === 'Enter';
    if (c === 'Space' || c === 'Enter' || c === 'KeyR') { if (onBtn && c !== 'KeyR') return false; this.act('roll'); return true; }
    const map: Record<string, [string, string]> = {
      KeyP: ['bet', 'pass'], KeyD: ['bet', 'dontpass'], KeyC: ['bet', 'come'], KeyW: ['bet', 'dontcome'], KeyF: ['bet', 'field'],
      Digit4: ['place', '4'], Digit5: ['place', '5'], Digit6: ['place', '6'], Digit8: ['place', '8'], Digit9: ['place', '9'], Digit0: ['place', '10'],
    };
    const m = map[c];
    if (m) { this.act(m[0], m[1]); return true; }
    if (c === 'KeyS') { this.act('oddsall'); return true; }
    if (c === 'Backspace') { this.act('clear'); return true; }
    if (c === 'ArrowUp' || c === 'ArrowRight') { this.act('chip', String(CHIPS[Math.min(CHIPS.length - 1, CHIPS.indexOf(this.chip) + 1)])); return true; }
    if (c === 'ArrowDown' || c === 'ArrowLeft') { this.act('chip', String(CHIPS[Math.max(0, CHIPS.indexOf(this.chip) - 1)])); return true; }
    return false;
  }

  private act(a: string, v = ''): void {
    if (this.rolling) return;
    if (a === 'chip') { this.chip = Number(v); this.draw(); return; }
    if (a === 'bet') { this.bet(v as CrapsKind); return; }
    if (a === 'place') { this.bet('place', Number(v)); return; }
    if (a === 'odds') { this.odds(Number(v)); return; }
    if (a === 'oddsall') { for (const b of this.table.bets) if (this.table.oddsRoom(b) > 0) { this.odds(b.id); break; } return; }
    if (a === 'down') { this.down(Number(v)); return; }
    if (a === 'clear') { const back = this.table.clearRemovable(); if (back > 0) { this.ctx.pay(back, 'craps chips taken back'); this.staked -= back; } this.msg = back > 0 ? `${$(back)} taken down.` : 'Nothing that can come down.'; this.msgCls = ''; this.draw(); return; }
    if (a === 'roll') this.roll();
  }

  private bet(kind: CrapsKind, num = 0): void {
    const tb = this.table, ctx = this.ctx;
    const why0 = tb.whyNot(kind, num);
    if (why0) { this.msg = why0; this.msgCls = 'lose'; this.draw(); return; }
    const stake = tb.stakeFor(kind, num, this.chip);
    const why = whyNot(ctx, tb.total(), stake);
    if (why) { this.msg = why; this.msgCls = 'lose'; this.draw(); return; }
    if (!ctx.pay(-stake, 'craps bet')) return;
    tb.add(kind, stake, num);
    this.staked += stake;
    this.msg = kind === 'place' ? `${$(stake)} placed on ${num}: pays ${num === 4 || num === 10 ? '9 to 5' : num === 5 || num === 9 ? '7 to 5' : '7 to 6'}.` : `${$(stake)} on ${KIND_NAME[kind].toLowerCase()}.`;
    this.msgCls = '';
    this.draw();
  }

  private odds(id: number): void {
    const tb = this.table, b = tb.byId(id);
    if (!b) return;
    const n = tb.oddsNum(b);
    if (!n) { this.msg = 'Odds wait for a point.'; this.msgCls = 'lose'; this.draw(); return; }
    const unit = oddsUnit(n);
    const want = Math.max(this.chip, unit);
    const room = tb.oddsRoom(b);
    const add = Math.min(Math.ceil(want / unit) * unit, Math.floor(room / unit) * unit);
    if (add <= 0) { this.msg = `Odds are full: ${oddsMax(n)}x the flat bet on ${n}.`; this.msgCls = 'lose'; this.draw(); return; }
    const why = whyNot(this.ctx, tb.total(), add);
    if (why) { this.msg = why; this.msgCls = 'lose'; this.draw(); return; }
    if (!this.ctx.pay(-add, 'craps odds')) return;
    tb.addOdds(id, add);
    this.staked += add;
    this.msg = `${$(add)} free odds behind the ${n}: no house edge on odds.`; this.msgCls = '';
    this.draw();
  }

  private down(id: number): void {
    const b = this.table.byId(id);
    if (!b) return;
    const back = this.table.takeDown(id, !this.table.removable(b));
    if (back > 0) { this.ctx.pay(back, 'craps chips taken back'); this.staked -= back; this.msg = `${$(back)} taken down.`; this.msgCls = ''; } else { this.msg = 'That bet is running: it stays until it is decided.'; this.msgCls = 'lose'; }
    this.draw();
  }

  private roll(): void {
    if (this.table.total() <= 0) { this.msg = 'Put a bet down first.'; this.msgCls = 'lose'; this.draw(); return; }
    this.rolling = rollDice(this.ctx.rng);
    this.lines = [];
    this.msg = 'Dice are out...'; this.msgCls = '';
    let n = 0;
    this.tumble = this.t.every(80, () => {
      n++;
      this.dice = [1 + Math.floor(this.ctx.rng() * 6), 1 + Math.floor(this.ctx.rng() * 6)];
      this.paintDice(true);
      if (n >= 11) this.finishRoll();
    });
    this.draw();
  }

  private finishRoll(): void {
    const r = this.rolling;
    if (!r) return;
    this.rolling = null; this.t.clear(this.tumble);
    this.dice = r;
    const total = r[0] + r[1];
    const res = this.table.roll(total);
    this.rolls.unshift(total); if (this.rolls.length > 12) this.rolls.pop();
    if (res.returned > 0) this.ctx.pay(res.returned, 'craps win');
    this.back += res.returned;
    this.lines = res.lines;
    this.msg = `${r[0]} + ${r[1]} = ${total}. ` + (res.pointAfter && res.pointBefore === null ? `The point is ${res.pointAfter}.` : res.roundEnded ? (res.pointBefore ? (total === 7 ? 'Seven out.' : 'Point made!') : 'Come-out decided.') : `Point ${res.pointAfter}: roll again.`);
    this.msgCls = res.returned > 0 ? 'win' : '';
    if (res.roundEnded && (this.staked > 0 || this.back > 0)) {
      const net = this.back - this.staked;
      this.ctx.report(net, `Craps: ${total}${res.pointBefore ? (total === 7 ? ' seven out' : ' point made') : ''}`);
      this.msgCls = net > 0 ? 'win' : net < 0 ? 'lose' : '';
      this.msg += net > 0 ? ` Round: you are up ${$(net)}.` : net < 0 ? ` Round: down ${$(-net)}.` : ' Round: even.';
      // Place bets (and anything else the table keeps) stay on the felt: their stake belongs to the next round's net.
      this.staked = this.table.total(); this.back = 0;
    }
    this.draw();
    this.root.querySelectorAll('.cr-die').forEach((e) => e.classList.add('land'));
  }

  private paintDice(shake: boolean): void {
    const d = this.root.querySelector('.cr-dice');
    if (!d) return;
    // While tumbling, change the faces in place so the tumble animation keeps running smoothly.
    const els = d.querySelectorAll<HTMLElement>('.cr-die.shake');
    if (shake && els.length === 2) {
      els.forEach((e, k) => { const n = this.dice[k] || 5; e.dataset.n = String(n); e.innerHTML = PIPS[n].map((p) => `<i style="grid-area:p${p}"></i>`).join(''); });
      return;
    }
    d.innerHTML = this.diceHtml(shake);
  }
  private diceHtml(shake: boolean): string {
    // Real dice: casino-red cubes with white pips on a 3x3 grid (FACE keeps the glyph for screen readers).
    const f = (n: number, k: number): string => `<span class="cr-die${shake ? ' shake' : ''}" data-n="${n || 5}" role="img" aria-label="${FACE[n || 5]}" style="--k:${k}">${(PIPS[n || 5]).map((p) => `<i style="grid-area:p${p}"></i>`).join('')}</span>`;
    return f(this.dice[0], 0) + f(this.dice[1], 1);
  }

  private amountOn(kind: CrapsKind, num = 0): number {
    let s = 0; for (const b of this.table.bets) if (b.kind === kind && (kind !== 'place' || b.num === num)) s += b.amount; return s;
  }
  private betBtn(kind: CrapsKind, label: string, sub: string, cls = '', num = 0): string {
    const amt = this.amountOn(kind, num);
    const act = kind === 'place' ? `data-a="place" data-v="${num}"` : `data-a="bet" data-v="${kind}"`;
    return `<button class="cr-bet ${cls}${amt ? ' has' : ''}" ${act} ${this.rolling ? 'disabled' : ''}><b>${label}</b><small>${sub}</small>${amt ? `<i class="rl-stack c5">${amt}</i>` : ''}</button>`;
  }
  private rowHtml(b: CrapsBet): string {
    const tb = this.table, n = tb.oddsNum(b);
    const name = b.kind === 'place' ? `Place ${b.num}` : b.kind === 'come' || b.kind === 'dontcome' ? `${KIND_NAME[b.kind]}${b.num ? ' on ' + b.num : ' (waiting)'}` : KIND_NAME[b.kind];
    const room = tb.oddsRoom(b);
    const win = b.kind === 'place' ? ` <small>wins ${$(placePay(b.num, b.amount))}</small>` : '';
    const dis = this.rolling ? 'disabled' : '';
    return `<div class="cr-row"><span>${esc(name)}: <b>${$(b.amount)}</b>${b.odds ? ` + odds <b>${$(b.odds)}</b>` : ''}${win}</span>
      ${n && room > 0 ? `<button class="cg-btn alt" data-a="odds" data-v="${b.id}" ${dis}>Odds +</button>` : ''}
      ${tb.removable(b) || b.odds > 0 ? `<button class="cg-btn alt" data-a="down" data-v="${b.id}" ${dis}>${tb.removable(b) ? 'Take down' : 'Odds off'}</button>` : ''}</div>`;
  }

  private draw(): void {
    const ctx = this.ctx, tb = this.table, p = tb.point;
    const dis = this.rolling ? 'disabled' : '';
    const chipBtns = CHIPS.filter((c) => c <= ctx.limits.max).map((c) => `<button class="rl-chip c${c}${c === this.chip ? ' on' : ''}" data-a="chip" data-v="${c}" ${dis} aria-label="Chip ${$(c)}">${c}</button>`).join('');
    const places = POINTS.map((n) => this.betBtn('place', n === 6 ? 'SIX' : n === 9 ? 'NINE' : String(n), n === 6 || n === 8 ? '7:6' : n === 5 || n === 9 ? '7:5' : '9:5', 'cr-pl' + (p === n ? ' cr-pt' : ''), n)).join('');
    const rows = tb.bets.map((b) => this.rowHtml(b)).join('') || '<div class="cr-row"><small>No bets down.</small></div>';
    const hist = this.rolls.map((n) => `<i class="rl-h ${n === 7 ? 'red' : 'black'}">${n}</i>`).join('') || '<small>No rolls yet</small>';
    this.root.innerHTML = `<div class="cr-top">
        <div class="cr-puck ${p ? 'on' : 'off'}" title="${p ? 'Point ' + p : 'Come-out roll'}"><b>${p ? 'ON' : 'OFF'}</b><small>${p ? 'point ' + p : 'come-out'}</small></div>
        <div class="cr-dice">${this.diceHtml(!!this.rolling)}</div>
        <div class="cr-hist">${hist}</div>
        <div class="cg-stat"><small>On the table</small><b>${$(tb.total())}</b></div></div>
      <div class="cr-felt">
        <div class="cr-places">${places}</div>
        <div class="cr-grid">
          ${this.betBtn('come', 'COME', '1:1', 'cr-come')}${this.betBtn('dontcome', "DON'T COME", '1:1 bar 12', 'cr-dcome')}
          ${this.betBtn('field', 'FIELD', '2 3 4 9 10 11 12: 1:1 &middot; 2 pays 2:1 &middot; 12 pays 3:1', 'cr-field')}
          ${this.betBtn('dontpass', "DON'T PASS", '1:1 bar 12', 'cr-dp')}${this.betBtn('pass', 'PASS LINE', '1:1', 'cr-pass')}
        </div></div>
      <div class="cr-rows">${rows}</div>
      <div class="cg-msg ${this.msgCls}">${esc(this.msg)}</div>
      ${this.lines.length ? `<div class="cr-lines">${this.lines.map(esc).join(' &middot; ')}</div>` : ''}
      <div class="rl-ctl"><div class="rl-chips">${chipBtns}</div>
        <div class="cg-bar"><button class="cg-btn alt" data-a="clear" ${dis}>Take down <span class="cg-key">&#9003;</span></button><button class="cg-btn big" data-a="roll" ${dis}>Roll</button></div></div>
      <div class="cg-fine"><span class="cg-key">P</span> pass &middot; <span class="cg-key">D</span> don't &middot; <span class="cg-key">C</span> come &middot; <span class="cg-key">W</span> don't come &middot; <span class="cg-key">F</span> field &middot; <span class="cg-key">4</span><span class="cg-key">5</span><span class="cg-key">6</span><span class="cg-key">8</span><span class="cg-key">9</span><span class="cg-key">0</span> place &middot; <span class="cg-key">S</span> odds &middot; <span class="cg-key">Space</span> roll &middot; limit ${$(ctx.limits.max)} on the table</div>`;
  }
}

export const crapsGame = new Craps();
