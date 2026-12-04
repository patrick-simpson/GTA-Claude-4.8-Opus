// Sitting at a casino game must never hurt her (Dec 4: players died at the tables: gravity ran while seated).
//   node tools/casino/sit.mjs   (every line should read 100/foot/0)
import { boot } from '../pw.mjs';
const t = await boot({ query: 'net=0&stage=4', width: 1280, height: 720 });
await t.game((g) => { g.setTime(11); g.step(30); });
const out = await t.game(async (g) => {
  const G = window.__game.game, f = G.todo.casino, p = G.player;
  const res = {};
  for (const kind of ['slots', 'blackjack', 'roulette', 'telnet']) {
    const s = f.seats.find((q) => q.kind === kind); if (!s) continue;
    g.teleport(s.x, s.z + 1, 0); g.step(30);
    p.health = 100;
    f.sitAt(s.id);
    const hs = [];
    for (let i = 0; i < 12; i++) { g.step(60); hs.push(Math.round(p.health) + '/' + p.mode + '/' + (p.vy ?? p.velY ?? '').toString().slice(0,6)); }
    f.leave(); g.step(30);
    hs.push('after:' + Math.round(p.health) + '/' + p.mode);
    res[kind] = hs.join(' ');
  }
  return res;
});
console.log(JSON.stringify(out, null, 1), t.errors);
await t.close();
