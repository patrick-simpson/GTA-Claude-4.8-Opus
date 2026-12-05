// Bakes the film grade (src/core/lookGrades.json) into public/lut/grade.png: one 32x32x32 colour cube per mood
// (day, golden, night, storm), each laid out as a 1024x32 strip (x = red + 32 * blue, y = green), stacked top to
// bottom in the JSON's `order`. Input and output are sRGB. The picture is an ordinary PNG, so the grade can also be
// tweaked in any image editor (put a screenshot through the same adjustment layers as the strip). src/core/look.ts
// loads it into the post pass's 3D texture and blends the moods by the sky's state.
//
//   node tools/phone/lut.mjs            (writes public/lut/grade.png)
//   node tools/phone/lut.mjs --check    (prints what the day grade does to a few colours)
//
// The grade function here and lookGradeGLSL / gradeLinear in src/core/look.ts must stay the same maths.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const G = JSON.parse(readFileSync(join(root, 'src/core/lookGrades.json'), 'utf8'));
const N = G.size;

const dec = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const enc = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const cl = (v) => Math.min(1, Math.max(0, v));
const luma = (p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];

/** One linear colour (after the tone map) through the grade. */
export function grade(lin, P) {
  let p = lin.map((v) => Math.sqrt(Math.max(v, 0)));
  p = p.map((v) => v + P.contrast * (v - P.pivot) * v * (1 - v) * 2);
  let l = luma(p);
  const ws = (1 - l) * (1 - l) * Math.min(l * 8, 1), wh = l * l;
  p = p.map((v, i) => v + P.shadow[i] * ws + P.high[i] * wh);
  l = luma(p);
  const s = 1 + P.sat * 4 * l * (1 - l);
  p = p.map((v, i) => cl(P.lift[i] + (l + (v - l) * s) * (1 - P.lift[i])));
  return p.map((v) => v * v);
}

if (process.argv.includes('--check')) {
  for (const [name, c] of [['black', [0, 0, 0]], ['shadow', [0.02, 0.02, 0.02]], ['mid', [0.18, 0.18, 0.18]], ['white', [1, 1, 1]],
    ['skin', [0.62, 0.38, 0.28]], ['sky', [0.25, 0.5, 0.8]]]) {
    console.log(name.padEnd(7), G.order.map((m) => grade(c, G[m]).map((v) => enc(v).toFixed(3)).join(',')).join('  '));
  }
  process.exit(0);
}

const W = N * N, H = N * G.order.length;
const raw = Buffer.alloc((W * 3 + 1) * H);
G.order.forEach((m, mi) => {
  for (let g = 0; g < N; g++) {
    const row = (mi * N + g) * (W * 3 + 1);
    raw[row] = 0;
    for (let b = 0; b < N; b++) for (let r = 0; r < N; r++) {
      const out = grade([dec(r / (N - 1)), dec(g / (N - 1)), dec(b / (N - 1))], G[m]);
      const o = row + 1 + (b * N + r) * 3;
      for (let i = 0; i < 3; i++) raw[o + i] = Math.round(cl(enc(out[i])) * 255);
    }
  }
});

// PNG "Up" filter on every row but each strip's first (the cube changes smoothly with green): about a tenth the size.
for (let y = H - 1; y > 0; y--) {
  if (y % N === 0) continue;
  const o = y * (W * 3 + 1), u = (y - 1) * (W * 3 + 1);
  raw[o] = 2;
  for (let i = 1; i <= W * 3; i++) raw[o + i] = (raw[o + i] - raw[u + i]) & 255;
}
const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
mkdirSync(join(root, 'public/lut'), { recursive: true });
writeFileSync(join(root, 'public/lut/grade.png'), png);
console.log(`public/lut/grade.png ${W}x${H} (${G.order.join(', ')}), ${png.length} bytes`);
