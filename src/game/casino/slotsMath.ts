// The slot machines' pure maths (no DOM, no imports): reel strips, paylines, pay tables and the spin engine. Shared by the
// game panel (slots.ts) and the Monte Carlo test (tools/casino/rtp.mjs), so the RTP measured is the RTP played.

export interface SlotMachine {
  id: string;
  title: string;
  tag: string;
  reels: number;
  rows: 3;
  /** One strip per reel; a symbol key repeated = a heavier weight. */
  strips: string[][];
  /** Each payline: the row (0 top .. 2 bottom) on every reel. */
  lines: number[][];
  /** Pay for a left-to-right run of 1..reels symbols, in multiples of the bet per line (0 = none). */
  pay: Record<string, number[]>;
  /** Display glyph per symbol key. */
  glyph: Record<string, string>;
  /** Display colour per symbol key. */
  color: Record<string, string>;
  wild?: string;
  scatter?: { sym: string; pay: Record<number, number>; spins: Record<number, number>; mult: number };
  /** Bet per line choices. */
  bets: number[];
  theme: { bg: string; fg: string; accent: string };
}

/** Build a strip from {symbol: stops}: spread evenly so like symbols do not clump, deterministic. */
export function strip(w: Record<string, number>): string[] {
  const total = Object.values(w).reduce((a, b) => a + b, 0);
  const slots: (string | null)[] = new Array(total).fill(null);
  const keys = Object.keys(w).sort((a, b) => w[b] - w[a]);
  let seed = 7 + total;
  for (const k of keys) {
    const n = w[k];
    for (let i = 0; i < n; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      let pos = Math.floor(((i + 0.5) / n) * total + (seed % 3)) % total;
      while (slots[pos] !== null) pos = (pos + 1) % total;
      slots[pos] = k;
    }
  }
  return slots as string[];
}

const L5 = [[1, 1, 1], [0, 0, 0], [2, 2, 2], [0, 1, 2], [2, 1, 0]];
const L20 = [[1,1,1,1,1],[0,0,0,0,0],[2,2,2,2,2],[0,1,2,1,0],[2,1,0,1,2],[0,0,1,0,0],[2,2,1,2,2],[1,0,0,0,1],[1,2,2,2,1],[0,1,1,1,0],
  [2,1,1,1,2],[1,0,1,0,1],[1,2,1,2,1],[0,1,0,1,0],[2,1,2,1,2],[1,1,0,1,1],[1,1,2,1,1],[0,0,2,0,0],[2,2,0,2,2],[0,2,0,2,0]];

export const SLOT_MACHINES: SlotMachine[] = [
  {
    id: 'classic', title: 'Loose Change Classic', tag: '3 reels · 5 lines', reels: 3, rows: 3, lines: L5,
    strips: [0, 1, 2].map(() => strip({ C: 8, L: 6, P: 5, B: 4, R: 3, S: 2 })),
    pay: { C: [0, 3, 10], L: [0, 0, 10], P: [0, 0, 15], B: [0, 0, 25], R: [0, 0, 60], S: [0, 0, 450] },
    glyph: { C: '🍒', L: '🍋', P: '🍇', B: '🔔', R: 'BAR', S: '7' },
    color: { C: '#e11d48', L: '#facc15', P: '#a855f7', B: '#f59e0b', R: '#e5e7eb', S: '#ef4444' },
    bets: [1, 2, 5, 10, 25, 50, 100], theme: { bg: '#3b0d0d', fg: '#fde68a', accent: '#f59e0b' },
  },
  {
    id: 'harbour', title: 'Lobster Haul', tag: '5 reels · 20 lines', reels: 5, rows: 3, lines: L20,
    strips: [0, 1, 2, 3, 4].map(() => strip({ A: 7, K: 7, Q: 7, J: 7, F: 5, X: 4, G: 3, O: 3 })),
    pay: { J: [0, 0, 18, 58, 145], Q: [0, 0, 18, 72, 175], K: [0, 0, 29, 87, 220], A: [0, 0, 29, 116, 290], F: [0, 0, 44, 175, 435], X: [0, 0, 65, 290, 725], G: [0, 0, 100, 435, 1450], O: [0, 2, 145, 725, 3600] },
    glyph: { J: 'J', Q: 'Q', K: 'K', A: 'A', F: '🐟', X: '🦀', G: '⚓', O: '🦞' },
    color: { J: '#38bdf8', Q: '#34d399', K: '#fbbf24', A: '#f87171', F: '#60a5fa', X: '#fb7185', G: '#94a3b8', O: '#ef4444' },
    bets: [1, 2, 5, 10, 25], theme: { bg: '#082f49', fg: '#e0f2fe', accent: '#f97316' },
  },
  {
    id: 'stink', title: 'SpeedScan Stink Lines', tag: '5 reels · 20 lines · wilds', reels: 5, rows: 3, lines: L20, wild: 'W',
    strips: [0, 1, 2, 3, 4].map((r) => strip({ N: 7, M: 7, T: 6, D: 5, I: 4, P: 3, ...(r >= 1 && r <= 3 ? { W: 3 } : {}) })),
    pay: { N: [0, 0, 5, 9, 27], M: [0, 0, 5, 13, 32], T: [0, 0, 9, 21, 53], D: [0, 0, 13, 32, 85], I: [0, 0, 21, 64, 213], P: [0, 0, 32, 126, 533], W: [0, 0, 43, 213, 1260] },
    glyph: { N: '9', M: '10', T: 'J', D: '🧾', I: '🪪', P: '🖨️', W: '💨' },
    color: { N: '#a3e635', M: '#4ade80', T: '#2dd4bf', D: '#e5e7eb', I: '#fde047', P: '#f0abfc', W: '#86efac' },
    bets: [1, 2, 5, 10, 25], theme: { bg: '#1a2e05', fg: '#ecfccb', accent: '#a3e635' },
  },
  {
    id: 'moose', title: 'Lucky Moose', tag: '5 reels · 10 lines · free spins', reels: 5, rows: 3, lines: L20.slice(0, 10),
    strips: [0, 1, 2, 3, 4].map(() => strip({ A: 7, K: 7, Q: 6, F: 5, M: 4, C: 3, Z: 2 })),
    pay: { A: [0, 0, 7, 21, 56], K: [0, 0, 7, 28, 70], Q: [0, 0, 14, 35, 105], F: [0, 0, 21, 56, 167], M: [0, 0, 35, 140, 556], C: [0, 0, 56, 278, 1390] },
    glyph: { A: 'A', K: 'K', Q: 'Q', F: '🌲', M: '🍁', C: '🦌', Z: '🌟' },
    color: { A: '#fca5a5', K: '#fdba74', Q: '#fde68a', F: '#4ade80', M: '#f87171', C: '#d6a36a', Z: '#fde047' },
    scatter: { sym: 'Z', pay: { 3: 2, 4: 10, 5: 50 }, spins: { 3: 8, 4: 12, 5: 20 }, mult: 1 },
    bets: [1, 2, 5, 10, 25, 50], theme: { bg: '#2a1a0a', fg: '#fef3c7', accent: '#16a34a' },
  },
];

export interface LineWin { line: number; sym: string; count: number; pay: number; cells: [number, number][] }
export interface SpinResult {
  /** grid[reel][row] symbol keys, and the stop (top row index in the strip) of each reel. */
  grid: string[][];
  stops: number[];
  wins: LineWin[];
  scatterCount: number;
  /** In multiples of the bet per line. */
  linePay: number;
  scatterPay: number;
  freeAwarded: number;
  mult: number;
}

export function spinReels(m: SlotMachine, rng: () => number): { grid: string[][]; stops: number[] } {
  const stops: number[] = [], grid: string[][] = [];
  for (let r = 0; r < m.reels; r++) {
    const s = m.strips[r], p = Math.floor(rng() * s.length);
    stops.push(p);
    grid.push([s[p], s[(p + 1) % s.length], s[(p + 2) % s.length]]);
  }
  return { grid, stops };
}

/** Score a grid for the first `lines` paylines. Pay is in line-bet units; scatter pay is per total bet (lines x bet). */
export function evaluate(m: SlotMachine, grid: string[][], lines: number, free = false): Omit<SpinResult, 'stops' | 'grid'> {
  const wins: LineWin[] = [];
  const sc = m.scatter?.sym;
  const mult = free && m.scatter ? m.scatter.mult : 1;
  for (let li = 0; li < Math.min(lines, m.lines.length); li++) {
    const ln = m.lines[li];
    const seq = ln.map((row, r) => grid[r][row]);
    let base: string | null = null, n = 0, wildRun = 0, inWild = true;
    for (let r = 0; r < seq.length; r++) {
      const s = seq[r];
      if (sc && s === sc) break;
      if (m.wild && s === m.wild) { n++; if (inWild) wildRun++; continue; }
      if (base === null) { base = s; inWild = false; n++; continue; }
      if (s === base) { n++; continue; }
      break;
    }
    // Candidates: the base symbol with wilds standing in, or the wilds on their own.
    let best = 0, sym = '', cnt = 0;
    if (base && m.pay[base]) { const p = m.pay[base][n - 1] ?? 0; if (p > best) { best = p; sym = base; cnt = n; } }
    if (m.wild && wildRun > 0 && m.pay[m.wild]) { const p = m.pay[m.wild][wildRun - 1] ?? 0; if (p > best) { best = p; sym = m.wild; cnt = wildRun; } }
    if (best > 0) wins.push({ line: li, sym, count: cnt, pay: best * mult, cells: ln.slice(0, cnt).map((row, r) => [r, row] as [number, number]) });
  }
  let scatterCount = 0;
  if (sc) for (const col of grid) for (const s of col) if (s === sc) scatterCount++;
  const linePay = wins.reduce((a, w) => a + w.pay, 0);
  const scatterPay = m.scatter ? (m.scatter.pay[Math.min(scatterCount, m.reels)] ?? 0) * lines * mult : 0;
  const freeAwarded = !free && m.scatter ? (m.scatter.spins[Math.min(scatterCount, m.reels)] ?? 0) : 0;
  return { wins, scatterCount, linePay, scatterPay, freeAwarded, mult };
}

export function spin(m: SlotMachine, lines: number, rng: () => number, free = false): SpinResult {
  const { grid, stops } = spinReels(m, rng);
  return { grid, stops, ...evaluate(m, grid, lines, free) };
}

/** A whole round: the paid spin and any free spins it brings. Returns total pay in line-bet units. */
export function playRound(m: SlotMachine, lines: number, rng: () => number): { spins: SpinResult[]; pay: number } {
  const first = spin(m, lines, rng);
  const spins = [first];
  let pay = first.linePay + first.scatterPay;
  for (let i = 0; i < first.freeAwarded; i++) { const s = spin(m, lines, rng, true); spins.push(s); pay += s.linePay + s.scatterPay; }
  return { spins, pay };
}
