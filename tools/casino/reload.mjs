// Stakes on a casino table survive a reload (audit GAME-SEC-02):  node tools/casino/reload.mjs
// Sit at the Big Wheel, put chips down, then close the page the way a browser does (pagehide, and visibilitychange
// hidden for a phone switching apps). The chips must be back in the SAVED money exactly once, and the seat released.
import { boot } from '../pw.mjs';
const t = await boot({ query: 'net=0&stage=4', width: 1280, height: 720 });
await t.game((g) => { g.setTime(11); g.step(30); });
const out = await t.game(async (g) => {
  const G = window.__game.game, f = G.todo.casino, p = G.player;
  const saved = () => JSON.parse(localStorage.getItem('portcalamity.save.v1')).player.money;
  const res = {};
  for (const ev of ['pagehide', 'hidden']) {
    const s = f.seats.find((q) => q.kind === 'wheel');
    g.teleport(s.x, s.z + 1, 0); g.step(30);
    p.money = 1000;
    f.sitAt(s.id);
    for (let i = 0; i < 3; i++) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit1', bubbles: true, cancelable: true }));
    const onTable = p.money;
    if (ev === 'pagehide') window.dispatchEvent(new Event('pagehide'));
    else { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); delete document.visibilityState; }
    const first = saved();
    window.dispatchEvent(new Event('pagehide'));
    res[ev] = { onTable, cashAfterHide: p.money, savedAfterHide: first, savedAfterSecond: saved(), seated: !!f.seat };
  }
  return res;
});
console.log(JSON.stringify(out), t.errors);
let bad = t.errors.length;
for (const [k, r] of Object.entries(out)) {
  const good = r.onTable < 1000 && r.cashAfterHide === 1000 && r.savedAfterHide === 1000 && r.savedAfterSecond === 1000 && !r.seated;
  console.log(k, good ? 'ok' : 'FAIL'); if (!good) bad++;
}
await t.close();
process.exit(bad ? 1 : 0);
