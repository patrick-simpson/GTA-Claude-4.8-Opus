// Pictures of overhang spots (tools/world/ghostwalls.mjs), with every collision box near each drawn over the frame
// in red wire, so a solid standing out past the model shows. Use the same list before and after a fix to compare.
//
//   node tools/world/overhangshots.mjs --from scratch/overhang/before-high.json --n 5 --tag before
//   node tools/world/overhangshots.mjs --from scratch/overhang/before-high.json --n 5 --tag after    (same spots)
//
// Writes scratch/overhang/<tag>-<k>.png. The worst spots are the overhangs with the most face metres x depth.

import { boot } from '../pw.mjs';
import fs from 'node:fs';

const args = process.argv.slice(2);
const opt = {};
for (let i = 0; i < args.length; i++) {
  const k = args[i].replace(/^--/, '');
  opt[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
}
const list = JSON.parse(fs.readFileSync(opt.from, 'utf8')).overhangs;
const n = +(opt.n ?? 5), tag = opt.tag ?? 'shot';
// One per place: the worst overhang, then the next one at least 30 m from those already taken.
const picks = [];
for (const o of [...list].sort((a, b) => b.od * b.over - a.od * a.over)) {
  if (picks.some((p) => Math.hypot(p.at[0] - o.at[0], p.at[2] - o.at[2]) < 30)) continue;
  picks.push(o);
  if (picks.length >= n) break;
}

const t = await boot({ query: 'net=0&save=0&q=' + (opt.q ?? 'high') });
const page = t.page;
await page.addScriptTag({ content: fs.readFileSync(new URL('./ghostprobe.js', import.meta.url), 'utf8') });
await page.evaluate(() => window.__ghostProbe.init());
await t.game((g) => g.setTime(13));
fs.mkdirSync('scratch/overhang', { recursive: true });

for (let k = 0; k < picks.length; k++) {
  const o = picks[k], [x, y, z, nx, nz] = o.at;
  await page.evaluate(([x, z]) => window.__game.teleport(x, z), [x, z]);
  for (let s = 0; s < 8; s++) { await t.step(s ? 4 : 30); await page.waitForTimeout(300); }
  // Stand back along the face's normal and a little to the side, looking at the spot.
  const sx = -nz, sz = nx;
  await page.evaluate(([x, y, z, nx, nz, sx, sz]) => window.__game.view(x + nx * 9 + sx * 4, y + 3, z + nz * 9 + sz * 4, x - nx * 2, y, z - nz * 2), [x, y, z, nx, nz, sx, sz]);
  await t.step(2);
  // Collision boxes within 25 m, projected and drawn on a canvas over the game.
  await page.evaluate(([x, z]) => {
    const g = window.__game, P = window.__ghostProbe, cam = g.camera, V = cam.position.constructor;
    cam.updateMatrixWorld(); cam.updateProjectionMatrix?.();
    let cv = document.getElementById('__ov');
    if (!cv) { cv = document.createElement('canvas'); cv.id = '__ov'; cv.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;z-index:99999'; document.body.appendChild(cv); }
    cv.width = innerWidth; cv.height = innerHeight;
    const c = cv.getContext('2d'); c.clearRect(0, 0, cv.width, cv.height);
    c.strokeStyle = 'rgba(255,30,30,0.9)'; c.lineWidth = 1.5;
    const S = P.solids();
    for (const s of S.boxes) {
      if (Math.abs(s.x - x) > 25 || Math.abs(s.z - z) > 25) continue;
      const b = P.box(s.i); if (b.y1 < -50) continue;
      const pts = [];
      for (const yy of [b.y0 < -5 ? -0.5 : b.y0, b.y1]) for (const [px, pz] of [[b.x0, b.z0], [b.x1, b.z0], [b.x1, b.z1], [b.x0, b.z1]]) pts.push(new V(px, yy, pz).project(cam));
      const E = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
      for (const [a, bb] of E) {
        const p = pts[a], q = pts[bb];
        if (p.z > 1 || q.z > 1) continue;
        c.beginPath(); c.moveTo((p.x + 1) / 2 * cv.width, (1 - p.y) / 2 * cv.height); c.lineTo((q.x + 1) / 2 * cv.width, (1 - q.y) / 2 * cv.height); c.stroke();
      }
    }
  }, [x, z]);
  const f = `scratch/overhang/${tag}-${k + 1}.png`;
  await t.shot(f);
  console.log(f, o.src.split(' < ').slice(0, 2).join(' < '), `${o.over} places ${o.od} m`, `at ${x},${z}`);
}
console.log(JSON.stringify({ errors: t.errors }));
await t.close();
