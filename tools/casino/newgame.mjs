// A new game while seated at a casino table: the seat is released and nothing is left running (audit GAME-BUG-02).
//   node tools/casino/newgame.mjs
import { boot } from '../pw.mjs';
const t = await boot({ query: 'net=0&stage=4', width: 1280, height: 720 });
await t.game((g) => { g.setTime(11); g.step(30); });
const out = await t.game((g) => {
  const G = window.__game.game, f = G.todo.casino;
  const s = f.seats.find((q) => q.kind === 'wheel');
  g.teleport(s.x, s.z + 1, 0); g.step(30);
  f.sitAt(s.id);
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit1', bubbles: true, cancelable: true }));
  G.todo.newGame(); g.step(30);
  return { seat: f.seat?.id ?? null, busy: G.todo.busy, money: G.player.money };
});
console.log(JSON.stringify(out), t.errors);
await t.close();
process.exit(out.seat === null && out.busy === null && !t.errors.length ? 0 : 1);
