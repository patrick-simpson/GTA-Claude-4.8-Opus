// Casino unit 5b: the Telnet Game Room terminal's pure half (src/game/casino/vt.ts).  node tools/casino/vt.mjs
// The VT100/ANSI screen against captured-style sequences (SGR colours/bold, CUP, ED/EL, cursor show/hide, CR/LF/BS,
// scroll, insert/delete, save/restore, DSR), the UTF-8 / CP437 choice, and the telnet negotiation (what we answer,
// that nothing is answered twice, IAC stripped, 0xFF escaped). Bundled with esbuild (it ships with vite), as rtp.mjs.
import { build } from 'esbuild';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-'));
const out = path.join(tmp, 'vt.mjs');
await build({ entryPoints: [path.join(root, 'src/game/casino/vt.ts')], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const { Vt, TelnetCodec, DEFAULT, BOLD, INVERSE, cp437 } = await import(pathToFileURL(out).href);

let fail = 0, n = 0;
const ok = (c, msg) => { n++; if (!c) { fail++; console.log('  FAIL', msg); } };
const E = '\x1b';
const vt = (s, w = 80, h = 24) => { const replies = []; const v = new Vt(w, h, (r) => replies.push(r)); if (s) v.write(s); v.replies = replies; return v; };
const at = (v, x, y) => y * v.cols + x;
const bytes = (...a) => new Uint8Array(a.flat().map((x) => (typeof x === 'string' ? [...Buffer.from(x, 'latin1')] : x)).flat());

// ---- text, CR/LF/BS ----
{
  const v = vt('Hello\r\nWorld');
  ok(v.line(0) === 'Hello' && v.line(1) === 'World', 'CR LF starts a new line');
  ok(v.x === 5 && v.y === 1, 'cursor after the text');
  v.write('\b\bXY');
  ok(v.line(1) === 'WorXY', `BS moves back (${v.line(1)})`);
  v.write('\nZ');
  ok(v.line(2) === '     Z', `LF alone keeps the column (${JSON.stringify(v.line(2))})`);
  v.write('\r\ta\tb');
  ok(v.line(2) === '     Z  a       b', `tabs every 8 (${JSON.stringify(v.line(2))})`);
}
// ---- wrap and scroll ----
{
  const v = vt('', 10, 3);
  v.write('0123456789');
  ok(v.y === 0 && v.x === 9, 'the 10th column holds the cursor (deferred wrap)');
  v.write('AB');
  ok(v.line(1) === 'AB', 'the next character wraps');
  v.write('\r\nline3\r\nline4');
  ok(v.line(0) === 'AB' && v.line(1) === 'line3' && v.line(2) === 'line4', `LF at the bottom scrolls (${v.text().replace(/\n/g, '|')})`);
}
// ---- the real BBS's kind of opening (captured shape: clear, home, colours, positioned text) ----
{
  const v = vt(`${E}[0m${E}[2J${E}[H${E}[1;32mTGR-BIOS v1.0${E}[0m\r\n${E}[32mMemory test: ${E}[1;37m640K OK${E}[0m\r\n\r\n${E}[10;30H${E}[1;33;44m TELNET GAME ROOM ${E}[0m${E}[24;1HWhat is your name? `);
  ok(v.line(0) === 'TGR-BIOS v1.0', 'boot line');
  const i0 = at(v, 0, 0);
  ok(v.fg[i0] === 2 && (v.fl[i0] & BOLD), 'ESC[1;32m: green, bold');
  const i1 = at(v, 13, 1);
  ok(v.line(1) === 'Memory test: 640K OK' && v.fg[i1] === 7 && (v.fl[i1] & BOLD), 'ESC[1;37m: white bold');
  ok(v.fg[at(v, 0, 1)] === 2 && !(v.fl[at(v, 0, 1)] & BOLD), 'ESC[0m then ESC[32m: green, not bold');
  ok(v.line(9).startsWith(' '.repeat(29) + ' TELNET GAME ROOM'), `CUP 10;30 (${JSON.stringify(v.line(9).slice(0, 50))})`);
  const i2 = at(v, 30, 9);
  ok(v.fg[i2] === 3 && v.bg[i2] === 4, 'yellow on blue');
  ok(v.bg[at(v, 50, 9)] === DEFAULT, 'ESC[0m puts the background back');
  ok(v.y === 23 && v.line(23) === 'What is your name?' && v.x === 19, 'CUP 24;1 and the prompt');
}
// ---- ED / EL ----
{
  const v = vt('aaaaa\r\nbbbbb\r\nccccc');
  v.write(`${E}[2;3H${E}[K`);
  ok(v.line(1) === 'bb', `EL 0 (${v.line(1)})`);
  v.write(`${E}[1K`);
  ok(v.line(1) === '', 'EL 1');
  v.write(`${E}[1;3H${E}[2K`);
  ok(v.line(0) === '', 'EL 2');
  v.write(`${E}[3;2H${E}[J`);
  ok(v.line(2) === 'c', 'ED 0 from the cursor');
  const w = vt('xyz\r\nxyz');
  w.write(`${E}[2;2H${E}[1J`);
  ok(w.line(0) === '' && w.line(1) === '  z', 'ED 1 up to the cursor');
  w.write(`${E}[2J`);
  ok(w.text() === '' && w.x === 0 && w.y === 0, 'ED 2 clears and homes (as ANSI.SYS does)');
  const bgc = vt(`${E}[44m${E}[2J`);
  ok(bgc.bg[at(bgc, 40, 12)] === 4, 'a clear fills with the current background');
}
// ---- cursor moves, show/hide, save/restore ----
{
  const v = vt(`${E}[5;10H${E}[2A${E}[3C${E}[1B${E}[4D`);
  ok(v.y === 3 && v.x === 8, `CUU/CUF/CUD/CUB (${v.x},${v.y})`);
  v.write(`${E}[99;99H`);
  ok(v.x === 79 && v.y === 23, 'CUP clamps to the screen');
  v.write(`${E}[H`);
  ok(v.x === 0 && v.y === 0, 'CUP with no numbers homes');
  v.write(`${E}[?25l`);
  ok(!v.cursorOn, 'ESC[?25l hides the cursor');
  v.write(`${E}[?25h`);
  ok(v.cursorOn, 'ESC[?25h shows it');
  v.write(`${E}[7;7H${E}[s${E}[1;1H${E}[u`);
  ok(v.x === 6 && v.y === 6, 'ESC[s / ESC[u');
  v.write(`${E}[3;3H${E}7${E}[H${E}8`);
  ok(v.x === 2 && v.y === 2, 'ESC 7 / ESC 8');
  v.write(`${E}[12G`);
  ok(v.x === 11, 'CHA');
}
// ---- DSR / DA ----
{
  const v = vt(`${E}[12;34H${E}[6n`);
  ok(v.replies[0] === `${E}[12;34R`, `ESC[6n answered with ESC[row;colR (${JSON.stringify(v.replies[0])})`);
  v.write(`${E}[5n`);
  ok(v.replies[1] === `${E}[0n`, 'ESC[5n: OK');
  v.write(`${E}[c`);
  ok(v.replies[2] === `${E}[?1;0c`, 'DA answered as a VT100');
}
// ---- SGR odds and ends ----
{
  const v = vt(`${E}[7mI${E}[27m${E}[91mR${E}[39m${E}[102mG${E}[0m${E}[38;5;12mB${E}[38;2;1;2;3mT${E}[mN`);
  ok(v.fl[0] & INVERSE, 'inverse');
  ok(v.fg[1] === 9, 'bright red (91)');
  ok(v.fg[2] === DEFAULT && v.bg[2] === 10, 'default fg, bright green bg (102)');
  ok(v.fg[3] === 12, '38;5;12');
  ok(v.fg[4] === 12 && v.ch[4] === 84, 'true colour skipped without eating the text');
  ok(v.fg[5] === DEFAULT && v.bg[5] === DEFAULT && v.fl[5] === 0, 'ESC[m resets');
}
// ---- scroll region, insert/delete ----
{
  const v = vt('', 10, 5);
  v.write('1\r\n2\r\n3\r\n4\r\n5');
  v.write(`${E}[2;4r${E}[4;1H\nX`);
  ok(v.line(0) === '1' && v.line(1) === '3' && v.line(2) === '4' && v.line(3) === 'X' && v.line(4) === '5', `LF in a scroll region (${v.text().replace(/\n/g, '|')})`);
  const w = vt('abcdef', 10, 3);
  w.write(`${E}[1;2H${E}[2P`);
  ok(w.line(0) === 'adef', 'DCH');
  w.write(`${E}[2@`);
  ok(w.line(0) === 'a  def', 'ICH');
  w.write(`${E}[1;1H${E}[3X`);
  ok(w.line(0) === '   def', 'ECH');
  const z = vt('l1\r\nl2\r\nl3', 10, 3);
  z.write(`${E}[1;1H${E}[L`);
  ok(z.line(0) === '' && z.line(1) === 'l1' && z.line(2) === 'l2', 'IL');
  z.write(`${E}[M`);
  ok(z.line(0) === 'l1' && z.line(1) === 'l2' && z.line(2) === '', 'DL');
  const r = vt('top\r\nmid', 10, 3);
  r.write(`${E}[1;1H${E}M`);
  ok(r.line(0) === '' && r.line(1) === 'top', 'ESC M at the top scrolls down');
}
// ---- character sets ----
{
  const u = vt('');
  u.write(new Uint8Array([0xe2, 0x94, 0x80, 0xe2, 0x96]));
  u.write(new Uint8Array([0x88, 0x41]));
  ok(u.line(0) === '─█A' && !u.pc, `UTF-8, split across writes (${u.line(0)})`);
  const p = vt('');
  p.write(new Uint8Array([0xc9, 0xcd, 0xbb, 0x20, 0xdb, 0xb0, 0xb2]));
  ok(p.pc && p.line(0) === '╔═╗ █░▓', `CP437 box and block art (${p.line(0)})`);
  ok(String.fromCharCode(cp437(0xff)) === ' ' && String.fromCharCode(cp437(0x80)) === 'Ç', 'the CP437 table has all 128');
  const s = vt(`${E}]0;title\x07ok${E}(B!`);
  ok(s.line(0) === 'ok!', 'OSC and charset designations are swallowed');
}

// ---- telnet ----
{
  const sent = [];
  const t = new TelnetCodec((b) => sent.push([...b]), 80, 24, 'ANSI');
  // What brosil.io says at connect: IAC WILL ECHO, IAC WILL SGA, IAC DO NAWS, IAC DO TTYPE, then text.
  const data = t.receive(bytes([255, 251, 1, 255, 251, 3, 255, 253, 31, 255, 253, 24], 'What is your name? '));
  ok(Buffer.from(data).toString('latin1') === 'What is your name? ', 'IAC stripped, text left');
  const s = sent.map((a) => a.join(' '));
  ok(s.includes('255 253 1') && s.includes('255 253 3'), 'DO ECHO, DO SGA');
  ok(s.includes('255 251 31') && s.includes('255 250 31 0 80 0 24 255 240'), 'WILL NAWS, then 80x24');
  ok(s.includes('255 251 24'), 'WILL TTYPE');
  ok(t.remoteEcho, 'the BBS echoes');
  sent.length = 0;
  t.receive(bytes([255, 250, 24, 1, 255, 240]));
  ok(sent[0]?.join(' ') === '255 250 24 0 65 78 83 73 255 240', `TTYPE SEND -> IS "ANSI" (${sent[0]})`);
  sent.length = 0;
  t.receive(bytes([255, 251, 1, 255, 253, 31]));
  ok(sent.length === 0, 'an option already agreed is not answered again (no loops)');
  t.receive(bytes([255, 251, 39, 255, 253, 36, 255, 253, 0]));
  ok(sent.map((a) => a.join(' ')).join('|') === '255 254 39|255 252 36|255 252 0', 'anything else: DONT / WONT');
  sent.length = 0;
  t.receive(bytes([255, 252, 1]));
  ok(sent[0]?.join(' ') === '255 254 1' && !t.remoteEcho, 'WONT ECHO acknowledged');
  // Split across chunks, IAC IAC, CR NUL, NOP and GA
  const a = t.receive(bytes('A', [255]));
  const b = t.receive(bytes([255], 'B\r', [0], 'C', [255, 241, 255], [249], 'D\r\nE'));
  ok(Buffer.from([...a, ...b]).toString('latin1') === 'A\xffB\rCD\r\nE', 'IAC IAC is 0xFF; CR NUL is CR; NOP and GA vanish; chunks may split anywhere');
  const sp = t.receive(bytes([255]));
  const sp2 = t.receive(bytes([250, 24]));
  const sp3 = t.receive(bytes([1, 255]));
  sent.length = 0;
  const sp4 = t.receive(bytes([240], 'Z'));
  ok(sp.length + sp2.length + sp3.length === 0 && Buffer.from(sp4).toString() === 'Z' && sent.length === 1, 'a sub-negotiation split across chunks');
  ok([...t.encode(new Uint8Array([65, 255, 66]))].join(' ') === '65 255 255 66', '0xFF going out is doubled');
  ok([...t.encode('Hi\r\n')].join(' ') === '72 105 13 10', 'text going out');
}

{
  const v = vt('keep');
  v.write(E + '[3J');
  ok(v.line(0) === 'keep', 'ESC[3J (erase saved lines) leaves the screen alone');
}
// ---- bad UTF-8 never throws (audit GAME-SEC-01/03) ----
{
  const v = vt('', 20, 3);
  let threw = false;
  try {
    v.write(bytes(0xf4, 0x90, 0x80, 0x80, 'a', 0xf4, 0xbf, 0xbf, 0xbf, 'b', 0xed, 0xa0, 0x80, 'c', 0xe0, 0x80, 0x80, 'd', 0xf0, 0x80, 0x80, 0x80, 'e'));
    v.text(); v.line(0);
  } catch { threw = true; }
  ok(!threw, 'code points past 10FFFF, surrogates and overlongs do not throw');
  ok(!v.pc && v.line(0) === '\ufffda\ufffdb\ufffdc\ufffdd\ufffde', `each becomes U+FFFD (${JSON.stringify(v.line(0))})`);
  const w = vt('\u{10FFFF}ok');
  ok(w.line(0) === '\u{10FFFF}ok', 'the top valid code point stays');
  const x = vt('');
  x.write(bytes(0xc3)); x.write(bytes(0x28)); ok(x.pc, 'a broken sequence still falls back to CP437');
  const y = vt('', 20, 3);
  y.write(E + '[' + '1;'.repeat(100000) + 'H'); y.write('Z');
  ok(y.text().includes('Z'), 'a runaway CSI is dropped and the screen carries on');
}

console.log(fail ? `${fail} of ${n} FAILED` : `vt: all ${n} checks passed`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
