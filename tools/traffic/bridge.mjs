// Audit SIM-BUG-01: AI traffic over the finished Perpetual Bridge, both ways. Solo (net=0), stepped game time.
//
//   node tools/traffic/bridge.mjs [--secs 180] [--stage 4]
//
// Watches from three places in turn (the island foot, the middle of the span, the mainland foot), `secs` of game time
// each, and counts by each AI car's identity:
//   crossings  cars seen at the island end (z > -480) and at the mainland end (z < -1030) of the deck, either order;
//   north/south which way they went;
//   pops       AI cars that vanished from the town while on the deck within 300 m of the player (a pop in plain view);
//   onDeck     the most AI cars on the deck at one look.
// PASS when every watch sees cars on the deck, the whole run sees crossings both ways, and nothing pops near the player.

import { boot } from '../pw.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const SECS = Number(arg('--secs', 180)), STAGE = arg('--stage', '4');
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };

const t = await boot({ start: true, query: `q=low&net=0&stage=${STAGE}&season=summer`, width: 480, height: 270 });
await t.game((g) => { g.setTime(12); g.setWeather('clear'); });
const BX = -30;
const spots = [['island foot', BX + 16, -405], ['mid-span', BX + 9.2, -760], ['mainland foot', BX + 22, -1085]];
const all = { crossings: 0, north: 0, south: 0, pops: 0 };
for (const [name, x, z] of spots) {
  await t.game((g, [x, z]) => { g.teleport(x, z, 3.14); g.step(30); }, [x, z]);
  await t.page.evaluate(() => {
    window.__bw = { ids: new WeakMap(), n: 0, seen: new Map(), crossings: 0, north: 0, south: 0, pops: 0, onDeck: 0 };
  });
  for (let s = 0; s < SECS; s += 0.5) {
    await t.page.evaluate((BX) => {
      const G = window.__game.game, W = window.__bw, p = G.player, live = new Set();
      let deck = 0;
      for (const v of G.vehicles.list) {
        if (v.driver !== 'ai' || v.spec.kind === 'cruiser') continue;
        let id = W.ids.get(v);
        if (!id) { id = ++W.n; W.ids.set(v, id); }
        live.add(id);
        const on = Math.abs(v.x - BX) < 14 && v.z < -440 && v.z > -1075;
        let r = W.seen.get(id);
        if (!r) { r = { done: false }; W.seen.set(id, r); }
        r.x = v.x; r.z = v.z; r.on = on; r.near = Math.hypot(v.x - p.x, v.z - p.z) < 300;
        if (on) {
          deck++;
          if (v.z > -480) r.isleT = (r.isleT ?? G.time); if (v.z < -1030) r.mainT = (r.mainT ?? G.time);
          if (!r.done && r.isleT !== undefined && r.mainT !== undefined) {
            r.done = true; W.crossings++;
            if (r.isleT < r.mainT) W.north++; else W.south++;
          }
        }
      }
      for (const [id, r] of W.seen) {
        if (live.has(id)) continue;
        // Gone this half second: in plain view on the deck counts as a pop.
        if (r.on && r.near && r.z < -470 && r.z > -1045) W.pops++;
        W.seen.delete(id);
      }
      W.onDeck = Math.max(W.onDeck, deck);
    }, BX);
    await t.game((g) => g.step(30));
  }
  const r = await t.page.evaluate(() => { const W = window.__bw; return { crossings: W.crossings, north: W.north, south: W.south, pops: W.pops, onDeck: W.onDeck }; });
  all.crossings += r.crossings; all.north += r.north; all.south += r.south; all.pops += r.pops;
  console.log(`${name}: ${JSON.stringify(r)}`);
  check(r.onDeck >= 2, `${name}: AI cars on the deck`, `at most ${r.onDeck} at one look`);
  check(r.pops === 0, `${name}: no car vanishes on the deck near the player`, `${r.pops}`);
}
check(all.north >= 1 && all.south >= 1, 'cars complete the crossing both ways', `${all.crossings} crossings: ${all.north} north, ${all.south} south in ${SECS * 3} s`);
check(t.errors.length === 0, 'no errors', t.errors.slice(0, 2).join(' | ').slice(0, 300));
await t.close();
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
