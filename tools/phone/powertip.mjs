// The power tip (src/ui/powerTip.ts): on Windows, plugged in, slow for 40 s after 30 s of play -> one notice, once.
//   node tools/phone/powertip.mjs      (about 80 s)
import { boot } from '../pw.mjs';
const t = await boot({ query: 'net=0', width: 1280, height: 720 });
await t.game((g) => { g.freeze(false); });
const r = await t.page.evaluate(async () => {
  localStorage.removeItem('pc.powertip');
  Object.defineProperty(navigator, 'getBattery', { configurable: true, value: () => Promise.resolve({ charging: true, level: 1 }) });
  const G = window.__game.game, seen = [];
  const orig = G.hud.toast.bind(G.hud);
  G.hud.toast = (text, s) => { seen.push(text); return orig(text, s); };
  const slowDown = setInterval(() => { G.fps = 20; }, 30);
  const { startPowerTip } = await import('/src/ui/powerTip.ts');   // the game already started it at boot: these calls must add nothing
  startPowerTip(G);
  await new Promise((res) => setTimeout(res, 75000));
  clearInterval(slowDown);
  const tip = seen.filter((s) => /Best performance/.test(s));
  startPowerTip(G);                       // a second start must stay quiet: once per browser
  await new Promise((res) => setTimeout(res, 2000));
  return { tips: tip.length, stored: !!localStorage.getItem('pc.powertip'), text: tip[0] || '' };
});
console.log(JSON.stringify(r), t.errors);
const ok = r.tips === 1 && r.stored && t.errors.length === 0;
console.log(ok ? 'PASS' : 'FAIL');
await t.close(); process.exit(ok ? 0 : 1);
