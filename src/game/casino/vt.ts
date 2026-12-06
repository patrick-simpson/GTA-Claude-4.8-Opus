// The Telnet Game Room's terminal, the pure half (casino unit 5b): no DOM, no three.js, unit-tested by
// tools/casino/vt.mjs. Two pieces:
//  - Vt: a small VT100/ANSI screen (80x24 by default): 16 colours, bold, inverse, cursor moves, clears, scroll
//    region, insert/delete, save/restore, cursor show/hide, and the queries a BBS asks (DSR ESC[6n -> ESC[row;colR).
//    Text arrives as UTF-8, or as the PC character set (CP437) that BBS art is drawn in: the first byte that cannot
//    be UTF-8 switches the screen to CP437 for good.
//  - TelnetCodec: the telnet side of the wire (RFC 854 and friends). It answers option negotiation politely (only
//    ECHO and SGA from the BBS; NAWS 80x24, TTYPE "ANSI" and SGA from us; WONT/DONT for anything else, never
//    repeating an answer already given), strips IAC from the stream and escapes 0xFF going out.

/** Colour 255 = the terminal's own (the phosphor green / black). */
export const DEFAULT = 255;
export const BOLD = 1, UNDERLINE = 2, INVERSE = 4, BLINK = 8;

const CP437_HIGH =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';
export const cp437 = (b: number): number => (b < 0x80 ? b : CP437_HIGH.charCodeAt(b - 0x80));

type State = 'ground' | 'esc' | 'csi' | 'osc' | 'oscEsc' | 'charset';

export class Vt {
  readonly ch: Uint32Array;
  readonly fg: Uint8Array;
  readonly bg: Uint8Array;
  readonly fl: Uint8Array;
  x = 0;
  y = 0;
  cursorOn = true;
  /** Bumped on every change: the renderer redraws when it moves. */
  version = 0;
  /** CP437 rather than UTF-8 (set by the first byte that cannot be UTF-8). */
  pc = false;
  private cf = DEFAULT;
  private cb = DEFAULT;
  private cfl = 0;
  private wrapNext = false;
  private autowrap = true;
  private top = 0;
  private bot: number;
  private saved = { x: 0, y: 0, f: DEFAULT, b: DEFAULT, l: 0 };
  private st: State = 'ground';
  private params = '';
  private priv = '';
  private u8: number[] = [];
  private u8need = 0;

  constructor(readonly cols = 80, readonly rows = 24, private readonly reply: (s: string) => void = () => {}) {
    const n = cols * rows;
    this.ch = new Uint32Array(n).fill(32);
    this.fg = new Uint8Array(n).fill(DEFAULT);
    this.bg = new Uint8Array(n).fill(DEFAULT);
    this.fl = new Uint8Array(n);
    this.bot = rows - 1;
  }

  /** One row as plain text (tests, and the screen reader line). */
  line(y: number): string {
    let s = '';
    for (let x = 0; x < this.cols; x++) s += String.fromCodePoint(this.ch[y * this.cols + x]);
    return s.replace(/\s+$/, '');
  }
  text(): string {
    const out: string[] = [];
    for (let y = 0; y < this.rows; y++) out.push(this.line(y));
    while (out.length && !out[out.length - 1]) out.pop();
    return out.join('\n');
  }

  write(data: Uint8Array | string): void {
    if (typeof data === 'string') {
      for (const c of data) this.feed(c.codePointAt(0)!);
    } else {
      for (let i = 0; i < data.length; i++) this.byte(data[i]);
    }
    this.version++;
  }

  reset(): void {
    this.ch.fill(32); this.fg.fill(DEFAULT); this.bg.fill(DEFAULT); this.fl.fill(0);
    this.x = this.y = 0; this.cf = this.cb = DEFAULT; this.cfl = 0; this.wrapNext = false; this.autowrap = true;
    this.top = 0; this.bot = this.rows - 1; this.cursorOn = true; this.st = 'ground';
    this.params = ''; this.priv = ''; this.u8 = []; this.u8need = 0;
    this.saved = { x: 0, y: 0, f: DEFAULT, b: DEFAULT, l: 0 };
    this.version++;
  }

  // ---- bytes to code points ----

  private byte(b: number): void {
    if (this.pc) { this.feed(cp437(b)); return; }
    if (this.u8need > 0) {
      if ((b & 0xc0) === 0x80) {
        this.u8.push(b);
        if (--this.u8need === 0) {
          const u = this.u8;
          const cp = u.length === 2 ? ((u[0] & 0x1f) << 6) | (u[1] & 0x3f)
            : u.length === 3 ? ((u[0] & 0x0f) << 12) | ((u[1] & 0x3f) << 6) | (u[2] & 0x3f)
              : ((u[0] & 0x07) << 18) | ((u[1] & 0x3f) << 12) | ((u[2] & 0x3f) << 6) | (u[3] & 0x3f);
          this.u8 = [];
          // Overlong forms, surrogates and anything past U+10FFFF are not characters: one replacement glyph, never a throw later.
          const bad = (u.length === 3 && cp < 0x800) || (u.length === 4 && cp < 0x10000) || (cp >= 0xd800 && cp <= 0xdfff) || cp > 0x10ffff;
          this.feed(bad ? 0xfffd : cp);
        }
        return;
      }
      // Not UTF-8 after all: the PC character set from here on.
      this.pc = true;
      const held = this.u8;
      this.u8 = []; this.u8need = 0;
      for (const h of held) this.feed(cp437(h));
      this.feed(cp437(b));
      return;
    }
    if (b < 0x80) { this.feed(b); return; }
    const need = b >= 0xc2 && b <= 0xdf ? 1 : b >= 0xe0 && b <= 0xef ? 2 : b >= 0xf0 && b <= 0xf4 ? 3 : 0;
    if (!need) { this.pc = true; this.feed(cp437(b)); return; }
    this.u8 = [b]; this.u8need = need;
  }

  // ---- the parser ----

  private feed(c: number): void {
    switch (this.st) {
      case 'ground':
        if (c >= 0x20 && c !== 0x7f) this.put(c);
        else this.control(c);
        return;
      case 'esc':
        this.st = 'ground';
        if (c === 0x5b) { this.st = 'csi'; this.params = ''; this.priv = ''; }
        else if (c === 0x5d) this.st = 'osc';
        else if (c === 0x28 || c === 0x29 || c === 0x2a || c === 0x2b) this.st = 'charset';
        else if (c === 0x37) this.save();
        else if (c === 0x38) this.restore();
        else if (c === 0x63) this.reset();
        else if (c === 0x44) this.index();
        else if (c === 0x45) { this.x = 0; this.index(); }
        else if (c === 0x4d) this.revIndex();
        else if (c === 0x1b) this.st = 'esc';
        return;
      case 'charset':
        this.st = 'ground';
        return;
      case 'osc':
        if (c === 0x07) this.st = 'ground';
        else if (c === 0x1b) this.st = 'oscEsc';
        return;
      case 'oscEsc':
        this.st = c === 0x5c ? 'ground' : 'osc';
        return;
      case 'csi':
        // A real sequence is a few short numbers: a runaway one is dropped, not accumulated.
        if (this.params.length > 64 || this.priv.length > 8) { this.st = 'ground'; return; }
        if (c >= 0x30 && c <= 0x3b) { this.params += String.fromCharCode(c); return; }
        if (c >= 0x3c && c <= 0x3f) { this.priv += String.fromCharCode(c); return; }
        if (c >= 0x20 && c <= 0x2f) return; // intermediates: ignored
        if (c === 0x18 || c === 0x1a) { this.st = 'ground'; return; }
        if (c === 0x1b) { this.st = 'esc'; return; }
        if (c < 0x20) { this.control(c); return; }
        this.st = 'ground';
        if (c >= 0x40 && c <= 0x7e) this.csi(String.fromCharCode(c));
        return;
    }
  }

  private control(c: number): void {
    switch (c) {
      case 0x08: if (this.x > 0) this.x--; this.wrapNext = false; break;
      case 0x09: this.x = Math.min(this.cols - 1, (Math.floor(this.x / 8) + 1) * 8); this.wrapNext = false; break;
      case 0x0a: case 0x0b: case 0x0c: this.index(); break;
      case 0x0d: this.x = 0; this.wrapNext = false; break;
      case 0x1b: this.st = 'esc'; break;
      default: break; // NUL, BEL, SO/SI and the rest: nothing
    }
  }

  private put(c: number): void {
    if (c > 0x10ffff || (c >= 0xd800 && c <= 0xdfff)) c = 0xfffd;
    if (this.wrapNext && this.autowrap) { this.x = 0; this.index(); }
    this.wrapNext = false;
    const i = this.y * this.cols + this.x;
    this.ch[i] = c; this.fg[i] = this.cf; this.bg[i] = this.cb; this.fl[i] = this.cfl;
    if (this.x >= this.cols - 1) { this.x = this.cols - 1; this.wrapNext = true; } else this.x++;
  }

  private index(): void {
    this.wrapNext = false;
    if (this.y === this.bot) this.scroll(this.top, this.bot, 1);
    else if (this.y < this.rows - 1) this.y++;
  }
  private revIndex(): void {
    this.wrapNext = false;
    if (this.y === this.top) this.scroll(this.top, this.bot, -1);
    else if (this.y > 0) this.y--;
  }

  /** Scroll rows a..b up by n (down when n < 0), filling with blanks in the current background. */
  private scroll(a: number, b: number, n: number): void {
    const C = this.cols, h = b - a + 1, k = Math.min(Math.abs(n), h);
    const arrs = [this.ch, this.fg, this.bg, this.fl];
    if (n > 0) {
      for (const arr of arrs) arr.copyWithin(a * C, (a + k) * C, (b + 1) * C);
      this.blank((b - k + 1) * C, (b + 1) * C);
    } else {
      for (const arr of arrs) arr.copyWithin((a + k) * C, a * C, (b + 1 - k) * C);
      this.blank(a * C, (a + k) * C);
    }
  }
  private blank(from: number, to: number): void {
    if (to <= from) return;
    this.ch.fill(32, from, to); this.fg.fill(this.cf, from, to); this.bg.fill(this.cb, from, to); this.fl.fill(0, from, to);
  }

  private save(): void { this.saved = { x: this.x, y: this.y, f: this.cf, b: this.cb, l: this.cfl }; }
  private restore(): void {
    const s = this.saved;
    this.x = Math.min(s.x, this.cols - 1); this.y = Math.min(s.y, this.rows - 1); this.cf = s.f; this.cb = s.b; this.cfl = s.l; this.wrapNext = false;
  }

  private csi(f: string): void {
    const ps = this.params === '' ? [] : this.params.split(';').map((p) => (p === '' ? NaN : parseInt(p, 10)));
    const p = (i: number, d: number): number => (Number.isFinite(ps[i]) && ps[i] > 0 ? ps[i] : d);
    const C = this.cols, R = this.rows;
    const clampX = (v: number): number => Math.max(0, Math.min(C - 1, v));
    const clampY = (v: number): number => Math.max(0, Math.min(R - 1, v));
    if (this.priv) {
      if (this.priv === '?' && (f === 'h' || f === 'l')) {
        for (const m of ps) {
          if (m === 25) this.cursorOn = f === 'h';
          if (m === 7) this.autowrap = f === 'h';
        }
      }
      return; // everything else private (DA2, mouse modes, ...): ignored
    }
    this.wrapNext = false;
    switch (f) {
      case 'A': this.y = Math.max(this.y >= this.top ? this.top : 0, this.y - p(0, 1)); break;
      case 'B': case 'e': this.y = Math.min(this.y <= this.bot ? this.bot : R - 1, this.y + p(0, 1)); break;
      case 'C': case 'a': this.x = clampX(this.x + p(0, 1)); break;
      case 'D': this.x = clampX(this.x - p(0, 1)); break;
      case 'E': this.x = 0; this.y = clampY(this.y + p(0, 1)); break;
      case 'F': this.x = 0; this.y = clampY(this.y - p(0, 1)); break;
      case 'G': case '`': this.x = clampX(p(0, 1) - 1); break;
      case 'd': this.y = clampY(p(0, 1) - 1); break;
      case 'H': case 'f': this.y = clampY(p(0, 1) - 1); this.x = clampX(p(1, 1) - 1); break;
      case 'J': {
        const m = ps[0] || 0, i = this.y * C + this.x;
        if (m === 0) this.blank(i, C * R);
        else if (m === 1) this.blank(0, i + 1);
        else if (m === 3) { /* erase saved lines: there is no scrollback here, the screen stays */ }
        else { this.blank(0, C * R); if (m === 2) { this.x = 0; this.y = 0; } } // ANSI.SYS homes on 2J; BBSes count on it
        break;
      }
      case 'K': {
        const m = ps[0] || 0, r = this.y * C;
        if (m === 0) this.blank(r + this.x, r + C);
        else if (m === 1) this.blank(r, r + this.x + 1);
        else this.blank(r, r + C);
        break;
      }
      case 'L': if (this.y >= this.top && this.y <= this.bot) this.scroll(this.y, this.bot, -p(0, 1)); break;
      case 'M': if (this.y >= this.top && this.y <= this.bot) this.scroll(this.y, this.bot, p(0, 1)); break;
      case 'S': this.scroll(this.top, this.bot, p(0, 1)); break;
      case 'T': this.scroll(this.top, this.bot, -p(0, 1)); break;
      case 'P': case '@': {
        const n = Math.min(p(0, 1), C - this.x), r = this.y * C, arrs = [this.ch, this.fg, this.bg, this.fl];
        if (f === 'P') { for (const a of arrs) a.copyWithin(r + this.x, r + this.x + n, r + C); this.blank(r + C - n, r + C); }
        else { for (const a of arrs) a.copyWithin(r + this.x + n, r + this.x, r + C - n); this.blank(r + this.x, r + this.x + n); }
        break;
      }
      case 'X': { const r = this.y * C; this.blank(r + this.x, r + Math.min(C, this.x + p(0, 1))); break; }
      case 'm': this.sgr(ps.length ? ps : [0]); break;
      case 'n':
        if (ps[0] === 6) this.reply(`\x1b[${this.y + 1};${this.x + 1}R`);
        else if (ps[0] === 5) this.reply('\x1b[0n');
        break;
      case 'c': if (!(ps[0] > 0)) this.reply('\x1b[?1;0c'); break;
      case 's': this.save(); break;
      case 'u': this.restore(); break;
      case 'r': {
        const t = p(0, 1) - 1, b = p(1, R) - 1;
        if (t < b && b < R) { this.top = t; this.bot = b; this.x = 0; this.y = 0; }
        break;
      }
      default: break;
    }
  }

  private sgr(ps: number[]): void {
    for (let i = 0; i < ps.length; i++) {
      const v = Number.isFinite(ps[i]) ? ps[i] : 0;
      if (v === 0) { this.cf = DEFAULT; this.cb = DEFAULT; this.cfl = 0; }
      else if (v === 1) this.cfl |= BOLD;
      else if (v === 22 || v === 21) this.cfl &= ~BOLD;
      else if (v === 4) this.cfl |= UNDERLINE;
      else if (v === 24) this.cfl &= ~UNDERLINE;
      else if (v === 5 || v === 6) this.cfl |= BLINK;
      else if (v === 25) this.cfl &= ~BLINK;
      else if (v === 7) this.cfl |= INVERSE;
      else if (v === 27) this.cfl &= ~INVERSE;
      else if (v >= 30 && v <= 37) this.cf = v - 30;
      else if (v === 39) this.cf = DEFAULT;
      else if (v >= 40 && v <= 47) this.cb = v - 40;
      else if (v === 49) this.cb = DEFAULT;
      else if (v >= 90 && v <= 97) this.cf = v - 90 + 8;
      else if (v >= 100 && v <= 107) this.cb = v - 100 + 8;
      else if (v === 38 || v === 48) {
        // 256-colour and true colour: the 16 colours keep their place; the rest are skipped.
        if (ps[i + 1] === 5) { const n = ps[i + 2]; if (n >= 0 && n < 16) { if (v === 38) this.cf = n; else this.cb = n; } i += 2; }
        else if (ps[i + 1] === 2) i += 4;
      }
    }
  }
}

// ---- telnet ----

export const IAC = 255, DONT = 254, DO = 253, WONT = 252, WILL = 251, SB = 250, SE = 240;
export const OPT = { BINARY: 0, ECHO: 1, SGA: 3, TTYPE: 24, NAWS: 31 } as const;
/** What we let the BBS do (it says WILL): echo and suppress-go-ahead. */
const HIM_OK = new Set<number>([OPT.ECHO, OPT.SGA]);
/** What we will do when the BBS asks (DO): window size, terminal type, suppress-go-ahead. */
const US_OK = new Set<number>([OPT.NAWS, OPT.TTYPE, OPT.SGA]);

type TState = 'data' | 'iac' | 'opt' | 'sb' | 'sbIac' | 'cr';

export class TelnetCodec {
  private st: TState = 'data';
  private verb = 0;
  private sb: number[] = [];
  private him = new Set<number>();
  private us = new Set<number>();
  /** Answers given (tests). */
  readonly sent: string[] = [];

  constructor(private readonly send: (b: Uint8Array) => void, readonly cols = 80, readonly rows = 24, readonly term = 'ANSI') {}

  /** Is the BBS echoing what we type? */
  get remoteEcho(): boolean { return this.him.has(OPT.ECHO); }

  /** Bytes from the BBS in; the screen's bytes out (no IAC left, 0xFF 0xFF -> 0xFF, CR NUL -> CR). */
  receive(chunk: Uint8Array): Uint8Array {
    const out: number[] = [];
    for (let i = 0; i < chunk.length; i++) {
      const b = chunk[i];
      switch (this.st) {
        case 'data':
          if (b === IAC) this.st = 'iac';
          else { out.push(b); if (b === 13) this.st = 'cr'; }
          break;
        case 'cr':
          this.st = 'data';
          if (b === 0) break;
          i--; // look at it again as data
          break;
        case 'iac':
          if (b === IAC) { out.push(IAC); this.st = 'data'; }
          else if (b >= WILL && b <= DONT) { this.verb = b; this.st = 'opt'; }
          else if (b === SB) { this.sb = []; this.st = 'sb'; }
          else this.st = 'data'; // NOP, GA, DM, AYT, ...: nothing to show
          break;
        case 'opt':
          this.st = 'data';
          this.negotiate(this.verb, b);
          break;
        case 'sb':
          if (b === IAC) this.st = 'sbIac';
          else if (this.sb.length < 256) this.sb.push(b);
          break;
        case 'sbIac':
          if (b === SE) { this.st = 'data'; this.subneg(this.sb); }
          else { if (b === IAC && this.sb.length < 256) this.sb.push(IAC); this.st = 'sb'; }
          break;
      }
    }
    return new Uint8Array(out);
  }

  /** What the player typed, ready for the wire (0xFF doubled). */
  encode(data: Uint8Array | string): Uint8Array {
    const src = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    const out: number[] = [];
    for (const b of src) { out.push(b); if (b === IAC) out.push(IAC); }
    return new Uint8Array(out);
  }

  private cmd(...b: number[]): void {
    this.sent.push(b.join(' '));
    if (this.sent.length > 64) this.sent.shift();
    this.send(new Uint8Array(b));
  }

  private negotiate(verb: number, o: number): void {
    if (verb === WILL) {
      if (HIM_OK.has(o)) { if (!this.him.has(o)) { this.him.add(o); this.cmd(IAC, DO, o); } }
      else this.cmd(IAC, DONT, o);
    } else if (verb === WONT) {
      if (this.him.has(o)) { this.him.delete(o); this.cmd(IAC, DONT, o); }
    } else if (verb === DO) {
      if (US_OK.has(o)) {
        if (!this.us.has(o)) {
          this.us.add(o);
          this.cmd(IAC, WILL, o);
          if (o === OPT.NAWS) this.naws();
        }
      } else this.cmd(IAC, WONT, o);
    } else if (verb === DONT) {
      if (this.us.has(o)) { this.us.delete(o); this.cmd(IAC, WONT, o); }
    }
  }

  private naws(): void {
    const v = [this.cols >> 8, this.cols & 255, this.rows >> 8, this.rows & 255].flatMap((x) => (x === IAC ? [IAC, IAC] : [x]));
    this.cmd(IAC, SB, OPT.NAWS, ...v, IAC, SE);
  }

  private subneg(sb: number[]): void {
    // TTYPE SEND (1) -> TTYPE IS (0) "ANSI"
    if (sb[0] === OPT.TTYPE && sb[1] === 1 && this.us.has(OPT.TTYPE)) {
      this.cmd(IAC, SB, OPT.TTYPE, 0, ...Array.from(this.term, (c) => c.charCodeAt(0)), IAC, SE);
    }
  }
}
