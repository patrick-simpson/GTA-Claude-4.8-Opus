// The SpeedScan office kit (round 3, unit 5): desks with monitors, chairs, partitions, filing cabinets, plants, printers
// and the SpeedScan card printers, whiteboards, posters, a kitchenette, meeting-room glass, ceiling tiles and carpet tiles.
// Modelled by script in Blender (tools/blender/officekit.py; its header is the contract), every piece in ONE atlas with the
// light and the occlusion baked into it, drawn unlit like the floors' own boxes. One InstancedMesh per piece used on a
// floor (all sharing one material and one texture), so a dressed floor is about fifteen draw calls whatever it holds.
// Loaded only when the camera first comes near the tower (models/officekit.glb, through core/assets.ts), drawn only with
// its floor's group (speedscanFloors.ts shows a floor's group only while the camera is on that floor).

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { assets } from '../core/assets';

/** A piece at (x, z) in the floor's frame, turned r radians (quarter turns), y up from the floor, brightness g. */
export interface KitItem { k: string; x: number; z: number; r?: number; y?: number; g?: number; s?: number }
/** Solid footprints in the piece's own frame: x0, x1, z0, z1, height. Pieces not listed are walked through or hang on walls. */
const SOLID: Record<string, number[]> = {
  k_desk: [-0.8, 0.8, -0.4, 0.4, 0.78], k_wall: [-0.8, 0.8, -0.06, 0.06, 1.53], k_cab: [-0.24, 0.24, -0.31, 0.33, 1.32],
  k_plant: [-0.24, 0.24, -0.24, 0.24, 1.1], k_plantbig: [-0.32, 0.32, -0.32, 0.32, 1.4], k_printer: [-0.3, 0.3, -0.3, 0.3, 1.06],
  k_cardp: [-0.7, 0.7, -0.3, 0.3, 1.0], k_kitchen: [-1.5, 1.5, 0, 0.66, 2.15], k_mtable: [-1.2, 1.2, -0.55, 0.55, 0.78],
  k_boxes: [-0.3, 0.9, -0.25, 0.7, 0.8], k_cooler: [-0.17, 0.17, -0.17, 0.17, 1.42],
};

let loading: Promise<Map<string, THREE.BufferGeometry> | null> | null = null;
let mat: THREE.MeshBasicMaterial | null = null;

/** Starts the download once (call it when the camera nears the tower); resolves to the pieces, or null. */
export function loadOfficeKit(): Promise<Map<string, THREE.BufferGeometry> | null> {
  if (loading) return loading;
  loading = (async () => {
    const b = await assets.bytes('models/officekit.glb');
    if (!b || b.byteLength < 20 || new DataView(b).getUint32(0, true) !== 0x46546c67) return null;
    const gltf = await new GLTFLoader().parseAsync(b, '');
    const out = new Map<string, THREE.BufferGeometry>();
    let map: THREE.Texture | null = null;
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      out.set(o.name, m.geometry);
      const src = m.material as THREE.MeshStandardMaterial;
      if (!map && src.map) map = src.map;
    });
    if (map) { (map as THREE.Texture).anisotropy = 4; (map as THREE.Texture).colorSpace = THREE.SRGBColorSpace; }
    mat = new THREE.MeshBasicMaterial({ map, fog: false });
    return out;
  })().catch((e) => { console.warn('officekit', e); return null; });
  return loading;
}

/**
 * Puts the items into `root` (the floor's group, at the floor's model origin) as one InstancedMesh per piece, plus one
 * mesh of glass panes; returns the solid boxes in the floor's frame (x0, x1, z0, z1, height) for the caller to add.
 */
export function placeKit(kit: Map<string, THREE.BufferGeometry>, root: THREE.Object3D, items: KitItem[], glass: number[][], onDraw?: () => void): number[][] {
  const by = new Map<string, KitItem[]>();
  for (const it of items) { if (!kit.has(it.k)) continue; let l = by.get(it.k); if (!l) by.set(it.k, (l = [])); l.push(it); }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
  const solids: number[][] = [];
  for (const [k, list] of by) {
    const im = new THREE.InstancedMesh(kit.get(k)!, mat!, list.length);
    im.name = 'kit-' + k; im.frustumCulled = false;
    list.forEach((it, i) => {
      im.setMatrixAt(i, m4.compose(p.set(it.x, it.y ?? 0, it.z), q.setFromAxisAngle(up, it.r ?? 0), s.setScalar(it.s ?? 1)));
      if (it.g !== undefined) im.setColorAt(i, c.setScalar(it.g));
      const f = SOLID[k];
      if (f && !it.s) {
        // Quarter turns only: rotate the footprint's corners and take their box.
        const cs = Math.round(Math.cos(it.r ?? 0)), sn = Math.round(Math.sin(it.r ?? 0));
        const ax = [f[0], f[1]], az = [f[2], f[3]], X: number[] = [], Z: number[] = [];
        for (const a of ax) for (const b of az) { X.push(it.x + a * cs + b * sn); Z.push(it.z - a * sn + b * cs); }
        solids.push([Math.min(...X), Math.max(...X), Math.min(...Z), Math.max(...Z), (it.y ?? 0) + f[4]]);
      }
    });
    if (im.instanceColor) { for (let i = 0; i < list.length; i++) if (list[i].g === undefined) im.setColorAt(i, c.setScalar(1)); im.instanceColor.needsUpdate = true; }
    if (onDraw) im.onBeforeRender = onDraw;
    root.add(im);
  }
  if (glass.length) {
    const g = glass.map(([x0, x1, z0, z1, h]) => new THREE.BoxGeometry(x1 - x0, h, z1 - z0).translate((x0 + x1) / 2, h / 2, (z0 + z1) / 2));
    const pos: number[] = [];
    for (const b of g) { const n = b.toNonIndexed(); pos.push(...(n.getAttribute('position').array as Float32Array)); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const gm = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xa8c4d4, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    gm.renderOrder = 2; gm.frustumCulled = false; gm.name = 'kit-glass'; root.add(gm);
    for (const [x0, x1, z0, z1, h] of glass) solids.push([x0, x1, z0, z1, h]);
  }
  return solids;
}

// ── Layouts (the floor's model frame: walkable x -32..32, z -35..5; the lift core x -9.5..9.5, z -6.5..-3.2) ─────

/** sit: x, z, heading, and 1 for hands in the lap (else at a keyboard); the sitter's hips at the chair's seat. */
export interface Dressing { items: KitItem[]; glass: number[][]; sit: [number, number, number, number?][]; stand: [number, number, number][] }

/** Four desks back to back round (cx, cz), a shared screen; chairs unless `bare`. */
function pod(d: Dressing, cx: number, cz: number, bare = false, seated: number[] = []): void {
  for (const sx of [-0.8, 0.8]) {
    d.items.push({ k: 'k_desk', x: cx + sx, z: cz + 0.4, r: 0 }, { k: 'k_desk', x: cx + sx, z: cz - 0.4, r: Math.PI }, { k: 'k_part', x: cx + sx, z: cz });
    if (!bare) d.items.push({ k: 'k_chair', x: cx + sx, z: cz + 1.15, r: 0 }, { k: 'k_chair', x: cx + sx, z: cz - 1.15, r: Math.PI });
  }
  seated.forEach((s) => { const sx = s % 2 ? 0.8 : -0.8, back = s >= 2; d.sit.push([cx + sx, back ? cz - 1.2 : cz + 1.2, back ? 0 : Math.PI]); });
}

function meeting(d: Dressing, x0: number, x1: number, z0: number, z1: number, who = 0): void {
  // Glass on the two sides that face the room (the window walls close the rest), frames every 1.2 m, a door gap.
  const H = 2.7, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  d.glass.push([x0, x0 + 0.03, z0, z1 - 1.0, H], [x0, x1, z1 - 0.03, z1, H], [x0, x1, z0, z0 + 0.03, H]);
  for (let z = z0; z < z1 - 1.0; z += 1.2) d.items.push({ k: 'k_gframe', x: x0, z, r: -Math.PI / 2 });
  for (let x = x0; x < x1 - 0.1; x += 1.2) d.items.push({ k: 'k_gframe', x, z: z1 }, { k: 'k_gframe', x, z: z0 });
  d.items.push({ k: 'k_mtable', x: cx, z: cz, r: Math.PI / 2 });
  for (const dz of [-0.75, 0, 0.75]) d.items.push({ k: 'k_chair', x: cx - 1.0, z: cz + dz, r: -Math.PI / 2 }, { k: 'k_chair', x: cx + 1.0, z: cz + dz, r: Math.PI / 2 });
  d.items.push({ k: 'k_plant', x: x0 + 0.5, z: z0 + 0.5 }, { k: 'k_cab', x: x1 - 0.5, z: z0 + 0.5, r: -Math.PI / 2 });
  if (who > 0) d.sit.push([cx - 1.05, cz - 0.75, Math.PI / 2, 1]);
  if (who > 1) d.sit.push([cx + 1.05, cz + 0.75, -Math.PI / 2, 1]);
}

function tiles(d: Dressing, keep: (x: number, z: number) => boolean, carpet: (x: number, z: number) => boolean): void {
  for (let x = -30; x <= 30.01; x += 2.4) for (let z = -33.6; z <= 3.61; z += 2.4) {
    if (Math.abs(x) < 10.8 && z > -7.7 && z < -2.0) continue;                // the lift core
    if (keep(x, z)) d.items.push({ k: 'k_ceil', x, z, y: 3.29, g: 1.55 });
    if (carpet(x, z)) d.items.push({ k: 'k_carpet', x, z, y: 0.022, r: ((Math.round(x / 2.4) + Math.round(z / 2.4)) & 1) * Math.PI / 2 });
  }
}

const inOffice = (x: number, z: number): boolean => z > -9 && Math.abs(x) > 10.8;

/** What each code-built office floor gets (speedscanFloors.ts ids); null for the floors left as they are. */
export function dressing(id: string): Dressing | null {
  if (!['print', 'data', 'break', 'reno'].includes(id)) return null;
  const d: Dressing = { items: [], glass: [], sit: [], stand: [] };
  const reno = id === 'reno';
  let n = 0;
  const hash = (x: number, z: number): number => { const h = Math.sin(x * 12.9898 + z * 78.233 + id.length) * 43758.5453; return h - Math.floor(h); };
  tiles(d, (x, z) => !reno || hash(x, z) > 0.4, (x, z) => (reno ? inOffice(x, z) && x < 0 : inOffice(x, z)));
  // West: open plan, eight pods (on 34 the desks are in, no chairs yet, and boxes everywhere).
  for (const cx of [-28, -23.5, -19, -14.5]) for (const cz of [-5.6, 1.6]) {
    pod(d, cx, cz, reno, reno ? [] : (n++ % 3 === 0 ? [n % 4] : []));
    if (reno) d.items.push({ k: 'k_boxes', x: cx + 0.2, z: cz + 2.0, r: n++ % 2 ? 0 : Math.PI });
  }
  for (const z of [-8.2, 4.3]) for (const x of [-31, -30.5]) d.items.push({ k: 'k_cab', x, z, r: z > 0 ? Math.PI : 0 });
  d.items.push({ k: 'k_plantbig', x: -31.3, z: -1.0 }, { k: 'k_printer', x: -12.0, z: -8.3 }, { k: 'k_bin', x: -12.0, z: -7.4 });
  if (!reno) {
    // East: a glass meeting room in the corner, two more pods, a work bench.
    meeting(d, 23, 31.6, -8.6, -1.5, id === 'break' ? 2 : 1);
    pod(d, 14, 1.6, false, [1]); pod(d, 18.5, 1.6, false, []);
    if (id === 'print') {
      for (const x of [12.8, 15.4, 18.0]) d.items.push({ k: 'k_cardp', x, z: -6.6 }, { k: 'k_chair', x, z: -5.7, r: 0 });
      d.sit.push([15.4, -5.65, Math.PI]);
    } else {
      pod(d, 15.5, -5.6, false, [2]);
    }
    for (const x of [21.0, 21.5]) d.items.push({ k: 'k_cab', x, z: 4.3, r: Math.PI });
    d.items.push({ k: 'k_printer', x: 12.0, z: -8.3 }, { k: 'k_plant', x: 22.2, z: 4.2 }, { k: 'k_plantbig', x: 31.2, z: 4.2 }, { k: 'k_cooler', x: 31.3, z: 0.3 });
  } else {
    for (const [x, z, r] of [[13, -4, 0], [16.5, 0.5, 1], [20, -3, 0], [24.5, 1.5, 1], [28, -5, 0], [27, 3.2, 1]]) d.items.push({ k: 'k_boxes', x, z, r: r * Math.PI / 2 });
    for (const [x, z] of [[14.5, 3.6], [16.1, 3.6], [22, -1.5]]) d.items.push({ k: 'k_desk', x, z, r: Math.PI });
    d.stand.push([20.5, -1.0, Math.PI / 2]);
  }
  // The landing: plants either side, posters and boards on the lift core's long back wall (and a kitchenette there).
  d.items.push({ k: 'k_plantbig', x: -8.6, z: 4.0 }, { k: 'k_plantbig', x: 8.6, z: 4.0 });
  for (const x of [-11.2, 11.2]) d.items.push({ k: 'k_plant', x, z: -2.6 });
  if (!reno) {
    const kitchen = id !== 'break';
    if (kitchen) { d.items.push({ k: 'k_kitchen', x: -5, z: -6.5, r: Math.PI }); d.stand.push([-5.4, -8.0, 0]); }
    else d.items.push({ k: 'k_poster', x: -5, z: -6.5, r: Math.PI }, { k: 'k_cooler', x: -3.2, z: -6.85 });
    d.items.push({ k: 'k_board', x: 2.5, z: -6.5, r: Math.PI }, { k: 'k_poster', x: 5.6, z: -6.5, r: Math.PI }, { k: 'k_poster', x: 7.6, z: -6.5, r: Math.PI });
    d.items.push({ k: 'k_poster', x: 0, z: -3.19, y: 0.0, r: 0 });
  } else {
    d.items.push({ k: 'k_board', x: 3.0, z: -6.5, r: Math.PI });
  }
  return d;
}
