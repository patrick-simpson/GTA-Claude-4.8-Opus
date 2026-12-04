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
