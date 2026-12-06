// Audit SIM-BUG-09: with two players in town, the host keeps people round a player on the MAINLAND too.
// Headless browsers against a LOCAL service only (never the live town).
//
//   node tools/net/mainpeople.mjs
//
// Starts its own Node home on 8851 (found through a lookup stand-in on 8852, a backup on 8853: ports of its own so it
// can run beside tools/net/people.mjs). Both pages boot with the bridge and Tepid Falls open (stage=4). Checks:
//   1. both players together on a mainland street: walkers round them (the host's crowd, shown to the guest);
//   2. the two far apart on the mainland (two groups): walkers round each, on each one's own screen;
//   3. (audit SIM-BUG-01) both on the open bridge: the host's cars are on the deck, and the guest is shown the same cars
//      there (by number, in the same places), and a car is seen to cross from one end to the other on the guest's screen.
// Before the fix the host built each group's share from the island's blocks only, so a group on the mainland wanted
// nobody and its walkers went. Prints PASS or FAIL per check; exits 1 on a FAIL.

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { boot } from '../pw.mjs';

const MAIN = 8851, LOOKUP = 8852, BACKUP = 8853;
const serverDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };

const tmp = mkdtempSync(path.join(tmpdir(), 'pc-mainpeople-'));
const kids = [];
const up = async (port) => { for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) return true; } catch { /* not yet */ } await sleep(300); } return false; };
function startHome(port, dir) {
  const c = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(serverDir, 'home', 'main.ts')], { stdio: 'ignore', env: { ...process.env, PC_PORT: String(port), PC_STATE: path.join(tmp, dir) } });
  kids.push(c);
  return c;
}
const stop = async (c) => { if (c.exitCode === null) { const gone = new Promise((r) => c.once('exit', r)); try { c.kill('SIGTERM'); } catch { /* gone */ } await Promise.race([gone, sleep(5000)]); } };
const lookup = createServer((req, res) => {
  if (req.url.split('?')[0] !== '/main') { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': req.headers.origin ?? '*' }).end(JSON.stringify({ u: `http://127.0.0.1:${MAIN}` }));
}).listen(LOOKUP, '127.0.0.1');
const viaMain = `net=${encodeURIComponent(`ws://127.0.0.1:${BACKUP}`)}&netmain=${encodeURIComponent(`http://127.0.0.1:${LOOKUP}`)}`;

const open = [];
async function visitor(tag) {
  const t = await boot({ start: false, query: `q=low&stage=4&${viaMain}`, width: 480, height: 270 });
  open.push(t);
  t.tag = tag;
  t.net = () => t.page.evaluate(() => window.__game.net());
  t.info = () => t.page.evaluate(() => window.__game.info());
  t.until = async (fn, ms = 45000) => { const end = Date.now() + ms; for (;;) { const n = await t.net(); if (fn(n)) return n; if (Date.now() > end) return null; await sleep(300); } };
  t.go = (x, z, h = 0) => t.page.evaluate(([x, z, h]) => window.__game.teleport(x, z, h), [x, z, h]);
  await t.page.evaluate(() => window.__game.start());
  return t;
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const near = (list, p, r) => list.filter((c) => dist(c, p) < r).length;

/** Waits up to `ms` for both pages to show at least `want` people within 100 m of their own player. */
async function round(A, B, want, ms) {
  let best = { a: 0, b: 0, host: '?', guest: false };
  for (const end = Date.now() + ms; Date.now() < end;) {
    const [na, nb, ia, ib] = await Promise.all([A.net(), B.net(), A.info(), B.info()]);
    const a = near(na.people.people, ia, 100), b = near(nb.people.people, ib, 100);
    const host = na.people.mode === 'host' ? 'A' : nb.people.mode === 'host' ? 'B' : '?';
    const guest = na.people.mode === 'guest' || nb.people.mode === 'guest';
    best = { a, b, host, guest, za: ia.z.toFixed(0), zb: ib.z.toFixed(0), d: dist(ia, ib).toFixed(0) };
    if (a >= want && b >= want && host !== '?' && guest) break;
    await sleep(600);
  }
  return best;
}

const home = startHome(MAIN, 'main');
const backup = startHome(BACKUP, 'backup');
try {
  if (!(await up(MAIN)) || !(await up(BACKUP))) throw new Error('the local services did not start (run `npm ci` in server/ once)');
  const A = await visitor('A');
  check(!!(await A.until((x) => x.status === 'online')), 'A is online on the local service');
  const B = await visitor('B');
  check(!!(await B.until((x) => x.status === 'online' && x.count === 2)), 'B is online with A');
  // Midday, clear: the busiest crowd, so a short count means the share, not the weather.
  for (const t of [A, B]) await t.page.evaluate(() => { const g = window.__game.game; g.setTime?.(12); });

  // 1. Together on a mainland street (the tutorial's spot in Tepid Falls).
  await A.go(131, -1800, 0); await B.go(135, -1802, 0);
  let r = await round(A, B, 4, 90000);
  check(r.a >= 4 && r.b >= 4 && r.guest, 'together on the mainland: people round both players', `A ${r.a}, B ${r.b} within 100 m; ${r.host} hosts; z ${r.za}/${r.zb}`);

  // 2. Far apart on the mainland: two groups, each with its own share.
  await B.go(30, -1440, 0);
  r = await round(A, B, 4, 90000);
  check(r.a >= 4 && r.b >= 4 && Number(r.d) > 250 && r.guest, 'far apart on the mainland: people round each player', `A ${r.a}, B ${r.b} within 100 m, ${r.d} m apart; ${r.host} hosts`);

  // 3. The bridge: the town's cars over it, the same on both screens.
  await A.go(-30 + 9.2, -760, 3.14); await B.go(-30 + 9.2, -745, 3.14);
  await sleep(8000);
  const deck = (c) => Math.abs(c.x + 30) < 14 && c.z < -440 && c.z > -1075;
  let looks = 0, common = 0, worst = 0, onDeck = 0;
  const ends = new Map();
  let crossed = 0;
  for (const end = Date.now() + 150000; Date.now() < end;) {
    const [na, nb] = await Promise.all([A.net(), B.net()]);
    const h = na.traffic.mode === 'host' ? na : nb.traffic.mode === 'host' ? nb : null, gu = h === na ? nb : na;
    if (!h || gu.traffic.mode !== 'guest') { await sleep(500); continue; }
    const hd = h.traffic.cars.filter(deck), gd = gu.traffic.cars.filter(deck);
    const by = new Map(hd.map((c) => [c.id, c]));
    let cm = 0;
    for (const c of gd) { const o = by.get(c.id); if (o) { cm++; worst = Math.max(worst, dist(o, c)); } }
    looks++; common = Math.max(common, cm); onDeck = Math.max(onDeck, hd.length);
    // Crossings on the guest's screen: a car by number at the island end and at the mainland end.
    for (const c of gd) {
      const e = ends.get(c.id) ?? 0;
      const f = e | (c.z > -500 ? 1 : 0) | (c.z < -1010 ? 2 : 0);
      if (f === 3 && e !== 3) crossed++;
      ends.set(c.id, f);
    }
    await sleep(500);
  }
  check(onDeck >= 2 && common >= 2, "on the bridge: the host's cars on the deck are the guest's", `${onDeck} on the deck at most, ${common} the same on both at one look (${looks} looks)`);
  check(worst < 10, 'and in the same places', `at most ${worst.toFixed(1)} m apart (a moving car is drawn a moment late on the guest)`);
  check(crossed >= 1, "a car crosses the whole bridge on the guest's screen", `${crossed} in 150 s`);

  const errs = [...A.errors ?? [], ...B.errors ?? []];
  check(errs.length === 0, 'no errors on either page', errs.slice(0, 2).join(' | ').slice(0, 300));
} catch (e) {
  check(false, 'the test ran to the end', String(e && e.stack || e).slice(0, 600));
} finally {
  for (const t of open.splice(0)) await t.close().catch(() => {});
  lookup.close();
  await stop(home); await stop(backup);
  for (const c of kids) await stop(c);
  rmSync(tmp, { recursive: true, force: true });
}
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
