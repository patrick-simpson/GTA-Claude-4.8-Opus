// The slot machines (casino unit 3). Four themed machines; which one a seat is follows from its bank (wb0, wb1, ... eb0).
// The maths is slotsMath.ts (RTP 90-93% by the Monte Carlo test in tools/casino/rtp.mjs). Reels are CSS-transformed strips;
// a round is the paid spin plus any free spins, paid once at the end (or at once if she stands up mid-round).
import '../../ui/casinoGames.css';
import type { CasinoCtx, CasinoGame } from '../casinoFloor';
import { SLOT_MACHINES, playRound, type SlotMachine, type SpinResult } from './slotsMath';
import { $, esc, Timers } from './common';

const LINE_COLORS = ['#ff5252', '#40c4ff', '#ffd740', '#69f0ae', '#e040fb', '#ff9100', '#18ffff', '#eeff41', '#ff80ab', '#b2ff59'];

/** Which machine a seat is: its bank number picks the theme. */
export function machineFor(seatId: string): SlotMachine {
  const m = /^(wb|eb)(\d+)/.exec(seatId);
  const bank = m ? Number(m[2]) + (m[1] === 'eb' ? 8 : 0) : 0;
  return SLOT_MACHINES[bank % SLOT_MACHINES.length];
}

class Slots implements CasinoGame {
  readonly kind = 'slots' as const;
  readonly title = 'Slots';
  private ctx!: CasinoCtx;
  private m!: SlotMachine;
  private root!: HTMLElement;
  private t = new Timers();
  private lines = 1;
  private betIdx = 0;
  private busy = false;
  private round: { pay: number; total: number; spins: SpinResult[]; bet: number; lines: number } | null = null;
  private strips: HTMLElement[] = [];
  private grid: string[][] = [];
  private cycle = 0;
  private skip: (() => void) | null = null;
  private last = '';

  open(panel: HTMLElement, ctx: CasinoCtx): void {
    this.ctx = ctx;
    this.m = machineFor(ctx.seat.id);
    this.lines = Math.min(this.m.lines.length, this.m.reels === 3 ? 5 : this.m.lines.length);
    this.betIdx = 0;
    this.busy = false; this.round = null; this.last = '';
    const m = this.m, rng = ctx.rng;
    this.grid = [];
    for (let r = 0; r < m.reels; r++) { const s = m.strips[r], p = Math.floor(rng() * s.length); this.grid.push([s[p], s[(p + 1) % s.length], s[(p + 2) % s.length]]); }
    panel.innerHTML = `<div class="cg sl" style="--reels:${m.reels};--bg:${m.theme.bg};--fg:${m.theme.fg};--accent:${m.theme.accent}">
      <div class="sl-top"><div><b>${esc(m.title)}</b><small>${esc(m.tag)}</small></div><button class="cg-btn alt" data-a="pt">Pay table</button></div>
      <div class="sl-machine sl-${m.id}">
        <div class="sl-topper"><span class="sl-bulbs"></span><b>${esc(ctx.seat.title.replace(/\s*#\d+$/, ''))}</b><small>${esc(m.title)}</small><span class="sl-bulbs dn"></span></div>
        <div class="sl-free" data-r="free" hidden></div>
        <div class="sl-win" data-r="win">&nbsp;</div>
        <div class="sl-frame" data-r="frame"><div style="display:flex" data-r="reels"></div>
          <svg class="sl-lines" data-r="svg" viewBox="0 0 ${m.reels} 3" preserveAspectRatio="none"></svg></div>
        <div class="sl-ctl">
          <div class="cg-stat"><small>Bet per line</small><span class="sl-step"><button class="cg-btn alt" data-a="bm" aria-label="Lower bet per line">&minus;</button><b data-r="bet"></b><button class="cg-btn alt" data-a="bp" aria-label="Raise bet per line">+</button></span></div>
          <div class="cg-stat"><small>Lines</small><span class="sl-step"><button class="cg-btn alt" data-a="lm" aria-label="Fewer lines">&minus;</button><b data-r="lines"></b><button class="cg-btn alt" data-a="lp" aria-label="More lines">+</button></span></div>
          <div class="cg-stat"><small>Total bet</small><b data-r="total"></b></div>
          <button class="cg-btn big" data-a="spin">Spin</button>
          <button class="cg-btn alt" data-a="max">Max bet</button>
        </div>
      </div>
      <div class="cg-msg" data-r="msg">Pick your bet, then spin.</div>
      <div class="cg-fine"><span class="cg-key">Space</span> spin &middot; <span class="cg-key">&uarr;&darr;</span> bet per line &middot; <span class="cg-key">&larr;&rarr;</span> lines &middot; return to player about ${m.id === 'classic' ? '90' : '92'}%</div>
      <div class="sl-pt" data-r="ptable" hidden></div>
    </div>`;
    this.root = panel.firstElementChild as HTMLElement;
    const reels = this.q('reels');
    this.strips = [];
    for (let r = 0; r < m.reels; r++) {
      const reel = document.createElement('div'); reel.className = 'sl-reel';
      const strip = document.createElement('div'); strip.className = 'sl-strip';
      this.fillStrip(strip, this.grid[r].map((k) => k));
      reel.appendChild(strip); reels.appendChild(reel); this.strips.push(strip);
    }
    this.buildPayTable();
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
      if (b) { b.blur(); this.act(b.dataset.a as string); }
    });
    this.refresh();
  }

  close(): void {
    // Stood up mid-round: the result was already decided, so settle it now.
    this.skip?.();
    this.settle();
    this.t.clearAll();
  }

  key(e: KeyboardEvent): boolean {
    if (e.repeat) return false;
    if (e.code === 'Space' || e.code === 'Enter') { if (!(e.target as HTMLElement)?.closest?.('button')) { this.act('spin'); return true; } return false; }
    if (e.code === 'ArrowUp') { this.act('bp'); return true; }
    if (e.code === 'ArrowDown') { this.act('bm'); return true; }
    if (e.code === 'ArrowRight') { this.act('lp'); return true; }
    if (e.code === 'ArrowLeft') { this.act('lm'); return true; }
    if (e.code === 'KeyP') { this.act('pt'); return true; }
    return false;
  }

  private q(n: string): HTMLElement { return this.root.querySelector(`[data-r="${n}"]`) as HTMLElement; }
  private get bet(): number { return this.m.bets[this.betIdx]; }
  private get total(): number { return this.bet * this.lines; }

  private cell(k: string, extra = ''): string {
    const g = this.m.glyph[k] ?? k;
    return `<div class="sl-cell${g.length > 2 && !/\p{Extended_Pictographic}/u.test(g) ? ' sm' : ''}${extra}" data-k="${k}" style="color:${this.m.color[k] ?? '#222'}">${esc(g)}</div>`;
  }
  private fillStrip(strip: HTMLElement, keys: string[]): void { strip.style.transition = 'none'; strip.style.transform = 'none'; strip.innerHTML = keys.map((k) => this.cell(k)).join(''); }

  private refresh(): void {
    this.q('bet').textContent = $(this.bet);
    this.q('lines').textContent = String(this.lines);
    this.q('total').textContent = $(this.total);
    const dis = this.busy;
    this.root.querySelectorAll<HTMLButtonElement>('[data-a="bm"],[data-a="bp"],[data-a="lm"],[data-a="lp"],[data-a="max"]').forEach((b) => (b.disabled = dis));
    (this.root.querySelector('[data-a="spin"]') as HTMLButtonElement).textContent = this.busy ? 'Stop' : 'Spin';
  }
  private say(t: string, cls = ''): void { const m = this.q('msg'); m.textContent = t; m.className = 'cg-msg ' + cls; }

  private act(a: string): void {
    const pt = this.q('ptable');
    if (a === 'pt') { pt.hidden = !pt.hidden; return; }
    if (!pt.hidden) { pt.hidden = true; if (a !== 'spin') return; }
    if (a === 'spin') { if (this.busy) this.skip?.(); else this.spin(); return; }
    if (this.busy) return;
    const lim = this.ctx.limits;
    if (a === 'bp' && this.betIdx < this.m.bets.length - 1 && this.m.bets[this.betIdx + 1] * this.lines <= lim.max) this.betIdx++;
    if (a === 'bm' && this.betIdx > 0) this.betIdx--;
    if (a === 'lp' && this.lines < this.m.lines.length) this.lines++;
    if (a === 'lm' && this.lines > 1) this.lines--;
    if (a === 'max') {
      this.lines = this.m.lines.length;
      this.betIdx = 0;
      while (this.betIdx < this.m.bets.length - 1 && this.m.bets[this.betIdx + 1] * this.lines <= Math.min(lim.max, Math.max(this.ctx.cash(), lim.min))) this.betIdx++;
    }
    while (this.betIdx > 0 && this.total > lim.max) this.betIdx--;
    this.refresh();
  }

  private spin(): void {
    const ctx = this.ctx, total = this.total;
    if (total < ctx.limits.min || total > ctx.limits.max) { this.say(`Bets run ${$(ctx.limits.min)} to ${$(ctx.limits.max)}.`, 'lose'); return; }
    if (ctx.cash() < total) { this.say(`You have ${$(ctx.cash())}: lower the bet.`, 'lose'); return; }
    if (!ctx.pay(-total, 'slots ' + this.m.id)) { this.say('Not enough cash for that bet.', 'lose'); return; }
    this.clearWins();
    this.busy = true; this.refresh();
    const r = playRound(this.m, this.lines, ctx.rng);
    const bet = this.bet;
    this.round = { pay: r.pay * bet, total, spins: r.spins, bet, lines: this.lines };
    this.say('Spinning...');
    this.q('win').innerHTML = '&nbsp;';
    this.playSpin(0);
  }

  /** Animate spin i of the round, then show its wins, then go on to the next free spin or finish. */
  private playSpin(i: number): void {
    const rd = this.round;
    if (!rd) return;
    const sp = rd.spins[i];
    const free = i > 0;
    const fr = this.q('free');
    if (free) { fr.hidden = false; fr.textContent = `Free spin ${i} of ${rd.spins.length - 1}${this.m.scatter && this.m.scatter.mult > 1 ? ` · wins x${this.m.scatter.mult}` : ''}`; this.clearWins(); }
    const prev = this.grid;
    this.grid = sp.grid;
    let longest = 0;
    this.strips.forEach((strip, r) => {
      const s = this.m.strips[r], p = sp.stops[r], L = 10 + r * 5;
      const keys: string[] = [];
      for (let k = 0; k < L + 3; k++) keys.push(s[(p + k) % s.length]);
      for (let k = 0; k < 3; k++) keys[L + k] = prev[r][k];
      // Top 3 hold the result; the strip starts scrolled to the bottom (the old picture) and runs down to the top.
      const final = [sp.grid[r][0], sp.grid[r][1], sp.grid[r][2]];
      const list = [...final, ...keys.slice(3, L), ...prev[r]];
      strip.innerHTML = list.map((k) => this.cell(k)).join('');
      const dist = (list.length - 3) * this.cellPx(strip);
      strip.style.transition = 'none'; strip.style.transform = `translateY(${-dist}px)`;
      void strip.offsetHeight;
      const ms = 650 + r * 260;
      longest = Math.max(longest, ms);
      strip.style.transition = `transform ${ms}ms cubic-bezier(.22,.7,.28,1)`; strip.style.transform = 'translateY(0)';
      // Motion blur while it runs, then a little thunk as each reel lands.
      const reel = strip.parentElement as HTMLElement;
      reel.classList.remove('stop'); reel.classList.add('spin');
      this.t.after(ms - 140, () => { reel.classList.remove('spin'); reel.classList.add('stop'); });
    });
    let done = false;
    const finish = () => {
      if (done) return; done = true; this.skip = null;
      this.strips.forEach((st) => st.parentElement?.classList.remove('spin'));
      this.strips.forEach((strip, r) => this.fillStrip(strip, this.grid[r]));
      this.showWins(sp, i);
      const wait = sp.wins.length || sp.scatterPay ? 1900 : 450;
      if (i + 1 < rd.spins.length) this.t.after(wait, () => this.playSpin(i + 1));
      else this.t.after(150, () => this.endRound());
    };
    this.skip = () => { this.t.clearAll(); finish(); };
    this.t.after(longest + 80, finish);
  }

  private cellPx(strip: HTMLElement): number { const c = strip.firstElementChild as HTMLElement | null; return c ? c.getBoundingClientRect().height : 60; }

  private clearWins(): void {
    this.t.clearAll();
    this.q('svg').innerHTML = '';
    this.root.querySelectorAll('.sl-cell.hit,.sl-cell.dim').forEach((c) => c.classList.remove('hit', 'dim'));
    this.q('win').classList.remove('big');
  }

  /** Mark the winning cells and draw the paylines (all at once, then one at a time). */
  private showWins(sp: SpinResult, _i: number): void {
    const m = this.m, svg = this.q('svg');
    const cellAt = (r: number, row: number) => this.strips[r].children[row] as HTMLElement | undefined;
    const draw = (idx: number | null) => {
      const hit = new Set<string>();
      let h = '';
      sp.wins.forEach((w, n) => {
        if (idx !== null && idx !== n) return;
        const col = LINE_COLORS[w.line % LINE_COLORS.length];
        const pts = m.lines[w.line].map((row, r) => `${r + 0.5},${row + 0.5}`).join(' ');
        h += `<polyline points="${pts}" stroke="${col}" opacity="${idx === null ? 0.8 : 1}"/>`;
        for (const [r, row] of w.cells) hit.add(`${r},${row}`);
      });
      if (sp.scatterPay > 0 && m.scatter) m.strips.forEach((_s, r) => [0, 1, 2].forEach((row) => { if (sp.grid[r][row] === m.scatter!.sym) hit.add(`${r},${row}`); }));
      svg.innerHTML = h;
      for (let r = 0; r < m.reels; r++) for (let row = 0; row < 3; row++) { const c = cellAt(r, row); if (c) { c.classList.toggle('hit', hit.has(`${r},${row}`)); c.classList.toggle('dim', hit.size > 0 && !hit.has(`${r},${row}`)); } }
    };
    const rd = this.round as NonNullable<typeof this.round>;
    const bet = rd.bet;
    const pay = (sp.linePay + sp.scatterPay) * bet;
    const win = this.q('win');
    if (pay > 0) {
      const head = sp.freeAwarded ? `${sp.scatterCount} scatters: ${sp.freeAwarded} free spins!` : `Win ${$(pay)}`;
      win.textContent = head + (sp.freeAwarded && pay ? ` · ${$(pay)}` : '');
      if (pay >= rd.total * 10 || sp.freeAwarded) win.classList.add('big');
    } else if (sp.freeAwarded) { win.textContent = `${sp.scatterCount} scatters: ${sp.freeAwarded} free spins!`; win.classList.add('big'); }
    if (!sp.wins.length && !sp.scatterPay) return;
    draw(null);
    if (sp.wins.length > 1) {
      let n = 0;
      this.t.after(1000, () => {
        this.t.every(850, () => { draw(n % sp.wins.length); this.describe(sp, n % sp.wins.length, bet); n++; });
      });
    } else if (sp.wins.length === 1) this.describe(sp, 0, bet);
  }
  private describe(sp: SpinResult, n: number, bet: number): void {
    const w = sp.wins[n];
    if (!w) return;
    this.say(`Line ${w.line + 1}: ${w.count} x ${this.m.glyph[w.sym] ?? w.sym} pays ${$(w.pay * bet)}`, 'win');
  }

  private settle(): void {
    const rd = this.round;
    if (!rd) return;
    this.round = null;
    if (rd.pay > 0) this.ctx.pay(rd.pay, 'slots win');
    const free = rd.spins.length - 1;
    this.ctx.report(rd.pay - rd.total, `${this.m.title}${free ? ` (${free} free spins)` : ''}${rd.pay >= rd.total * 20 ? ', big win' : ''}`);
    this.last = rd.pay > 0 ? `Won ${$(rd.pay)}` : 'No win';
    this.skipMsg(rd.pay, rd.total, free);
  }
  private skipMsg(pay: number, total: number, free: number): void {
    if (!this.root?.isConnected) return;
    this.say(pay > 0 ? `You won ${$(pay)}${free ? ` from the free spins` : ''}. (${pay >= total ? '+' : '-'}${$(Math.abs(pay - total))} net)` : 'No win. Spin again?', pay > 0 ? 'win' : 'lose');
  }
  private endRound(): void {
    this.settle();
    this.busy = false;
    if (this.root.isConnected) { this.q('free').hidden = true; this.refresh(); }
    // A balance that no longer covers the bet: step the bet down so the next spin works.
    while (this.betIdx > 0 && this.total > this.ctx.cash()) this.betIdx--;
    if (this.root.isConnected) this.refresh();
  }

  private buildPayTable(): void {
    const m = this.m, box = this.q('ptable');
    const rows = Object.keys(m.pay).filter((k) => m.pay[k].some((p) => p > 0)).sort((a, b) => Math.max(...m.pay[b]) - Math.max(...m.pay[a]));
    // A machine that pays for two of a kind (Lobster Haul's lobsters) shows that column too.
    const head = m.reels === 3 ? [1, 2, 3] : rows.some((k) => m.pay[k][1] > 0) ? [2, 3, 4, 5] : [3, 4, 5];
    let h = `<h3>${esc(m.title)} &middot; pay table</h3><div style="opacity:.8;font-size:.85em">Pays are multiples of your bet per line, left to right on a payline.${m.wild ? ` ${esc(m.glyph[m.wild])} is wild and stands in for any symbol.` : ''}${m.scatter ? ` ${esc(m.glyph[m.scatter.sym])} scatters pay anywhere: 3 = ${m.scatter.pay[3]}x, 4 = ${m.scatter.pay[4]}x, 5 = ${m.scatter.pay[5]}x your TOTAL bet, and ${m.scatter.spins[3]}/${m.scatter.spins[4]}/${m.scatter.spins[5]} free spins${m.scatter.mult > 1 ? ` with wins x${m.scatter.mult}` : ''}.` : ''}</div>`;
    h += `<table><tr><td></td>${head.map((n) => `<td>${n}</td>`).join('')}</tr>`;
    for (const k of rows) {
      const p = m.pay[k];
      h += `<tr><td style="color:${m.color[k]}">${esc(m.glyph[k])}</td>${head.map((n) => `<td>${p[n - 1] ? p[n - 1] : p.some((x, i) => i < n - 1 && x) ? '' : '-'}</td>`).join('')}</tr>`;
    }
    if (m.scatter) h += `<tr><td style="color:${m.color[m.scatter.sym]}">${esc(m.glyph[m.scatter.sym])}</td>${head.map((n) => `<td>${m.scatter!.pay[n] ?? '-'}&times;T</td>`).join('')}</tr>`;
    h += '</table><h3 style="margin-top:.6em">Paylines</h3><div class="ln">';
    m.lines.forEach((ln, i) => {
      const pts = ln.map((row, r) => `${(r + 0.5) * (30 / m.reels)},${row * 9 + 5.5}`).join(' ');
      h += `<svg viewBox="0 0 30 27" title="Line ${i + 1}"><polyline points="${pts}" fill="none" stroke="${LINE_COLORS[i % LINE_COLORS.length]}" stroke-width="2.2" stroke-linejoin="round"/><text x="1" y="8" font-size="7" fill="#fff">${i + 1}</text></svg>`;
    });
    h += `</div><p style="opacity:.7;font-size:.8em">Bets and lines are whole dollars; the first N lines play. Return to player about ${m.id === 'classic' ? '90' : '92'}% over the long run. <button class="cg-btn alt" data-a="pt" style="margin-left:.5em">Close</button></p>`;
    box.innerHTML = h;
  }
}

export const slotsGame = new Slots();
