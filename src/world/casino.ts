// The Loose Change Lodge, casino and hotel (tools/briefs/casino.md, unit 1: the site and the exterior).
//
// Where everything stands: casinoSite.ts. The model: tools/blender/casino.py (its header is the contract: what each
// object is for, and what a face's vertex-colour alpha says it is made of). buildings.ts hands block 45 to this file,
// the way it hands block 44 to SpeedScan HQ, and calls solid() for the collision.
//
// Files, fetched through the download queue at boot:
//   high / medium: models/casino.glb (cs_0 near with its baked occlusion models/casino_o.webp, cs_1 street, cs_2
//                  far; cs_lot; cs_lit_0 and cs_lit_2, everything that glows);
//   low (phones):  models/casino_far.glb (cs_2, cs_lot, cs_lit_2).
// Draw calls: the building's LOD (one), the lot (one), the lights' LOD (one), and the lamps' pools at night (one).
// The materials draw the stone, timber grain, lap siding, standing seams and window light from world position, so the
// model carries no textures but the occlusion atlas.
//
// Unit 2: the gaming floor is walk-in (casinoInterior.ts, its own kit file, fetched when the camera comes near); its
// solids come from casinoLayout.json on every preset. Once the kit is live, the near level stops drawing the painted
// glow of the inner glass at z = 4 and the centre mullion, so the real doors show.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Game } from '../core/game';
import { assets } from '../core/assets';
import { loadTexture } from './mainStreetAssets';
import { plantExtra } from './floraAssets';
import { CS } from './casinoSite';
import { CasinoInterior, CASINO_LAYOUT } from './casinoInterior';

const U = { uNight: { value: 0 }, uTime: { value: 0 }, uKit: { value: 0 } };
const NEAR1 = 95, NEAR2 = 300, LIT_FAR = 220;

/** The lodge's shading: what each face is made of, from the alpha code (see casino.py), detail from world position. */
function lodgeMaterial(level: number, ao: THREE.Texture | null, offset = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  if (offset) { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; }
  if (ao) { ao.wrapS = ao.wrapT = THREE.ClampToEdgeWrapping; ao.channel = 1; m.aoMap = ao; m.aoMapIntensity = 1; }
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = U.uNight; sh.uniforms.uKit = U.uKit;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCsP;\nvarying vec3 vCsN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCsP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvCsN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight; uniform float uKit;
        varying vec3 vCsP;
        varying vec3 vCsN;
        float csH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float csN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(csH(i), csH(i + vec2(1, 0)), f.x), mix(csH(i + vec2(0, 1)), csH(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float csCode = 0.0;
        #ifdef USE_COLOR_ALPHA
        csCode = floor(vColor.a * 10.0 + 0.5);
        #endif
        vec3 csAn = abs(vCsN);
        float csAlong = csAn.x > csAn.z ? vCsP.z : vCsP.x;
        float csRough = 0.85, csMetal = 0.0, csLit = 0.0;
        vec3 csGlow = vec3(0.0);
        ${level === 0 ? `if (uKit > 0.5 && abs(vCsP.z - ${(CS.CZ + CS.VEST.z1 - 0.04).toFixed(2)}) < 0.1 && abs(vCsP.x - ${CS.CX.toFixed(1)}) < 4.05
            && (csCode == 9.0 || (abs(vCsP.x - ${CS.CX.toFixed(1)}) < 1.44 && vCsP.y < 2.58))) discard;
        if (uKit > 0.5 && vCsN.y > 0.9 && vCsP.y < 0.25 && vCsP.x > ${(CS.CX + CS.INTERIOR.x0).toFixed(1)} && vCsP.x < ${(CS.CX + CS.INTERIOR.x1).toFixed(1)}
            && vCsP.z > ${(CS.CZ + CS.INTERIOR.z0).toFixed(1)} && vCsP.z < ${(CS.CZ + CS.INTERIOR.z1).toFixed(1)}) discard;` : ''}
        if (csCode == 1.0) {
          // Stacked stone: courses 0.2-0.34 m, stones 0.35-0.9 m, each its own tone; recessed mortar.
          float y = vCsP.y * 3.6 + (csAn.y > 0.5 ? vCsP.z * 2.0 : 0.0);
          float row = floor(y), fy = fract(y);
          float u = (csAn.y > 0.5 ? vCsP.x : csAlong) * 1.7 + csH(vec2(row, 3.0)) * 7.0;
          float col = floor(u + 0.45 * sin(row * 1.7)), fx = fract(u + 0.45 * sin(row * 1.7));
          float h = csH(vec2(col, row));
          vec3 tone = mix(vec3(0.82, 0.78, 0.72), vec3(1.12, 1.04, 0.92), h);
          tone = mix(tone, vec3(0.72, 0.74, 0.76), step(0.82, csH(vec2(row, col) + 5.0)));
          tone = mix(tone, vec3(1.05, 0.9, 0.74), step(0.88, csH(vec2(col, row) + 9.0)));
          float mortar = 1.0 - smoothstep(0.0, 0.07, min(min(fy, 1.0 - fy), min(fx, 1.0 - fx) * 0.6));
          tone *= 0.9 + 0.2 * csN(vCsP.xy * 9.0 + vCsP.zz * 7.0);
          diffuseColor.rgb *= mix(tone, vec3(0.55, 0.53, 0.5), mortar * 0.85);
          csRough = 0.93;
        } else if (csCode == 2.0) {
          // Pine: long grain streaks and a few knots, warm and satin.
          vec3 q = vCsP * vec3(1.0, 1.0, 1.0);
          float g = csN(vec2(q.x * 1.3 + q.z * 1.3, q.y * 1.3) * vec2(1.0, 18.0)) * 0.6 + csN(vec2(q.y * 1.1 + q.x * 0.3, q.z * 1.1 + q.x) * vec2(16.0, 1.0)) * 0.4;
          diffuseColor.rgb *= 0.84 + 0.3 * g;
          csRough = 0.62;
        } else if (csCode == 3.0) {
          // Standing-seam metal: a raised seam every 0.45 m down the slope, a satin sheen.
          vec3 t = normalize(cross(vec3(0.0, 1.0, 0.0), vCsN + vec3(1e-4, 0.0, 0.0)));
          float s = dot(vCsP, t) / 0.45;
          float d = abs(fract(s) - 0.5);
          float seam = smoothstep(0.43, 0.48, d) * step(csAn.y, 0.97);
          diffuseColor.rgb *= (1.0 - 0.32 * seam) * (0.94 + 0.08 * csN(vCsP.xz * 0.4));
          csRough = mix(0.42, 0.6, seam); csMetal = 0.55;
        } else if (csCode == 4.0) {
          // Window glass: reflective; at night some hotel rooms and every gaming-hall window are lit.
          vec2 cell = vec2(floor(csAlong / 3.6 + 0.5), floor(vCsP.y / 3.3));
          float lit = vCsP.y < 7.5 ? 1.0 : step(0.5, csH(cell + 2.3));
          vec3 warm = mix(vec3(1.0, 0.74, 0.42), vec3(1.0, 0.86, 0.66), csH(cell + 7.0));
          csGlow = uNight * lit * warm * (vCsP.y < 7.5 ? 0.9 : 0.75);
          csRough = 0.06; csMetal = 0.85;
        } else if (csCode == 5.0) {
          // Lap siding, 0.2 m to the weather: a shadow under each board's lip, a little board-to-board tone.
          float f = fract(vCsP.y / 0.2);
          float board = floor(vCsP.y / 0.2);
          diffuseColor.rgb *= (1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.16, f))) * (0.96 + 0.06 * csH(vec2(board, floor(csAlong / 4.8))));
          csRough = 0.78;
        } else if (csCode == 6.0) {
          float n = csN(vCsP.xz * 0.7) * 0.5 + csN(vCsP.xz * 4.0) * 0.3 + csH(floor(vCsP.xz * 30.0)) * 0.2;
          diffuseColor.rgb *= 0.82 + 0.3 * n;
          csRough = 0.95;
        } else if (csCode == 7.0) {
          diffuseColor.rgb *= 0.85 + 0.15 * csN(vCsP.xz * 3.0);
          csRough = 0.75;
        } else if (csCode == 8.0) {
          float n = csN(vCsP.xz * 1.3) * 0.6 + csH(floor(vCsP.xz * 18.0)) * 0.4;
          diffuseColor.rgb *= mix(vec3(0.8, 0.85, 0.75), vec3(1.15, 1.08, 0.9), n);
          csRough = 1.0;
        } else if (csCode == 9.0) {
          csGlow = vec3(1.0, 0.8, 0.55) * mix(0.14, 1.5, uNight);
          csRough = 0.1; csMetal = 0.4;
        }
        if (csCode < 3.5 && vCsP.y < 16.0) {
          // At night the porte-cochere's lanterns and down lights warm its stone and timber, and the hotel canopy's.
          float pc = 1.0 - smoothstep(4.0, 11.0, length((vCsP.xz - vec2(${CS.CX.toFixed(1)}, ${(CS.CZ - 8).toFixed(1)})) * vec2(1.0, 0.8)));
          pc = max(pc, 1.0 - smoothstep(2.0, 6.0, length(vCsP.xz - vec2(${(CS.CX + 39).toFixed(1)}, ${(CS.CZ + CS.HOTEL.z0 - 2).toFixed(1)}))));
          pc = max(pc, 0.7 * (1.0 - smoothstep(3.0, 7.0, length(vCsP.xz - vec2(${(CS.CX + CS.SIGN.x).toFixed(1)}, ${(CS.CZ + CS.SIGN.z).toFixed(1)})))));
          csGlow += diffuseColor.rgb * vec3(1.0, 0.72, 0.45) * 0.55 * pc * uNight;
        }
        vec3 csBase = diffuseColor.rgb;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = csRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = csMetal;')
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        #ifdef USE_AOMAP
        reflectedLight.directDiffuse *= mix(1.0, ambientOcclusion, 0.55);
        reflectedLight.directSpecular *= mix(1.0, ambientOcclusion, 0.55);
        #endif`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += csGlow;');
    // The lot is ploughed and its paint kept clear (the town's snow cover lands first, then this takes some back): the
    // stall lines and the crosswalk read in winter, the walks are shovelled, the asphalt shows in the driving lanes.
    if (level === 3) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', `
        if (csCode == 7.0) material.diffuseColor = mix(material.diffuseColor, csBase, 0.85);
        else if (csCode == 0.0) material.diffuseColor = mix(material.diffuseColor, csBase, 0.55);
        else if (csCode == 6.0) material.diffuseColor = mix(material.diffuseColor, csBase, 0.35 + 0.3 * smoothstep(0.3, 0.7, csN(vCsP.xz * 0.15)));
        #include <lights_fragment_begin>`);
  };
  m.customProgramCacheKey = () => 'casino' + level + (ao ? 'ao' : '') + (offset ? 'o' : '');
  return m;
}

/** Everything that glows: steady lights, and marquee bulbs chasing in three phases (alpha 0.25 / 0.5 / 0.75). */
function litMaterial(): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = U.uNight; sh.uniforms.uTime = U.uTime;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nuniform float uTime;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float a = 1.0;
        #ifdef USE_COLOR_ALPHA
        a = vColor.a;
        #endif
        float k = 1.0;
        if (a < 0.9) {
          float ph = floor(a * 4.0 + 0.5) - 1.0;
          k = mod(floor(uTime * 6.0), 3.0) == ph ? 1.25 : 0.3;
        }
        diffuseColor.rgb *= k * (a < 0.9 ? mix(0.8, 2.2, uNight) : mix(0.75, 1.3, uNight));
        diffuseColor.a = 1.0;`);
  };
  m.customProgramCacheKey = () => 'casino-lit';
  return m;
}

export class Casino {
  readonly group = new THREE.Group();
  private low: boolean;
  private mats: THREE.MeshStandardMaterial[] = [];
  private pools: THREE.MeshBasicMaterial | null = null;
  private beams: THREE.Mesh | null = null;
  /** The walk-in gaming floor (unit 2). */
  readonly interior: CasinoInterior;

  constructor(private game: Game, parent: THREE.Object3D, private env: () => THREE.Texture | null) {
    this.low = game.quality.name === 'low';
    this.group.name = 'casino';
    parent.add(this.group);
    this.interior = new CasinoInterior(game, this.group);
    // A few trees on the lot's strips and maples by the hotel, from the town's own tree kit.
    const green = [0x6f9a50, 0x82aa5a, 0x5e8b4b];
    const trees: [string, number, number][] = [
      ['maple', -31, -8], ['redoak', -31, 6], ['maple', -31, 20], ['redoak', -31, 34], ['maple', 52, -4], ['maple', 52, 14], ['redoak', 52, 30],
      ['shrub', -31, -2], ['shrub', -31, 13], ['shrub', -31, 27], ['shrub', -31, 41], ['shrub', 52, 4], ['shrub', 52, 22],
      ['spruce', -9.6, -3.0], ['spruce', 9.6, -3.0], ['spruce', -24.2, -21.5], ['spruce', -32.6, -21.0], ['spruce', 30.0, -14.2], ['spruce', 48.6, -14.2],
      ['shrub', -26.6, -0.8], ['shrub', -19.4, -0.8], ['shrub', -12.8, -0.8], ['shrub', -7.2, -0.8], ['shrub', 7.2, -0.8], ['shrub', 12.8, -0.8],
      ['shrub', 19.4, -0.8], ['shrub', 26.6, -0.8], ['hedge', -27.2, -0.8], ['hedge', 27.2, -0.8],
    ];
    trees.forEach(([kind, x, z], i) => plantExtra(kind, CS.CX + x, 0.19, CS.CZ + z, i * 1.3, kind === 'shrub' ? 0.9 : kind === 'hedge' ? 0.7 : kind === 'spruce' ? 0.55 + 0.06 * (i % 3) : 0.6 + 0.08 * (i % 3), kind === 'spruce' ? 0x3f6b45 : green[i % 3]));
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('casino') === '0') return;
    void this.load();
  }

  /** The solid parts, world boxes via the game's collision (called by buildings.ts as the block is handed over). */
  static solid(box: (x0: number, z0: number, x1: number, z1: number, top: number, bottom?: number) => void): void {
    const X = CS.CX, Z = CS.CZ, H = CS.HALL, D = CS.DOOR, V = CS.VEST;
    const b = (x0: number, z0: number, x1: number, z1: number, top: number, bottom = 0) => box(X + x0, Z + z0, X + x1, Z + z1, top, bottom);
    // The hall: walls either side of the vestibule, its roof, the back part of the hall.
    b(H.x0, H.z0 - 0.15, D.x0, V.z1, 11);
    b(D.x1, H.z0 - 0.15, H.x1, V.z1, 11);
    b(D.x0, H.z0 - 0.15, D.x1, V.z1, 11, D.h);
    // The gaming floor (unit 2): its walls, ceiling, banks, tables, cage, bar and the Telnet Game Room (casinoLayout.json).
    for (const [x0, z0, x1, z1, top, bottom] of CASINO_LAYOUT.solids) b(x0, z0, x1, z1, top, bottom);
    b(CS.HOTEL.x0, CS.HOTEL.z0, CS.HOTEL.x1, CS.HOTEL.z1, 20);
    for (const [px, pz] of CS.PIERS) b(px - 0.85, pz - 0.85, px + 0.85, pz + 0.85, CS.PORTE.eave);
    for (const cx of [-16, 16]) for (const s of [-2.75, 2.75]) b(cx + s - 0.3, -2.0, cx + s + 0.3, -1.4, 7);
    for (const px of [35.8, 42.2]) b(px - 0.4, CS.HOTEL.z0 - 4.6, px + 0.4, CS.HOTEL.z0 - 3.8, 4.4);
    const S = CS.SIGN;
    b(S.x - 2.6, S.z - 0.9, S.x + 2.6, S.z + 0.9, 9.5);
    for (const sx of [-3.7, 3.7]) b(S.x + sx - 0.62, S.z - 0.62, S.x + sx + 0.62, S.z + 0.62, 10.5);
    for (const [lx, lz] of CS.LAMPS) b(lx - 0.35, lz - 0.35, lx + 0.35, lz + 0.35, 9);
  }

  update(dt: number): void {
    U.uTime.value = (U.uTime.value + dt) % 3600;
    this.interior.update(dt);
    U.uKit.value = this.interior.live ? 1 : 0;
    if (this.beams) this.beams.visible = U.uNight.value > 0.05 && !this.interior.inside;
    const env = this.env();
    for (const m of this.mats) if (m.envMap !== env) { m.envMap = env; m.envMapIntensity = 0.8; m.needsUpdate = true; }
  }

  setNight(n: number): void {
    U.uNight.value = n;
    if (this.pools) { this.pools.opacity = n; this.pools.visible = n > 0.02; }
    if (this.beams) this.beams.visible = n > 0.05 && !this.interior.inside;
  }

  private async load(): Promise<void> {
    const [buf, ao] = await Promise.all([
      assets.bytes(this.low ? 'models/casino_far.glb' : 'models/casino.glb'),
      this.low || this.game.quality.lean ? null : loadTexture('models/casino_o.webp', false, false),
    ]);
    if (!buf || buf.byteLength < 20 || new DataView(buf).getUint32(0, true) !== 0x46546c67) return;
    const gltf = await new GLTFLoader().parseAsync(buf, '');
    const geo = new Map<string, THREE.BufferGeometry>();
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const g = mesh.geometry;
      if (o.name === 'cs_0' && g.getAttribute('uv')) { g.setAttribute('uv1', g.getAttribute('uv')); g.deleteAttribute('uv'); }
      g.computeBoundingSphere();
      geo.set(o.name, g);
    });
    const place = (o: THREE.Object3D) => { o.position.set(CS.CX, 0, CS.CZ); o.updateMatrix(); o.matrixAutoUpdate = false; };
    const near = lodgeMaterial(0, ao), far = lodgeMaterial(2, null);
    this.mats.push(near, far);
    const lod = new THREE.LOD();
    lod.name = 'casino-lodge';
    for (const level of this.low ? [2] : [0, 1, 2]) {
      const g = geo.get(`cs_${level}`);
      if (!g) continue;
      const mesh = new THREE.Mesh(g, level === 0 ? near : far);
      mesh.castShadow = !this.low; mesh.receiveShadow = !this.low;
      lod.addLevel(mesh, this.low ? 0 : level === 0 ? 0 : level === 1 ? NEAR1 : NEAR2);
    }
    place(lod); this.group.add(lod);
    // Phones: cs_2 leaves out the lot lamps and the entrance posts that Casino.solid() makes solid; plain stand-ins here.
    if (this.low) {
      const parts: THREE.BufferGeometry[] = [];
      const add = (w: number, h: number, d: number, x: number, y: number, z: number) => parts.push(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z));
      for (const [lx, lz] of CS.LAMPS) { add(0.6, 0.6, 0.6, lx, 0, lz); add(0.22, 8.4, 0.22, lx, 0.6, lz); add(2.4, 0.2, 0.4, lx, 8.8, lz); }
      for (const cx of [-16, 16]) for (const sx of [-2.75, 2.75]) add(0.6, 7, 0.6, cx + sx, 0, -1.7);
      const sg = mergeGeometries(parts);
      for (const g of parts) g.dispose();
      if (sg) { const m = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ color: 0x3a3634, roughness: 0.5, metalness: 0.5 })); m.name = 'casino-lowposts'; place(m); this.group.add(m); }
    }
    const lg = geo.get('cs_lot');
    if (lg) {
      const lm = lodgeMaterial(3, null, true);
      lm.userData.snowRoad = true;
      this.mats.push(lm);
      const lot = new THREE.Mesh(lg, lm);
      lot.receiveShadow = !this.low; lot.name = 'casino-lot';
      place(lot); this.group.add(lot);
    }
    const lit = new THREE.LOD(), lmat = litMaterial();
    lit.name = 'casino-lights';
    for (const [name, d] of (this.low ? [['cs_lit_2', 0]] : [['cs_lit_0', 0], ['cs_lit_2', LIT_FAR]]) as [string, number][]) {
      const g = geo.get(name);
      if (g) lit.addLevel(new THREE.Mesh(g, lmat), d);
    }
    place(lit); this.group.add(lit);
    this.lampPools();
    this.searchlights();
    this.update(0);
  }

  /**
   * Two searchlights on the hall's roof sweeping the night sky, the way a casino says where it is: seen from across the
   * town, so the lodge can be found among the towers after dark. One draw (both beams in one geometry, turned in the
   * vertex shader), additive, at night only; hidden from inside the hall.
   */
  private searchlights(): void {
    const parts: THREE.BufferGeometry[] = [];
    for (const b of [0, 1]) {
      const g = new THREE.CylinderGeometry(7.5, 0.35, 240, 20, 1, true).translate(0, 120, 0);
      g.setAttribute('aBeam', new THREE.Float32BufferAttribute(new Array(g.getAttribute('position').count).fill(b), 1));
      parts.push(g);
    }
    const geo = mergeGeometries(parts);
    const bases = [new THREE.Vector3(CS.CX - 17, 10.9, CS.CZ + 28), new THREE.Vector3(CS.CX + 15, 10.9, CS.CZ + 30)];
    const mat = new THREE.ShaderMaterial({
      uniforms: { uNight: U.uNight, uTime: U.uTime, uB0: { value: bases[0] }, uB1: { value: bases[1] } },
      vertexShader: /* glsl */ `
        attribute float aBeam;
        uniform float uTime; uniform vec3 uB0, uB1;
        varying float vT; varying vec3 vN; varying vec3 vV;
        void main() {
          // Each beam leans 22-30 degrees off the vertical and swings round on its own slow sweep.
          float t = uTime * (aBeam < 0.5 ? 0.21 : -0.17) + aBeam * 2.4;
          float lean = 0.42 + 0.1 * sin(uTime * 0.13 + aBeam * 3.0);
          vec3 axis = normalize(vec3(sin(t) * sin(lean), cos(lean), cos(t) * sin(lean)));
          vec3 side = normalize(cross(axis, vec3(0.0, 0.0, 1.0) + vec3(0.001)));
          vec3 fwd = cross(side, axis);
          mat3 R = mat3(side, axis, fwd);
          vec3 p = R * vec3(position.x, position.y, position.z) + (aBeam < 0.5 ? uB0 : uB1);
          vT = position.y / 240.0;
          vN = normalize(R * normal);
          vec4 wp = vec4(p, 1.0);
          vV = cameraPosition - wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uNight;
        varying float vT; varying vec3 vN; varying vec3 vV;
        void main() {
          float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
          float a = edge * pow(1.0 - vT, 1.4) * smoothstep(0.0, 0.02, vT) * 0.16 * uNight;
          gl_FragColor = vec4(vec3(1.0, 0.9, 0.72) * a, 1.0);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false; mesh.renderOrder = 2; mesh.name = 'casino-searchlights';
    this.beams = mesh;
    this.group.add(mesh);
    this.setNight(U.uNight.value);
  }

  /** Warm pools of light on the asphalt under the lot lights and under the porte-cochere, at night only. */
  private lampPools(): void {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const c = cv.getContext('2d')!;
    const gr = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = gr; c.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const gs: THREE.BufferGeometry[] = [];
    for (const [lx, lz] of CS.LAMPS) for (const s of [-1.15, 1.15]) gs.push(new THREE.PlaneGeometry(20, 20).rotateX(-Math.PI / 2).translate(CS.CX + lx + s, 0.2, CS.CZ + lz));
    gs.push(new THREE.PlaneGeometry(22, 24).rotateX(-Math.PI / 2).translate(CS.CX, 0.2, CS.CZ - 8));
    gs.push(new THREE.PlaneGeometry(16, 10).rotateX(-Math.PI / 2).translate(CS.CX + 39, 0.2, CS.CZ + CS.HOTEL.z0 - 4));
    this.pools = new THREE.MeshBasicMaterial({ map: tex, color: 0x8a7a5e, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    const mesh = new THREE.Mesh(mergeGeometries(gs), this.pools);
    mesh.renderOrder = 1; mesh.name = 'casino-pools';
    this.group.add(mesh);
    this.setNight(U.uNight.value);
  }
}
