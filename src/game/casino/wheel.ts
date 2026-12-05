// The Big Wheel / Big Six (casino unit 4): 54 segments, bet on any denomination (or the joker or the logo), a canvas wheel that
// spins to a stop under the pointer. Maths in wheelMath.ts.
import '../../ui/casinoGames.css';
import type { CasinoCtx, CasinoGame } from '../casinoFloor';
import { COUNTS, PAYS, SEGMENTS, SPOTS, SPOT_NAME, WHEEL, settle, spinSegment, type WheelSpot } from './wheelMath';
import { $, Anim, Timers, easeOut, esc, whyNot } from './common';

const CHIPS = [1, 5, 25, 100, 500];
const COLORS: Record<WheelSpot, [string, string]> = {
  '1': ['#f3e7b0', '#222'], '2': ['#2e8b4a', '#fff'], '5': ['#1d5fbf', '#fff'], '10': ['#e07b1a', '#fff'], '20': ['#8e2bb0', '#fff'], joker: ['#d32f2f', '#fff'], logo: ['#141414', '#ffd54a'],
};
const SEG = (Math.PI * 2) / SEGMENTS;

class BigWheel implements CasinoGame {
  readonly kind = 'wheel' as const;
  readonly title = 'The Big Wheel';
  private ctx!: CasinoCtx;
  private root!: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private t = new Timers();
  private anim = new Anim();
  private chip = 5;
  private bets: Partial<Record<WheelSpot, number>> = {};
  private last: Partial<Record<WheelSpot, number>> | null = null;
  private rot = 0;
  private spinning = false;
  private pending: { seg: number; stake: number } | null = null;
  private hist: WheelSpot[] = [];
  private landed = -1;
  private msg = '';
  private msgCls = '';

  open(panel: HTMLElement, ctx: CasinoCtx): void {
    this.ctx = ctx;
    this.bets = {}; this.spinning = false; this.pending = null; this.landed = -1;
    this.msg = 'Pick a chip, back a denomination, then spin. Joker and logo pay 40 to 1.'; this.msgCls = '';
    panel.innerHTML = '<div class="cg wh"><div class="wh-wheel"><canvas width="560" height="560"></canvas></div><div class="wh-side"></div></div>';
    this.root = panel.firstElementChild as HTMLElement;
    this.canvas = this.root.querySelector('canvas') as HTMLCanvasElement;
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
      if (b && !(b as HTMLButtonElement).disabled) this.act(b.dataset.a as string, b.dataset.v ?? '');
    });
    this.drawWheel();
    this.draw();
  }

  close(): void {
    if (this.spinning) this.anim.cancel(true);
    this.anim.cancel(false);
    const t = this.total();
    if (t > 0) this.ctx.pay(t, 'big wheel chips taken back');
    this.bets = {};
    this.t.clearAll();
  }

  key(e: KeyboardEvent): boolean {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return false;
    const c = e.code, onBtn = !!(e.target as HTMLElement)?.closest?.('button');
    if (this.spinning) { if (c === 'Space' || c === 'Enter') { this.anim.cancel(true); return true; } return false; }
    if (c === 'Space' || c === 'Enter') { if (onBtn) return false; this.act('spin'); return true; }
    const map: Record<string, string> = { Digit1: '1', Digit2: '2', Digit5: '5', Digit0: '10', Digit3: '20', KeyJ: 'joker', KeyU: 'logo' };
    if (map[c]) { this.act('bet', map[c]); return true; }
    if (c === 'KeyC') { this.act('clear'); return true; }
    if (c === 'KeyA') { this.act('rebet'); return true; }
    if (c === 'ArrowUp' || c === 'ArrowRight') { this.act('chip', String(CHIPS[Math.min(CHIPS.length - 1, CHIPS.indexOf(this.chip) + 1)])); return true; }
    if (c === 'ArrowDown' || c === 'ArrowLeft') { this.act('chip', String(CHIPS[Math.max(0, CHIPS.indexOf(this.chip) - 1)])); return true; }
    return false;
  }

  private total(): number { let s = 0; for (const k of SPOTS) s += this.bets[k] ?? 0; return s; }

  private act(a: string, v = ''): void {
    if (this.spinning) return;
    if (a === 'chip') { this.chip = Number(v); this.draw(); return; }
    if (a === 'bet') { this.place(v as WheelSpot); return; }
    if (a === 'clear') { const t = this.total(); if (t > 0) this.ctx.pay(t, 'big wheel chips taken back'); this.bets = {}; this.msg = 'Chips back in your hand.'; this.msgCls = ''; this.draw(); return; }
    if (a === 'rebet') { this.rebet(); return; }
    if (a === 'spin') this.spin();
  }

  private place(s: WheelSpot): void {
    const why = whyNot(this.ctx, this.total(), this.chip);
    if (why) { this.msg = why; this.msgCls = 'lose'; this.draw(); return; }
    if (!this.ctx.pay(-this.chip, 'big wheel bet')) return;
    this.bets[s] = (this.bets[s] ?? 0) + this.chip;
    this.msg = `${$(this.chip)} on ${SPOT_NAME[s]}: pays ${PAYS[s]} to 1.`; this.msgCls = '';
    this.draw();
  }
  private rebet(): void {
    if (!this.last) { this.msg = 'Nothing to repeat yet.'; this.msgCls = ''; this.draw(); return; }
    const t = this.total(); if (t > 0) this.ctx.pay(t, 'big wheel chips taken back');
    this.bets = {};
    for (const k of SPOTS) {
      const a = this.last[k]; if (!a) continue;
      if (whyNot(this.ctx, this.total(), a) || !this.ctx.pay(-a, 'big wheel bet')) { this.msg = 'Could not repeat all of it.'; this.msgCls = 'lose'; continue; }
      this.bets[k] = a;
    }
    this.draw();
  }

  private spin(): void {
    const stake = this.total(), ctx = this.ctx;
    if (stake < ctx.limits.min) { this.msg = 'Put a chip on a denomination first.'; this.msgCls = 'lose'; this.draw(); return; }
    const seg = spinSegment(ctx.rng);
    this.last = { ...this.bets };
    this.pending = { seg, stake }; this.spinning = true; this.landed = -1;
    this.msg = 'Round and round she goes...'; this.msgCls = '';
    this.draw();
    // Segment `seg` ends under the pointer (top), a little off-centre so it looks like a real stop.
    const r0 = this.rot;
    const wobble = (ctx.rng() - 0.5) * SEG * 0.7;
    let end = -(seg + 0.5) * SEG + wobble;
    const turns = 5 + Math.floor(ctx.rng() * 3);
    while (end > r0 - turns * Math.PI * 2) end -= Math.PI * 2;
    this.anim.run(5200, (p) => { this.rot = r0 + (end - r0) * easeOut(p); this.drawWheel(); }, () => this.finish());
  }

  private finish(): void {
    const pd = this.pending;
    if (!pd) return;
    this.pending = null; this.spinning = false;
    const ctx = this.ctx, w = WHEEL[pd.seg];
    const back = settle(this.bets, pd.seg);
    if (back > 0) ctx.pay(back, 'big wheel win');
    const net = back - pd.stake;
    this.hist.unshift(w); if (this.hist.length > 16) this.hist.pop();
    this.landed = pd.seg;
    ctx.report(net, `Big wheel: ${SPOT_NAME[w]}`);
    this.msg = `${w === 'joker' || w === 'logo' ? 'The ' + SPOT_NAME[w] + '!' : SPOT_NAME[w] + '.'} ` + (net > 0 ? `You win ${$(net)}.` : back > 0 ? 'You get your stake back.' : 'No win.');
    this.msgCls = net > 0 ? 'win' : 'lose';
    this.bets = {};
    this.drawWheel(); this.draw();
  }

  private drawWheel(): void {
    const cv = this.canvas, g = cv.getContext('2d');
    if (!g) return;
    const S = cv.width, cx = S / 2, R = S / 2 - 34, rIn = R * 0.2, TAU = Math.PI * 2;
    g.clearRect(0, 0, S, S);
    // Lacquered rim with marquee bulbs (they chase while the wheel turns).
    const rim = g.createRadialGradient(cx, cx, R, cx, cx, R + 30);
    rim.addColorStop(0, '#6e1414'); rim.addColorStop(0.5, '#a3201f'); rim.addColorStop(1, '#4a0b0b');
    g.fillStyle = rim; g.beginPath(); g.arc(cx, cx, R + 28, 0, TAU); g.fill();
    const gold = g.createLinearGradient(0, 0, S, S); gold.addColorStop(0, '#fff1b8'); gold.addColorStop(0.5, '#d4a93a'); gold.addColorStop(1, '#7a5a12');
    g.strokeStyle = gold; g.lineWidth = 5; g.beginPath(); g.arc(cx, cx, R + 27, 0, TAU); g.stroke();
    g.lineWidth = 6; g.beginPath(); g.arc(cx, cx, R + 3, 0, TAU); g.stroke();
    const N = 36, phase = Math.floor(performance.now() / 140) % 2;
    for (let k = 0; k < N; k++) {
      const a = k * TAU / N, x = cx + Math.cos(a) * (R + 15), y = cx + Math.sin(a) * (R + 15);
      const on = (k % 2) === phase || !this.spinning;
      g.fillStyle = on ? '#fff6c8' : '#7a5a2a';
      if (on) { g.save(); g.shadowColor = '#ffd77a'; g.shadowBlur = 10; }
      g.beginPath(); g.arc(x, y, 5.5, 0, TAU); g.fill();
      if (on) g.restore();
    }
    for (let i = 0; i < SEGMENTS; i++) {
      const k = WHEEL[i], a0 = this.rot + i * SEG - Math.PI / 2, a1 = a0 + SEG;
      g.fillStyle = COLORS[k][0];
      g.beginPath(); g.moveTo(cx, cx); g.arc(cx, cx, R, a0, a1); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(255,250,230,0.85)'; g.lineWidth = 1.5; g.stroke();
      g.save(); g.translate(cx, cx); g.rotate((a0 + a1) / 2); g.fillStyle = COLORS[k][1]; g.textAlign = 'right'; g.textBaseline = 'middle';
      g.font = `800 ${Math.round(S * (k === 'joker' || k === 'logo' ? 0.034 : 0.042))}px 'Big Shoulders Display', Arial, sans-serif`;
      g.fillText(k === 'joker' ? 'JOKER' : k === 'logo' ? 'LOGO' : '$' + k, R - S * 0.03, 0);
      g.restore();
      // A brass peg at each segment edge.
      const px = cx + Math.cos(a0) * (R - 6), py = cx + Math.sin(a0) * (R - 6);
      g.fillStyle = '#e9c662'; g.beginPath(); g.arc(px, py, 3.2, 0, TAU); g.fill();
    }
    // Shading: a soft light from the top left across the face.
    const shade = g.createRadialGradient(cx - R * 0.35, cx - R * 0.4, R * 0.1, cx, cx, R);
    shade.addColorStop(0, 'rgba(255,255,255,0.16)'); shade.addColorStop(0.7, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,0.28)');
    g.fillStyle = shade; g.beginPath(); g.arc(cx, cx, R, 0, TAU); g.fill();
    // The hub: a gold cent, the Lodge's coin.
    const hub = g.createRadialGradient(cx - rIn * 0.3, cx - rIn * 0.35, 2, cx, cx, rIn);
    hub.addColorStop(0, '#fff4c2'); hub.addColorStop(0.55, '#d4a93a'); hub.addColorStop(1, '#6b4a10');
    g.fillStyle = hub; g.beginPath(); g.arc(cx, cx, rIn, 0, TAU); g.fill();
    g.strokeStyle = '#7a5a12'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cx, rIn * 0.82, 0, TAU); g.stroke();
    g.fillStyle = '#6b4a10'; g.font = `800 ${Math.round(rIn * 1.1)}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('¢', cx, cx + rIn * 0.05);
    if (this.landed >= 0) {
      const a0 = this.rot + this.landed * SEG - Math.PI / 2;
      g.save(); g.shadowColor = '#ffd54a'; g.shadowBlur = 16;
      g.strokeStyle = '#ffe680'; g.lineWidth = 7; g.beginPath(); g.arc(cx, cx, R - 4, a0, a0 + SEG); g.stroke();
      g.beginPath(); g.moveTo(cx, cx); g.arc(cx, cx, R - 4, a0, a0 + SEG); g.closePath(); g.fillStyle = 'rgba(255,230,128,0.22)'; g.fill(); g.restore();
    }
    // The clapper at the top: a leather flap that flicks as the pegs go by.
    const rel = ((-(this.rot) % SEG) + SEG) % SEG / SEG; // 0..1 between pegs
    const flick = this.spinning ? Math.max(0, 1 - rel * 4) * 0.35 : 0;
    g.save(); g.translate(cx, 8); g.rotate(-flick * Math.sign(1));
    g.fillStyle = '#f5efe0'; g.strokeStyle = '#1a1a1a'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(0, S * 0.1); g.lineTo(-S * 0.035, 0); g.lineTo(S * 0.035, 0); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#c62828'; g.beginPath(); g.arc(0, S * 0.025, S * 0.012, 0, TAU); g.fill();
    g.restore();
  }

  private draw(): void {
    const ctx = this.ctx, dis = this.spinning ? 'disabled' : '';
    const side = this.root.querySelector('.wh-side') as HTMLElement;
    const chipBtns = CHIPS.filter((c) => c <= ctx.limits.max).map((c) => `<button class="rl-chip c${c}${c === this.chip ? ' on' : ''}" data-a="chip" data-v="${c}" ${dis} aria-label="Chip ${$(c)}">${c}</button>`).join('');
    const spots = SPOTS.map((k) => {
      const amt = this.bets[k] ?? 0;
      return `<button class="wh-spot s${k}${amt ? ' has' : ''}" data-a="bet" data-v="${k}" ${dis}><b>${k === 'joker' || k === 'logo' ? SPOT_NAME[k] : '$' + k}</b><small>${PAYS[k]} to 1 &middot; ${COUNTS[k]}/${SEGMENTS}</small>${amt ? `<i class="rl-stack c5">${amt}</i>` : ''}</button>`;
    }).join('');
    const hist = this.hist.map((k) => `<i class="wh-h s${k}">${k === 'joker' ? 'J' : k === 'logo' ? 'L' : k}</i>`).join('') || '<small>No spins yet</small>';
    side.innerHTML = `<div class="wh-spots">${spots}</div>
      <div class="cg-msg ${this.msgCls}">${esc(this.msg)}</div>
      <div class="wh-hist">${hist}</div>
      <div class="rl-ctl"><div class="rl-chips">${chipBtns}</div>
        <div class="cg-bar"><div class="cg-stat"><small>Bet</small><b>${$(this.total())}</b></div><button class="cg-btn alt" data-a="clear" ${dis}>Clear <span class="cg-key">C</span></button><button class="cg-btn alt" data-a="rebet" ${dis}>Rebet <span class="cg-key">A</span></button><button class="cg-btn big" data-a="spin" ${dis}>Spin</button></div></div>
      <div class="cg-fine">Keys <span class="cg-key">1</span> <span class="cg-key">2</span> <span class="cg-key">5</span> <span class="cg-key">0</span>=$10 <span class="cg-key">3</span>=$20 <span class="cg-key">J</span> <span class="cg-key">U</span>=logo &middot; <span class="cg-key">Space</span> spin &middot; limit ${$(ctx.limits.max)} on the table</div>`;
  }
}

export const wheelGame = new BigWheel();
