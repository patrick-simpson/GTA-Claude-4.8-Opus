// Local test of the /telnet relay (casino unit 5b; src/telnetLimits.ts). From server/:
//   node test/telnet.mjs            against the Node home (home/main.ts)
//   node test/telnet.mjs --worker   against `wrangler dev` (workerd, no Cloudflare account)
// A tiny fake telnet server on this computer stands in for the BBS: it never touches the real one.
// Checks: Origin rule, bytes both ways (binary, including 0xFF), "busy" past the limit, the idle cut, the hard cap,
// the TCP side closed when the WebSocket closes and the other way round, and the town's own door untouched.

import { spawn, execSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const serverDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const WORKER = process.argv.includes('--worker');
const PORT = WORKER ? 8797 : 8798;
const ORIGIN = 'http://localhost:5173';
const IDLE = 1500, HARD = 4000, MAX = 4;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, msg) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}`); if (!c) fails++; };

// ---- the fake BBS ----
const peers = new Set();
const got = [];
let closedByPeer = 0;
const bbs = createServer((s) => {
  peers.add(s);
  s.on('data', (d) => { got.push(d); if (d.includes(0x21)) s.end(); });
  s.on('close', () => { peers.delete(s); closedByPeer++; });
  s.on('error', () => {});
  // IAC WILL ECHO, IAC WILL SGA, IAC DO NAWS, then the question, then a lone 0xFF data byte (IAC IAC).
  s.write(Buffer.from([255, 251, 1, 255, 251, 3, 255, 253, 31]));
  s.write('TGR-BIOS fake\r\nWhat is your name? ');
  s.write(Buffer.from([255, 255]));
});
await new Promise((r) => bbs.listen(0, '127.0.0.1', r));
const bbsPort = bbs.address().port;
const TEST = `${bbsPort},${IDLE},${HARD},${MAX}`;

// ---- the service ----
const state = mkdtempSync(join(tmpdir(), 'pc-telnet-'));
const child = WORKER
  ? spawn(join(serverDir, 'node_modules', '.bin', process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler'),
    ['dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', state, '--show-interactive-dev-session=false', '--var', `TEST_TELNET:${TEST}`],
    { cwd: serverDir, stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32', env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', NO_COLOR: '1' } })
  : spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(serverDir, 'home', 'main.ts')],
    { cwd: serverDir, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PC_PORT: String(PORT), PC_STATE: state, PC_RELEASE: 'test-telnet', PC_TELNET_TEST: TEST } });
let log = '';
child.stdout.on('data', (d) => (log += d));
child.stderr.on('data', (d) => (log += d));
function stopAll() {
  try { if (process.platform === 'win32') execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' }); else child.kill('SIGTERM'); } catch { /* gone */ }
  bbs.close();
  for (const p of peers) p.destroy();
  setTimeout(() => { try { rmSync(state, { recursive: true, force: true }); } catch { /* busy */ } }, 500);
}
const until = Date.now() + 90000;
for (;;) {
  try { const r = await fetch(`http://127.0.0.1:${PORT}/`); if (r.ok) break; } catch { /* not yet */ }
  if (Date.now() > until || child.exitCode !== null) { console.log(log.slice(-2000)); stopAll(); process.exit(1); }
  await sleep(300);
}
console.log(`relay test against the ${WORKER ? 'Worker (wrangler dev)' : 'Node home'}, fake BBS on ${bbsPort}`);

/** Open a /telnet socket; collect notes and bytes. */
function open(origin = ORIGIN) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/telnet`, { headers: origin ? { Origin: origin } : {} });
    const t = { ws, notes: [], bytes: [], code: null, status: null, opened: false };
    ws.binaryType = 'nodebuffer';
    ws.on('open', () => { t.opened = true; resolve(t); });
    ws.on('message', (d, bin) => { if (bin) t.bytes.push(d); else t.notes.push(JSON.parse(d.toString()).t); });
    ws.on('close', (c) => { t.code = c; });
    ws.on('unexpected-response', (_q, res) => { t.status = res.statusCode; resolve(t); });
    ws.on('error', () => resolve(t));
  });
}
const waitFor = async (f, ms = 5000) => { const end = Date.now() + ms; while (!f() && Date.now() < end) await sleep(50); return f(); };
const all = (t) => Buffer.concat(t.bytes);

// 1. Origin
const bad = await open('https://example.com');
ok(bad.status === 403 || bad.status === 400 || bad.status === 401, `a foreign Origin is refused (HTTP ${bad.status})`);
const none = await open(null);
ok(!none.opened, `no Origin is refused (HTTP ${none.status})`);

// 2. bytes both ways
const a = await open();
ok(a.opened, 'the game\'s own Origin opens a session');
await waitFor(() => all(a).includes('What is your name?') && all(a).at(-1) === 255);
ok(a.notes[0] === 'open', `the relay says "open" first (${a.notes.join(',')})`);
const b0 = all(a);
ok(b0[0] === 255 && b0[1] === 251 && b0[2] === 1, 'the BBS\'s IAC negotiation arrives unchanged');
ok(b0.includes('What is your name?'), 'the BBS\'s text arrives');
a.ws.send(Buffer.from([255, 253, 1, 255, 251, 31, 255, 250, 31, 0, 80, 0, 24, 255, 240]));
a.ws.send(Buffer.from('PortCalamityTest\r\n'));
await waitFor(() => Buffer.concat(got).includes('PortCalamityTest'));
const g = Buffer.concat(got);
ok(g[0] === 255 && g[1] === 253 && g.includes('PortCalamityTest\r\n'), 'the game\'s bytes reach the BBS unchanged');
a.ws.send('{"host":"evil.example","port":25}');
await sleep(200);
ok(!Buffer.concat(got).includes('evil'), 'text frames from the game are ignored (no destination can be chosen)');

// 3. closing the WebSocket closes the TCP side
const before = closedByPeer;
a.ws.close();
ok(await waitFor(() => closedByPeer > before), 'closing the WebSocket closes the TCP connection');

// 4. the BBS closing closes the WebSocket
const c = await open();
await waitFor(() => c.notes.includes('open'));
c.ws.send(Buffer.from('bye!'));
ok(await waitFor(() => c.code !== null), `the BBS closing closes the WebSocket (code ${c.code}, notes ${c.notes.join(',')})`);

// 5. the limit
const four = [];
for (let i = 0; i < MAX; i++) four.push(await open());
await waitFor(() => four.every((t) => t.notes.includes('open')));
ok(four.every((t) => t.notes.includes('open')), `${MAX} sessions at once are let in`);
const fifth = await open();
await waitFor(() => fifth.code !== null);
ok(fifth.notes[0] === 'busy' && fifth.code === 4101, `the ${MAX + 1}th is told "busy" (${fifth.notes.join(',')}, code ${fifth.code})`);
ok(peers.size <= MAX, `the BBS never sees more than ${MAX} (${peers.size})`);

// 6. the idle cut (one of the four keeps typing; the others go quiet)
const typer = four[0];
const keep = setInterval(() => { try { typer.ws.send(Buffer.from('x')); } catch { /* closed */ } }, 300);
await waitFor(() => four.slice(1).every((t) => t.code !== null), IDLE + 3000);
ok(four.slice(1).every((t) => t.notes.includes('idle') && t.code === 4103), `quiet sessions are cut after ${IDLE} ms (${four[1].notes.join(',')}, code ${four[1].code})`);
ok(typer.code === null, 'a session that keeps typing is not cut for idling');

// 7. the hard cap
await waitFor(() => typer.code !== null, HARD + 3000);
clearInterval(keep);
ok(typer.notes.includes('time') && typer.code === 4104, `the hard cap cuts at ${HARD} ms (${typer.notes.join(',')}, code ${typer.code})`);
ok(await waitFor(() => peers.size === 0), 'every TCP connection to the BBS is closed afterwards');

// 8. slots freed: a new session is let in again
const again = await open();
ok(await waitFor(() => again.notes.includes('open')), 'after the cuts the lines are free again');
again.ws.close();

// 9. the town's door is untouched
const r = await fetch(`http://127.0.0.1:${PORT}/`);
ok(r.ok && (await r.text()).startsWith('port-calamity-'), 'the service still answers as before');
ok(!/brosil|PortCalamityTest|127\.0\.0\.1:\d+ /.test(WORKER ? '' : log), 'the home logged nothing about the sessions');

await sleep(300);
stopAll();
console.log(fails ? `${fails} FAILED` : 'all relay checks passed');
setTimeout(() => process.exit(fails ? 1 : 0), 700);
