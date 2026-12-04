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
