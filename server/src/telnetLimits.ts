// The /telnet relay's fixed rules, shared by the Worker (telnet.ts) and the mini PC's Node home (../home/telnet.ts).
// Casino unit 5b (tools/briefs/casino.md, "The Telnet Game Room"): the terminals in the casino's back room are live
// terminals to ONE public telnet BBS. A browser cannot open raw TCP, so the service bridges bytes both ways between a
// WebSocket from the game and a TCP connection to that BBS.
//
// No open proxy: the destination is these constants and nothing else. The caller sends no host, no port, no query
// that is read. Nothing is logged or stored: the bytes are passed on and forgotten.
//
// The wire, game side: binary frames are the raw telnet stream both ways (the game does the telnet negotiation
// itself). Text frames are the relay's own short notes, JSON, service -> game only:
//   {"t":"open"}  the BBS answered; bytes follow
//   {"t":"busy","max":4}  every line is in use; the socket then closes (Close code TELNET_CLOSE.Busy)
//   {"t":"down"}  the BBS did not answer
//   {"t":"idle"}  cut after TELNET_IDLE_MS with nothing typed
//   {"t":"time"}  cut at the TELNET_HARD_MS cap
//   {"t":"end"}   the BBS closed the connection
// Text frames from the game are ignored.

export const TELNET_PATH = '/telnet';
/** The one place the relay connects to. */
export const TELNET_HOST = 'brosil.io';
export const TELNET_PORT = 24816;
/** Sessions at once, per running service (one Node process; one Worker isolate, see telnet.ts). */
export const TELNET_MAX = 4;
/** Cut when the player has typed nothing for this long. */
export const TELNET_IDLE_MS = 10 * 60_000;
/** Cut after this long, whatever. */
export const TELNET_HARD_MS = 30 * 60_000;
/** The BBS must answer within this. */
export const TELNET_CONNECT_MS = 10_000;
/** The largest frame accepted from the game (keystrokes and telnet replies are a few bytes). */
export const TELNET_FRAME_MAX = 4096;
export const TELNET_CLOSE = { End: 4100, Busy: 4101, Down: 4102, Idle: 4103, Time: 4104, Bad: 4105 } as const;

/**
 * Local tests only: point the relay at a fake telnet server on THIS computer and shorten the limits.
 * "port,idleMs,hardMs[,max]" given by the operator (never by a caller): the Node home's PC_TELNET_TEST environment
 * variable, or `wrangler dev --var TEST_TELNET:...`. The host is always 127.0.0.1 then. Anything malformed: null.
 */
export interface TelnetTarget { host: string; port: number; idleMs: number; hardMs: number; max: number }
export function telnetTarget(test: string | undefined | null): TelnetTarget {
  const real: TelnetTarget = { host: TELNET_HOST, port: TELNET_PORT, idleMs: TELNET_IDLE_MS, hardMs: TELNET_HARD_MS, max: TELNET_MAX };
  if (!test) return real;
  const n = test.split(',').map(Number);
  if (n.length < 3 || !n.every((v) => Number.isInteger(v) && v > 0) || n[0] > 65535) return real;
  return { host: '127.0.0.1', port: n[0], idleMs: n[1], hardMs: n[2], max: n[3] ? Math.min(n[3], TELNET_MAX) : TELNET_MAX };
}

export const telnetNote = (t: 'open' | 'busy' | 'down' | 'idle' | 'time' | 'end', max = TELNET_MAX): string =>
  JSON.stringify(t === 'busy' ? { t, max } : { t });
