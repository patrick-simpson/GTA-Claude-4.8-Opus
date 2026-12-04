// Casino unit 5: the public "who plays" board. Headless browsers against LOCAL services (started and stopped here, the
// same ports as tools/net/board.mjs: never run two of these tests at once).
//
//   node tools/net/casino.mjs
//
//  1. A (the host) and B (a guest) in town. B finishes a play: it offers it to the host, the host writes casino.0 / casino.1,
//     and A's and B's boards both show B's made-up name, the game and the net result. A plays too (the host's own go straight in).
//  2. C arrives late: the welcome's facts give C the same board.
//  3. Forged offers are refused: an unknown game, a net over what the game can pay, an offer claiming A's id (filed under B's
//     name, not A's), and a second offer inside 2 s (throttled).
//  4. The board's canvas was drawn on every page and holds the lines (the marquee's text).
//  5. A single-player page (no service): the board shows the player's own plays under their made-up name.
// Prints PASS or FAIL per check, ALL PASS at the end; exits 1 on a FAIL.

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { boot } from '../pw.mjs';

const MAIN = 8871, LOOKUP = 8872, BACKUP = 8873;
const serverDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };

const tmp = mkdtempSync(path.join(tmpdir(), 'pc-casino-'));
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
const NOISE = /WebSocket connection to 'ws:\/\/127\.0\.0\.1:\d+\/.*failed|ERR_CONNECTION_REFUSED|Failed to load resource|request failed: http:\/\/127\.0\.0\.1:8872|request failed: ws/;

const open = [];
async function visitor(tag, query = `q=low&save=0&${viaMain}`) {
  const t = await boot({ start: false, query, width: 640, height: 360 });
  open.push(t);
  t.tag = tag;
  t.net = () => t.page.evaluate(() => window.__game.net());
  t.cb = () => t.page.evaluate(() => window.__game.game.casinoBoard.info());
  t.until = async (fn, ms = 20000, every = 250) => { const end = Date.now() + ms; for (;;) { const n = await t.cb(); if (fn(n)) return n; if (Date.now() > end) return n; await sleep(every); } };
  t.pin = (on) => t.page.evaluate((on) => { if (on) Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); else delete document.hidden; }, on);
  await t.page.evaluate(() => window.__game.start());
  return t;
}
/** A finished play on a seat of that kind, as the game modules report it. */
const play = (t, kind, net) => t.page.evaluate(([kind, net]) => { const f = window.__game.game.todo.casino, s = f.seats.find((q) => q.kind === kind); f.ctx(s).report(net, 'test'); }, [kind, net]);
const raw = (t, id, game, net) => t.page.evaluate(([id, game, net]) => {
  const b = new ArrayBuffer(8), d = new DataView(b);
  d.setUint8(0, 4); d.setUint8(1, id); d.setUint8(2, 201); d.setUint8(3, game); d.setInt32(4, net, true);
  return window.__game.game.net.conn.send(b);
}, [id, game, net]);
const names = (info) => info.net.recent;

const home = startHome(MAIN, 'main');
const backup = startHome(BACKUP, 'backup');
try {
  if (!(await up(MAIN)) || !(await up(BACKUP))) throw new Error('the local services did not start (run `npm install` in server/ once)');
  const A = await visitor('A');
  const B = await visitor('B');
  await B.pin(true);
  const roles = await (async () => { for (const end = Date.now() + 60000; Date.now() < end; await sleep(300)) { const [a, b] = await Promise.all([A.net(), B.net()]); if (a.status === 'online' && b.status === 'online' && a.count === 2 && a.host === a.id) return [a, b]; } return null; })();
  check(!!roles, 'A and B in town, A the host', roles ? `${roles[0].id} host, ${roles[1].id}` : 'timed out');
  const idA = roles[0].id, idB = roles[1].id;
  const nameB = roles[1].name, nameA = roles[0].name;
  let a = await A.until((x) => x.inTown, 8000), b = await B.until((x) => x.inTown, 8000);
  check(a.inTown && b.inTown && a.net.host && !b.net.host, 'both boards are the town\'s', `${a.inTown} ${b.inTown}`);

  // 1. B (a guest) plays: offered to the host, written, shown on both.
  await play(B, 'videopoker', 120);
  a = await A.until((x) => x.net.recent.length >= 1 && x.net.top.length >= 1 && x.shown.recent.length >= 1, 8000);
  b = await B.until((x) => x.net.recent.length >= 1 && x.net.top.length >= 1, 8000);
  check(a.net.offersGot >= 1 && b.net.offersSent >= 1 && a.net.written >= 1, 'B\'s play went to the host, which wrote the town facts', `sent ${b.net.offersSent}, got ${a.net.offersGot}, written ${a.net.written}`);
  check(names(a)[0] === `${nameB}:videopoker:120` && JSON.stringify(a.net.recent) === JSON.stringify(b.net.recent), 'A and B show B\'s name, game and result', JSON.stringify(a.net.recent));
  check(a.net.top.length === 1 && b.net.top.length === 1 && a.net.top[0].endsWith(':videopoker:120'), 'the top-win list has it on both', JSON.stringify(b.net.top));
  check(a.shown.recent[0] && /VIDEO POKER|Video poker/i.test(a.shown.recent[0]) && /\+\$120/.test(a.shown.recent[0]), 'the board text on A reads "NAME | Video poker | +$120"', a.shown.recent[0]);

  // A (host) plays a loss and a bigger win; everyone sees them.
  await play(A, 'roulette', -45);
  await sleep(2300);
  await play(A, 'keno', 5000);
  b = await B.until((x) => x.net.recent.length >= 3 && x.net.top.length >= 2, 8000);
  a = await A.cb();
  check(names(b).slice(0, 3).join('|') === `${nameA}:keno:5000|${nameA}:roulette:-45|${nameB}:videopoker:120`, 'the host\'s own plays go straight in, newest first, on B too', JSON.stringify(b.net.recent));
  check(b.net.top.length === 2 && b.net.top[0].endsWith(':keno:5000') && b.net.top[1].endsWith(':videopoker:120'), 'top wins: best first, the loss is not there', JSON.stringify(b.net.top));

  // 2. C arrives late.
  const C = await visitor('C');
  await C.pin(true);
  const c = await C.until((x) => x.inTown && x.net.recent.length >= 3 && x.net.top.length >= 2, 60000);
  check(JSON.stringify(c.net.recent) === JSON.stringify(b.net.recent) && JSON.stringify(c.net.top) === JSON.stringify(b.net.top), 'C, arriving late, has the same board from the welcome', JSON.stringify(c.net.recent));

  // 3. Forged offers.
  await sleep(2300);
  const refused0 = (await A.cb()).net.refused, throttled0 = (await A.cb()).net.throttled;
  await raw(B, idB, 9, 100);                 // a game that does not exist
  await sleep(2300);
  await raw(B, idB, 3, 5_000_000);           // roulette cannot pay that
  await sleep(2300);
  await raw(B, idB, 4, -100000);             // nor lose that
  await sleep(2300);
  await raw(B, idA, 0, 77);                  // claiming to be A: filed under B's name
  await sleep(300);
  await raw(B, idA, 0, 78);                  // inside 2 s: throttled
  await sleep(1500);
  a = await A.cb();
  check(a.net.refused - refused0 >= 3, 'unknown game, oversized win and oversized loss are refused by the host', `refused +${a.net.refused - refused0}`);
  check(a.net.throttled - throttled0 >= 1, 'a second offer inside 2 s is throttled', `throttled +${a.net.throttled - throttled0}`);
  check(names(a)[0] === `${nameB}:slots:77` && !a.net.recent.some((s) => s.includes(':slots:78')), 'an offer claiming A\'s id is filed under B\'s name', JSON.stringify(a.net.recent.slice(0, 2)));
  check(!a.net.recent.some((s) => /999|5000000|-100000/.test(s)), 'nothing forged on the board');

  // 4. The canvas was drawn on every page.
  for (const t of [A, B, C]) { const i = await t.cb(); check(i.drawn >= 1 && i.shown.town && i.shown.recent.length >= 1, `page ${t.tag}: the marquee was drawn from the town's lists`, `drawn ${i.drawn}, applied ${i.applied}, ${i.shown.recent.length} rows`); }

  const errs = [A, B, C].flatMap((t) => t.errors).filter((e) => !NOISE.test(e));
  check(errs.length === 0, 'no errors from the game on any page', errs.slice(0, 3).join(' | ').slice(0, 400) || '"errors": []');

  // 5. Single player: no service at all.
  const S = await visitor('S', 'q=low&save=0&net=0');
  await sleep(1000);
  await play(S, 'slots', -5); await play(S, 'blackjack', 30);
  const s = await S.cb();
  const me = await S.page.evaluate(() => window.__game.game.todo.casino.plays.map((p) => p.name));
  check(!s.inTown, 'single player: net off, not in a town', JSON.stringify({ inTown: s.inTown }));
  await sleep(600);
  const s2 = await S.cb();
  check(s2.shown.recent.length === 2 && /\| Blackjack \| \+\$30$/.test(s2.shown.recent[0]) && s2.shown.recent[0].startsWith(me[0]) && s2.shown.wins.length === 1, 'single player: the board shows the player\'s own plays under their made-up name', JSON.stringify(s2.shown));
  check(S.errors.filter((e) => !NOISE.test(e)).length === 0, 'no errors on the single-player page');
} catch (e) {
  check(false, 'the test ran to the end', String((e && e.stack) || e).slice(0, 600));
} finally {
  for (const t of open.splice(0)) await t.close().catch(() => {});
  lookup.close();
  await stop(home); await stop(backup);
  for (const c of kids) await stop(c);
  rmSync(tmp, { recursive: true, force: true });
}
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
