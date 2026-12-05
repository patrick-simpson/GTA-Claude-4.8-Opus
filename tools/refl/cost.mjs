// What the town's pre-made reflections cost (src/world/townRefl.ts): one re-make timed on the GPU, and how many
// re-makes 30 s of real play (time running, downtown) asks for.   node tools/refl/cost.mjs [low|medium|high] [--dist]
import { boot } from '../pw.mjs';
const q = process.argv[2] ?? 'low', dist = process.argv.includes('--dist');
const t = await boot({ dist, query: `q=${q}&net=0&save=0` });
try {
  await t.game((g) => { g.teleport(-30, -20, 0); g.setTime(18.5); }); await t.step(60); await t.page.waitForTimeout(5000);
  const c0 = (await t.game((g) => g.townRefl())).count;
  await t.game((g) => g.freeze(false)); await t.page.waitForTimeout(30000); await t.game((g) => g.freeze(true));
  const r = await t.game((g) => g.townRefl(20));
  const i = await t.info();
  console.log(JSON.stringify({ q, dist, remakeMs: r.ms, remakesIn30s: r.count - c0, fps: i.fps, errors: t.errors }));
} finally { await t.close(); }
