// Casino unit 3 + 4 checks:  node tools/casino/rtp.mjs [spins]
//  unit 4: roulette, craps, baccarat, keno, big wheel: exact house edge per bet by enumeration where possible, asserted against the published values,
//  and each game's settle code (the functions the panels call) simulated 1,000,000 times (3-4 standard errors allowed).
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

// ================= unit 4 =================
const SIM = 1000000;
/** Simulate `fn()` (net result per unit staked) SIM times; assert the mean is within 4 standard errors of -exact. */
function simCheck(name, exact, fn, n = SIM) {
  let s = 0, s2 = 0;
  for (let i = 0; i < n; i++) { const x = fn(); s += x; s2 += x * x; }
  const mean = s / n, se = Math.sqrt(Math.max(0, s2 / n - mean * mean) / n);
  const edge = -mean * 100;
  console.log(`    ${name.padEnd(26)} exact ${(exact * 100).toFixed(3).padStart(7)}%   simulated ${edge.toFixed(3).padStart(7)}% (+-${(se * 100 * 2).toFixed(2)})`);
  ok(Math.abs(mean + exact) <= 4 * se + 1e-9, `${name}: simulated ${edge.toFixed(3)}% vs exact ${(exact * 100).toFixed(3)}%`);
}

// ---- roulette ----
const RL = await load('rouletteMath');
console.log('AMERICAN ROULETTE (38 pockets), exact edge by enumeration, then 1,000,000 spins through settle()');
{
  const rng = mk(777);
  ok(RL.WHEEL_ORDER.length === 38 && new Set(RL.WHEEL_ORDER).size === 38, 'wheel order is 38 distinct pockets');
  ok(RL.RED.size === 18, '18 reds');
  const bets = [
    ['straight 17', RL.makeBet('straight', [17]), 35], ['straight 00', RL.makeBet('straight', [RL.DOUBLE_ZERO]), 35], ['split 8-11', RL.makeBet('split', [8, 11]), 17], ['street 13-15', RL.makeBet('street', [13, 14, 15]), 11],
    ['corner 1-5', RL.makeBet('corner', [1, 2, 4, 5]), 8], ['line 7-12', RL.makeBet('line', [7, 8, 9, 10, 11, 12]), 5], ['dozen 2nd', RL.outsideBet('dozen', 2), 2], ['column 3', RL.outsideBet('column', 3), 2],
    ['red', RL.outsideBet('red'), 1], ['black', RL.outsideBet('black'), 1], ['odd', RL.outsideBet('odd'), 1], ['even', RL.outsideBet('even'), 1], ['1-18', RL.outsideBet('low'), 1], ['19-36', RL.outsideBet('high'), 1],
    ['trio 0-00-2', RL.makeBet('trio', [0, 37, 2]), 11], ['five number', RL.FIVE_NUMBER, 6],
  ];
  for (const [name, b, pay] of bets) {
    ok(RL.PAYS[b.kind] === pay, `${name} pays ${pay}`);
    const exact = RL.exactEdge(b);
    const want = b.kind === 'five' ? 6 / 38 * 0 + 3 / 38 : 2 / 38;
    ok(Math.abs(exact - want) < 1e-12, `${name} edge ${exact}`);
    simCheck('roulette ' + name, exact, () => RL.settle([{ bet: b, amount: 1 }], RL.spinPocket(rng)) - 1);
  }
  ok(Math.abs(RL.exactEdge(RL.makeBet('straight', [1])) - 0.0526315789) < 1e-6, 'roulette 5.26%');
  ok(Math.abs(RL.exactEdge(RL.FIVE_NUMBER) - 0.0789473684) < 1e-6, 'five-number 7.89%');
  ok(RL.outsideNums('column', 1).join() === '1,4,7,10,13,16,19,22,25,28,31,34' && RL.outsideNums('red').length === 18 && RL.outsideNums('dozen', 3)[0] === 25, 'outside covers');
  // several bets on one spin: settle adds up
  const multi = [{ bet: RL.makeBet('straight', [17]), amount: 5 }, { bet: RL.outsideBet('black'), amount: 10 }, { bet: RL.outsideBet('dozen', 2), amount: 20 }];
  ok(RL.settle(multi, 17) === 5 * 36 + 10 * 2 + 20 * 3, 'multi-bet settle on 17');
  ok(RL.settle(multi, 0) === 0 && RL.settle(multi, 37) === 0, 'zeros lose outside bets');
  // every pocket comes up about equally often
  const cnt = new Array(38).fill(0); for (let i = 0; i < 380000; i++) cnt[RL.spinPocket(rng)]++;
  ok(cnt.every((c) => Math.abs(c - 10000) < 400), 'pockets uniform');
}

// ---- craps ----
const CR = await load('crapsRules');
console.log('CRAPS: exact edges by enumerating the 36 dice, then rounds simulated through CrapsTable.roll()');
{
  const rng = mk(4242);
  const P2 = (t) => (6 - Math.abs(t - 7)) / 36;
  const totals = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  // field
  let ev = 0; for (const t of totals) { const tb = new CR.CrapsTable(); tb.add('field', 1); ev += P2(t) * (tb.roll(t).returned - 1); }
  console.log(`    field (2 pays 2:1, 12 pays 3:1)  exact ${(-ev * 100).toFixed(3)}%  (published 2.78%)`);
  ok(Math.abs(-ev - 1 / 36) < 1e-12, 'field edge 2.78%');
  // place bets (point on, so they work); stake in the unit
  for (const [n, want] of [[4, 0.0666667], [5, 0.04], [6, 0.0151515], [8, 0.0151515], [9, 0.04], [10, 0.0666667]]) {
    const unit = CR.placeUnit(n), stake = unit * 4;
    let e = 0, resolve = 0;
    for (const t of totals) { const tb = new CR.CrapsTable(); tb.point = n === 8 ? 6 : 8; tb.add('place', stake, n); const r = tb.roll(t); const settled = t === n || t === 7; if (settled) resolve += P2(t); const lost = tb.bets.length ? 0 : stake; e += P2(t) * (r.returned - lost); }
    const edge = -e / (resolve * stake);
    console.log(`    place ${String(n).padEnd(2)}   exact ${(edge * 100).toFixed(3)}%  (published ${(want * 100).toFixed(2)}%)`);
    ok(Math.abs(edge - want) < 5e-6, `place ${n} edge`);
    ok(CR.placePay(n, stake) * 1 === stake * (n === 4 || n === 10 ? 9 / 5 : n === 5 || n === 9 ? 7 / 5 : 7 / 6), `place ${n} pays whole dollars`);
  }
  // free odds: zero edge
  for (const p of [4, 5, 6, 8, 9, 10]) {
    const tb0 = () => { const tb = new CR.CrapsTable(); tb.point = p; const b = tb.add('pass', 10); tb.addOdds(b.id, 10 * CR.oddsMax(p)); return tb; };
    const win = tb0().roll(p).returned - 10 - 10 * CR.oddsMax(p), lose = -(10 + 10 * CR.oddsMax(p));
    const pw = P2(p) / (P2(p) + 6 / 36);
    const oddsOnlyEv = pw * (win - 10) - (1 - pw) * (10 * CR.oddsMax(p));
    ok(Math.abs(oddsOnlyEv) < 1e-9, `odds on ${p} are fair (ev ${oddsOnlyEv})`); void lose;
  }
  // full rounds
  const roll2 = () => { const [a, b] = CR.rollDice(rng); return a + b; };
  const round = (kind, forcePoint) => {
    const tb = new CR.CrapsTable();
    if (forcePoint) tb.point = forcePoint;
    tb.add(kind, 1);
    let back = 0, g = 0;
    while (tb.bets.length && g++ < 1000) { const r = tb.roll(roll2()); back += r.returned; if (forcePoint) tb.point = forcePoint; }
    return back - 1;
  };
  simCheck('craps pass line', 7 / 495, () => round('pass'));
  simCheck("craps don't pass (bar 12)", 3 / 220 + 0 * 1, () => round('dontpass'));
  simCheck('craps come (point on)', 7 / 495, () => round('come', 6));
  simCheck("craps don't come", 3 / 220, () => round('dontcome', 6));
  // pass with maximum odds: edge on total wagered falls
  {
    let net = 0, wag = 0;
    for (let i = 0; i < SIM; i++) {
      const tb = new CR.CrapsTable(); tb.add('pass', 10); let g = 0, back = 0, stake = 10, first = true;
      while (tb.bets.length && g++ < 1000) {
        const t = roll2(), was = tb.point;
        const r = tb.roll(t); back += r.returned;
        if (was === null && tb.point !== null && first) { const b = tb.bets[0]; const add = tb.addOdds(b.id, 10 * CR.oddsMax(tb.point)); stake += typeof add === 'number' ? add : 0; first = false; }
      }
      net += back - stake; wag += stake;
    }
    const e = -net / wag * 100;
    console.log(`    pass + max odds: edge on total wagered ${e.toFixed(3)}%  (flat only 1.414%; 3x-4x-5x odds bring it to about 0.37%)`);
    ok(e > 0.1 && e < 1.2, 'pass with odds edge in range');
  }
  // rules spot-checks
  { const tb = new CR.CrapsTable(); tb.add('pass', 5); tb.add('dontpass', 5); let r = tb.roll(12); ok(r.returned === 5 && tb.bets.length === 0 && tb.point === null, "12 on come-out: pass loses, don't pass pushes"); }
  { const tb = new CR.CrapsTable(); tb.add('pass', 5); tb.roll(6); ok(tb.point === 6, 'point set'); const c = tb.add('come', 5); tb.roll(9); ok(c.num === 9, 'come moves to 9'); const r = tb.roll(7); ok(tb.point === null && tb.bets.length === 0 && r.returned === 0, 'seven out clears pass and come'); }
  { const tb = new CR.CrapsTable(); tb.add('place', 6, 6); const r = tb.roll(7); ok(r.returned === 0 && tb.bets.length === 1, 'place is off on the come-out: 7 does not take it'); }
  { const tb = new CR.CrapsTable(); const p = tb.add('pass', 10); tb.roll(5); ok(tb.addOdds(p.id, 100) === 40, 'odds cap 4x on 5'); const r = tb.roll(5); ok(r.returned === 10 + 10 + 40 + 60 && tb.point === null, 'pass + odds paid 3:2'); }
}

// ---- baccarat ----
const BA = await load('baccaratRules');
console.log('BACCARAT (punto banco): tableau, exact edge (infinite-deck enumeration of every coup), then 1,000,000 coups from the 8-deck shoe');
{
  ok(BA.bankerDraws(3, 8) === false && BA.bankerDraws(3, 9) === true && BA.bankerDraws(4, 1) === false && BA.bankerDraws(4, 2) === true && BA.bankerDraws(5, 3) === false && BA.bankerDraws(5, 4) === true
    && BA.bankerDraws(6, 5) === false && BA.bankerDraws(6, 6) === true && BA.bankerDraws(7, 6) === false && BA.bankerDraws(2, 0) === true && BA.bankerDraws(5, null) === true && BA.bankerDraws(6, null) === false, 'banker tableau');
  // enumerate every sequence of card values (0 four-thirteenths, 1-9 one thirteenth each)
  const vals = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], pr = (v) => (v === 0 ? 4 / 13 : 1 / 13);
  let pW = 0, bW = 0, tW = 0;
  for (const a of vals) for (const b of vals) for (const c of vals) for (const d of vals) {
    const w0 = pr(a) * pr(b) * pr(c) * pr(d);
    let pt = (a + c) % 10, bt = (b + d) % 10; // deal order P B P B
    if (pt >= 8 || bt >= 8) { if (pt > bt) pW += w0; else if (bt > pt) bW += w0; else tW += w0; continue; }
    const pDraw = pt <= 5;
    for (const e of pDraw ? vals : [-1]) {
      const p3 = pDraw ? e : null, pt2 = pDraw ? (pt + e) % 10 : pt, w1 = w0 * (pDraw ? pr(e) : 1);
      const bDraw = BA.bankerDraws(bt, p3);
      for (const f of bDraw ? vals : [-1]) {
        const bt2 = bDraw ? (bt + f) % 10 : bt, w2 = w1 * (bDraw ? pr(f) : 1);
        if (pt2 > bt2) pW += w2; else if (bt2 > pt2) bW += w2; else tW += w2;
      }
    }
  }
  const eP = -(pW - bW), eB = -(bW * 0.95 - pW), eT = -(8 * tW - (1 - tW));
  console.log(`    P ${(pW * 100).toFixed(4)}%  B ${(bW * 100).toFixed(4)}%  T ${(tW * 100).toFixed(4)}%   (8-deck published 44.6247 / 45.8597 / 9.5156)`);
  console.log(`    infinite-deck edge: player ${(eP * 100).toFixed(3)}%  banker ${(eB * 100).toFixed(3)}%  tie ${(eT * 100).toFixed(3)}%   (published 8 decks: 1.24 / 1.06 / 14.36)`);
  ok(Math.abs(eP - 0.01235) < 0.0006 && Math.abs(eB - 0.01058) < 0.0006 && Math.abs(eT - 0.14360) < 0.004, 'baccarat edges near the published values');
  const rng = mk(8008), shoe = new BA.Shoe(rng);
  let np = 0, nb = 0, nt = 0, retP = 0, retB = 0, retT = 0, cards3 = 0;
  for (let i = 0; i < SIM; i++) {
    shoe.maybeShuffle();
    const c = BA.playCoup(() => shoe.draw());
    if (c.winner === 'P') np++; else if (c.winner === 'B') nb++; else nt++;
    cards3 += c.player.length + c.banker.length - 4 > 0 ? 1 : 0;
    const sp = BA.settle({ player: 1, banker: 0, tie: 0 }, c.winner), sb = BA.settle({ player: 0, banker: 1, tie: 0 }, c.winner), st = BA.settle({ player: 0, banker: 0, tie: 1 }, c.winner);
    retP += sp.back - 1; retB += sb.back - 1 - sb.commission; retT += st.back - 1;
  }
  const edge = (r) => -r / SIM;
  console.log(`    simulated (${SIM.toLocaleString()} coups, shoe cut at ${BA.CUT_REMAINING}): P ${(np / SIM * 100).toFixed(2)}%  B ${(nb / SIM * 100).toFixed(2)}%  T ${(nt / SIM * 100).toFixed(2)}%`);
  console.log(`    simulated edge: player ${(edge(retP) * 100).toFixed(3)}%  banker ${(edge(retB) * 100).toFixed(3)}%  tie ${(edge(retT) * 100).toFixed(3)}%`);
  ok(Math.abs(edge(retP) - 0.01235) < 0.0035, 'sim player edge'); ok(Math.abs(edge(retB) - 0.01058) < 0.0035, 'sim banker edge'); ok(Math.abs(edge(retT) - 0.1436) < 0.0105, 'sim tie edge');
  ok(BA.settle({ player: 10, banker: 10, tie: 5 }, 'T').back === 10 + 10 + 45, 'tie pays 8:1 and pushes player/banker');
  ok(BA.settle({ player: 0, banker: 20, tie: 0 }, 'B').commission === 1, '5% commission on 20');
  ok(BA.handTotal([{ r: 13, s: 0 }, { r: 9, s: 1 }]) === 9 && BA.handTotal([{ r: 7, s: 0 }, { r: 8, s: 0 }]) === 5, 'hand totals');
}

// ---- keno ----
const KE = await load('kenoMath');
console.log('KENO: hypergeometric return per spot count (exact), plus draws through settle()');
{
  const rng = mk(31337);
  for (let n = 1; n <= 10; n++) {
    let sum = 0; for (let k = 0; k <= n; k++) sum += KE.hitProbability(n, k);
    ok(Math.abs(sum - 1) < 1e-12, `hit probabilities sum to 1 for ${n} spots`);
    const r = KE.exactRtp(n);
    console.log(`    ${String(n).padStart(2)} spots: return ${(r * 100).toFixed(2)}%  house edge ${((1 - r) * 100).toFixed(2)}%   (top prize ${KE.PAYTABLE[n][n]} for 1, 1 in ${Math.round(1 / KE.hitProbability(n, n)).toLocaleString()})`);
    ok(1 - r >= 0.20 && 1 - r <= 0.30, `keno ${n} spots edge ${(1 - r) * 100} outside 20-30%`);
  }
  ok(Math.abs(KE.hitProbability(1, 1) - 0.25) < 1e-12 && Math.abs(KE.hitProbability(2, 2) - (20 * 19) / (80 * 79)) < 1e-12, 'hypergeometric spot checks');
  for (let i = 0; i < 2000; i++) { const d = KE.drawNumbers(rng); ok(d.length === 20 && new Set(d).size === 20 && d.every((x) => x >= 1 && x <= 80), 'draw is 20 distinct of 1-80'); if (fail) break; }
  for (let n = 1; n <= 10; n++) { const q = KE.quickPick(n, rng); ok(q.length === n && new Set(q).size === n, 'quick pick distinct'); }
  for (const n of [1, 2, 3, 4]) { const picks = Array.from({ length: n }, (_, i) => i + 1); simCheck(`keno ${n} spots`, 1 - KE.exactRtp(n), () => KE.settle(picks, KE.drawNumbers(rng), 1) - 1); }
  { const picks = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]; let s = 0; const N = 400000; for (let i = 0; i < N; i++) s += KE.settle(picks, KE.drawNumbers(rng), 1) - 1; console.log(`    10 spots, ${N.toLocaleString()} plays: measured return ${((1 + s / N) * 100).toFixed(1)}% (exact ${(KE.exactRtp(10) * 100).toFixed(1)}%; big prizes are rare, so noisy)`); }
}

// ---- big wheel ----
const WH = await load('wheelMath');
console.log('BIG WHEEL (54 segments): exact edge per spot, then 1,000,000 spins through settle()');
{
  const rng = mk(54545);
  ok(WH.WHEEL.length === 54, 'wheel has 54 segments');
  for (const k of WH.SPOTS) ok(WH.WHEEL.filter((x) => x === k).length === WH.COUNTS[k], `${k} count`);
  const pub = { '1': 11.11, '2': 16.67, '5': 22.22, '10': 18.52, '20': 22.22, joker: 24.07, logo: 24.07 };
  let adj = 0; for (let i = 0; i < 54; i++) if (WH.WHEEL[i] === WH.WHEEL[(i + 1) % 54]) adj++;
  console.log('    wheel: ' + WH.WHEEL.map((k) => (k === 'joker' ? 'J' : k === 'logo' ? 'L' : k)).join(' ') + `   (${adj} neighbouring pairs alike)`);
  for (const k of WH.SPOTS) {
    const e = WH.exactEdge(k);
    ok(Math.abs(e * 100 - pub[k]) < 0.006, `${k} edge ${(e * 100).toFixed(2)} vs published ${pub[k]}`);
    simCheck(`wheel ${k === 'joker' || k === 'logo' ? k : '$' + k}  (${WH.COUNTS[k]}/54, ${WH.PAYS[k]}:1)`, e, () => WH.settle({ [k]: 1 }, WH.spinSegment(rng)) - 1);
  }
  ok(WH.settle({ '5': 10, '1': 5, joker: 1 }, WH.WHEEL.indexOf('5')) === 10 * 6, 'multi-bet wheel settle');
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fail ? `\n${fail} FAILURES` : '\nall casino checks passed');
process.exit(fail ? 1 : 0);
