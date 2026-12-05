// GPU-compressed pictures for the phone graphics stage (quality-dec4 unit 8): makes every .ktx2 the build ships and
// prints, for every picture in the texture inventory, what it became and what it costs on the video card.
//
//   node tools/phone/ktx.mjs                 convert (cached by content hash; re-runnable) + the table
//   node tools/phone/ktx.mjs --force         re-encode everything
//   node tools/phone/ktx.mjs --json out.json the table as JSON too
//
// The work itself is tools/assets/optimize.mjs (the build runs the same code from vite.config.ts, so this script and
// `npm run build` always agree); per-picture rules are in tools/assets/config.json:
//   UASTC (+RDO, zstd)  normal maps (_n _bn _nrm), masks, car damage, and the painted boards/posters (lettering)
//   ETC1S               colour (sRGB), occlusion and lightmaps (linear), the car sheets, the flora atlases (their
//                       coverage masks joined in as alpha: `alpha` in config.json)
//   raw (no .ktx2)      pictures the game reads pixel by pixel (per-kind car maps, wheel maps) and HTML <img> cards
// Mipmaps are in every file; sRGB vs linear is written into the file (KHR_DF transfer) and set again by the loader.
// Encoder: toktx from KTX-Software 4.4.2 (tools/licenses/ktx-software.md). Decoder: three's KTX2Loader with the
// Basis transcoder copied into public/basis (src/core/ktx.ts).
import fs from 'node:fs';
import path from 'node:path';
import { optimizeAssets, copyTranscoder, ROOT } from '../assets/optimize.mjs';

const a = process.argv.slice(2), opt = {};
for (let i = 0; i < a.length; i++) { const k = a[i].replace(/^--/, ''); opt[k] = a[i + 1] !== undefined && !a[i + 1].startsWith('--') ? a[++i] : true; }
const CACHE = path.join(ROOT, 'node_modules', '.cache', 'pc-assets');
const quiet = () => {};

copyTranscoder();
const runs = [
  { dir: 'models', r: await optimizeAssets({ force: !!opt.force, log: quiet }) },
  { dir: 'textures/art', r: await optimizeAssets({ src: path.join(ROOT, 'public', 'textures', 'art'), out: path.join(CACHE, 'art'), force: !!opt.force, log: quiet }) },
];

// Width and height from a webp/png header.
function dims(buf) {
  if (buf.toString('latin1', 0, 4) === 'RIFF') {
    const f = buf.toString('latin1', 12, 16);
    if (f === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
    if (f === 'VP8L') { const b = buf.readUInt32LE(21); return [(b & 0x3fff) + 1, ((b >> 14) & 0x3fff) + 1]; }
    if (f === 'VP8X') return [buf.readUIntLE(24, 3) + 1, buf.readUIntLE(27, 3) + 1];
  }
  if (buf[0] === 0x89) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  return [0, 0];
}

const rows = [];
for (const { dir, r } of runs) {
  const src = path.join(ROOT, 'public', ...dir.split('/'));
  for (const f of fs.readdirSync(src).filter((x) => /\.(webp|png|jpe?g)$/i.test(x))) {
    const buf = fs.readFileSync(path.join(src, f)), [w, h] = dims(buf), m = r.manifest.files[f];
    const rgba = Math.round(w * h * 4 * 4 / 3);
    // BC7 / ASTC 4x4 / ETC2 RGBA are 1 byte a texel (+1/3 for mips); ETC2 RGB (ETC1S without alpha on a phone) half that.
    rows.push({ file: `${dir}/${f}`, w, h, webp: buf.length, ktx2: m ? m.bytes : null, mode: m ? m.mode : 'raw', srgb: m ? m.srgb : null,
      alphaFrom: m?.alphaFrom ?? null, gpuRgba: rgba, gpuKtx: m ? Math.round(w * h * 4 / 3) : rgba });
  }
}
rows.sort((x, y) => y.gpuRgba - x.gpuRgba);
const mb = (n) => (n / 1048576).toFixed(1).padStart(6);
console.log('file                                   size        webp KB  ktx2 KB  mode   space   GPU MB rgba8 -> ktx2');
for (const x of rows) console.log(`${x.file.padEnd(38)} ${`${x.w}x${x.h}`.padEnd(10)} ${String(Math.round(x.webp / 1024)).padStart(8)} ${String(x.ktx2 == null ? '-' : Math.round(x.ktx2 / 1024)).padStart(8)}  ${x.mode.padEnd(6)} ${x.srgb == null ? '      ' : x.srgb ? 'sRGB  ' : 'linear'} ${mb(x.gpuRgba)} -> ${mb(x.gpuKtx)}${x.alphaFrom ? `  (alpha from ${x.alphaFrom})` : ''}`);
const conv = rows.filter((x) => x.ktx2 != null), sum = (l, k) => l.reduce((s, x) => s + x[k], 0);
console.log(`\n${conv.length} of ${rows.length} pictures have a .ktx2: webp ${mb(sum(conv, 'webp'))} MB -> ktx2 ${mb(sum(conv, 'ktx2'))} MB on disk; ` +
  `GPU if all resident ${mb(sum(rows, 'gpuRgba'))} MB -> ${mb(sum(rows, 'gpuKtx'))} MB (the raw ones counted as RGBA8 in both).`);
if (typeof opt.json === 'string') fs.writeFileSync(path.resolve(opt.json), JSON.stringify(rows, null, 1));
