// Pre-paints the city's sheets into files (phone graphics stage, quality-dec4 unit 10; src/world/paintFiles.ts).
//
//   node tools/phone/paintbake.mjs              both sets (low = the phone preset's half-size, flat paint;
//                                               full = medium/high with the normal and roughness twins)
//   node tools/phone/paintbake.mjs --set low    one set
//
// Runs the game's own painter (src/world/textures.ts) in a visible, muted Chromium on the source server with ?paint=0,
// reads every sheet back as PNG, flips it (a compressed texture is not flipped on upload; the canvas was) and encodes
// it with toktx like the rest of the pictures (tools/assets/optimize.mjs): UASTC for normal maps and the lettering
// (signs, road marks, fence cut-outs), ETC1S for colour, night glow and roughness. Writes
// public/textures/paint/<set>/*.ktx2 + paint.json (the atlas pieces and the painter's source hash: the game ignores
// the files once textures.ts or plan.ts change, until this is run again). Also prints how long the painting took with
// the CPU throttled 4x (what a phone pays at start-up without the files).
import { chromium } from 'playwright';
import { createServer } from 'vite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { ROOT } from '../pw.mjs';
import { spawnSync } from 'node:child_process';
import { findToktx } from '../assets/optimize.mjs';

const a = process.argv.slice(2), opt = {};
for (let i = 0; i < a.length; i++) { const k = a[i].replace(/^--/, ''); opt[k] = a[i + 1] !== undefined && !a[i + 1].startsWith('--') ? a[++i] : true; }
const SETS = String(opt.set ?? 'low,full,sheets').split(',');
// --reuse: encode again from the PNGs the last run kept (no browser); --rdo: UASTC rate-distortion lambda (smaller files).
const CACHE = path.join(ROOT, 'node_modules', '.cache', 'pc-paint');
const RDO = String(opt.rdo ?? 3);
/** Lettering stays UASTC (sharp edges); colour, glow and roughness are ETC1S; normal maps UASTC. */
// The low set is ETC1S throughout: a phone on a data plan pays for every byte at start-up, and at half size the
// lettering is soft anyway (UASTC would be about three times the download).
const isUastc = (key, set) => /_n$/.test(key) || (set !== 'low' && /^(signs|msigns|marks|fence)$/.test(key));
const toktx = findToktx();
if (!toktx) { console.error('toktx not found (KTX-Software)'); process.exit(1); }

const server = await createServer({ root: ROOT, logLevel: 'error', clearScreen: false, optimizeDeps: { noDiscovery: true, include: [] },
  cacheDir: path.join(os.tmpdir(), 'pc-vite-paint-' + process.pid), server: { port: 0, host: '127.0.0.1', hmr: false, watch: null } });
await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}`;
function encode(png, uastc, srgb) {
  const inp = path.join(tmp, 'in.png'), out = path.join(tmp, 'out.ktx2');
  fs.writeFileSync(inp, png);
  const enc = uastc ? ['--encode', 'uastc', '--uastc_quality', '2', '--uastc_rdo_l', RDO, '--zcmp', '18'] : ['--encode', 'etc1s', '--clevel', '4', '--qlevel', '255'];
  const r = spawnSync(toktx, ['--t2', '--genmipmap', '--assign_oetf', srgb ? 'srgb' : 'linear', '--assign_primaries', 'none', '--threads', '4', ...enc, out, inp], { windowsHide: true });
  if (r.status !== 0) throw new Error('toktx: ' + String(r.stderr).slice(0, 300));
  return fs.readFileSync(out);
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-paint-'));
const browser = opt.reuse ? null : await chromium.launch({ channel: 'chromium', headless: false, args: ['--use-angle=d3d11', '--mute-audio', '--window-size=900,520'] });
try {
  const page = browser && await browser.newPage({ viewport: { width: 880, height: 480 } });
  if (page) await page.goto(`${url}/?paint=0&net=0&save=0&q=low`);
  if (page) await page.waitForFunction(() => window.__game && (window.__game.ready || window.__game.error), null, { timeout: 300000, polling: 500 });
  const cdp = page && await page.context().newCDPSession(page);
  if (SETS.includes('sheets') && page) {
    // The lettered sheets the game made from its own data (shopSigns.ts), with the key each was painted for.
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1500);
    const list = await page.evaluate(() => {
      const g = window.__game.game, out = [];
      if (g.quality.lean) return out;
      for (const name of ['shop-signs', 'shop-boards']) {
        const m = g.scene.getObjectByName(name), im = m?.material?.map?.image;
        if (im && im.toDataURL && m.userData.paintKey) out.push({ name, key: m.userData.paintKey, png: im.toDataURL('image/png'), w: im.width, h: im.height });
      }
      return out;
    });
    const dir = path.join(ROOT, 'public', 'textures', 'paint', 'sheets'), man = {};
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    for (const e of list) {
      const png = await sharp(Buffer.from(e.png.slice(e.png.indexOf(',') + 1), 'base64')).flip().png().toBuffer();
      // Two of each: UASTC (crisp lettering) and a small ETC1S copy for the low preset.
      const k = encode(png, true, true), lo = encode(png, false, true), file = e.name + '.ktx2';
      fs.writeFileSync(path.join(dir, file), k); fs.writeFileSync(path.join(dir, e.name + '_lo.ktx2'), lo);
      man[e.name] = { key: e.key, file, lo: e.name + '_lo.ktx2', w: e.w, h: e.h };
      console.log(`  sheets/${file.padEnd(18)} ${e.w}x${e.h} uastc ${Math.round(k.length / 1024)} KB, etc1s ${Math.round(lo.length / 1024)} KB  key ${e.key}`);
    }
    fs.writeFileSync(path.join(dir, 'sheets.json'), JSON.stringify(man));
  }
  for (const set of SETS.filter((x) => x !== 'sheets')) {
    const keep = path.join(CACHE, set);
    let r;
    if (opt.reuse) r = JSON.parse(fs.readFileSync(path.join(keep, 'paint.json'), 'utf8'));
    else {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    r = await page.evaluate(async (set) => {
      const T = await import('/src/world/textures.ts'), P = await import('/src/world/paintFiles.ts');
      const q = { name: set === 'low' ? 'low' : 'high' };
      const t0 = performance.now();
      const tex = await T.makeTextures(q), main = T.makeMainlandTextures(q);
      const ms = Math.round(performance.now() - t0);
      const list = P.paintList(tex, main).map(([key, t]) => ({ key, png: t.image.toDataURL('image/png'), w: t.image.width, h: t.image.height,
        wrapS: t.wrapS, wrapT: t.wrapT, aniso: t.anisotropy, srgb: t.colorSpace === 'srgb' }));
      return { ms, hash: P.PAINT_HASH, meta: P.paintMeta(tex, main), list };
    }, set);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    fs.rmSync(keep, { recursive: true, force: true }); fs.mkdirSync(keep, { recursive: true });
    for (const e of r.list) {
      fs.writeFileSync(path.join(keep, e.key + '.png'), await sharp(Buffer.from(e.png.slice(e.png.indexOf(',') + 1), 'base64')).flip().png().toBuffer());
      delete e.png;
    }
    fs.writeFileSync(path.join(keep, 'paint.json'), JSON.stringify(r));
    }
    for (const e of r.list) e.png = fs.readFileSync(path.join(keep, e.key + '.png'));
    const dir = path.join(ROOT, 'public', 'textures', 'paint', set);
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    const entries = []; let bytes = 0, gpu = 0, rgba = 0;
    for (const e of r.list) {
      if (e.w % 4 || e.h % 4) console.warn(`  ${e.key} ${e.w}x${e.h} is not a multiple of 4`);
      const uastc = isUastc(e.key, set);
      const png = e.png;
      const k = encode(png, uastc, e.srgb);
      const file = `${e.key}.ktx2`;
      fs.writeFileSync(path.join(dir, file), k);
      entries.push({ key: e.key, file, w: e.w, h: e.h, wrapS: e.wrapS, wrapT: e.wrapT, aniso: e.aniso, srgb: e.srgb });
      bytes += k.length; rgba += e.w * e.h * 4 * 4 / 3; gpu += e.w * e.h * (uastc ? 1 : 1) * 4 / 3;
      console.log(`  ${set}/${file.padEnd(22)} ${`${e.w}x${e.h}`.padEnd(10)} ${uastc ? 'uastc' : 'etc1s'} ${String(Math.round(k.length / 1024)).padStart(6)} KB`);
    }
    fs.writeFileSync(path.join(dir, 'paint.json'), JSON.stringify({ hash: r.hash, set, entries, ...r.meta }));
    console.log(`${set}: painted in ${r.ms} ms (CPU 4x); ${entries.length} sheets, ${(bytes / 1048576).toFixed(2)} MB of .ktx2; ` +
      `GPU ${(rgba / 1048576).toFixed(0)} MB as RGBA8 -> ~${(gpu / 1048576).toFixed(0)} MB compressed (BC7/ASTC 8 bpp); hash ${r.hash}`);
  }
} finally {
  await browser?.close(); await server.close(); fs.rmSync(tmp, { recursive: true, force: true });
}
