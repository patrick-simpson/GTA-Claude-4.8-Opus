// American roulette (casino unit 4): the full layout is tappable (straight, split, street, corner, five number, line, dozens,
// columns, even-money bets), chips from $1 to $500, several bets a spin, a canvas wheel and a history strip. Maths in rouletteMath.ts.
import '../../ui/casinoGames.css';
import type { CasinoCtx, CasinoGame } from '../casinoFloor';
import {
  DOUBLE_ZERO, FIVE_NUMBER, KIND_NAME, PAYS, WHEEL_ORDER, makeBet, numAt, outsideBet, pocketColor, pocketName, settle, spinPocket,
  type RouletteBet,
} from './rouletteMath';
import { $, Anim, Timers, easeOut, esc, whyNot } from './common';

const CHIPS = [1, 5, 25, 100, 500];
const CHIP_CLS: Record<number, string> = { 1: 'c1', 5: 'c5', 25: 'c25', 100: 'c100', 500: 'c500' };

interface Spot { key: string; bet: RouletteBet; u: number; v: number; kind: 'cell' | 'hot'; label: string; w?: number; h?: number }

/** Every place on the layout a chip can go, in layout units: u along the 14-wide length (0 zeros, 1..12 numbers, 13 column bets), v across (0..2 number rows, 3 dozens, 4 even-money). */
const SPOTS: Spot[] = (() => {
  const out: Spot[] = [];
  const add = (bet: RouletteBet, u: number, v: number, kind: 'cell' | 'hot', label: string, w?: number, h?: number): void => { out.push({ key: bet.key, bet, u, v, kind, label, w, h }); };
  add(makeBet('straight', [DOUBLE_ZERO]), 0.5, 0.75, 'cell', '00', 1, 1.5);
  add(makeBet('straight', [0]), 0.5, 2.25, 'cell', '0', 1, 1.5);
  for (let c = 0; c < 12; c++) for (let r = 0; r < 3; r++) { const n = numAt(c, r); add(makeBet('straight', [n]), c + 1.5, r + 0.5, 'cell', String(n), 1, 1); }
  for (let i = 1; i <= 3; i++) add(outsideBet('dozen', i), 1 + (i - 1) * 4 + 2, 3.5, 'cell', ['1st 12', '2nd 12', '3rd 12'][i - 1], 4, 1);
  for (let r = 0; r < 3; r++) add(outsideBet('column', r === 0 ? 3 : r === 1 ? 2 : 1), 13.5, r + 0.5, 'cell', '2:1', 1, 1);
  (['low', 'even', 'red', 'black', 'odd', 'high'] as const).forEach((k, i) => add(outsideBet(k), 2 + i * 2, 4.5, 'cell', KIND_NAME[k], 2, 1));
  // inside combinations
  for (let c = 0; c < 12; c++) {
    for (let r = 0; r < 2; r++) add(makeBet('split', [numAt(c, r), numAt(c, r + 1)]), c + 1.5, r + 1, 'hot', 'split');
    if (c < 11) {
      for (let r = 0; r < 3; r++) add(makeBet('split', [numAt(c, r), numAt(c + 1, r)]), c + 2, r + 0.5, 'hot', 'split');
      for (let r = 0; r < 2; r++) add(makeBet('corner', [numAt(c, r), numAt(c + 1, r), numAt(c, r + 1), numAt(c + 1, r + 1)]), c + 2, r + 1, 'hot', 'corner');
      add(makeBet('line', [0, 1, 2].flatMap((r) => [numAt(c, r), numAt(c + 1, r)])), c + 2, 3, 'hot', 'line');
    }
    add(makeBet('street', [numAt(c, 0), numAt(c, 1), numAt(c, 2)]), c + 1.5, 3, 'hot', 'street');
  }
  add(makeBet('split', [0, DOUBLE_ZERO]), 0.5, 1.5, 'hot', 'split');
  add(makeBet('split', [0, 1]), 1, 2.5, 'hot', 'split');
  add(makeBet('split', [DOUBLE_ZERO, 3]), 1, 0.5, 'hot', 'split');
  add(makeBet('trio', [0, DOUBLE_ZERO, 2]), 1, 1.5, 'hot', 'trio');
  add(FIVE_NUMBER, 1, 3, 'hot', 'five');
  return out;
})();
const SPOT_BY_KEY = new Map(SPOTS.map((s) => [s.key, s]));

const WHEEL_SEG = (Math.PI * 2) / WHEEL_ORDER.length;
const pocketAngle = (n: number): number => (WHEEL_ORDER.indexOf(n) + 0.5) * WHEEL_SEG - Math.PI / 2;

class Roulette implements CasinoGame {
  readonly kind = 'roulette' as const;
  readonly title = 'Roulette';
  private ctx!: CasinoCtx;
  private root!: HTMLElement;
  private main!: HTMLElement;
  private over!: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private t = new Timers();
  private anim = new Anim();
  private chip = 5;
  private bets = new Map<string, { bet: RouletteBet; amount: number }>();
  private undoStack: { key: string; amount: number }[] = [];
  private lastBets: { bet: RouletteBet; amount: number }[] = [];
  private history: number[] = [];
  private spinning = false;
  private pending: { pocket: number; stake: number; back: number } | null = null;
  private msg = '';
  private msgCls = '';
  private buf = '';
  private bufT = 0;
  private w0 = 0;
  private onResize = (): void => { if (!this.spinning) this.draw(); };

  open(panel: HTMLElement, ctx: CasinoCtx): void {
    this.ctx = ctx;
    this.bets.clear(); this.undoStack = []; this.spinning = false; this.pending = null; this.buf = '';
    this.msg = 'Pick a chip, tap the layout to bet, then spin. American wheel: 0 and 00.'; this.msgCls = '';
    panel.innerHTML = `<div class="cg rl"><div class="rl-main"></div><div class="rl-over" hidden><div class="rl-ov-in"><canvas width="560" height="560"></canvas><div class="rl-res"></div><button class="cg-btn" data-a="close-over">Continue</button></div></div></div>`;
    this.root = panel.firstElementChild as HTMLElement;
    this.main = this.root.querySelector('.rl-main') as HTMLElement;
    this.over = this.root.querySelector('.rl-over') as HTMLElement;
    this.canvas = this.root.querySelector('canvas') as HTMLCanvasElement;
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
      if (b && !(b as HTMLButtonElement).disabled) this.act(b.dataset.a as string, b.dataset.v ?? '');
    });
    addEventListener('resize', this.onResize);
    this.drawWheel(0, 0, 1, -1);
    this.draw();
  }

  close(): void {
    removeEventListener('resize', this.onResize);
    // Stood up mid-spin: the ball has already landed, so pay out at once.
    if (this.spinning) this.anim.cancel(true);
    this.anim.cancel(false);
    // Chips still on the layout (never spun) go back to her.
    this.refundAll();
    this.t.clearAll();
  }

  key(e: KeyboardEvent): boolean {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return false;
    const c = e.code;
    if (this.spinning) { if (c === 'Space' || c === 'Enter') { this.anim.cancel(true); return true; } return false; }
    if (!this.over.hidden && (c === 'Space' || c === 'Enter')) { this.over.hidden = true; return true; }
    const onBtn = !!(e.target as HTMLElement)?.closest?.('button');
    if (c === 'Space' || c === 'Enter') { if (onBtn) return false; this.act('spin'); return true; }
    if (/^(Digit|Numpad)\d$/.test(c)) { this.typeDigit(c.slice(-1)); return true; }
    const outside: Record<string, string> = { KeyR: 'red', KeyB: 'black', KeyU: 'odd', KeyE: 'even', Minus: 'low', Equal: 'high' };
    if (outside[c]) { this.place(outsideBet(outside[c] as 'red')); return true; }
    if (c === 'KeyD') { this.place(makeBet('straight', [DOUBLE_ZERO])); return true; }
    if (c === 'KeyC') { this.act('clear'); return true; }
    if (c === 'KeyA') { this.act('rebet'); return true; }
    if (c === 'Backspace') { this.act('undo'); return true; }
    if (c === 'ArrowUp' || c === 'ArrowRight') { this.act('chip', String(CHIPS[Math.min(CHIPS.length - 1, CHIPS.indexOf(this.chip) + 1)])); return true; }
    if (c === 'ArrowDown' || c === 'ArrowLeft') { this.act('chip', String(CHIPS[Math.max(0, CHIPS.indexOf(this.chip) - 1)])); return true; }
    return false;
  }

  private typeDigit(d: string): void {
    this.t.clear(this.bufT);
    this.buf += d;
    if (this.buf.length >= 2 || Number(this.buf) > 3) this.commitBuf();
    else this.bufT = this.t.after(700, () => this.commitBuf());
    this.msg = this.buf ? `Number ${this.buf}...` : this.msg; this.msgCls = '';
    this.paintMsg();
  }
  private commitBuf(): void {
    const n = Number(this.buf); this.buf = '';
    this.t.clear(this.bufT);
    if (n >= 0 && n <= 36) this.place(makeBet('straight', [n]));
  }

  private total(): number { let s = 0; for (const b of this.bets.values()) s += b.amount; return s; }

  private act(a: string, v = ''): void {
    if (a === 'close-over') { this.over.hidden = true; return; }
    if (this.spinning) return;
    if (a === 'spot') { const s = SPOT_BY_KEY.get(v); if (s) this.place(s.bet); return; }
    if (a === 'chip') { this.chip = Number(v); this.draw(); return; }
    if (a === 'clear') { this.refundAll(); this.msg = 'Chips back in your hand.'; this.msgCls = ''; this.draw(); return; }
    if (a === 'undo') { this.undo(); return; }
    if (a === 'rebet') { this.rebet(); return; }
    if (a === 'spin') this.spin();
  }

  /** Put the selected chip on a bet. The stake leaves her cash now; it comes back if she clears or stands up before the spin. */
  private place(bet: RouletteBet): void {
    if (this.spinning) return;
    const chip = this.chip, ctx = this.ctx;
    const why = whyNot(ctx, this.total(), chip);
    if (why) { this.msg = why; this.msgCls = 'lose'; this.draw(); return; }
    if (!ctx.pay(-chip, 'roulette bet')) return;
    const cur = this.bets.get(bet.key);
    if (cur) cur.amount += chip; else this.bets.set(bet.key, { bet, amount: chip });
    this.undoStack.push({ key: bet.key, amount: chip });
    this.msg = `${chip > 0 ? $(chip) : ''} on ${this.describe(bet)}: pays ${PAYS[bet.kind]} to 1.`; this.msgCls = '';
    this.draw();
  }
  private describe(b: RouletteBet): string {
    if (b.kind === 'straight') return pocketName(b.nums[0]);
    if (['split', 'street', 'trio', 'corner', 'line'].includes(b.kind)) return `${KIND_NAME[b.kind].toLowerCase()} ${b.nums.map(pocketName).join('-')}`;
    if (b.kind === 'dozen') return `the ${['1st', '2nd', '3rd'][Math.floor((b.nums[0] - 1) / 12)]} dozen`;
    if (b.kind === 'column') return 'a column';
    return KIND_NAME[b.kind].toLowerCase();
  }
  private undo(): void {
    const u = this.undoStack.pop();
    if (!u) return;
    const cur = this.bets.get(u.key);
    if (cur) { cur.amount -= u.amount; if (cur.amount <= 0) this.bets.delete(u.key); this.ctx.pay(u.amount, 'roulette chip taken back'); }
    this.draw();
  }
  private refundAll(): void {
    const t = this.total();
    if (t > 0) this.ctx.pay(t, 'roulette chips taken back');
    this.bets.clear(); this.undoStack = [];
    if (this.root) this.draw();
  }
  private rebet(): void {
    if (!this.lastBets.length) { this.msg = 'Nothing to repeat yet.'; this.msgCls = ''; this.draw(); return; }
    this.refundAll();
    let put = 0;
    for (const lb of this.lastBets) {
      const why = whyNot(this.ctx, this.total(), lb.amount);
      if (why || !this.ctx.pay(-lb.amount, 'roulette bet')) { this.msg = 'Could not repeat all of it: ' + (why || 'out of cash.'); this.msgCls = 'lose'; continue; }
      this.bets.set(lb.bet.key, { bet: lb.bet, amount: lb.amount }); this.undoStack.push({ key: lb.bet.key, amount: lb.amount }); put += lb.amount;
    }
    if (put) { this.msg = `Same bets again: ${$(put)} down.`; this.msgCls = ''; }
    this.draw();
  }

  private spin(): void {
    const stake = this.total();
    if (stake < this.ctx.limits.min) { this.msg = 'Put a chip on the layout first.'; this.msgCls = 'lose'; this.draw(); return; }
    const ctx = this.ctx;
    const pocket = spinPocket(ctx.rng);
    const back = settle([...this.bets.values()], pocket);
    this.lastBets = [...this.bets.values()].map((b) => ({ bet: b.bet, amount: b.amount }));
    this.pending = { pocket, stake, back };
    this.spinning = true;
    this.msg = 'No more bets...'; this.msgCls = '';
    this.draw();
    const rev = (ctx.rng() < 0.5 ? -1 : 1);
    const turns = 6 + Math.floor(ctx.rng() * 3);
    const w0 = ctx.rng() * Math.PI * 2;
    this.over.hidden = false;
    (this.over.querySelector('.rl-res') as HTMLElement).textContent = 'Ball is rolling...';
    const T = 4600;
    const wheelAt = (p: number): number => w0 + rev * 2.2 * easeOut(p) * 1.4;
    this.anim.run(T, (p) => {
      const wa = wheelAt(p), end = wheelAt(1) + pocketAngle(pocket);
      const ba = end - rev * turns * Math.PI * 2 * (1 - easeOut(p));
      // The ball rides the rim, drops, hops a few times off the frets (smaller each time) and settles in the pocket.
      const q = p < 0.62 ? 0 : (p - 0.62) / 0.38;
      const r = p < 0.62 ? 1 : 1 - easeOut(q) * 0.25 + Math.abs(Math.sin(q * Math.PI * 4.5)) * 0.07 * (1 - q) * (1 - q);
      this.drawWheel(wa, ba, r, p >= 1 ? pocket : -1);
    }, () => this.finish());
  }

  private finish(): void {
    const pd = this.pending;
    if (!pd) return;
    this.pending = null; this.spinning = false;
    const ctx = this.ctx;
    if (pd.back > 0) ctx.pay(pd.back, 'roulette win');
    const col = pocketColor(pd.pocket);
    this.history.unshift(pd.pocket); if (this.history.length > 14) this.history.pop();
    this.bets.clear(); this.undoStack = [];
    const net = pd.back - pd.stake;
    ctx.report(net, `Roulette: ${pocketName(pd.pocket)} ${col}`);
    this.msg = pd.back > 0 ? `${pocketName(pd.pocket)} ${col}. You win ${$(pd.back - pd.stake > 0 ? pd.back - pd.stake : 0)}${net <= 0 ? ' back (a loss overall)' : ''}.` : `${pocketName(pd.pocket)} ${col}. No win.`;
    if (pd.back > 0 && net <= 0) this.msg = `${pocketName(pd.pocket)} ${col}. You got ${$(pd.back)} back on ${$(pd.stake)}.`;
    this.msgCls = net > 0 ? 'win' : 'lose';
    const res = this.over.querySelector('.rl-res') as HTMLElement | null;
    if (res) res.innerHTML = `<b class="rl-num ${col}">${pocketName(pd.pocket)}</b> ${col}<br>${net > 0 ? `You win ${$(net)}` : net === 0 ? 'Even' : `You lose ${$(-net)}`}`;
    (this.over.querySelector('button') as HTMLElement).style.visibility = 'visible';
    this.drawWheel(this.w0, 0, 0.75, pd.pocket);
    this.draw();
    // Out of the way after a moment (tap Continue to skip).
    this.t.after(3200, () => { if (!this.spinning) this.over.hidden = true; });
  }

  private paintMsg(): void { const m = this.main.querySelector('.cg-msg'); if (m) { m.textContent = this.msg; m.className = 'cg-msg ' + this.msgCls; } }

  private draw(): void {
    const ctx = this.ctx;
    const vert = innerWidth < 560 && innerHeight > innerWidth;
    const W = vert ? 5 : 14, H = vert ? 14 : 5;
    const pos = (u: number, v: number): [number, number] => (vert ? [v / 5, u / 14] : [u / 14, v / 5]);
    const pct = (x: number): string => (x * 100).toFixed(3) + '%';
    let cells = '', hots = '', chips = '';
    for (const s of SPOTS) {
      const [x, y] = pos(s.u, s.v);
      if (s.kind === 'cell') {
        const w = vert ? (s.h ?? 1) / 5 : (s.w ?? 1) / 14, h = vert ? (s.w ?? 1) / 14 : (s.h ?? 1) / 5;
        const n = s.bet.kind === 'straight' ? s.bet.nums[0] : -1;
        const col = n >= 0 ? pocketColor(n) : s.bet.kind === 'red' ? 'red' : s.bet.kind === 'black' ? 'black' : '';
        cells += `<button class="rl-cell ${col}${s.bet.kind === 'dozen' || s.bet.kind === 'column' || n < 0 ? ' out' : ''}" data-a="spot" data-v="${s.key}" style="left:${pct(x - w / 2)};top:${pct(y - h / 2)};width:${pct(w)};height:${pct(h)}" aria-label="${esc(KIND_NAME[s.bet.kind])} ${esc(s.label)}, pays ${PAYS[s.bet.kind]} to 1"><span>${n >= 0 || s.bet.kind === 'dozen' || s.bet.kind === 'column' ? esc(s.label) : s.bet.kind === 'red' || s.bet.kind === 'black' ? '&#9670;' : esc(s.label)}</span></button>`;
      } else {
        hots += `<button class="rl-hs" data-a="spot" data-v="${s.key}" style="left:${pct(x)};top:${pct(y)}" aria-label="${esc(KIND_NAME[s.bet.kind])} ${s.bet.nums.map(pocketName).join('-')}, pays ${PAYS[s.bet.kind]} to 1" title="${esc(KIND_NAME[s.bet.kind])} ${s.bet.nums.map(pocketName).join('-')} (${PAYS[s.bet.kind]}:1)"></button>`;
      }
    }
    for (const b of this.bets.values()) {
      const s = SPOT_BY_KEY.get(b.bet.key); if (!s) continue;
      const [x, y] = pos(s.u, s.v);
      const cls = b.amount >= 500 ? 'c500' : b.amount >= 100 ? 'c100' : b.amount >= 25 ? 'c25' : b.amount >= 5 ? 'c5' : 'c1';
      chips += `<span class="rl-stack ${cls}" style="left:${pct(x)};top:${pct(y)}">${b.amount >= 1000 ? Math.round(b.amount / 100) / 10 + 'k' : b.amount}</span>`;
    }
    const hist = this.history.map((n) => `<i class="rl-h ${pocketColor(n)}">${pocketName(n)}</i>`).join('') || '<small>No spins yet</small>';
    const chipBtns = CHIPS.filter((c) => c <= ctx.limits.max).map((c) => `<button class="rl-chip ${CHIP_CLS[c]}${c === this.chip ? ' on' : ''}" data-a="chip" data-v="${c}" ${this.spinning ? 'disabled' : ''} aria-label="Chip ${$(c)}">${c}</button>`).join('');
    const dis = this.spinning ? 'disabled' : '';
    const total = this.total();
    this.main.innerHTML = `<div class="rl-top"><div class="rl-hist" title="Last numbers">${hist}</div><div class="cg-stat"><small>On the table</small><b>${$(total)}</b></div></div>
      <div class="rl-board${vert ? ' vert' : ''}" style="--W:${W};--H:${H}">${cells}${hots}${chips}</div>
      <div class="cg-msg ${this.msgCls}">${esc(this.msg)}</div>
      <div class="rl-ctl"><div class="rl-chips">${chipBtns}</div>
        <div class="cg-bar"><button class="cg-btn alt" data-a="undo" ${dis}>Undo</button><button class="cg-btn alt" data-a="clear" ${dis}>Clear <span class="cg-key">C</span></button><button class="cg-btn alt" data-a="rebet" ${dis}>Rebet <span class="cg-key">A</span></button><button class="cg-btn big" data-a="spin" ${dis}>Spin</button></div></div>
      <div class="cg-fine">Type a number for a straight-up bet (D = 00) &middot; R red, B black, U odd, E even, - low, = high &middot; <span class="cg-key">Space</span> spin &middot; limits ${$(ctx.limits.min)}-${$(ctx.limits.max)} on the table</div>`;
  }

  private drawWheel(angle: number, ball: number, ballR: number, landed: number): void {
    this.w0 = angle;
    const cv = this.canvas, g = cv.getContext('2d');
    if (!g) return;
    const S = cv.width, cx = S / 2, R = S / 2 - 6, TAU = Math.PI * 2;
    g.clearRect(0, 0, S, S);
    // Wooden bowl rim with a brass lip and a soft shadow under it.
    g.save(); g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = S * 0.03; g.shadowOffsetY = S * 0.01;
    const wood = g.createRadialGradient(cx - R * 0.3, cx - R * 0.4, R * 0.2, cx, cx, R);
    wood.addColorStop(0, '#8a5328'); wood.addColorStop(0.7, '#5a3016'); wood.addColorStop(1, '#2b1508');
    g.fillStyle = wood; g.beginPath(); g.arc(cx, cx, R, 0, TAU); g.fill(); g.restore();
    for (let k = 0; k < 40; k++) { // grain rings
      g.strokeStyle = `rgba(30,12,2,${0.08 + (k % 3) * 0.04})`; g.lineWidth = 1;
      g.beginPath(); g.arc(cx, cx, R * (0.9 + (k / 40) * 0.1), 0, TAU); g.stroke();
    }
    const lip = g.createLinearGradient(0, 0, S, S); lip.addColorStop(0, '#fff1b8'); lip.addColorStop(0.45, '#c9a23a'); lip.addColorStop(1, '#6e5310');
    g.strokeStyle = lip; g.lineWidth = S * 0.012; g.beginPath(); g.arc(cx, cx, R - S * 0.006, 0, TAU); g.stroke();
    // The ball track: a dark sloped ring, lit from the top left.
    const track = g.createRadialGradient(cx, cx, R * 0.86, cx, cx, R * 0.97);
    track.addColorStop(0, '#1b120b'); track.addColorStop(0.6, '#3d2a1a'); track.addColorStop(1, '#120a05');
    g.fillStyle = track; g.beginPath(); g.arc(cx, cx, R * 0.97, 0, TAU); g.arc(cx, cx, R * 0.86, 0, TAU, true); g.fill();
    // Eight brass deflectors on the track.
    for (let k = 0; k < 8; k++) {
      const a = k * TAU / 8 + Math.PI / 8, rr = R * 0.915;
      g.save(); g.translate(cx + Math.cos(a) * rr, cx + Math.sin(a) * rr); g.rotate(a + (k % 2 ? 0 : Math.PI / 2));
      g.fillStyle = '#d8b24c'; g.fillRect(-S * 0.012, -S * 0.005, S * 0.024, S * 0.01); g.restore();
    }
    // Pockets, with a little depth.
    const rOut = R * 0.86, rIn = R * 0.6;
    for (let i = 0; i < WHEEL_ORDER.length; i++) {
      const n = WHEEL_ORDER[i], a0 = angle + i * WHEEL_SEG - Math.PI / 2, a1 = a0 + WHEEL_SEG;
      g.fillStyle = { red: '#b3141b', black: '#161616', green: '#0b7a3b' }[pocketColor(n)];
      g.beginPath(); g.arc(cx, cx, rOut, a0, a1); g.arc(cx, cx, rIn, a1, a0, true); g.closePath(); g.fill();
      g.save(); g.translate(cx, cx); g.rotate((a0 + a1) / 2 + Math.PI / 2); g.fillStyle = '#fff'; g.font = `800 ${Math.round(S * 0.043)}px 'Big Shoulders Display', Arial, sans-serif`; g.textAlign = 'center'; g.fillText(pocketName(n), 0, -rOut + S * 0.052); g.restore();
    }
    // Inner pocket band (where the ball sits) is darker, then the silver frets.
    const band = g.createRadialGradient(cx, cx, rIn, cx, cx, rOut);
    band.addColorStop(0, 'rgba(0,0,0,0.55)'); band.addColorStop(0.42, 'rgba(0,0,0,0.25)'); band.addColorStop(0.43, 'rgba(0,0,0,0)'); band.addColorStop(1, 'rgba(255,255,255,0.08)');
    g.fillStyle = band; g.beginPath(); g.arc(cx, cx, rOut, 0, TAU); g.arc(cx, cx, rIn, 0, TAU, true); g.fill();
    g.strokeStyle = '#e8e2cf'; g.lineWidth = 1.4;
    for (let i = 0; i < WHEEL_ORDER.length; i++) {
      const a = angle + i * WHEEL_SEG - Math.PI / 2;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * rIn, cx + Math.sin(a) * rIn); g.lineTo(cx + Math.cos(a) * rOut, cx + Math.sin(a) * rOut); g.stroke();
    }
    g.lineWidth = 2; g.beginPath(); g.arc(cx, cx, rOut, 0, TAU); g.stroke(); g.beginPath(); g.arc(cx, cx, rIn, 0, TAU); g.stroke();
    // The cone and the brass turret with its four-arm handle (it turns with the wheel).
    const cone = g.createRadialGradient(cx - rIn * 0.3, cx - rIn * 0.35, rIn * 0.05, cx, cx, rIn);
    cone.addColorStop(0, '#a5682f'); cone.addColorStop(1, '#40220c');
    g.fillStyle = cone; g.beginPath(); g.arc(cx, cx, rIn, 0, TAU); g.fill();
    const brass = g.createRadialGradient(cx - rIn * 0.12, cx - rIn * 0.15, 2, cx, cx, rIn * 0.36);
    brass.addColorStop(0, '#fff4c2'); brass.addColorStop(0.5, '#d4a93a'); brass.addColorStop(1, '#7a5a12');
    g.fillStyle = brass;
    for (let k = 0; k < 4; k++) {
      const a = angle + k * Math.PI / 2;
      g.save(); g.translate(cx, cx); g.rotate(a);
      g.fillRect(-S * 0.009, 0, S * 0.018, rIn * 0.72);
      g.beginPath(); g.arc(0, rIn * 0.75, S * 0.02, 0, TAU); g.fill(); g.restore();
    }
    g.beginPath(); g.arc(cx, cx, rIn * 0.24, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.65)'; g.beginPath(); g.arc(cx - rIn * 0.07, cx - rIn * 0.08, rIn * 0.06, 0, TAU); g.fill();
    if (landed >= 0) {
      const i = WHEEL_ORDER.indexOf(landed), a0 = angle + i * WHEEL_SEG - Math.PI / 2;
      g.save(); g.shadowColor = '#ffd54a'; g.shadowBlur = S * 0.03;
      g.strokeStyle = '#ffd54a'; g.lineWidth = 5; g.beginPath(); g.arc(cx, cx, rOut + 2, a0, a0 + WHEEL_SEG); g.stroke(); g.restore();
    }
    if (landed >= 0 || ball !== 0) {
      const fa = landed >= 0 ? angle + pocketAngle(landed) : ball, rr = R * 0.93 * ballR;
      const bx = cx + Math.cos(fa) * rr, by = cx + Math.sin(fa) * rr, br = S * 0.021;
      g.save(); g.shadowColor = 'rgba(0,0,0,0.8)'; g.shadowBlur = 6; g.shadowOffsetY = 2;
      const ivory = g.createRadialGradient(bx - br * 0.35, by - br * 0.4, br * 0.1, bx, by, br);
      ivory.addColorStop(0, '#ffffff'); ivory.addColorStop(0.6, '#ece8dc'); ivory.addColorStop(1, '#9a958a');
      g.fillStyle = ivory; g.beginPath(); g.arc(bx, by, br, 0, TAU); g.fill(); g.restore();
    }
    // Glass sheen over everything.
    const sheen = g.createLinearGradient(0, 0, S * 0.7, S * 0.7);
    sheen.addColorStop(0, 'rgba(255,255,255,0.10)'); sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
    g.fillStyle = sheen; g.beginPath(); g.arc(cx, cx, R, 0, TAU); g.fill();
  }
}

export const rouletteGame = new Roulette();
