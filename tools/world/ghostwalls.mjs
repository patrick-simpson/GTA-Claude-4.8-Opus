// Ghost walls: collision solids with nothing drawn there (owner, Dec 5: "sometimes I still run into walls where
// there's nothing"). Standing check; exits 1 when any ghost is found that is not on the allow-list below.
//
//   node tools/world/ghostwalls.mjs                       q=high, holiday on
//   node tools/world/ghostwalls.mjs --q low --xmas 0      q=low, holiday off
//   node tools/world/ghostwalls.mjs --mobile              the phone layout (touch, Auto quality)
//   node tools/world/ghostwalls.mjs --shots 6             pictures of the worst spots into scratch/ghost/
//   node tools/world/ghostwalls.mjs --only -100,-100,100,100   one area (x0,z0,x1,z1)
//
// How: the source build is opened with ?net=0&colsrc=1 (collide.ts then records which file:line added each box and
// prop). The map is walked in 200 m tiles: the player is teleported to each, the game steps and waits for its models,
// and tools/world/ghostprobe.js gathers the triangles actually drawn there (visible objects only, every instance of
// an instanced mesh, the LOD level showing from there). Each solid's faces are sampled every ~1.5 m at knee, waist
// and head height (above its floor) where a person or a car could stand; a sample is covered when a short ray
// finds something drawn from 0.35 m outside the face to 1 m inside. A solid with reachable samples and none
// covered is a ghost. Every ghost is then checked again with the player standing at it (interiors and near LOD
// levels that only show close up), and only those still bare are reported. The same tiles are searched for ground
// that rises more than a car can climb (vehicle.ts WALL, 0.7 m) with nothing drawn in front.
// Solids that are partly bare (under a third of their samples covered) are listed as "thin" for a look, not failed.
// Overhangs (Dec 6, audit WLD1-BUG-01): a solid that is drawn on, but stands out past what is drawn for a stretch of
// its face, e.g. one axis box round a building turned a few degrees, whose corners stick 2-5 m out into the street.
// A bare face sample is shot again right through the box; if that ray meets something drawn more than 1 m in, the
// sample is solid volume outside the drawn footprint. A box with 2+ such face positions (3 m of face) at least 1.5 m
// deep is an overhang. Listed and counted (lower is better); they fail the check only with --strict, because a deep
// arcade or a recessed doorway reads the same way.
// Ground walls are listed but fail only with --strict: on Dec 5 all of them were at The Exits, where streetGround.probe()
// gives a deck's height beside and under it (no surface within 2 m of the asker falls back to the deck), about 2 m wider
// than the drawn abutments: the deck edge stands in for the abutment's collision, so it needs abutment solids first.

import { boot } from '../pw.mjs';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = {};
for (let i = 0; i < args.length; i++) {
  const k = args[i].replace(/^--/, '');
  const v = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
  opt[k] = v;
}
const Q = opt.mobile ? (typeof opt.q === 'string' ? opt.q : '') : (opt.q ?? 'high');
const XMAS = opt.xmas === undefined ? '' : String(opt.xmas);
const TILE = +(opt.tile ?? 100);
const label = (opt.mobile ? 'mobile' : 'q' + Q) + (XMAS ? '-xmas' + XMAS : '');

/**
 * Deliberate invisible solids. Each entry: a test on the solid's source (file:line < caller) or position, and why.
 * Keep it short; anything here must be explained to a player who walks into it.
 */
const ALLOW = [
  // (empty: every ghost found so far was fixed at its source)
];
const allowed = (s) => ALLOW.find((a) => a.test(s));

const query = ['net=0', 'colsrc=1', 'save=0', Q ? 'q=' + Q : '', XMAS ? 'xmas=' + XMAS : ''].filter(Boolean).join('&');
const t = await boot({ mobile: !!opt.mobile, query });
const page = t.page;
await page.addScriptTag({ content: fs.readFileSync(new URL('./ghostprobe.js', import.meta.url), 'utf8') });
await page.evaluate(() => window.__ghostProbe.init());
await t.game((g) => g.setTime(13));

async function settle(n = 20) {
  for (let k = 0; k < 12; k++) {
    await t.step(k === 0 ? n : 4);
    const l = await page.evaluate(() => window.__game.loads());
    if (l.files === l.filesDone && k > 0) break;
    await page.waitForTimeout(350);
  }
}

const S = await page.evaluate(() => window.__ghostProbe.solids());
const only = typeof opt.only === 'string' ? opt.only.split(',').map(Number) : null;
const inOnly = (s) => !only || (s.x >= only[0] && s.z >= only[1] && s.x <= only[2] && s.z <= only[3]);
const tiles = new Map();
const tileOf = (x, z) => `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
for (const b of S.boxes) if (inOnly(b)) { const k = tileOf(b.x, b.z); if (!tiles.has(k)) tiles.set(k, { boxes: [], props: [] }); tiles.get(k).boxes.push(b.i); }
for (const p of S.props) if (inOnly(p)) { const k = tileOf(p.x, p.z); if (!tiles.has(k)) tiles.set(k, { boxes: [], props: [] }); tiles.get(k).props.push(p.i); }
console.log(`[${label}] ${S.boxes.length} boxes, ${S.props.length} props, ${tiles.size} tiles`);

const t0 = Date.now();
const ghostB = new Map(), ghostP = new Map(), overB = new Map(), thin = [], walls = [];
const OVER = (o) => o.n && o.hit && o.over >= 2 && o.od >= 1.5;
let samples = 0, nt = 0;
for (const [k, tl] of tiles) {
  const [tx, tz] = k.split(',').map(Number);
  const r = await page.evaluate(async ([tx, tz, T, tl]) => {
    const P = window.__ghostProbe, g = window.__game;
    let x0 = tx * T, z0 = tz * T, x1 = x0 + T, z1 = z0 + T;
    for (const i of tl.boxes) { const b = P.box(i); x0 = Math.min(x0, b.x0); z0 = Math.min(z0, b.z0); x1 = Math.max(x1, b.x1); z1 = Math.max(z1, b.z1); }
    g.teleport(tx * T + T / 2, tz * T + T / 2);
    return [x0 - 3, z0 - 3, x1 + 3, z1 + 3];
  }, [tx, tz, TILE, tl]);
  await settle();
  const res = await page.evaluate(([reg, tl, tx, tz, T]) => {
    const P = window.__ghostProbe;
    const st = P.collect(...reg);
    const walls = P.groundWalls(tx * T, tz * T, tx * T + T, tz * T + T, 3);
    return { st, b: P.probeBoxes(tl.boxes), p: P.probeProps(tl.props), walls };
  }, [r, tl, tx, tz, TILE]);
  for (const o of res.b) {
    samples += o.n;
    if (o.n && !o.hit) ghostB.set(o.i, o); else if (o.n >= 6 && o.hit / o.n < 1 / 3) thin.push({ kind: 'box', ...o, src: S.boxes[o.i].src });
    if (OVER(o)) overB.set(o.i, o);
  }
  for (const o of res.p) { samples += o.n; if (o.n && !o.hit) ghostP.set(o.i, o); }
  walls.push(...res.walls);
  if (++nt % 10 === 0) console.log(`  ${nt}/${tiles.size} tiles, ${((Date.now() - t0) / 1000).toFixed(0)} s, ghosts so far ${ghostB.size} boxes ${ghostP.size} props`);
}

// The first pass's candidates, for working on the check itself.
{
  const c = {};
  for (const i of ghostB.keys()) { const f = S.boxes[i].src; c[f] = (c[f] ?? 0) + 1; }
  for (const i of ghostP.keys()) { const f = S.props[i].src; c[f] = (c[f] ?? 0) + 1; }
  fs.mkdirSync('scratch/ghost', { recursive: true });
  fs.writeFileSync(`scratch/ghost/${label}-pass1.json`, JSON.stringify({ bySrc: c, boxes: [...ghostB.keys()].map((i) => [i, S.boxes[i].src, +S.boxes[i].x.toFixed(1), +S.boxes[i].z.toFixed(1)]), props: [...ghostP.keys()].map((i) => [i, S.props[i].src, +S.props[i].x.toFixed(1), +S.props[i].z.toFixed(1)]) }, null, 0));
  if (opt.pass1) { console.log(JSON.stringify(Object.entries(c).sort((a, b) => b[1] - a[1]), null, 0)); await t.close(); process.exit(0); }
}

// Second look, standing at each ghost.
async function recheck(kind, map) {
  const out = [];
  for (const [i, o] of map) {
    const m = o.miss[0];
    // Stand there, eyes at the sample's height (upper floors: the camera inside is what shows an interior).
    await page.evaluate(([x, y, z, nx, nz]) => { const g = window.__game; g.teleport(x, z); g.view(x + nx * 1.5, y + 1.0, z + nz * 1.5, x - nx * 3, y, z - nz * 3); }, m);
    await settle(30);
    const again = await page.evaluate(([kind, i]) => {
      const P = window.__ghostProbe;
      const s = kind === 'box' ? P.box(i) : P.prop(i);
      const reg = kind === 'box' ? [s.x0 - 25, s.z0 - 25, s.x1 + 25, s.z1 + 25] : [s.x - 25, s.z - 25, s.x + 25, s.z + 25];
      P.collect(...reg);
      return { s, r: (kind === 'box' ? P.probeBoxes([i]) : P.probeProps([i]))[0] };
    }, [kind, i]);
    await page.evaluate(() => window.__game.view());
    if (again.r.n && !again.r.hit) out.push({ kind, i, src: again.s.src ?? '?', solid: again.s, n: again.r.n, at: again.r.miss[0] });
  }
  return out;
}
// A middle look: the player in the middle of each 40 m cell of candidates (streamed and near-LOD things).
async function cellPass(kind, map, still = (r) => r.n && !r.hit) {
  const cells = new Map();
  for (const [i, o] of map) { const m = o.om ?? o.miss[0]; const k = `${Math.floor(m[0] / 40)},${Math.floor(m[2] / 40)}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); }
  for (const [k, ids] of cells) {
    const [cx, cz] = k.split(',').map(Number);
    await page.evaluate(([x, z]) => window.__game.teleport(x, z), [cx * 40 + 20, cz * 40 + 20]);
    await settle(40);
    const res = await page.evaluate(([kind, ids, x, z]) => {
      const P = window.__ghostProbe;
      P.collect(x - 60, z - 60, x + 100, z + 100);
      return kind === 'box' ? P.probeBoxes(ids) : P.probeProps(ids);
    }, [kind, ids, cx * 40, cz * 40]);
    for (const r of res) if (still(r)) map.set(r.i, r); else map.delete(r.i);
  }
}
await cellPass('box', ghostB); await cellPass('prop', ghostP); await cellPass('box', overB, OVER);
console.log(`  after the cell pass: ${ghostB.size} boxes ${ghostP.size} props, ${overB.size} overhangs`);
const overList = [...overB.values()].map((o) => ({ i: o.i, src: S.boxes[o.i].src, over: o.over, od: o.od, at: o.om })).sort((a, b) => b.od * b.over - a.od * a.over);
const overSrc = {};
for (const o of overList) { const f = o.src.split(' < ')[0].replace(/:\d+$/, ''); overSrc[f] = (overSrc[f] ?? 0) + 1; }
const ghosts = [...await recheck('box', ghostB), ...await recheck('prop', ghostP)];

// Ground walls: looked at again from the middle of their own 40 m cell (near LOD levels, streamed parts), one per 10 m.
const wcells = new Set(walls.map((w) => `${Math.floor(w[0] / 40)},${Math.floor(w[2] / 40)}`));
const walls2 = [];
for (const k of wcells) {
  const [cx, cz] = k.split(',').map(Number);
  await page.evaluate(([x, z]) => window.__game.teleport(x, z), [cx * 40 + 20, cz * 40 + 20]);
  await settle(40);
  walls2.push(...await page.evaluate(([x, z]) => { const P = window.__ghostProbe; P.collect(x - 10, z - 10, x + 50, z + 50); return P.groundWalls(x, z, x + 40, z + 40, 3); }, [cx * 40, cz * 40]));
}
const wc = new Map();
for (const w of walls2) { const k = `${Math.round(w[0] / 10)},${Math.round(w[2] / 10)}`; if (!wc.has(k)) wc.set(k, w); }
const wallList = [...wc.values()];

const bad = ghosts.filter((g) => !allowed(g));
const bySrc = {};
for (const g of ghosts) { const f = g.src.split(' < ')[0].replace(/:\d+$/, ''); (bySrc[f] ??= []).push(g); }
const summary = {
  label, boxes: S.boxes.length, props: S.props.length, tiles: tiles.size, samples,
  ghosts: ghosts.length, allowed: ghosts.length - bad.length, thin: thin.length, groundWalls: wallList.length,
  overhangs: overList.length, overhangDepth: +overList.reduce((s, o) => s + o.od, 0).toFixed(1),
  bySource: Object.fromEntries(Object.entries(bySrc).map(([k, v]) => [k, v.length])), overhangBySource: overSrc,
  seconds: Math.round((Date.now() - t0) / 1000), errors: t.errors,
};
const outDir = path.resolve('scratch/ghost');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, label + '.json'), JSON.stringify({ summary, ghosts, thin, groundWalls: wallList, overhangs: overList }, null, 1));
console.log(JSON.stringify(summary, null, 1));
for (const g of ghosts.slice(0, 40)) {
  const s = g.solid;
  const where = g.kind === 'box' ? `x ${s.x0.toFixed(1)}..${s.x1.toFixed(1)} z ${s.z0.toFixed(1)}..${s.z1.toFixed(1)} y ${s.y0.toFixed(1)}..${s.y1.toFixed(1)}` : `${s.kind} r ${s.r} at ${s.x.toFixed(1)},${s.z.toFixed(1)} h ${s.h.toFixed(1)}`;
  console.log(`  ${allowed(g) ? 'allowed ' : 'GHOST '}${g.kind} #${g.i} ${g.src}  ${where}`);
}
for (const o of overList.slice(0, 20)) {
  const b = await page.evaluate((i) => window.__ghostProbe.box(i), o.i);
  console.log(`  OVERHANG box #${o.i} ${o.src}  ${o.over} places, ${o.od} m deep  x ${b.x0.toFixed(1)}..${b.x1.toFixed(1)} z ${b.z0.toFixed(1)}..${b.z1.toFixed(1)}`);
}
for (const w of wallList.slice(0, 20)) console.log(`  WALL ground step ${w[3]} m at ${w[0]},${w[2]} (dir ${w[4]})`);

// Pictures of the worst (biggest) ghosts, looking at the bare face from the spot the probe stood.
const nShots = +(opt.shots ?? 0);
if (nShots) {
  const area = (g) => g.kind === 'box' ? (g.solid.x1 - g.solid.x0) * (g.solid.z1 - g.solid.z0) : g.solid.r ** 2;
  const worst = [...ghosts].sort((a, b) => area(b) - area(a)).slice(0, nShots);
  for (const g of worst) {
    const [x, y, z, nx, nz] = g.at;
    await page.evaluate(([x, z]) => window.__game.teleport(x, z), [x, z]);
    await settle(30);
    await page.evaluate(([x, y, z, nx, nz]) => window.__game.view(x + nx * 6, y + 1.2, z + nz * 6, x - nx * 2, y, z - nz * 2), [x, y, z, nx, nz]);
    await t.step(2);
    const f = `scratch/ghost/${label}-${opt.tag ?? 'shot'}-${g.kind}${g.i}.png`;
    await t.shot(f); console.log('  picture', f);
  }
}

await t.close();
// Ground walls and overhangs fail the check only with --strict until the overpass decks are fixed (see the header).
process.exit(bad.length || (opt.strict && (wallList.length || overList.length)) || t.errors.length ? 1 : 0);
