// After a death the courtesy cab is free for 5 minutes (owner, Dec 4). Kills the player, waits out the hospital,
// and checks the fare is 0 with time left on the label, then that it costs again once the 5 minutes are spent.
//   node tools/travel/grace.mjs
import { boot } from '../pw.mjs';
const t = await boot({ query: 'net=0&stage=4', width: 1280, height: 720 });
await t.game((g) => { g.setTime(11); g.step(60); });
const read = () => t.game(() => {
  const G = window.__game.game, cab = G.todo.travel, p = G.player;
  const d = { name: 'far', x: p.x + 1500, z: p.z, nx: 0, nz: 0 };
  return { fare: cab.fareTo(d), label: cab.label(d).text, left: Math.round(cab.graceLeft()), health: p.health, money: p.money };
});
const before = await read();
await t.game((g) => { const p = window.__game.game.player; p.hurt ? p.hurt(9999) : (p.health = 0); g.step(30); });
await t.game((g) => { for (let i = 0; i < 6; i++) g.step(60); });
const after = await read();
await t.game(() => { window.__game.game.player.freeCabUntil = performance.now() - 1; });
const spent = await read();
console.log(JSON.stringify({ before, after, spent, errors: t.errors }, null, 1));
const ok = before.fare > 0 && after.health === 100 && after.fare === 0 && after.left > 280 && /left\)/.test(after.label) && spent.fare > 0 && t.errors.length === 0;
console.log(ok ? 'PASS' : 'FAIL');
await t.close();
process.exit(ok ? 0 : 1);
