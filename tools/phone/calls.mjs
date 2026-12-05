// Every draw call of one frame, by the object that made it (round 3 unit 4, the draw-call half).
// Hooks renderer.renderBufferDirect for one g.render() and groups the calls by mesh: its path of names under the
// world, material, vertices, instances drawn, whether it casts shadows, and how many calls it made in the main pass
// and in the shadow pass. Three scenes: downtown (-30, 0), Gull Heights (-240, -320), Tepid Falls Main St (70, -1560).
//
//   node tools/phone/calls.mjs [--q high] [--only downtown] [--top 60] [--out scratch/calls/before.json] [--shots scratch/calls/before]
import { boot } from '../pw.mjs';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) { const k = args[i].replace(/^--/, ''); opt[k] = args[i + 1] !== undefined && !args[i + 1].startsWith('--') ? args[++i] : true; }
const q = String(opt.q ?? 'high'), top = +(opt.top ?? 40);
const SCENES = [
  { name: 'downtown', at: [-30, 0, 3.14] },
  { name: 'heights', at: [-240, -320, 3.14] },
  { name: 'tepid', at: [70, -1560, 3.14] },
].filter((s) => typeof opt.only !== 'string' || opt.only.split(',').includes(s.name));

const t = await boot({ query: `q=${q}&save=0&net=0`, width: 1280, height: 720 });
const out = { q, when: new Date().toISOString(), scenes: {} };
try {
  for (let i = 0; i < 5; i++) { await t.page.waitForTimeout(1500); await t.step(4); }
  for (const s of SCENES) {
    await t.game((g, a) => { g.setTime(13); g.teleport(a[0], a[1], a[2]); }, s.at);
    for (let i = 0; i < 6; i++) { await t.page.waitForTimeout(1200); await t.step(6); }
    const r = await t.game((G) => {
      const g = G.game, R = g.renderer;
      const wc = new Map(); [...g.world.group.children].forEach((c) => c.traverse((x) => wc.set(x, c.name || 'unnamed')));
      const pathOf = (o) => { const p = []; for (let x = o; x && x !== g.scene; x = x.parent) p.unshift(x.name || x.type); return p.slice(-6).join('/'); };
      const V = g.camera.position, P = new V.constructor();
      const H = R.getDrawingBufferSize(new V.constructor()).y, TF = Math.tan(g.camera.fov * Math.PI / 360);
      const pxOf = (o, geo) => { const bs = (o.isInstancedMesh && o.boundingSphere) || geo.boundingSphere; const r = bs.radius * o.matrixWorld.getMaxScaleOnAxis(); P.copy(bs.center).applyMatrix4(o.matrixWorld); return +(r * H / (Math.max(0.01, P.distanceTo(V)) * TF)).toFixed(1); };
      const distOf = (o, geo) => { if (!geo.boundingSphere) geo.computeBoundingSphere(); const bs = (o.isInstancedMesh && o.boundingSphere) || geo.boundingSphere; P.copy(bs.center).applyMatrix4(o.matrixWorld); return Math.round(P.distanceTo(V)); };
      // baseline.mjs's categories (tools/phone/baseline.mjs pageStats), so 'props/other' means the same thing there and here
      const owner = new Map();
      const mark = (o, k) => { if (o && o.isObject3D) o.traverse((x) => { if (!owner.has(x)) owner.set(x, k); }); };
      const scan = (obj, k, d) => { for (const key of Object.keys(obj)) { if (['game', 'scene', 'world', 'camera', 'renderer'].includes(key)) continue; let v; try { v = obj[key]; } catch { continue; } if (!v || typeof v !== 'object' || v.isTexture) continue; if (v.isObject3D) mark(v, k); else if (d < 2) { if (Array.isArray(v)) v.slice(0, 400).forEach((e) => { if (e && e.isObject3D) mark(e, k); else if (e && typeof e === 'object') scan(e, k, d + 1); }); else scan(v, k, d + 1); } } };
      scan(g.vehicles, 'cars', 0); scan(g.people, 'people', 0); if (g.occupants) scan(g.occupants, 'people', 0);
      const BUILD = /building|landmark|places|campus|civic|casino|hero|house|store|shop|mainland|pardon|speedscan|hall|church/i, STREET = /ground|road|street|sidewalk|puddle/i;
      const cat = (o) => { const c = owner.get(o); if (c) return c; if (/^people/.test(o.name)) return 'people'; const w = wc.get(o); if (w) return BUILD.test(w) ? 'buildings' : STREET.test(w) ? 'streets+ground' : 'props/other'; return 'props/other'; };
      const cats = {};
      const rows = new Map(); let mainCalls = 0, shCalls = 0, mainTris = 0, shTris = 0;
      const orig = R.renderBufferDirect.bind(R);
      R.renderBufferDirect = function (cam, sc, geo, mat, obj, grp) {
        const sh = !!(mat.isMeshDepthMaterial || mat.isMeshDistanceMaterial);
        const n = obj.isInstancedMesh ? obj.count : 1;
        const tr = (geo.index ? (grp ? grp.count : (geo.drawRange.count < Infinity ? geo.drawRange.count : geo.index.count)) / 3 : (geo.attributes.position?.count ?? 0) / 3) * n;
        let row = rows.get(obj);
        if (!row) {
          const m = Array.isArray(obj.material) ? obj.material[0] : obj.material;
          row = { cat: cat(obj), path: pathOf(obj), top: wc.get(obj) ?? '(not world)', type: obj.isInstancedMesh ? 'inst' : obj.isBatchedMesh ? 'batch' : obj.isSkinnedMesh ? 'skin' : obj.type, mat: (m?.type ?? '') + (m?.name ? ':' + m.name : ''), matId: m?.id, verts: geo.attributes.position?.count ?? 0, n, cast: !!obj.castShadow, fc: obj.frustumCulled, dist: distOf(obj, geo), px: pxOf(obj, geo), glow: !!(obj.material && (obj.material.blending === 2 || obj.material.toneMapped === false || obj.material.isShaderMaterial || (obj.material.emissive && obj.material.emissive.getHex() && obj.material.emissiveIntensity > 0))), auto: obj.matrixAutoUpdate, main: 0, sh: 0, tris: 0 };
          rows.set(obj, row);
        }
        { const k = cat(obj) + (sh ? ' [shadow]' : ''); cats[k] = (cats[k] || 0) + (obj.isInstancedMesh && obj.count === 0 ? 0 : 1); }
        if (sh) { row.sh++; shCalls++; shTris += tr; } else { row.main++; mainCalls++; mainTris += tr; row.tris += tr; }
        return orig(cam, sc, geo, mat, obj, grp);
      };
      R.info.autoReset = false; R.info.reset(); g.render(); const info = { calls: R.info.render.calls, tris: R.info.render.triangles }; R.info.autoReset = true; R.renderBufferDirect = orig;
      const list = [...rows.values()].sort((a, b) => (b.main + b.sh) - (a.main + a.sh));
      // groups by top-level world child
      const byTop = {}; for (const x of list) { const k = x.top; byTop[k] = byTop[k] || { main: 0, sh: 0, objs: 0 }; byTop[k].main += x.main; byTop[k].sh += x.sh; byTop[k].objs++; }
      const small = list.filter((x) => x.n <= 20);
      const sub = list.filter((x) => x.px < 1 && x.fc && x.type !== 'skin'), subG = sub.filter((x) => !x.glow);
      const subpx = { all: sub.reduce((a, x) => a + x.main + x.sh, 0), noGlow: subG.reduce((a, x) => a + x.main + x.sh, 0), lt2: list.filter((x) => x.px < 2 && x.fc).reduce((a, x) => a + x.main + x.sh, 0) };
      return { info, cats, subpx, mainCalls, shCalls, mainTris: Math.round(mainTris), shTris: Math.round(shTris), objects: list.length, smallObjects: small.length, smallCalls: small.reduce((a, x) => a + x.main + x.sh, 0), byTop, list };
    });
    if (opt.shots) await t.shot(path.join(String(opt.shots), `${s.name}.png`));
    out.scenes[s.name] = r;
    console.log(`\n== ${s.name} (q=${q}) calls ${r.info.calls} (main ${r.mainCalls}, shadow ${r.shCalls}), tris main ${(r.mainTris / 1e3).toFixed(0)}k shadow ${(r.shTris / 1e3).toFixed(0)}k, objects ${r.objects}, small(<=20 inst) ${r.smallObjects} making ${r.smallCalls} calls`);
    console.log('sub-pixel calls:', JSON.stringify(r.subpx));
    console.log('categories (real draws):', JSON.stringify(r.cats));
    console.log('by world child:', Object.entries(r.byTop).sort((a, b) => (b[1].main + b[1].sh) - (a[1].main + a[1].sh)).map(([k, v]) => `${k}=${v.main}+${v.sh}sh/${v.objs}`).join('  '));
    for (const x of r.list.slice(0, top)) console.log(`  ${String(x.main).padStart(2)}+${String(x.sh).padStart(2)}sh ${x.type.padEnd(5)} n=${String(x.n).padEnd(4)} v=${String(x.verts).padEnd(6)} px=${String(x.px).padEnd(6)} g=${x.glow ? 1 : 0} cast=${x.cast ? 1 : 0} fc=${x.fc ? 1 : 0} d=${String(x.dist).padEnd(5)} ${x.mat.padEnd(28)} ${x.top} :: ${x.path}`);
  }
} finally {
  if (opt.out) { fs.mkdirSync(path.dirname(String(opt.out)), { recursive: true }); fs.writeFileSync(String(opt.out), JSON.stringify(out, null, 1)); }
  console.log('errors', JSON.stringify(t.errors));
  await t.close();
}
