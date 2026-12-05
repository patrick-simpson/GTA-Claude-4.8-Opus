// The city's paint, pre-painted (phone graphics stage, quality-dec4 unit 10).
//
// textures.ts paints every wall, road and sign sheet on canvases at load time. That costs a phone seconds of its
// start-up and holds every sheet as uncompressed RGBA8 on the video card (the facade, sign and mainland sheets are the
// biggest textures left on the low preset). tools/phone/paintbake.mjs runs the same painter in a browser once and
// writes every sheet as a GPU-compressed .ktx2 into public/textures/paint/<low|full>/, with paint.json listing them and
// the atlas pieces. Here the game loads those instead: the same pictures (to the compression's error), the same
// atlas rects, a quarter to an eighth of the video memory and no painting.
//
// Fallbacks (all of them: the painter runs as before)
//  - `?paint=0` in the address;
//  - the painter's source changed since the files were made (paint.json's hash is not this build's __PAINT_HASH__,
//    see vite.config.ts): re-run `node tools/phone/paintbake.mjs`;
//  - a file is missing or will not decode, or the browser has no KTX2 transcoder.
// The glow dot and the shader noise are still painted (tiny, and the noise is data a codec would smear).

import * as THREE from 'three';
import type { Quality } from '../core/api';
import { assets } from '../core/assets';
import { loadKtxFile } from '../core/ktx';
import { paintKit, type AtlasRect, type MainlandTextures, type Pbr, type Textures } from './textures';

declare const __PAINT_HASH__: string | undefined;
/** The hash of the painter's source this build was made from ('' when the build defines none). */
export const PAINT_HASH = typeof __PAINT_HASH__ === 'string' ? __PAINT_HASH__ : '';
export const PAINT_ON = new URLSearchParams(location.search).get('paint') !== '0' && PAINT_HASH !== '';

/** Tiling surfaces, by their name in Textures. */
const SURF = ['street', 'avenue', 'asphalt', 'sidewalk', 'grass', 'sand', 'wood', 'cobble', 'roofGravel', 'roofTile', 'shingle', 'corrugated', 'container', 'ramp'] as const;

type RectRow = [string, number, number, number, number, number];
interface Entry { key: string; file: string; w: number; h: number; wrapS: number; wrapT: number; aniso: number; srgb: boolean }
export interface PaintManifest {
  hash: string; set: 'low' | 'full';
  entries: Entry[];
  atlas: Record<'kit' | 'signs' | 'marks' | 'msigns', RectRow[]>;
  signs: { shops: string[]; billboards: string[]; notices: string[]; hanging: string[]; places: string[] };
}

/** Every sheet that goes into a file, by key (the bake script and the loader both use this list). */
export function paintList(t: Textures, m: MainlandTextures): [string, THREE.Texture][] {
  const out: [string, THREE.Texture][] = [];
  const col = (k: string, x: THREE.Texture): void => {
    out.push([k, x]);
    const p = t.pbr.get(x);
    if (p) out.push([k + '_n', p.normal], [k + '_orm', p.orm]);
  };
  t.facade.forEach((f, i) => { col('facade' + i, f.map); out.push(['facade' + i + '_glow', f.glow]); });
  col('kit', t.kit.tex); out.push(['kit_glow', t.kit.glow], ['signs', t.signs.tex], ['marks', t.marks.tex], ['fence', t.fence]);
  for (const k of SURF) col(k, t[k]);
  out.push(['mwall', m.wall], ['mwall_glow', m.glow], ['msigns', m.signs.tex]);
  if (m.pbr) out.push(['mwall_n', m.pbr.normal], ['mwall_orm', m.pbr.orm]);
  return out;
}

/** The atlas pieces and sign lists, as paint.json keeps them. */
export function paintMeta(t: Textures, m: MainlandTextures): Pick<PaintManifest, 'atlas' | 'signs'> {
  const rows = (a: { names: string[]; rect(n: string): AtlasRect }): RectRow[] =>
    a.names.map((n) => { const r = a.rect(n); return [n, r.u0, r.v0, r.u1, r.v1, r.aspect]; });
  const s = t.signs;
  return {
    atlas: { kit: rows(t.kit), signs: rows(s), marks: rows(t.marks), msigns: rows(m.signs) },
    signs: { shops: s.shops, billboards: s.billboards, notices: s.notices, hanging: s.hanging, places: s.places },
  };
}

/** The pre-painted sheets for this preset, or null (then the caller paints). */
export async function loadPainted(q: Quality): Promise<{ tex: Textures; main: MainlandTextures } | null> {
  if (!PAINT_ON) return null;
  const set = q.name === 'low' ? 'low' : 'full', dir = `textures/paint/${set}/`;
  const flat = q.name === 'low' || new URLSearchParams(location.search).get('pbr') === '0';
  try {
    const raw = await assets.bytes(dir + 'paint.json');
    if (!raw) return null;
    const txt = new TextDecoder().decode(raw);
    if (!txt.startsWith('{')) return null; // the dev server's stand-in page: no files made yet
    const man = JSON.parse(txt) as PaintManifest;
    if (man.hash !== PAINT_HASH || man.set !== set) return null;
    const want = man.entries.filter((e) => !(flat && /_(n|orm)$/.test(e.key)));
    const got = await Promise.all(want.map(async (e) => {
      const t = await loadKtxFile(dir + e.file, e.srgb);
      if (!t) throw new Error(e.file);
      t.wrapS = e.wrapS as THREE.Wrapping; t.wrapT = e.wrapT as THREE.Wrapping; t.anisotropy = e.aniso;
      t.magFilter = THREE.LinearFilter;
      if (t.mipmaps && t.mipmaps.length > 1) t.minFilter = THREE.LinearMipmapLinearFilter;
      t.name = 'paint:' + e.key;
      return [e.key, t] as const;
    }));
    const T = new Map<string, THREE.Texture>(got);
    const need = (k: string): THREE.Texture => { const t = T.get(k); if (!t) throw new Error(k); return t; };
    const twins = (k: string): Pbr | null => (!flat && T.has(k + '_n') && T.has(k + '_orm') ? { normal: need(k + '_n'), orm: need(k + '_orm') } : null);
    const pbr = new Map<THREE.Texture, Pbr>();
    const col = (k: string): THREE.Texture => { const t = need(k), p = twins(k); if (p) pbr.set(t, p); return t; };
    const look = (kind: string, rows: RectRow[]): ReturnType<typeof paintKit.lookup> =>
      paintKit.lookup(kind, new Map(rows.map(([n, u0, v0, u1, v1, aspect]) => [n, { u0, v0, u1, v1, aspect }])), rows.map((r) => r[0]));
    const small = paintKit.small(q);
    const surf = Object.fromEntries(SURF.map((k) => [k, col(k)])) as Record<typeof SURF[number], THREE.Texture>;
    const tex: Textures = {
      facade: [0, 1, 2, 3].map((i) => ({ map: col('facade' + i), glow: need('facade' + i + '_glow') })),
      kit: { tex: col('kit'), glow: need('kit_glow'), ...look('kit', man.atlas.kit) },
      signs: { tex: need('signs'), ...look('sign', man.atlas.signs), ...man.signs, street: (name) => 'street:' + name },
      marks: { tex: need('marks'), ...look('mark', man.atlas.marks) },
      ...surf,
      fence: need('fence'), glow: small.glow, noise: small.noise, pbr,
    };
    const main: MainlandTextures = { wall: need('mwall'), glow: need('mwall_glow'), pbr: twins('mwall'), signs: { tex: need('msigns'), ...look('mainland sign', man.atlas.msigns) } };
    return { tex, main };
  } catch (e) {
    console.warn('paint: pre-painted sheets unusable, painting instead:', (e as Error).message);
    return null;
  }
}

// ── Lettered sheets made from data (shop boards and blade signs, shopSigns.ts) ──
// Their content is the list of names the plan gives, so each sheet carries a key: this build's PAINT_HASH and a hash
// of that list. public/textures/paint/sheets/sheets.json lists the keys the files were painted for.

/** The key a lettered sheet's file must have been painted for. */
export function sheetKey(items: string[]): string {
  let h = 2166136261;
  const s = items.join('\n');
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `${PAINT_HASH}:${items.length}:${(h >>> 0).toString(16)}`;
}

let sheets: Promise<Record<string, { key: string; file: string; lo?: string }> | null> | null = null;

/** A lettered sheet pre-painted for exactly this key, or null (the caller paints it). `lo`: the small ETC1S copy (low preset). */
export async function paintSheet(name: string, key: string, lo = false): Promise<THREE.Texture | null> {
  if (!PAINT_ON) return null;
  sheets ??= assets.bytes('textures/paint/sheets/sheets.json').then((b) => {
    const txt = b ? new TextDecoder().decode(b) : '';
    return txt.startsWith('{') ? JSON.parse(txt) as Record<string, { key: string; file: string; lo?: string }> : null;
  }, () => null);
  const e = (await sheets)?.[name];
  if (!e || e.key !== key) return null;
  const t = await loadKtxFile('textures/paint/sheets/' + ((lo && e.lo) || e.file), true);
  if (t) { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.magFilter = THREE.LinearFilter; t.name = 'paint:' + name; }
  return t;
}
