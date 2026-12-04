// Casino unit 3 checks:  node tools/casino/rtp.mjs [spins]
//  - Monte Carlo RTP for every slot machine (default 1,000,000 paid spins each, at full lines and at one line)
//  - video poker hand evaluator on fixed hands + 200,000 random deal/no-hold hands vs the exact frequencies
//  - blackjack: 200,000 rounds of basic strategy, house edge
// The pure maths (src/game/casino/*Math.ts, blackjackRules.ts) is bundled with esbuild (it ships with vite) and
// imported here, so what is measured is the code the game plays. Seeded, so runs repeat.
import { build } from 'esbuild';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'casino-'));
async function load(name) {
  const out = path.join(tmp, name + '.mjs');
  await build({ entryPoints: [path.join(root, 'src/game/casino', name + '.ts')], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
  return import(pathToFileURL(out).href);
}
function mk(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

let fail = 0;
const ok = (c, msg) => { if (!c) { fail++; console.log('  FAIL', msg); } };

// ---- slots ----
const N = Number(process.argv[2] || 1000000);
const S = await load('slotsMath');
console.log(`SLOTS (${N.toLocaleString()} paid spins per machine and line count, seeded)`);
for (const m of S.SLOT_MACHINES) {
  const rng = mk(12345);
  for (const lines of [m.lines.length, 1]) {
    let paid = 0, back = 0, hits = 0, trig = 0, big = 0;
    for (let i = 0; i < N; i++) {
      const r = S.playRound(m, lines, rng);
      paid += lines; back += r.pay;
      if (r.pay > 0) hits++;
      if (r.spins[0].freeAwarded) trig++;
      if (r.pay >= lines * 50) big++;
    }
    const rtp = back / paid * 100;
    console.log(`  ${m.title.padEnd(24)} lines=${String(lines).padStart(2)}  RTP ${rtp.toFixed(2)}%  hit ${(hits / N * 100).toFixed(1)}%  free-spin trigger 1 in ${trig ? Math.round(N / trig) : '-'}  50x+ 1 in ${big ? Math.round(N / big) : '-'}`);
    if (lines === m.lines.length) ok(rtp >= 88 && rtp <= 96, `${m.title} RTP ${rtp.toFixed(2)} outside 88-96`);
  }
}

// ---- video poker ----
const V = await load('videoPokerMath');
console.log('VIDEO POKER evaluator');
const H = (s) => s.split(' ').map(V.parseCard);
const cases = [
  ['AS KS QS JS 10S', 'royal'], ['9H 8H 7H 6H 5H', 'straightflush'], ['AH 2H 3H 4H 5H', 'straightflush'], ['AH AD AC AS 3C', 'four'], ['KH KD KC 4S 4C', 'fullhouse'],
  ['2H 9H JH 4H 7H', 'flush'], ['5H 6D 7C 8S 9S', 'straight'], ['AH 2D 3C 4S 5S', 'straight'], ['10H JD QC KS AS', 'straight'], ['QH KD AC 2S 3S', 'nothing'],
  ['KH AD 2C 3S 4S', 'nothing'], ['7H 7D 7C 2S KS', 'three'], ['9H 9D 4C 4S KS', 'twopair'], ['JH JD 4C 5S 9S', 'jacks'], ['10H 10D 4C 5S 9S', 'nothing'],
  ['AH AD 4C 5S 9S', 'jacks'], ['2H 2D 2C 2S 9S', 'four'], ['QH QD KC KS KD', 'fullhouse'],
];
for (const [h, want] of cases) { const got = V.evaluate(H(h)); ok(got === want, `${h} -> ${got}, wanted ${want}`); }
console.log('  fixed hands:', cases.length, 'checked');
ok(V.payout('royal', 5) === 4000 && V.payout('royal', 1) === 250 && V.payout('fullhouse', 3) === 27 && V.payout('flush', 1) === 6 && V.payout('jacks', 5) === 5 && V.payout('nothing', 5) === 0, 'pay table');
{
  const rng = mk(99), cnt = {}, T = 200000;
  for (let i = 0; i < T; i++) { const d = V.shuffled(rng); const k = V.evaluate(d.slice(0, 5)); cnt[k] = (cnt[k] || 0) + 1; }
  const exact = { royal: 4, straightflush: 36, four: 624, fullhouse: 3744, flush: 5108, straight: 10200, three: 54912, twopair: 123552, jacks: 337920 };
  console.log('  200,000 random 5-card deals (measured vs exact):');
  for (const k of Object.keys(exact)) {
    const m = (cnt[k] || 0) / T, e = exact[k] / 2598960;
    console.log(`    ${k.padEnd(14)} ${(m * 100).toFixed(3)}%  vs ${(e * 100).toFixed(3)}%`);
    if (e > 0.003) ok(Math.abs(m - e) / e < 0.06, `${k} frequency off`);
  }
}

// ---- blackjack ----
const B = await load('blackjackRules');
console.log('BLACKJACK basic strategy, 6 decks, dealer stands on 17, 3:2, double any two + after split, split to 4 hands, no surrender, no insurance');
{
  const rng = mk(2026), R = 200000;
  const shoe = new B.Shoe(rng);
  let net = 0, bet = 0, wins = 0, losses = 0, pushes = 0, bjs = 0;
  for (let i = 0; i < R; i++) {
    const res = B.playBasic(shoe);
    net += res.net; bet += res.staked;
    if (res.net > 0) wins++; else if (res.net < 0) losses++; else pushes++;
    bjs += res.bj ? 1 : 0;
  }
  const edge = -net / bet * 100;
  console.log(`  ${R.toLocaleString()} rounds: net ${net.toFixed(1)} units on ${bet.toFixed(0)} staked, house edge ${edge.toFixed(2)}% (per unit staked)  win ${(wins / R * 100).toFixed(1)}% push ${(pushes / R * 100).toFixed(1)}% lose ${(losses / R * 100).toFixed(1)}%, naturals ${(bjs / R * 100).toFixed(2)}%`);
  ok(edge > -0.8 && edge < 1.6, 'blackjack edge outside sanity range');
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fail ? `\n${fail} FAILURES` : '\nall casino checks passed');
process.exit(fail ? 1 : 0);
