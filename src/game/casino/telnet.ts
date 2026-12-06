// The Telnet Game Room's live terminals (casino unit 5b; tools/briefs/casino.md). Sit at one of the back room's 486s:
// a warning card first (a real BBS run by someone else, with other people on it, that asks for a name), then Connect
// opens a WebSocket to OUR service's /telnet relay (server/src/telnet.ts on the Worker, server/home/telnet.ts on the
// mini PC; main first, then the backup), which bridges to brosil.io port 24816 and nowhere else. The telnet side is
// done here (vt.ts TelnetCodec), the screen is a small VT100/ANSI emulator (vt.ts Vt), drawn on a canvas in the panel
// and mirrored onto that terminal's CRT in the world. No relay (an old service, multiplayer off, all four lines busy):
// say so plainly and offer the BBS's own page in a new tab, as before.
// Desktop: keys go straight in while seated (the floor passes them here; the game's own keys do not fire). Phones: tap
// the screen for the system keyboard, plus a row of buttons. Leaving the seat closes the line. Nothing is stored.

import * as THREE from 'three';
import type { CasinoCtx, CasinoGame } from '../casinoFloor';
import { CASINO_LAYOUT, casinoInteriorRef } from '../../world/casinoInterior';
import { CS } from '../../world/casinoSite';
import { relayBases } from '../../net/conn';
import { BOLD, DEFAULT, INVERSE, UNDERLINE, BLINK, TelnetCodec, Vt } from './vt';
import { esc } from './common';
import '../../ui/casinoTelnet.css';

const COLS = 80, ROWS = 24;
const CW = 12, CH = 22;
const FONT = `${CH - 5}px 'IBM Plex Mono', Consolas, 'DejaVu Sans Mono', 'Courier New', monospace`;
const BBS_URL = 'https://brosil.io:24816';
const RELAY_PATH = '/telnet';
/** A relay must say "open" within this, or the next address is tried. */
const TRY_MS = 9000;
/** The CRT in the world is redrawn this often at most (the panel's canvas, every frame it changes). */
const CRT_EVERY = 0.2;

/** VGA's 16, a touch lifted so the dark ones read on the glass; colour 255 is the phosphor. */
const PAL = ['#000000', '#b21818', '#18b218', '#b26818', '#2232c8', '#b218b2', '#18b2b2', '#b8c0b8',
  '#686868', '#ff5454', '#54ff54', '#ffff54', '#6a6aff', '#ff54ff', '#54ffff', '#ffffff'];
const PHOSPHOR = '#46ff74', PHOSPHOR_BRIGHT = '#b8ffc8', GLASS = '#020a04';

type Phase = 'card' | 'connecting' | 'on' | 'ended';

/** Which CRT (casinoInterior crts index) a seat looks at: the one nearest its camera target. */
function crtFor(ctx: CasinoCtx): number {
  const c = ctx.seat.cam, tx = c[3] - CS.CX, tz = c[5] - CS.CZ;
  let best = -1, bd = Infinity;
  for (const k of CASINO_LAYOUT.crt) {
    const d = Math.hypot(k.x - tx, k.z - tz);
    if (d < bd) { bd = d; best = k.i; }
  }
  return bd < 2 ? best : -1;
}

class TelnetTerminal implements CasinoGame {
  readonly kind = 'telnet' as const;
  readonly title = 'Telnet Game Room';
  /** For the tests (tools/casino/telnet-live.mjs and the shots). */
  readonly stats = { opens: 0, connects: 0, online: 0, bytesIn: 0, bytesOut: 0, tried: [] as string[], last: '' };
  phase: Phase = 'card';
  private panel: HTMLElement | null = null;
  private ctx: CasinoCtx | null = null;
  private ws: WebSocket | null = null;
  private vt: Vt | null = null;
  private tn: TelnetCodec | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private g: CanvasRenderingContext2D | null = null;
  private crt: HTMLCanvasElement | null = null;
  private crtTex: THREE.CanvasTexture | null = null;
  private crtIndex = -1;
  private crtT = 0;
  private drawn = -1;
  private crtDrawn = -1;
  private blinkT = 0;
  private seq = 0;
  private tryTimer = 0;
  private input: HTMLInputElement | null = null;
  private status: HTMLElement | null = null;

  open(panel: HTMLElement, ctx: CasinoCtx): void {
    this.panel = panel; this.ctx = ctx; this.stats.opens++;
    this.crtIndex = crtFor(ctx);
    this.card();
  }

  close(): void {
    this.hangUp();
    if (this.crtIndex >= 0) casinoInteriorRef?.setCrtTexture(this.crtIndex, null);
    this.crtTex?.dispose(); this.crtTex = null;
    this.panel = null; this.ctx = null; this.vt = null; this.tn = null; this.canvas = null; this.g = null; this.crt = null;
    this.input = null; this.status = null;
    this.phase = 'card';
  }

  ownsEscape(): boolean { return this.phase === 'on'; }

  // ── the card ───────────────────────────────────────────────────────────────

  private card(note = ''): void {
    const p = this.panel;
    if (!p) return;
    this.phase = 'card';
    p.innerHTML = `<div class="cf-tgr tn-card"><pre class="cf-crt">TGR-BIOS (C) 1994 &middot; brosil.io port 24816
ATDT BROSIL.IO</pre>
      ${note ? `<p class="tn-note">${note}</p>` : ''}
      <p><b>This is a real BBS run by someone else on the internet: other people are there, and it asks you for a name.</b></p>
      <p>Battleship, Connect Four, Artillery, Liar's Dice, Doodle, Typing Race, Light Cycles and a slots jackpot. Use a made-up name, not your real one.</p>
      <div class="nl-bar"><button class="nl-btn" data-a="connect">Connect</button><a class="nl-btn alt" href="${BBS_URL}" target="_blank" rel="noopener noreferrer">Open in a new tab instead</a></div>
      <p class="cf-fine">What you type goes through this game's relay to brosil.io and back; nothing is kept. While connected, Esc goes to the BBS: the Leave button stands you up and hangs up. Be kind to the sysop.</p></div>`;
    p.querySelector('[data-a="connect"]')?.addEventListener('click', () => this.connect());
  }

  // ── connecting ─────────────────────────────────────────────────────────────

  /** Connect: try each relay address in turn until one says "open". */
  connect(): void {
    if (!this.panel || this.phase === 'connecting' || this.phase === 'on') return;
    this.stats.connects++;
    this.terminal();
    const bases = relayBases();
    this.stats.tried = [];
    if (!bases.length) { this.fail('none'); return; }
    this.say('Dialling the relay...');
    this.vt?.write('\x1b[2J\x1b[1;1HATDT BROSIL.IO 24816\r\n');
    const seq = ++this.seq;
    const reasons: string[] = [];
    const next = (i: number): void => {
      if (seq !== this.seq) return;
      if (i >= bases.length) { this.fail(reasons.includes('busy') ? 'busy' : reasons.includes('down') ? 'down' : 'none'); return; }
      const url = bases[i] + RELAY_PATH;
      this.stats.tried.push(bases[i].replace(/^wss?:\/\//, '').split('.')[0]);
      let ws: WebSocket;
      try { ws = new WebSocket(url); } catch { reasons.push('none'); next(i + 1); return; }
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      let opened = false, moved = false;
      const onward = (why: string): void => {
        if (moved || seq !== this.seq) return;
        moved = true;
        clearTimeout(this.tryTimer);
        reasons.push(why);
        try { ws.close(); } catch { /* fine */ }
        if (this.ws === ws) this.ws = null;
        next(i + 1);
      };
      this.tryTimer = window.setTimeout(() => { if (!opened) onward('none'); }, TRY_MS);
      ws.onmessage = (e: MessageEvent) => {
        if (seq !== this.seq) return;
        if (typeof e.data === 'string') {
          let t = '';
          try { t = (JSON.parse(e.data) as { t?: string }).t ?? ''; } catch { /* not ours */ }
          if (!opened) {
            if (t === 'open') { opened = true; clearTimeout(this.tryTimer); this.online(); }
            else if (t === 'busy' || t === 'down') onward(t);
            else onward('none');
          } else if (t) this.stats.last = t;
          return;
        }
        if (opened) this.receive(new Uint8Array(e.data as ArrayBuffer));
      };
      ws.onclose = () => {
        if (seq !== this.seq) return;
        if (!opened) { onward('none'); return; }
        if (this.ws === ws) this.ws = null;
        this.ended();
      };
      ws.onerror = () => { /* onclose follows */ };
    };
    this.phase = 'connecting';
    next(0);
  }

  private online(): void {
    this.phase = 'on';
    this.stats.online++;
    this.stats.last = '';
    this.vt?.reset();
    this.tn = new TelnetCodec((b) => this.wire(b), COLS, ROWS, 'ANSI');
    this.say('Connected to brosil.io. Type straight in; Leave hangs up.');
    this.panel?.querySelector('.tn-bar')?.classList.add('on');
    this.showCrt();
  }

  private fail(why: 'busy' | 'down' | 'none'): void {
    this.hangUp();
    const msg = why === 'busy'
      ? 'All four Telnet Game Room lines are in use right now. Try again in a few minutes, or open the BBS in a new tab.'
      : why === 'down'
        ? 'brosil.io is not answering right now. It may be down for a while; try again later, or open it in a new tab.'
        : 'The game\'s relay to brosil.io can\'t be reached right now (it may not be switched on yet). You can still open the BBS in a new tab.';
    this.card(esc(msg));
  }

  private ended(): void {
    const why = this.stats.last;
    this.hangUp();
    if (!this.panel) return;
    this.phase = 'ended';
    const msg = why === 'idle' ? 'Line cut after 10 minutes without typing.' : why === 'time' ? 'Line cut at the 30-minute limit.' : 'The BBS hung up.';
    this.say(`${msg} The screen stays as it was.`);
    const bar = this.panel.querySelector('.tn-bar');
    bar?.classList.remove('on');
    const again = this.panel.querySelector('.tn-again') as HTMLElement | null;
    if (again) again.hidden = false;
  }

  private hangUp(): void {
    this.seq++;
    clearTimeout(this.tryTimer);
    const ws = this.ws;
    this.ws = null;
    if (ws) { ws.onmessage = ws.onclose = ws.onerror = null; try { ws.close(1000); } catch { /* fine */ } }
    if (this.phase !== 'card') this.phase = 'ended';
  }

  // ── the wire ───────────────────────────────────────────────────────────────

  private wire(b: Uint8Array): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN || !b.length) return;
    ws.send(b);
    this.stats.bytesOut += b.length;
  }

  private receive(b: Uint8Array): void {
    this.stats.bytesIn += b.length;
    if (!this.tn || !this.vt) return;
    const data = this.tn.receive(b);
    if (data.length) this.vt.write(data);
  }

  /** Something the player typed. */
  type(s: string | Uint8Array): void {
    if (this.phase !== 'on' || !this.tn) return;
    this.wire(this.tn.encode(s));
  }

  // ── keys ───────────────────────────────────────────────────────────────────

  key(e: KeyboardEvent): boolean {
    if (this.phase !== 'on') {
      if (e.code === 'Enter' && this.phase === 'card') { this.connect(); return true; }
      return false;
    }
    const s = keyBytes(e);
    if (s === null) return true; // swallow (modifiers alone, F-keys...)
    this.type(s);
    return true;
  }

  // ── the screen ─────────────────────────────────────────────────────────────

  private terminal(): void {
    const p = this.panel;
    if (!p) return;
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    p.innerHTML = `<div class="tn">
      <div class="tn-screen"><canvas width="${COLS * CW}" height="${ROWS * CH}" aria-label="Telnet Game Room screen"></canvas>
        <input class="tn-in" type="text" inputmode="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send" aria-label="Type to the BBS" value=" "></div>
      <div class="tn-status"><span class="tn-say"></span>
        <span class="tn-again" hidden><button class="nl-btn" data-a="again">Connect again</button>
        <a class="nl-btn alt" href="${BBS_URL}" target="_blank" rel="noopener noreferrer">Open in a new tab</a></span></div>
      <div class="tn-bar${coarse ? ' touch' : ''}">${[['kbd', '⌨'], ['enter', 'Enter'], ['left', '←'], ['up', '↑'], ['down', '↓'], ['right', '→'], ['esc', 'Esc'], ['y', 'Y'], ['n', 'N'],
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => [String(d), String(d)])].map(([a, t]) => `<button class="tn-k" data-k="${a}">${t}</button>`).join('')}</div>
    </div>`;
    this.canvas = p.querySelector('canvas');
    this.g = this.canvas?.getContext('2d') ?? null;
    this.status = p.querySelector('.tn-say');
    this.input = p.querySelector('.tn-in');
    this.vt = new Vt(COLS, ROWS, (r) => this.type(r));
    this.drawn = this.crtDrawn = -1;
    p.querySelector('[data-a="again"]')?.addEventListener('click', () => { this.phase = 'card'; this.connect(); });
    // Phones: tap the screen for the system keyboard; the hidden input always holds one space, so a Backspace on
    // an "empty" field is still seen.
    const inp = this.input;
    p.querySelector('.tn-screen')?.addEventListener('pointerdown', () => { if (coarse && inp) { inp.focus(); } });
    if (inp) {
      inp.addEventListener('keydown', (e) => {
        e.stopPropagation();
        const special = ['Enter', 'Backspace', 'Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Delete', 'Home', 'End'];
        if (special.includes(e.key) || e.ctrlKey) { e.preventDefault(); const s = keyBytes(e); if (s !== null) this.type(s); }
      });
      inp.addEventListener('keyup', (e) => e.stopPropagation());
      // A phone keyboard's composition (predictive text, IME) must finish before the box is reset, or it breaks.
      let composing = false;
      const flush = (): void => {
        const v = inp.value;
        if (v.length === 0) this.type('\b');
        else if (v.length > 1) this.type(v.slice(1).replace(/\n/g, '\r\n'));
        inp.value = ' ';
      };
      inp.addEventListener('compositionstart', () => { composing = true; });
      inp.addEventListener('compositionend', () => { composing = false; flush(); });
      inp.addEventListener('input', () => { if (!composing) flush(); });
    }
    p.querySelector('.tn-bar')?.addEventListener('pointerdown', (e) => {
      const b = (e.target as HTMLElement).closest('[data-k]') as HTMLElement | null;
      if (!b) return;
      e.preventDefault(); // keep the system keyboard up
      const k = b.dataset.k ?? '';
      if (k === 'kbd') { inp?.focus(); return; }
      const map: Record<string, string> = { enter: '\r\n', left: '\x1b[D', up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', esc: '\x1b', y: 'y', n: 'n' };
      this.type(map[k] ?? k);
    });
    this.draw();
  }

  private say(s: string): void { if (this.status) this.status.textContent = s; }

  private showCrt(): void {
    const it = casinoInteriorRef;
    if (!it || this.crtIndex < 0 || !this.canvas) return;
    if (!this.crt) {
      // The CRT glass is 4:3 (the boot screen's 512x384): the 80x24 screen is stretched onto it, as a real one was.
      this.crt = document.createElement('canvas'); this.crt.width = 640; this.crt.height = 480;
    }
    if (!this.crtTex) {
      this.crtTex = new THREE.CanvasTexture(this.crt);
      this.crtTex.flipY = false; this.crtTex.colorSpace = THREE.SRGBColorSpace; this.crtTex.anisotropy = 4;
    }
    this.drawCrt();
    it.setCrtTexture(this.crtIndex, this.crtTex);
  }

  private drawCrt(): void {
    const c = this.crt, src = this.canvas;
    if (!c || !src || !this.crtTex) return;
    const g = c.getContext('2d')!;
    g.fillStyle = GLASS; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(src, 18, 22, c.width - 36, c.height - 44);
    // scanlines
    g.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < c.height; y += 3) g.fillRect(0, y, c.width, 1);
    this.crtTex.needsUpdate = true;
  }

  update(dt: number): void {
    const vt = this.vt;
    if (!vt) return;
    this.blinkT += dt;
    const blink = Math.floor(this.blinkT * 2) % 2;
    const ver = vt.version * 2 + blink;
    if (ver !== this.drawn) { this.drawn = ver; this.draw(blink === 0); }
    this.crtT += dt;
    if (this.crtTex && this.crtT >= CRT_EVERY && this.crtDrawn !== vt.version) { this.crtT = 0; this.crtDrawn = vt.version; this.drawCrt(); }
  }

  /** The whole screen. Block characters are drawn as rectangles so BBS art meets up; the rest is the font. */
  private draw(cursorShown = true): void {
    const g = this.g, vt = this.vt;
    if (!g || !vt) return;
    g.fillStyle = GLASS; g.fillRect(0, 0, COLS * CW, ROWS * CH);
    g.font = FONT; g.textBaseline = 'middle'; g.textAlign = 'left';
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const i = y * COLS + x, fl = vt.fl[i];
        const f = vt.fg[i], b = vt.bg[i];
        let fc = f === DEFAULT ? (fl & BOLD ? PHOSPHOR_BRIGHT : PHOSPHOR) : PAL[f < 8 && fl & BOLD ? f + 8 : f];
        let bc = b === DEFAULT ? '' : PAL[b];
        if (fl & INVERSE) { const t = fc; fc = bc || GLASS; bc = t; }
        const px = x * CW, py = y * CH;
        if (bc) { g.fillStyle = bc; g.fillRect(px, py, CW, CH); }
        const c = vt.ch[i];
        if (c === 32 || (fl & BLINK && !cursorShown)) continue;
        g.fillStyle = fc;
        if (!block(g, c, px, py)) g.fillText(String.fromCodePoint(c), px + 0.5, py + CH / 2 + 1);
        if (fl & UNDERLINE) g.fillRect(px, py + CH - 3, CW, 2);
      }
    }
    if (vt.cursorOn && cursorShown && this.phase === 'on') {
      g.fillStyle = PHOSPHOR; g.fillRect(vt.x * CW, vt.y * CH + CH - 4, CW, 3);
    }
  }

  /** Tests: the screen as text. */
  screen(): string { return this.vt?.text() ?? ''; }
}

/** █ ▀ ▄ ▌ ▐ ░ ▒ ▓ as rectangles; false for anything else. */
function block(g: CanvasRenderingContext2D, c: number, x: number, y: number): boolean {
  switch (c) {
    case 0x2588: g.fillRect(x, y, CW, CH); return true;
    case 0x2580: g.fillRect(x, y, CW, CH / 2); return true;
    case 0x2584: g.fillRect(x, y + CH / 2, CW, CH / 2); return true;
    case 0x258c: g.fillRect(x, y, CW / 2, CH); return true;
    case 0x2590: g.fillRect(x + CW / 2, y, CW / 2, CH); return true;
    case 0x2591: case 0x2592: case 0x2593: {
      const a = g.globalAlpha;
      g.globalAlpha = a * (c === 0x2591 ? 0.25 : c === 0x2592 ? 0.5 : 0.75);
      g.fillRect(x, y, CW, CH);
      g.globalAlpha = a;
      return true;
    }
    default: return false;
  }
}

/** A key as the bytes a terminal sends; null to swallow it. */
function keyBytes(e: KeyboardEvent): string | null {
  switch (e.key) {
    case 'Enter': return '\r\n';
    case 'Backspace': return '\b';
    case 'Tab': return '\t';
    case 'Escape': return '\x1b';
    case 'ArrowUp': return '\x1b[A';
    case 'ArrowDown': return '\x1b[B';
    case 'ArrowRight': return '\x1b[C';
    case 'ArrowLeft': return '\x1b[D';
    case 'Home': return '\x1b[H';
    case 'End': return '\x1b[F';
    case 'Delete': return '\x1b[3~';
    default: break;
  }
  if (e.metaKey || e.altKey) return null;
  if (e.ctrlKey) {
    const k = e.key.length === 1 ? e.key.toUpperCase().charCodeAt(0) : 0;
    return k >= 64 && k <= 95 ? String.fromCharCode(k - 64) : null; // Ctrl-C is 0x03
  }
  return e.key.length === 1 ? e.key : null;
}

export const telnetGame = new TelnetTerminal();
