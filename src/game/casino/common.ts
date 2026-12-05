// Small helpers the games pack shares (no game state).
import { money } from '../../core/util';

export const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
export const $ = (n: number): string => money(Math.round(n));

/** Clamp a stake into [min, max] and the cash on hand. */
export const clampBet = (v: number, min: number, max: number, cash: number): number => Math.max(min, Math.min(max, Math.floor(v), Math.max(min, Math.floor(cash))));

/** A timer set that is cleared as one (a game's close()). */
export class Timers {
  private ids = new Set<number>();
  after(ms: number, fn: () => void): number { const id = window.setTimeout(() => { this.ids.delete(id); fn(); }, ms); this.ids.add(id); return id; }
  every(ms: number, fn: () => void): number { const id = window.setInterval(fn, ms); this.ids.add(id); return id; }
  clear(id: number): void { clearTimeout(id); clearInterval(id); this.ids.delete(id); }
  clearAll(): void { for (const id of this.ids) { clearTimeout(id); clearInterval(id); } this.ids.clear(); }
}

/** Why a stake cannot go down, or '' when it can: cash on hand, and the table's per-round cap (limits.max in total). */
export function whyNot(ctx: { cash(): number; limits: { min: number; max: number } }, onTable: number, add: number): string {
  if (add < ctx.limits.min) return `The minimum bet is ${$(ctx.limits.min)}.`;
  if (onTable + add > ctx.limits.max) return `The table limit is ${$(ctx.limits.max)} in all.`;
  if (ctx.cash() < add) return `You have ${$(ctx.cash())}.`;
  return '';
}

/** A short animation: step(p) with p 0..1 each frame, done() once (also if the tab never paints: a timer backs it up). */
export class Anim {
  private raf = 0; private to = 0; private live = false; private fin: (() => void) | null = null;
  run(ms: number, step: (p: number) => void, done: () => void): void {
    this.cancel(false);
    this.live = true; this.fin = done;
    const t0 = performance.now();
    const tick = (): void => {
      if (!this.live) return;
      const p = Math.min(1, (performance.now() - t0) / ms);
      step(p);
      if (p >= 1) this.cancel(true); else this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
    this.to = window.setTimeout(() => { if (this.live) { step(1); this.cancel(true); } }, ms + 400);
  }
  /** Stop; when finish is true the done() callback runs. */
  cancel(finish: boolean): void {
    const f = this.fin;
    cancelAnimationFrame(this.raf); clearTimeout(this.to);
    this.live = false; this.fin = null;
    if (finish && f) f();
  }
  get running(): boolean { return this.live; }
}
export const easeOut = (p: number): number => 1 - Math.pow(1 - p, 3);

/** A playing card's face (inside .bj-card / .vp-card): corner indices top-left and bottom-right, the big pip or a
 * court letter in the middle. rank is the text ('A', '10', 'K'), suit the glyph. */
export function cardFace(rank: string, suit: string): string {
  const court = rank === 'J' || rank === 'Q' || rank === 'K';
  const idx = `${rank}<em>${suit}</em>`;
  return `<span class="r">${idx}</span><span class="s${court ? ' court' : ''}">${court ? `<b>${rank}</b>${suit}` : suit}</span><span class="r r2">${idx}</span>`;
}

/** The win moment every game shares: a short gold flash over the panel and the amount counting up. */
export function celebrate(host: HTMLElement, net: number, big: boolean): void {
  host.querySelectorAll('.cg-cele').forEach((e) => e.remove());
  const el = document.createElement('div');
  el.className = 'cg-cele' + (big ? ' big' : '');
  let coins = '';
  if (big) for (let i = 0; i < 18; i++) coins += `<i style="--x:${(Math.random() * 100).toFixed(1)}%;--d:${(Math.random() * 0.7).toFixed(2)}s;--r:${Math.round(Math.random() * 720 - 360)}deg"></i>`;
  el.innerHTML = `<div class="cg-cele-in"><small>${big ? 'Big win' : 'Winner'}</small><b>+$0</b></div>${coins}`;
  host.appendChild(el);
  const b = el.querySelector('b') as HTMLElement, T = big ? 1500 : 850, t0 = performance.now();
  const tick = (): void => {
    if (!el.isConnected) return;
    const p = Math.min(1, (performance.now() - t0) / T);
    b.textContent = '+' + $(Math.round(net * easeOut(p)));
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  window.setTimeout(() => { b.textContent = '+' + $(net); }, T + 50);
  window.setTimeout(() => el.remove(), big ? 3000 : 2100);
}
