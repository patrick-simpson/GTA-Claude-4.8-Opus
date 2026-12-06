// The Worker's /telnet relay (rules and wire: telnetLimits.ts). A WebSocket from the game <-> a TCP socket to the
// fixed BBS, through Cloudflare's outbound TCP (cloudflare:sockets). Nothing is read beyond what is needed to pass
// bytes on; nothing is logged or stored; the caller's address is never looked at.
//
// The "4 at once" is a counter in this module: it holds per Worker ISOLATE, not across Cloudflare as a whole (two
// isolates, e.g. in two data centres, could each have 4). No Durable Object is used, so a session costs no Durable
// Object time and the town is never woken. The Node home (the main service, where nearly everybody is) has one
// process, so its count is exact.

import { connect } from 'cloudflare:sockets';
import { isAllowedOrigin } from '../../src/net/protocol';
import { TELNET_CLOSE, TELNET_CONNECT_MS, TELNET_FRAME_MAX, telnetNote, telnetTarget } from './telnetLimits';

export interface TelnetEnv { TEST_TELNET?: string }

let live = 0;

function plain(status: number, text: string): Response {
  return new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
}

export function telnetRelay(request: Request, env: TelnetEnv): Response {
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return plain(426, 'websocket only\n');
  if (!isAllowedOrigin(request.headers.get('Origin'))) return plain(403, 'origin not allowed\n');
  const target = telnetTarget(env.TEST_TELNET);
  const pair = new WebSocketPair();
  const ws = pair[1];
  ws.accept();
  if (live >= target.max) {
    // A browser cannot read a refused upgrade: the socket opens, says "busy" and closes.
    ws.send(telnetNote('busy', target.max));
    ws.close(TELNET_CLOSE.Busy, 'busy');
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  live++;
  let done = false, opened = false, typed = Date.now();
  const started = Date.now();
  let sock: Socket | null = null;
  let writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  const timer = setInterval(() => {
    const now = Date.now();
    if (now - started >= target.hardMs) finish('time', TELNET_CLOSE.Time);
    else if (now - typed >= target.idleMs) finish('idle', TELNET_CLOSE.Idle);
  }, Math.min(5000, Math.max(200, Math.floor(target.idleMs / 4))));
  const connectTimer = setTimeout(() => { if (!opened) finish('down', TELNET_CLOSE.Down); }, TELNET_CONNECT_MS);

  function finish(why: 'down' | 'idle' | 'time' | 'end' | null, code: number): void {
    if (done) return;
    done = true;
    live--;
    clearInterval(timer);
    clearTimeout(connectTimer);
    try { reader?.cancel().catch(() => {}); } catch { /* fine */ }
    try { writer?.close().catch(() => {}); } catch { /* fine */ }
    try { sock?.close().catch(() => {}); } catch { /* gone */ }
    try {
      if (why) ws.send(telnetNote(why));
      ws.close(code, why ?? 'closed');
    } catch { /* gone */ }
  }

  try {
    sock = connect({ hostname: target.host, port: target.port });
    writer = sock.writable.getWriter();
  } catch {
    finish('down', TELNET_CLOSE.Down);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  const s = sock;
  s.opened.then(() => {
    if (done) return;
    opened = true;
    clearTimeout(connectTimer);
    try { ws.send(telnetNote('open')); } catch { finish(null, 1011); return; }
    void pump(s);
  }, () => finish('down', TELNET_CLOSE.Down));
  s.closed.then(() => finish('end', TELNET_CLOSE.End), () => finish('end', TELNET_CLOSE.End));

  async function pump(t: Socket): Promise<void> {
    const r = t.readable.getReader();
    reader = r;
    try {
      for (;;) {
        const { value, done: eof } = await r.read();
        if (eof || done) break;
        if (value && value.byteLength) ws.send(value);
      }
    } catch { /* the TCP side failed, or the browser's socket closed under a send */ }
    finish('end', TELNET_CLOSE.End);
  }

  // Frames are written in the order they came, whether they arrive as ArrayBuffer or (newer runtimes) Blob.
  let chain: Promise<unknown> = Promise.resolve();
  let queued = 0;
  const QUEUE_MAX = 64 * 1024;
  ws.addEventListener('message', (e: MessageEvent) => {
    if (done || !opened || typeof e.data === 'string') return;
    const d = e.data as ArrayBuffer | Blob;
    const size = d instanceof Blob ? d.size : d.byteLength;
    if (size > TELNET_FRAME_MAX) { finish(null, TELNET_CLOSE.Bad); return; }
    typed = Date.now();
    // A browser that sends faster than the BBS takes bytes is cut, not queued without end.
    queued += size;
    if (queued > QUEUE_MAX) { finish(null, TELNET_CLOSE.Bad); return; }
    const w = writer;
    chain = chain.then(async () => {
      if (done || !w) return;
      await w.write(new Uint8Array(d instanceof Blob ? await d.arrayBuffer() : d));
      queued -= size;
    }).catch(() => finish('end', TELNET_CLOSE.End));
  });
  ws.addEventListener('close', () => finish(null, 1000));
  ws.addEventListener('error', () => finish(null, 1011));
  return new Response(null, { status: 101, webSocket: pair[0] });
}
