// The Node home's /telnet relay (rules and wire: ../src/telnetLimits.ts; the Worker's twin is ../src/telnet.ts).
// A WebSocket from the game <-> a TCP socket to the ONE fixed BBS. One process, so "4 at once" is exact here.
// Nothing is logged or stored, and the caller's address is never read.

import { connect } from 'node:net';
import type { Socket } from 'node:net';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { TELNET_CLOSE, TELNET_CONNECT_MS, TELNET_FRAME_MAX, telnetNote, telnetTarget } from '../src/telnetLimits.ts';

const target = telnetTarget(process.env.PC_TELNET_TEST);
const wss = new WebSocketServer({ noServer: true, maxPayload: TELNET_FRAME_MAX, perMessageDeflate: false, clientTracking: false });
/** While the browser has this much unsent, stop reading from the BBS. */
const HIGH_WATER = 256 * 1024;
const live = new Set<() => void>();

/** Sessions open now (for /health: a count, nothing else). */
export function telnetLive(): number { return live.size; }

/** Close every session (the service is stopping). */
export function telnetCloseAll(): void { for (const f of [...live]) f(); }

/** The upgrade has already passed the Origin check in main.ts. */
export function telnetUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
  wss.handleUpgrade(req, socket, head, (ws: WebSocket) => {
    ws.on('error', () => {});
    if (live.size >= target.max) {
      // A browser cannot read a refused upgrade: the socket opens, says "busy" and closes.
      ws.send(telnetNote('busy', target.max));
      ws.close(TELNET_CLOSE.Busy, 'busy');
      return;
    }
    let done = false, opened = false, typed = Date.now();
    const started = Date.now();
    const tcp: Socket = connect({ host: target.host, port: target.port });
    tcp.setNoDelay(true);
    const finish = (why: 'down' | 'idle' | 'time' | 'end' | null, code: number): void => {
      if (done) return;
      done = true;
      live.delete(stop);
      clearInterval(timer);
      clearInterval(drain);
      tcp.destroy();
      try {
        if (why && ws.readyState === ws.OPEN) ws.send(telnetNote(why));
        ws.close(code, why ?? 'closed');
      } catch { /* gone */ }
      setTimeout(() => ws.terminate(), 2000).unref();
    };
    const stop = (): void => finish('end', 1001);
    live.add(stop);
    const timer = setInterval(() => {
      const now = Date.now();
      if (!opened && now - started >= TELNET_CONNECT_MS) finish('down', TELNET_CLOSE.Down);
      else if (now - started >= target.hardMs) finish('time', TELNET_CLOSE.Time);
      else if (now - typed >= target.idleMs) finish('idle', TELNET_CLOSE.Idle);
    }, Math.min(5000, Math.max(200, Math.floor(target.idleMs / 4))));
    // Backpressure: a slow browser pauses the BBS side instead of growing a buffer here.
    const drain = setInterval(() => { if (tcp.isPaused() && ws.bufferedAmount < HIGH_WATER / 2) tcp.resume(); }, 100);
    tcp.on('connect', () => {
      if (done) return;
      opened = true;
      ws.send(telnetNote('open'));
    });
    tcp.on('data', (b: Buffer) => {
      if (done) return;
      ws.send(b, { binary: true });
      if (ws.bufferedAmount > HIGH_WATER) tcp.pause();
    });
    tcp.on('error', () => finish(opened ? 'end' : 'down', opened ? TELNET_CLOSE.End : TELNET_CLOSE.Down));
    tcp.on('close', () => finish(opened ? 'end' : 'down', opened ? TELNET_CLOSE.End : TELNET_CLOSE.Down));
    ws.on('message', (data: Buffer, isBinary: boolean) => {
      if (done || !opened || !isBinary) return;
      typed = Date.now();
      tcp.write(data);
      // A browser sending faster than the BBS takes bytes is cut, not buffered without end.
      if (tcp.writableLength > 64 * 1024) finish(null, TELNET_CLOSE.Bad);
    });
    ws.on('close', () => finish(null, 1000));
  });
}
