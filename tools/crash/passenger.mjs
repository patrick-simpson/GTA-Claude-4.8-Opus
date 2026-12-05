// Passengers in crashes (owner, Dec 4: "When a car crashes and there's a passenger the passenger gets sent through the
// vehicle"). Single player (net=0) by default; --net is the multiplayer half: D drives into the wall with P riding,
// against the LOCAL service only (the Node home, as tools/net/*.mjs; never the live town), P's own screen and D's.
//
//   node tools/crash/passenger.mjs [--legacy] [--noshots] [--trace]
//   node tools/crash/passenger.mjs --net [--quick] [--legacy] [--trace]
//
// Each case puts the player in a seat of a car (Player.ride, seated every step as net/ride.ts does, or at the wheel)
// and crashes it: head-on into a wall at several speeds, a T-bone from either side, a passenger in the striking car, a
// flat-nosed bus, a wreck at rest, and the driver. Above THROW (net/ride.ts THROW_IMPACT) she is thrown with
// Player.eject; below it she must stay seated. Sampled every 1/60 s step, with the car as it is that step:
//  - from the moment she is thrown, her centre of mass is never inside the car's body (the box to the belt line, the
//    cabin to the roof: ent/ragdoll.ts carTop), and neither is any point of the path between two samples;
//  - it never goes below the ground;
//  - below THROW she is in her seat every step and still riding at the end;
//  - thrown, she ends outside the car and on her feet again (control back) within a few seconds.
// --legacy throws her the way net/ride.ts did before Dec 4 (a bail-out from the door, then a second throw, the car's
// speed from before the hit as a passenger's screen has it), for the before/after numbers.
// Pictures in scratch/quality2/ (unless --noshots). PASS or FAIL per check, ALL PASS at the end; exits 1 on a FAIL.

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { boot, ROOT } from '../pw.mjs';

const LEGACY = process.argv.includes('--legacy');
const SHOTS = !process.argv.includes('--noshots');
const THROW = 22;
const BELT = 0.62, CF = 0.3, CR = 0.72;
/** Half the trunk's thickness: a centre of mass nearer the body than this has her shoulder or hip in the panel. */
const BODY = 0.22;
const OUT = path.join(ROOT, 'scratch', 'quality2', 'passenger');
const TRACE = process.argv.includes('--trace');
if (SHOTS) mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };

// ── --net: a passenger in another player's car, both screens (LOCAL service only: the Node home, as tools/net/*.mjs) ──
if (process.argv.includes('--net')) {
  const { services, wait, sleep } = await import('../net/hardlib.mjs');
  const S = services({ main: 8981, lookup: 8982, backup: 8983 });
  S.startMain(); S.startBackup();
  // Body samples every frame on each screen: P's own (its ragdoll's centre of mass, or the seat) against P's copy of
  // D's car; and P's body as D's screen draws it against D's own car.
  const RIG = `(() => {
    const g = window.__game.game, rag = g.people.rag, buf = new Float32Array(32);
    window.__S = { f: [], on: false, cruise: 0, hit: 0 };
    g.on('impact', (e) => { if (e.vehicle === g.player.vehicle || e.other === g.player.vehicle) window.__S.hit = Math.max(window.__S.hit, e.speed); });
    g.systems.push({ update() {
      const S = window.__S, net = g.net, p = g.player;
      const mine = p.vehicle;
      if (mine && S.cruise && !S.hit) { mine.vx = Math.sin(mine.h) * S.cruise; mine.vz = Math.cos(mine.h) * S.cruise; }
      if (!S.on) return;
      let body = null, car = null, com = null, seated = false;
      if (mine) {
        car = mine;
        const r = [...net.remotes.values()].find((o) => o.id === S.pid);
        body = r && r.body;
        const rr = body && rag.list.find((o) => o.p === body);
        if (body) com = rr ? [rr.x, rr.y, rr.z] : [body.x, body.y + 0.9, body.z];
        S.rag = !!rr;
        seated = !!r && r.mode === 3;
      } else {
        const d = net.remotes.get(S.did);
        car = (d && d.vehicle) || S.car || null;
        if (d && d.vehicle) S.car = d.vehicle;
        body = p.person;
        S.rag = rag.sample(body, buf);
        com = S.rag ? [buf[0], buf[1], buf[2]] : [body.x, body.y + 0.9, body.z];
        seated = !!p.riding;
      }
      if (!car || !com) return;
      S.f.push({ t: performance.now(), x: com[0], y: com[1], z: com[2], seated, rag: S.rag, vis: !!body && body.visible, car: { x: car.x, y: car.y, z: car.z, h: car.h, hl: car.hl, hw: car.hw, ht: car.spec.height, kind: car.spec.kind } });
    } });
  })()`;
  let ok = true;
  try {
    if (!(await S.up(8981)) || !(await S.up(8983))) throw new Error('the local services did not start (run `npm ci` in server/ once)');
    const D = await S.visitor('D', S.viaMain, [640, 360]), P = await S.visitor('P', S.viaMain, [640, 360]);
    const ns = await Promise.all([D, P].map((t) => t.until((x) => x.status === 'online' && x.count === 2, 90000)));
    if (!ns.every(Boolean)) throw new Error('not online');
    const [did, pid] = ns.map((x) => x.id);
    if (LEGACY) for (const t of [D, P]) await t.page.evaluate(() => {
      // net/ride.ts and the remote ragdoll as they were before Dec 4, patched onto this page's instances.
      const g = window.__game.game, ride = g.net.ride, rag = g.people.rag;
      ride.stopped = () => true;
      ride.out = function (how) {
        const c = this.cur, p = g.player;
        this.cur = null;
        if (!c) return;
        const v = p.riding;
        if (v) {
          const vx = v.vx, vz = v.vz, x = v.x, z = v.z;
          p.exit(how === 'safe');
          if (how === 'thrown') {
            this.stats.thrown++;
            const per = p.person, dx = per.x - x, dz = per.z - z, l = Math.hypot(dx, dz) || 1;
            p.damage(6);
            p.knockDown(vx * 0.6 + dx / l * 4, vz * 0.6 + dz / l * 4, 3);
          }
        }
        this.stats.outs++;
      };
      const set = rag.setRemote.bind(rag);
      rag.setRemote = (per, ...a) => { const r = rag.list.find((o) => o.p === per); if (r && r.t === 0) r.t = 1e-6; set(per, ...a); };
    });
    for (const t of [D, P]) { await t.page.evaluate(RIG); await t.page.evaluate(([did, pid]) => { window.__S.did = did; window.__S.pid = pid; }, [did, pid]); }
    const speeds = process.argv.includes('--quick') ? [28] : [14, 28];
    for (const sp of speeds) {
      const h = 0, x0 = -60, z0 = 285 + 19 - 6 - 2.35 - 12;
      await D.page.evaluate(([x, z, h]) => { const g = window.__game.game, p = g.player; if (p.vehicle) p.exit(true); window.__game.teleport(x - 3, z, h); const v = g.vehicles.spawn('sedan', x, z, h); p.enter(v, true); window.__S.hit = 0; window.__S.cruise = 0; }, [x0, z0, h]);
      await P.go(x0 + 2.6, z0, h - Math.PI / 2);
      const offered = await wait(async () => (await P.page.evaluate(() => window.__game.net().ride)).offer === did, 15000);
      await P.key('KeyF');
      const seated = await wait(async () => { const r = await P.page.evaluate(() => window.__game.net().ride); return r.riding && r.riding.driver === did; }, 8000);
      const listed = await wait(async () => (await D.page.evaluate(() => window.__game.net().ride)).riders.length > 0, 5000);
      check(!!offered && !!seated && !!listed, `net ${sp} m/s: P rides in D's car`, `offered ${!!offered}, seated ${!!seated}, listed ${!!listed}`);
      if (!seated) { ok = false; continue; }
      await sleep(1500);
      for (const t of [D, P]) await t.page.evaluate(() => { window.__S.f = []; window.__S.on = true; window.__S.car = null; });
      await D.page.evaluate((sp) => { window.__S.cruise = sp; }, sp);
      await sleep(6000);
      const runs = {};
      for (const [t, k] of [[P, 'P'], [D, 'D']]) runs[k] = await t.page.evaluate(() => { window.__S.on = false; window.__S.cruise = 0; return { f: window.__S.f, hit: window.__S.hit }; });
      console.log("NOTE  P's throw: " + JSON.stringify((await P.page.evaluate(() => window.__game.net().ride)).lastThrow));
      const hit = runs.D.hit, thrownP = runs.P.f.some((f) => !f.seated);
      const expect = hit > THROW;
      check(expect === thrownP, `net ${sp} m/s: ${expect ? 'thrown out' : 'stays seated'} on P's screen`, `D's car hit at ${hit.toFixed(1)} m/s`);
      for (const k of ['P', 'D']) {
        const fr = runs[k].f, i0 = fr.findIndex((f) => !f.seated);
        if (i0 < 0) continue;
        const out = fr.slice(i0).filter((f) => f.vis);
        const bad = out.filter((f) => insideN(f.car, f.x, f.y, f.z));
        let cross = 0;
        let cx = '';
        for (let i = 1; i < out.length; i++) if (crosses(out[i - 1], out[i])) { cross++; if (!cx) { const q = (f) => { const c = f.car, s = Math.sin(c.h), co = Math.cos(c.h); return `${((f.x - c.x) * s + (f.z - c.z) * co).toFixed(2)},${(-(f.x - c.x) * co + (f.z - c.z) * s).toFixed(2)},${(f.y - c.y).toFixed(2)}`; }; cx = ` (first ${(out[i].t - fr[i0].t).toFixed(0)} ms in: ${q(out[i - 1])} -> ${q(out[i])}, car moved ${Math.hypot(out[i].car.x - out[i - 1].car.x, out[i].car.z - out[i - 1].car.z).toFixed(2)} m)`; } }
        const last = out[out.length - 1];
        // Where she first shows outside, against the seat she left.
        const a = fr[Math.max(0, i0 - 1)], b = out[0];
        const L = (f) => { const c = a.car, s = Math.sin(c.h), co = Math.cos(c.h); return [(f.x - c.x) * s + (f.z - c.z) * co, -(f.x - c.x) * co + (f.z - c.z) * s]; };
        const [a0, x0s] = L(a), [a1, x1] = b ? L(b) : [0, 0];
        // When the car (as this screen draws it) stopped, against when she left it.
        const spd = (i) => Math.hypot(fr[i].car.x - fr[i - 1].car.x, fr[i].car.z - fr[i - 1].car.z) / Math.max(1e-3, (fr[i].t - fr[i - 1].t) / 1000);
        let fast = -1;
        for (let i = 1; i < fr.length && fast < 0; i++) if (spd(i) > 15) fast = i;
        let stopAt = -1;
        for (let i = Math.max(1, fast); fast > 0 && i < fr.length && stopAt < 0; i++) if (spd(i) < 6) stopAt = i;
        if (TRACE) console.log(`${k} frames from 10 before she left: ` + fr.slice(Math.max(0, i0 - 10), i0 + 25).map((f) => { const [al, ac] = L(f); const c = f.car; return `${(f.t - fr[i0].t).toFixed(0)}ms ${f.seated ? 'S' : f.rag ? 'R' : '-'} ${(f.x - c.x) * Math.sin(c.h) + (f.z - c.z) * Math.cos(c.h) > 0 ? '' : ''}${(((f.x - c.x) * Math.sin(c.h) + (f.z - c.z) * Math.cos(c.h))).toFixed(2)},${((-(f.x - c.x) * Math.cos(c.h) + (f.z - c.z) * Math.sin(c.h))).toFixed(2)},${(f.y - c.y).toFixed(2)}`; }).join(' | '));
        if (stopAt >= 0) console.log(`NOTE  net ${sp} m/s, ${k}: she left the car ${(fr[i0].t - fr[stopAt].t).toFixed(0)} ms after it stopped on this screen`);
        check(bad.length === 0 && cross === 0, `net ${sp} m/s, ${k === 'P' ? "P's own screen" : "D's screen (P's body)"}: never inside the car on the way out`, `${out.length} frames, ${bad.length} inside${bad[0] ? ` (first ${(bad[0].t - fr[i0].t).toFixed(0)} ms in, at ${L(bad[0]).map((n) => n.toFixed(2)).join(', ')}, up ${(bad[0].y - bad[0].car.y).toFixed(2)})` : ''}, ${cross} through it${cx}; seat (${a0.toFixed(2)}, ${x0s.toFixed(2)}) -> first (${a1.toFixed(2)}, ${x1.toFixed(2)}, up ${b ? (b.y - b.car.y).toFixed(2) : '-'})${last ? `, ends ${(Math.hypot(last.x - last.car.x, last.z - last.car.z)).toFixed(1)} m from the car` : ''}`);
      }
      await P.page.evaluate(() => { const p = window.__game.game.player; if (p.health > 0) p.health = 100; });
      await sleep(4000);
    }
    const errs = [D, P].flatMap((t) => t.errs());
    check(errs.length === 0, 'net: no page errors', errs.slice(0, 2).join(' | '));
  } catch (e) { console.log('FAIL  ' + e.message); failed++; } finally { await S.end(); }
  console.log(failed ? `${failed} FAILED` : 'ALL PASS');
  process.exit(failed ? 1 : 0);
}

const t = await boot({ query: 'net=0&stage=4&road=dry', width: 960, height: 540 });
await t.game((g) => { g.setTime(13); g.setWeather('clear'); g.teleport(-30, 285, 1.57); g.step(30); });

// In the page: the rig. Modules come from the same dev server, so these are the game's own instances.
await t.page.evaluate(async ([THROW, LEGACY]) => {
  const { seatSpot } = await import('/src/ent/occupants.ts');
  const { PASSENGER_SEATS } = await import('/src/ent/vehicleSpecs.ts');
  const { carTop } = await import('/src/ent/ragdoll.ts');
  const { groundAt } = await import('/src/world/plan.ts');
  const W = window.__game, G = W.game, p = G.player, rag = G.people.rag, buf = new Float32Array(32), at = { x: 0, y: 0, z: 0 };
  let S = null;
  const pose = (v) => ({ x: v.x, y: v.y, z: v.z, h: v.h, hl: v.hl, hw: v.hw, ht: v.spec.height, kind: v.spec.kind, roll: v.roll, pitch: v.pitch });
  /** Inside the body of car pose c (its shape as ent/ragdoll.ts carTop has it)? */
  const inside = (c, x, y, z, v) => {
    const s = Math.sin(c.h), co = Math.cos(c.h), dx = x - c.x, dz = z - c.z;
    const along = dx * s + dz * co, across = -dx * co + dz * s;
    if (Math.abs(along) >= c.hl || Math.abs(across) >= c.hw || y <= c.y + 0.15) return false;
    return y < carTop({ ...v, x: c.x, y: c.y, z: c.z, h: c.h, hl: c.hl, hw: c.hw, spec: v.spec }, along);
  };
  const throwNow = (why) => {
    if (!S || S.thrown || !(p.riding === S.v || p.vehicle === S.v)) return;
    const v = S.v;
    let bx = v.vx, bz = v.vz;
    let far = 0;
    for (const [hx, hz] of S.hist) { const d = (hx - v.vx) ** 2 + (hz - v.vz) ** 2; if (d > far) { far = d; bx = hx; bz = hz; } }
    S.thrown = { t: S.t, why, before: Math.hypot(bx, bz), after: Math.hypot(v.vx, v.vz) };
    S.frames.push({ t: S.t, mark: 'seat', x: p.person.x, y: p.person.y + 0.9, z: p.person.z, car: pose(v) });
    if (LEGACY && p.riding === v) {
      // net/ride.ts before Dec 4: out('thrown').
      const x = v.x, z = v.z;
      p.exit(false);
      const per = p.person, dx = per.x - x, dz = per.z - z, l = Math.hypot(dx, dz) || 1;
      p.damage(6);
      p.knockDown(bx * 0.6 + dx / l * 4, bz * 0.6 + dz / l * 4, 3);
    } else {
      p.damage(6);
      p.eject(v, bx, bz, S.across, S.along);
    }
  };
  G.on('impact', (e) => {
    if (!S || (e.vehicle !== S.v && e.other !== S.v)) return;
    S.maxHit = Math.max(S.maxHit, e.speed);
    if (S.mover && (e.vehicle === S.mover || e.other === S.mover)) S.mover = null;
    if (e.speed > THROW && !S.early && !S.own) throwNow('impact ' + e.speed.toFixed(1));
  });
  G.systems.push({ update() {
    if (!S) return;
    S.t++;
    const v = S.v;
    // Cruise control on whatever is moving until it hits something (nobody at its wheel).
    if (S.mover && S.t < 600) { const m = S.mover; m.vx = Math.sin(m.h) * S.speed; m.vz = Math.cos(m.h) * S.speed; }
    // A passenger's screen in a shared town hears "thrown" from the driver's browser before its copy of the car has
    // reached the wall (that copy is drawn a little in the past): S.early m before the nose gets there.
    if (S.early && !S.thrown && !S.pending && S.wall) {
      const w = S.wall, nose = (v.x - w[0]) * Math.sin(w[2]) + (v.z - w[1]) * Math.cos(w[2]) + v.hl;
      if (nose >= w[3] - S.early) { if (LEGACY) throwNow('ghost, ' + S.early + ' m short'); else S.pending = S.t; }
    }
    // net/ride.ts now: the throw waits until this screen's car has shown the stop (or a second).
    if (S.pending && !S.thrown) {
      let top = 0; for (const [x, z] of S.hist) top = Math.max(top, Math.hypot(x, z));
      if (S.t - S.pending > 60 || Math.hypot(v.vx, v.vz) < top * 0.6) throwNow('ghost, waited ' + (S.t - S.pending) + ' steps');
    }
    if (S.wreckAt && S.t === S.wreckAt) { v.wreck = true; throwNow('wreck'); }
    // The driver's own throw (ent/player.ts driverThrow, Dec 5): the game throws her; the test only watches.
    if (S.own && !S.thrown && p.vehicle !== v && p.lastDriverThrow) S.thrown = { t: S.t, why: 'game', before: Math.hypot(...p.lastDriverThrow.before), after: Math.hypot(...p.lastDriverThrow.car) };
    if (!S.thrown) {
      S.hist.push([v.vx, v.vz]); if (S.hist.length > 40) S.hist.shift();
      if (p.riding === v && seatSpot(v, S.seat, at)) { const per = p.person; per.x = at.x; per.y = at.y; per.z = at.z; per.h = v.h; per.pose = 'sit'; per.bench = true; per.speed = 0; }
      if (p.riding === v || p.vehicle === v) S.seatedSteps++;
      return;
    }
    const fl = rag.sample(p.person, buf);
    const x = fl ? buf[0] : p.person.x, y = fl ? buf[1] : p.person.y + 0.9, z = fl ? buf[2] : p.person.z;
    const c = pose(v);
    S.frames.push({ t: S.t, x, y, z, fl, g: groundAt(x, z), car: c, in: inside(c, x, y, z, v) });
  } });
  window.__P = {
    /** a: { kind, x, z, h, speed, seat (-1 driver), side: struck from 'right'|'left' (T-bone), role: 'struck'|'striker', wreck } */
    setup(a) {
      if (p.riding || p.vehicle) p.exit(true);
      if (rag.flying(p.person)) rag.drop(p.person);
      for (const v of [...G.vehicles.list]) if (v.driver !== 'player') G.vehicles.remove(v);
      W.teleport(a.x - Math.sin(a.h) * 6, a.z - Math.cos(a.h) * 6, a.h);
      p.health = 100; p.armor = 0;
      const v = G.vehicles.spawn(a.kind, a.x, a.z, a.h);
      let mover = v;
      if (a.side) {
        // The striker: square to v's side, coming at it from `side`, 9 m off.
        const s = Math.sin(a.h), c = Math.cos(a.h), k = a.side === 'right' ? 1 : -1;
        const o = G.vehicles.spawn(a.other ?? 'sedan', a.x - c * k * 9, a.z + s * k * 9, a.h + (k > 0 ? Math.PI / 2 : -Math.PI / 2));
        mover = o;
        if (a.role === 'striker') { S = null; return this.seatIn(o, a, o); }
      }
      return this.seatIn(v, a, mover);
    },
    seatIn(v, a, mover) {
      if (a.seat < 0) p.enter(v, true); else p.ride(v);
      const seats = PASSENGER_SEATS[v.spec.kind];
      p.lastDriverThrow = null;
      S = { own: !!a.own, early: a.early ?? 0, wall: a.wall ?? null, pending: 0, v, seat: Math.max(0, a.seat), across: a.seat < 0 ? -0.4 : seats[a.seat][0], along: -0.2 + (a.seat < 0 ? 0 : seats[a.seat][1]), wreckAt: a.wreck ? 3 : 0, mover: a.speed > 0 ? mover : null, speed: a.speed, t: 0, hist: [], frames: [], thrown: null, maxHit: 0, seatedSteps: 0 };
      return { kind: v.spec.kind, seats: seats.length };
    },
    run(n) { for (let i = 0; i < n; i++) G.tick(1 / 60); },
    result() {
      const v = S.v;
      return { thrown: S.thrown, maxHit: +S.maxHit.toFixed(1), seatedSteps: S.seatedSteps, t: S.t, riding: p.riding === v || p.vehicle === v, mode: p.mode, ragdolled: rag.flying(p.person), frames: S.frames, health: p.health };
    },
    /** A wall straight ahead of a road spot: [x, z, h, d] with nothing in the way for d m and a wide wall at d. */
    wall(x0, z0, minD, maxD) {
      const col = G.col;
      for (let i = 0; i < 32; i++) {
        const h = i / 32 * Math.PI * 2, s = Math.sin(h), c = Math.cos(h), y = groundAt(x0, z0) + 0.9;
        for (let d = 4; d <= maxD; d += 0.5) {
          const x = x0 + s * d, z = z0 + c * d;
          if (Math.abs(groundAt(x, z) + 0.9 - y) > 0.3) break;
          if (!col.pointBlocked(x, z, y)) continue;
          if (d < minD) break;
          const wide = [-1.5, 1.5].every((k) => col.pointBlocked(x - c * k + s * 0.6, z + s * k + c * 0.6, y));
          const lane = [-1.3, 1.3].every((k) => col.lineOfSight(x0 - c * k, y, z0 + s * k, x0 - c * k + s * (d - 0.6), y, z0 + s * k + c * (d - 0.6)));
          if (wide && lane) return [x0, z0, h, d];
          break;
        }
      }
      return null;
    },
  };
}, [THROW, LEGACY]);

const P = (fn, a) => t.page.evaluate(([fn, a]) => window.__P[fn](...a), [fn, a]);

// A wall to drive into: searched for around a few road spots near the start.
let W = null;
for (const [x, z] of [[-30, 285], [-60, 285], [0, 285], [-30, 255], [-90, 285], [-30, 315], [30, 285], [-120, 285]]) {
  W = await P('wall', [x, z, 16, 40]);
  if (W) break;
}
if (!W) { console.log('FAIL  no wall found to drive into'); await t.close(); process.exit(1); }
console.log(`NOTE  wall ${W[3]} m ahead of (${W[0]}, ${W[1]}) heading ${W[2].toFixed(2)}`);
const [WX, WZ, WH, WD] = W;
// The car starts so its nose is 6 m from the wall.
const start = (kind, hl = 2.4) => ({ x: WX + Math.sin(WH) * (WD - 6 - hl), z: WZ + Math.cos(WH) * (WD - 6 - hl), h: WH });

let shotN = 0;
async function shoot(name, frame) {
  if (!SHOTS || !frame) return;
  const c = frame.car, s = Math.sin(c.h), co = Math.cos(c.h);
  // From behind, up and to the open side: the car, the wall and the flight in one picture.
  await t.game((g, [c, s, co]) => {
    const col = g.game.col;
    let k = 1;
    if (col.pointBlocked(c.x - co * 5 - s * 7, c.z + s * 5 - co * 7, c.y + 3) || !col.lineOfSight(c.x, c.y + 1.5, c.z, c.x - co * 5 - s * 7, c.y + 3.5, c.z + s * 5 - co * 7)) k = -1;
    g.view(c.x - co * 5 * k - s * 7, c.y + 3.6, c.z + s * 5 * k - co * 7, c.x + s * 2, c.y + 0.8, c.z + co * 2); g.step(1, 0);
  }, [c, s, co]);
  await t.shot(path.join(OUT, `${String(++shotN).padStart(2, '0')}-${name}.png`));
}

/** Segment between two samples: any of 6 points along it inside the body (car interpolated too)? */
function crosses(a, b, v) {
  for (let i = 1; i < 6; i++) {
    const k = i / 6, c = { ...a.car, x: a.car.x + (b.car.x - a.car.x) * k, y: a.car.y + (b.car.y - a.car.y) * k, z: a.car.z + (b.car.z - a.car.z) * k, h: a.car.h + Math.atan2(Math.sin(b.car.h - a.car.h), Math.cos(b.car.h - a.car.h)) * k };
    // (Between samples, both moving: a graze of a few cm at a corner is the sampling, not the body.)
    if (insideN(c, a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k, 0.06)) return true;
  }
  return false;
}
function insideN(c, x, y, z, slack = 0) {
  const s = Math.sin(c.h), co = Math.cos(c.h), dx = x - c.x, dz = z - c.z;
  const along = dx * s + dz * co, across = -dx * co + dz * s;
  if (Math.abs(along) >= c.hl + BODY - slack || Math.abs(across) >= c.hw + BODY - slack || y <= c.y + 0.1) return false;
  const flat = c.kind === 'bus' || c.kind === 'van';
  const cab = flat || (along < c.hl * CF && along > -c.hl * CR);
  return y < (cab ? c.y + c.ht : c.y + c.ht * BELT) + (cab ? 0.1 : 0.05) - slack;
}

async function crash(name, a, { expectThrow, shots = [] } = {}) {
  await P('setup', [a]);
  const res = { name, steps: 0 };
  let r = null;
  for (let k = 0; k < 6; k++) {
    await P('run', [60]);
    r = await P('result', []);
    if (r.thrown && (!r.ragdolled && r.mode !== 'tumble')) break;
  }
  // Pictures at moments of the flight, posed from the recorded car.
  const fr = r.frames.filter((f) => !f.mark);
  const tag = LEGACY ? 'before' : 'after';
  const bad = fr.filter((f) => insideN(f.car, f.x, f.y, f.z)), lows = fr.filter((f) => f.y < f.g - 0.02);
  let cross = 0;
  for (let i = 1; i < fr.length; i++) if (crosses(fr[i - 1], fr[i])) cross++;
  const last = fr[fr.length - 1];
  const outside = !last || !insideN(last.car, last.x, last.y, last.z);
  const minSep = fr.length ? Math.min(...fr.map((f) => { const s = Math.sin(f.car.h), co = Math.cos(f.car.h), dx = f.x - f.car.x, dz = f.z - f.car.z; return Math.max(Math.abs(dx * s + dz * co) - f.car.hl, Math.abs(-dx * co + dz * s) - f.car.hw); })) : 0;
  if (TRACE && fr.length) console.log(name + ' trace (step: along, across, up from the car; car speed):' + String.fromCharCode(10) + '  ' + fr.filter((f, i) => i < 70 && i % 3 === 0).map((f) => {
    const c = f.car, s = Math.sin(c.h), co = Math.cos(c.h), dx = f.x - c.x, dz = f.z - c.z;
    return `${f.t - r.thrown.t}: ${(dx * s + dz * co).toFixed(2)}, ${(-dx * co + dz * s).toFixed(2)}, ${(f.y - c.y).toFixed(2)}`;
  }).join(' | '));
  const detail = `hit ${r.maxHit} m/s, ${r.thrown ? `thrown (${r.thrown.why}, car ${r.thrown.before.toFixed(1)} -> ${r.thrown.after.toFixed(1)} m/s)` : 'seated'}, ${fr.length} samples, inside ${bad.length}, crossing ${cross}, under ground ${lows.length}, min gap ${minSep.toFixed(2)} m`;
  if (expectThrow) {
    check(!!r.thrown, `${name}: thrown out`, detail);
    if (r.thrown) {
      check(bad.length === 0 && cross === 0, `${name}: never inside the car's body on the way out`, `${bad.length} samples inside, ${cross} segments through it${bad[0] ? `, first at step ${bad[0].t - r.thrown.t}` : ''}`);
      // The jump from the seat to where the flight starts: out of her own side, or forward through the windshield, never
      // across the car (the passenger used to be put out of the driver's door, through the driver's seat).
      const f0 = fr[0], seatF = r.frames.find((f) => f.mark === 'seat');
      if (f0 && seatF) {
        const c = seatF.car, s = Math.sin(c.h), co = Math.cos(c.h), L = (f) => [(f.x - c.x) * s + (f.z - c.z) * co, -(f.x - c.x) * co + (f.z - c.z) * s];
        const [a0, x0] = L(seatF), [a1, x1] = L(f0);
        const ok = a1 > c.hl * 0.3 && a1 > a0 + 0.5 || Math.sign(x1) === Math.sign(x0) && Math.abs(x1) > Math.abs(x0) || f0.y > c.y + c.ht;
        check(ok, `${name}: out of her own side or the windshield, not across the car`, `seat (${a0.toFixed(2)}, ${x0.toFixed(2)}), first sample (${a1.toFixed(2)}, ${x1.toFixed(2)}, up ${(f0.y - c.y).toFixed(2)})`);
      }
      check(lows.length === 0, `${name}: never under the ground`, `${lows.length} samples low${lows[0] ? `, by ${(lows[0].g - lows[0].y).toFixed(2)} m` : ''}`);
      check(outside && !r.riding, `${name}: ends outside the car`, `${last ? `(${last.x.toFixed(1)}, ${last.y.toFixed(2)}, ${last.z.toFixed(1)})` : '-'} mode ${r.mode}`);
      check(r.mode === 'foot' || r.mode === 'tumble', `${name}: back on her feet (or getting up)`, `mode ${r.mode}, ragdoll ${r.ragdolled}`);
    }
  } else {
    check(!r.thrown && r.riding && r.seatedSteps >= r.t - 1, `${name}: stays in the seat (belted in)`, detail);
  }
  if (r.thrown && shots.length) for (const k of shots) await shoot(`${name}-${tag}-${k}`, fr[Math.min(fr.length - 1, k)]);
  // Replays of the flight for the pictures: run the same crash again and stop at each moment.
  return { ...res, r };
}

/** For the pictures: crash again and stop `steps` after the throw, the real scene on screen. */
async function picture(name, a, steps) {
  if (!SHOTS) return;
  for (const n of steps) {
    await P('setup', [a]);
    let r = null;
    for (let i = 0; i < 240; i++) { await P('run', [5]); r = await P('result', []); if (r.thrown) break; }
    if (!r || !r.thrown) return;
    const k = r.t - r.thrown.t;
    if (n > k) await P('run', [n - k]);
    r = await P('result', []);
    const f = r.frames.filter((x) => !x.mark).pop();
    await shoot(`${name}-${LEGACY ? 'before' : 'after'}-${n}`, f ?? { car: r.frames[0].car });
  }
}

const sedan = (speed, extra = {}) => ({ kind: 'sedan', ...start('sedan', 2.35), speed, seat: 0, ...extra });

await crash('head-on 12 m/s', sedan(12), { expectThrow: false });
await crash('head-on 19 m/s', sedan(19), { expectThrow: false });
await crash('head-on 27 m/s', sedan(27), { expectThrow: true });
// As a passenger's screen in a shared town has it: told before its copy of the car reaches the wall.
await crash('head-on 30 m/s, shared town (told 3 m early)', sedan(30, { early: 3, wall: W }), { expectThrow: true });
await crash('head-on 25 m/s, shared town (told 2 m early)', sedan(25, { early: 2, wall: W, seat: 2 }), { expectThrow: true });
await crash('head-on 36 m/s, rear seat', sedan(36, { seat: 1 }), { expectThrow: true });
const SPOT = start('sedan', 2.35);
await crash('T-bone from her side 30 m/s', { kind: 'sedan', ...SPOT, speed: 30, seat: 0, side: 'right', role: 'struck' }, { expectThrow: true });
await crash('T-bone from the far side 30 m/s', { kind: 'sedan', ...SPOT, speed: 30, seat: 0, side: 'left', role: 'struck' }, { expectThrow: true });
await crash('T-bone, in the striking car 30 m/s', { kind: 'sedan', ...SPOT, speed: 30, seat: 0, side: 'right', role: 'striker' }, { expectThrow: true });
await crash('bus head-on 26 m/s', { kind: 'bus', ...start('bus', 3.1), speed: 26, seat: 0 }, { expectThrow: true });
await crash('wreck at rest', { kind: 'sedan', ...SPOT, speed: 0, seat: 0, wreck: true }, { expectThrow: true });
await crash('the driver, head-on 30 m/s', sedan(30, { seat: -1 }), { expectThrow: true });
// The game's own rule for the driver (no throw from the test): out above THROW, in her seat below it.
await crash('the driver, head-on 30 m/s, thrown by the game', sedan(30, { seat: -1, own: true }), { expectThrow: true });
await crash('the driver, head-on 19 m/s, stays at the wheel', sedan(19, { seat: -1, own: true }), { expectThrow: false });

await picture('shared-head-on-30', sedan(30, { early: 3, wall: W }), [0, 10, 22, 45]);
await picture('head-on-30', sedan(30), [0, 8, 20]);
await picture('tbone-30', { kind: 'sedan', ...SPOT, speed: 30, seat: 0, side: 'right', role: 'struck' }, [0, 10, 30]);

console.log(t.errors.length ? `NOTE  page errors: ${t.errors.slice(0, 3).join(' | ')}` : 'NOTE  no page errors');
check(t.errors.length === 0, 'no page errors', String(t.errors.length));
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
await t.close();
process.exit(failed ? 1 : 0);
