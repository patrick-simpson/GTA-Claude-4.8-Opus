// Multiplayer lag when people are hit (Dec 4, "weird lagging sometimes, especially when people are hit"): three headless
// browsers against a LOCAL home service (server/home/main.ts), through a proxy that delays and jitters every byte as a
// phone's connection does. Never the live town.
//
//   node tools/net/hitlag.mjs                       every scenario, 3 rounds each, 120 ms +-40 one way, 1% stalls
//   node tools/net/hitlag.mjs --lag 200 --jitter 60 --loss 0.02 --rounds 2 --scen fist,car
//   node tools/net/hitlag.mjs --json scratch/hitlag-after.json     also write the numbers
//   node tools/net/hitlag.mjs --compare scratch/hitlag-before.json  print before/after side by side
//
// A (the attacker), B (the one hit) and C (somebody watching). Scenarios:
//   fist     A punches B from an arm's length (the game's own fire input).
//   gun      A shoots B with the pistol from 8 m.
//   car      A drives a sedan into B at 14 m/s.
//   traffic  B is run down by one of the town's cars on B's own screen (the same call Player.update makes).
// Measured on every page, from a recorder run as the last of game.systems each frame:
//   react     ms from the blow (A's claim leaving / A's car touching B as A is shown B / B's own fall) until the copy
//             of B on that screen is seen to react (down, flying, or moved 0.3 m). On B: B's own reaction.
//   err       how far the copy of B on A and C is from where B really was, with the screen's own delay taken out:
//             max and 95th percentile, m. Rubber-banding is a large err.
//   snaps     frames in which the copy jumped further than B's own motion could explain (> 0.35 m and > 1.5x), and
//             the largest jump, m.
//   frames    the longest frame on each page in the 1.5 s after the blow against the median before it, ms; long tasks.
//   bytes     what each page sent and received over the 1.5 s after the blow.
// Prints the numbers per scenario (median over rounds) and exits 0; it measures, it does not judge.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import net from 'node:net';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { boot } from '../pw.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const LAG = +arg('lag', 120), JITTER = +arg('jitter', 40), LOSS = +arg('loss', 0.01), ROUNDS = +arg('rounds', 3);
const SCEN = String(arg('scen', 'fist,gun,car,traffic')).split(',');
const TRACE = process.argv.includes('--trace');
const JSON_OUT = arg('json', ''), COMPARE = arg('compare', '');
const PORT = 8861, PROXY = 8862, LOOKUP = 8863;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const med = (a) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const pct = (a, q) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; };

// ── The service, and a proxy in front of it that is a phone's connection ──
const tmp = mkdtempSync(path.join(tmpdir(), 'pc-hitlag-'));
const home = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(ROOT, 'server', 'home', 'main.ts')], { stdio: 'ignore', env: { ...process.env, PC_PORT: String(PORT), PC_STATE: path.join(tmp, 'h') } });
// Each direction of each connection: every chunk is held for half the lag (each player's own link is one hop of the
// two between them) plus jitter, never overtaking the one before (TCP keeps order). A lost packet is a stall: TCP
// sends it again a retransmit timeout later, and everything behind it waits too.
function pipe(from, to) {
  // (One queue and one timer per direction: separate timers can fire a millisecond out of order and garble the stream.)
  const q = [];
  let last = 0, timer = null, ended = false;
  const drain = () => {
    timer = null;
    const now = Date.now();
    while (q.length && q[0][0] <= now) { const [, buf] = q.shift(); if (!to.destroyed) to.write(buf); }
    if (q.length) timer = setTimeout(drain, Math.max(1, q[0][0] - now));
    else if (ended) to.destroy();
  };
  from.on('data', (buf) => {
    const now = Date.now();
    let at = now + LAG / 2 + (Math.random() * 2 - 1) * JITTER / 2;
    if (Math.random() < LOSS) at += 200;
    at = Math.max(at, last);
    last = at;
    q.push([at, buf]);
    if (!timer) timer = setTimeout(drain, Math.max(1, q[0][0] - now));
  });
  from.on('close', () => { ended = true; if (!timer) drain(); });
  from.on('error', () => {});
}
const proxy = net.createServer((c) => {
  const s = net.connect(PORT, '127.0.0.1');
  pipe(c, s); pipe(s, c);
}).listen(PROXY, '127.0.0.1');
const lookup = createServer((req, res) => {
  if (req.url.split('?')[0] !== '/main') { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': req.headers.origin ?? '*' }).end(JSON.stringify({ u: `http://127.0.0.1:${PROXY}` }));
}).listen(LOOKUP, '127.0.0.1');
const up = async () => { for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) return true; } catch { /* not yet */ } await sleep(300); } return false; };
const query = `q=low&net=${encodeURIComponent(`ws://127.0.0.1:${PROXY}`)}&netmain=${encodeURIComponent(`http://127.0.0.1:${LOOKUP}`)}`;

// ── The recorder in each page ──
function installRecorder() {
  const G = window.__game.game, N = G.net, rags = G.people.rag;
  if (window.__rec) return;
  const T0 = performance.timeOrigin;
  const R = window.__rec = { f: [], lt: [], last: 0, prog: [], np: 0 };
  // Draw calls that took long: on ANGLE/D3D11 the first draw of a material with a new vertex layout makes its executable then.
  R.draws = [];
  const Rn = G.renderer, rbd = Rn.renderBufferDirect.bind(Rn);
  Rn.renderBufferDirect = (c, sc, geo, m, o, gr) => { const a = performance.now(); rbd(c, sc, geo, m, o, gr); const d = performance.now() - a; if (d > 40) R.draws.push([T0 + a, Math.round(d), `${o.name || o.type} (${m.type}${m.name ? ' ' + m.name : ''}) in ${o.parent?.name || o.parent?.type}`]); };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) R.lt.push([T0 + e.startTime, e.duration]); }).observe({ type: 'longtask' }); } catch { /* none */ }
  // The body as drawn: where the person is (a ragdoll keeps that at its pelvis while it flies), and whether it flies.
  const pos = (p) => [p.x, p.z, rags.flying(p) ? 1 : 0];
  G.systems.push({ tag: 'hitrec', update() {
    const now = performance.now(), dt = R.last ? now - R.last : 0;
    R.last = now;
    const me = G.player.person, a = pos(me), v = G.player.vehicle, st = N.fight.stats;
    const row = [T0 + now, dt, a[0], a[1], a[2], me.pose === 'down' || G.player.mode === 'tumble' ? 1 : 0, st.claimsSent, st.claimsDone, v ? v.x : NaN, v ? v.z : NaN];
    for (const r of N.remotes.values()) { const p = r.body; if (!p) continue; const b = pos(p); row.push(r.id, b[0], b[1], b[2], p.pose === 'down' ? 1 : 0); }
    R.f.push(row);
    // Shader programs: a new one is compiled on the main thread (unless core/warmup.ts got there first).
    const np = G.renderer.info.programs?.length ?? 0;
    if (np !== R.np) { R.prog.push([T0 + now, np - R.np]); R.np = np; }
    if (R.f.length > 20000) R.f.splice(0, 5000);
  } });
}
const rows = (t, a, b) => t.page.evaluate(([a, b]) => window.__rec.f.filter((r) => r[0] >= a && r[0] <= b), [a, b]);
const draws = (t, a, b) => t.page.evaluate(([a, b]) => window.__rec.draws.filter((r) => r[0] >= a && r[0] <= b).map((r) => `${r[1]} ms ${r[2]}`), [a, b]);
const longs = (t, a, b) => t.page.evaluate(([a, b]) => window.__rec.lt.filter((r) => r[0] >= a && r[0] <= b).concat(window.__rec.prog.filter((r) => r[0] >= a && r[0] <= b).map((r) => [r[0], 0, r[1]])), [a, b]);
const remoteOf = (row, id) => { for (let i = 10; i + 4 < row.length; i += 5) if (row[i] === id) return { x: row[i + 1], z: row[i + 2], rag: row[i + 3], down: row[i + 4] }; return null; };

const open = [];
async function visitor(tag) {
  const t = await boot({ start: false, query, width: 480, height: 270 });
  open.push(t); t.tag = tag;
  t.wire = [];
  t.page.on('websocket', (ws) => {
    ws.on('framesent', (f) => t.wire.push([Date.now(), 1, typeof f.payload === 'string' ? f.payload.length : f.payload.length]));
    ws.on('framereceived', (f) => t.wire.push([Date.now(), 0, typeof f.payload === 'string' ? f.payload.length : f.payload.length]));
  });
  t.net = () => t.page.evaluate(() => window.__game.net());
  t.ev = (fn, a) => t.page.evaluate(fn, a);
  t.go = (x, z, h = 0) => t.ev(([x, z, h]) => { const g = window.__game.game; if (g.player.vehicle) g.player.exit(); window.__game.teleport(x, z, h); }, [x, z, h]);
  await t.ev(() => window.__game.start());
  return t;
}
const calm = (t) => t.ev(() => {
  const g = window.__game.game, p = g.systems.find((s) => s.tag === 'police');
  g.player.heat = 0; if (p) p.clear();
  g.player.health = 100;
  if (g.player.mode === 'dead') g.player.reset?.();
});
const hold = (t, a) => t.ev((a) => window.__game.game.input.press(a), a);
const letGo = (t, a) => t.ev((a) => window.__game.game.input.held.delete(a), a);

// ── One blow, measured ──
const SPOT = { x: -360, z: 294.8 };
async function settle(ts, ids, where) {
  for (const end = Date.now() + 15000; Date.now() < end;) {
    const ok = await Promise.all(ts.map((t) => t.ev(([ids, where]) => {
      const N = window.__game.game.net;
      for (let i = 0; i < ids.length; i++) { const r = N.remotes.get(ids[i]); if (ids[i] === N.conn.id) continue; if (!r || !r.body || Math.hypot(r.x - where[i][0], r.z - where[i][1]) > 0.6) return false; }
      return true;
    }, [ids, where])));
    if (ok.every(Boolean)) return true;
    await sleep(200);
  }
  return false;
}

async function blow(kind, A, B, C, ids, lane) {
  const [aid, bid, cid] = ids;
  for (const t of [A, B, C]) await calm(t);
  const z = SPOT.z + lane * 5;
  const bx = SPOT.x + 14, cx = bx, cz = z + 9;
  const ax = kind === 'fist' ? bx - 1.0 : kind === 'gun' ? bx - 8 : kind === 'car' ? bx - 26 : bx - 12;
  await B.go(bx, z, -Math.PI / 2);
  await C.go(cx, cz, Math.PI);
  await A.go(ax, z, Math.PI / 2);
  if (kind === 'gun') await A.ev(() => { const w = window.__game.game.player.weapons; w.giveAll(); w.mags[1] = 12; w.select(1); });
  else await A.ev(() => window.__game.game.player.weapons.select(0));
  if (kind === 'car') await A.ev(() => window.__game.drive('sedan'));
  const ok = await settle([A, B, C], [aid, bid, cid], [[ax, z], [bx, z], [cx, cz]]);
  await sleep(1200);
  const t0 = Date.now();
  if (kind === 'fist' || kind === 'gun') {
    await hold(A, 'fire'); await sleep(kind === 'fist' ? 300 : 150); await letGo(A, 'fire');
  } else if (kind === 'car') {
    await A.ev(() => { const g = window.__game.game; window.__push = setInterval(() => { const v = g.player.vehicle; if (v) { v.vx = Math.sin(v.h) * 14; v.vz = Math.cos(v.h) * 14; } }, 30); });
    for (const end = Date.now() + 6000; Date.now() < end;) {
      const d = await B.ev(() => window.__game.game.player.mode === 'tumble');
      if (d) break;
      await sleep(60);
    }
    await sleep(400);
    await A.ev(() => { clearInterval(window.__push); const v = window.__game.game.player.vehicle; if (v) { v.vx = 0; v.vz = 0; } });
  } else {
    // One of the town's cars, 15 m/s, from B's left: Player.update's own rule for a car that drives into her.
    await B.ev(() => { const P = window.__game.game.player; P.damage(20); P.knockDown(15 * 0.8 + 2, 0, 2.6, { vx: 15, vz: 0 }); });
  }
  await sleep(4500);
  const a = t0 - 1500, b = t0 + 9000;
  const [fa, fb, fc] = await Promise.all([rows(A, a, b), rows(B, a, b), rows(C, a, b)]);
  const [la, lb, lc] = await Promise.all([longs(A, a, b), longs(B, a, b), longs(C, a, b)]);
  const slowDraws = { A: await draws(A, a, b), B: await draws(B, a, b), C: await draws(C, a, b) };
  if (kind === 'car') await A.ev(() => { const g = window.__game.game; if (g.player.vehicle) g.player.exit(); });
  const res = analyse(kind, { A: fa, B: fb, C: fc }, { A: la, B: lb, C: lc }, { A: A.wire, B: B.wire, C: C.wire }, bid, t0, ok, aid);
  for (const P of ['A', 'B', 'C']) if (slowDraws[P].length) console.log(`    slow draws on ${P}: ${slowDraws[P].join('; ')}`);
  return res;
}

function analyse(kind, F, L, W, bid, t0, settled, aid) {
  const out = { kind, settled };
  const fb = F.B.filter((r) => r[0] >= t0 - 200);
  // B's own reaction: down / tumbling / flying.
  const c0 = fb[0] ? fb[0][7] : 0;
  const hitRow = fb.find((r) => r[5] || r[4] || r[7] > c0);
  if (!hitRow) { out.missed = true; return out; }
  const tB = hitRow[0];
  // The blow as the attacker saw it.
  let tA = tB;
  if (kind === 'fist' || kind === 'gun') {
    const c0 = F.A.find((r) => r[0] >= t0 - 100);
    const r = F.A.find((r) => r[0] >= t0 - 100 && c0 && r[6] > c0[6]);
    if (r) tA = r[0];
  } else if (kind === 'car') {
    const r = F.A.find((r) => { if (r[0] < t0 || isNaN(r[8])) return false; const o = remoteOf(r, bid); return o && Math.hypot(r[8] - o.x, r[9] - o.z) < 2.6; });
    if (r) tA = r[0];
  }
  out.victimDelay = Math.round(tB - tA);
  // B's true path.
  const before = fb.filter((r) => r[0] < tB);
  const bx0 = before.length ? before[before.length - 1][2] : hitRow[2], bz0 = before.length ? before[before.length - 1][3] : hitRow[3];
  const trueAt = (t) => { let lo = null; for (const r of F.B) { if (r[0] > t) break; lo = r; } return lo; };
  for (const P of ['A', 'C']) {
    const f = F[P];
    const pre = f.filter((r) => r[0] < tA - 20).map((r) => remoteOf(r, bid)).filter(Boolean);
    const p0 = pre.length ? pre[pre.length - 1] : null;
    const seen = f.find((r) => { if (r[0] < tA - 20) return false; const o = remoteOf(r, bid); return o && (o.rag || o.down || (p0 && Math.hypot(o.x - p0.x, o.z - p0.z) > 0.3)); });
    const o = { react: seen ? Math.round(seen[0] - (P === 'A' ? tA : tB)) : null };
    // Run down: how far the car (as this screen draws it) still was from them when they were first shown reacting.
    if (seen && kind === 'car') { const ca = remoteOf(seen, aid), ob = remoteOf(seen, bid); if (ca && ob) o.carGap = +Math.hypot(ca.x - ob.x, ca.z - ob.z).toFixed(2); }
    if (seen) {
      const d = seen[0] - tB;
      const errs = [], jumps = [];
      let snaps = 0, maxJump = 0, prev = null, prevT = null;
      for (const r of f) {
        if (r[0] < seen[0] || r[0] > tB + 3500) continue;
        const ob = remoteOf(r, bid), tr = trueAt(r[0] - Math.max(0, d));
        if (!ob || !tr) continue;
        errs.push(Math.hypot(ob.x - tr[2], ob.z - tr[3]));
        if (prev) {
          const j = Math.hypot(ob.x - prev.x, ob.z - prev.z);
          const t1 = trueAt(prevT - Math.max(0, d)), tj = t1 ? Math.hypot(tr[2] - t1[2], tr[3] - t1[3]) : 0;
          if (j > 0.35 && j > 1.5 * tj + 0.1) snaps++;
          maxJump = Math.max(maxJump, j); jumps.push(j);
        }
        prev = ob; prevT = r[0];
      }
      o.errMax = +Math.max(0, ...errs).toFixed(2); o.err95 = +pct(errs, 0.95).toFixed(2);
      o.snaps = snaps; o.maxJump = +maxJump.toFixed(2);
    }
    out[P] = o;
  }
  if (TRACE) {
    console.log(`    trace ${kind}: t (ms from B's fall) | B true x z rag down | C shown x z rag down | A shown x z rag down`);
    let next = tB - 200;
    for (const r of F.C) {
      if (r[0] < next || r[0] > tB + 3000) continue;
      next = r[0] + 50;
      const tr = trueAt(r[0]), oc = remoteOf(r, bid);
      const ra = F.A.find((x) => x[0] >= r[0]), oa = ra && remoteOf(ra, bid);
      const f = (o) => o ? `${o.x.toFixed(2)} ${o.z.toFixed(2)} ${o.rag} ${o.down}` : '-';
      console.log(`    ${Math.round(r[0] - tB)} | ${tr ? `${tr[2].toFixed(2)} ${tr[3].toFixed(2)} ${tr[4]} ${tr[5]}` : '-'} | ${f(oc)} | ${f(oa)}`);
    }
  }
  out.B = { travel: +Math.hypot(fb[fb.length - 1][2] - bx0, fb[fb.length - 1][3] - bz0).toFixed(2) };
  // Frames and long tasks around the blow, on each page.
  for (const P of ['A', 'B', 'C']) {
    const f = F[P], tH = P === 'A' ? tA : tB;
    const base = f.filter((r) => r[0] < tH - 100 && r[0] > tH - 1500 && r[1] > 0).map((r) => r[1]);
    const win = f.filter((r) => r[0] >= tH - 50 && r[0] <= tH + 1500).map((r) => r[1]);
    const lt = L[P].filter((x) => x[0] >= tH - 50 && x[0] <= tH + 1500 && x.length === 2);
    const progs = L[P].filter((x) => x[0] >= tH - 50 && x[0] <= tH + 1500 && x.length === 3).reduce((s, x) => s + Math.max(0, x[2]), 0);
    const w = W[P].filter((x) => x[0] >= tH - 50 && x[0] <= tH + 1500);
    const wb = W[P].filter((x) => x[0] >= tH - 3050 && x[0] < tH - 1550);
    Object.assign(out[P] ??= {}, {
      frameMed: Math.round(med(base)), frameMax: Math.round(Math.max(0, ...win)), spike: Math.round(Math.max(0, ...win) - med(base)),
      progs, longMs: Math.round(lt.reduce((s, x) => s + x[1], 0)), longMax: Math.round(Math.max(0, ...lt.map((x) => x[1]))),
      sentB: w.filter((x) => x[1]).reduce((s, x) => s + x[2], 0), sentN: w.filter((x) => x[1]).length,
      gotB: w.filter((x) => !x[1]).reduce((s, x) => s + x[2], 0), gotN: w.filter((x) => !x[1]).length,
      baseSentB: wb.filter((x) => x[1]).reduce((s, x) => s + x[2], 0), baseGotB: wb.filter((x) => !x[1]).reduce((s, x) => s + x[2], 0),
    });
  }
  return out;
}

function summarise(results) {
  const S = {};
  for (const k of SCEN) {
    const rs = results.filter((r) => r.kind === k && !r.missed);
    const m = (P, key) => { const v = rs.map((r) => r[P]?.[key]).filter((x) => typeof x === 'number' && !isNaN(x)); return v.length ? +med(v).toFixed(2) : null; };
    const mx = (P, key) => { const v = rs.map((r) => r[P]?.[key]).filter((x) => typeof x === 'number' && !isNaN(x)); return v.length ? +Math.max(...v).toFixed(2) : null; };
    S[k] = {
      rounds: rs.length, missed: results.filter((r) => r.kind === k && r.missed).length, victimDelay: rs.length ? med(rs.map((r) => r.victimDelay)) : null,
      reactA: m('A', 'react'), reactB: 0, reactC: m('C', 'react'), carGapC: m('C', 'carGap'),
      errA: m('A', 'errMax'), errC: m('C', 'errMax'), err95C: m('C', 'err95'),
      snapsA: m('A', 'snaps'), snapsC: m('C', 'snaps'), jumpA: mx('A', 'maxJump'), jumpC: mx('C', 'maxJump'),
      frameMedB: m('B', 'frameMed'), spikeA: mx('A', 'spike'), spikeB: mx('B', 'spike'), spikeC: mx('C', 'spike'), spikeMedB: m('B', 'spike'), longB: mx('B', 'longMax'),
      progsA: mx('A', 'progs'), progsB: mx('B', 'progs'), progsC: mx('C', 'progs'),
      sentA: m('A', 'sentB'), sentB: m('B', 'sentB'), gotC: m('C', 'gotB'), sentNA: m('A', 'sentN'), sentNB: m('B', 'sentN'),
    };
  }
  return S;
}

let results = [];
try {
  if (!(await up())) throw new Error('the local home service did not start (run `npm install` in server/ once)');
  console.log(`hitlag: ${LAG} ms +-${JITTER} one way between players, ${(LOSS * 100).toFixed(1)}% stalls of 200 ms, ${ROUNDS} round(s) of ${SCEN.join(', ')}`);
  const A = await visitor('A');
  await sleep(1500);
  const B = await visitor('B');
  const C = await visitor('C');
  let ids = null;
  for (let i = 0; i < 150 && !ids; i++) {
    const ns = await Promise.all([A.net(), B.net(), C.net()]);
    if (ns.every((n) => n.status === 'online' && (n.remotes?.length ?? 0) >= 2)) ids = ns.map((n) => n.id);
    else await sleep(300);
  }
  if (!ids) throw new Error('the three never saw each other');
  for (const t of [A, B, C]) await t.ev(installRecorder);
  let lane = 0;
  for (let r = 0; r < ROUNDS; r++) {
    for (const k of SCEN) {
      let res = await blow(k, A, B, C, ids, lane++ % 4);
      // (A blow that never landed, a round still loading or a car that went by: once more, in the next lane.)
      if (res.missed) { await sleep(1500); res = await blow(k, A, B, C, ids, lane++ % 4); }
      results.push(res);
      console.log(`  ${k} #${r + 1}: ${res.missed ? 'MISSED (B was never hit)' : `victim +${res.victimDelay} ms; A sees it +${res.A?.react} ms (err ${res.A?.errMax} m, ${res.A?.snaps} snaps, jump ${res.A?.maxJump}); C +${res.C?.react} ms (err ${res.C?.errMax}, ${res.C?.snaps} snaps); spikes A/B/C ${res.A?.spike}/${res.B?.spike}/${res.C?.spike} ms (new shaders ${res.A?.progs}/${res.B?.progs}/${res.C?.progs}); B sent ${res.B?.sentN} frames ${res.B?.sentB} B`}`);
      await sleep(1500);
    }
  }
  const S = summarise(results);
  console.log('\nmedian per scenario (react ms; err/jump m; spikes ms over the median frame; bytes over 1.5 s after the blow)');
  console.table(S);
  for (const t of open) if (t.errors.length) console.log(`${t.tag}: page errors: ${t.errors.slice(0, 3).join(' | ')}`);
  if (JSON_OUT) writeFileSync(path.resolve(ROOT, JSON_OUT), JSON.stringify({ lag: LAG, jitter: JITTER, loss: LOSS, summary: S, results }, null, 1));
  if (COMPARE) {
    const before = JSON.parse(readFileSync(path.resolve(ROOT, COMPARE), 'utf8')).summary;
    console.log(`\nbefore (${COMPARE}) -> now`);
    for (const k of SCEN) {
      if (!before[k]) continue;
      const line = Object.keys(S[k]).filter((key) => key !== 'rounds' && key !== 'missed').map((key) => `${key} ${before[k][key]}->${S[k][key]}`).join('  ');
      console.log(`  ${k}: ${line}`);
    }
  }
} catch (e) {
  console.log('FAIL ', String(e && e.message || e));
  process.exitCode = 1;
} finally {
  for (const t of open) await t.close().catch(() => {});
  try { home.kill('SIGTERM'); } catch { /* gone */ }
  proxy.close(); lookup.close();
  await sleep(500);
  try { rmSync(tmp, { recursive: true, force: true }); } catch { /* busy */ }
}
process.exit(process.exitCode ?? 0);
