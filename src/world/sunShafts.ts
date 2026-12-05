// Light shafts at golden hour (quality-dec4 unit 9): a handful of long soft cards that run from the ground toward the
// low sun, additive and faint, on every quality level. Seen from the street they lean toward the sun's place in the sky
// the way rays through gaps between buildings do; the depth test hides the parts behind walls, which is what makes
// them read as light through the gaps. One draw call, eight cards at most, a few lines of shader.
//
// The cards stand at hashed places along the streets in the half of the world toward the sun, so they keep still while
// the camera moves and come and go only where they are faded out (near the camera, at the far edge). Off by day,
// at night, under cloud, and with ?grade=0 or ?atmo=0.

import * as THREE from 'three';
import type { Game } from '../core/game';
import { look } from '../core/look';
import { groundAt, WATER_Y, XS, ZS } from './plan';

const MAX = 8;
/** Spacing of the places along a street where a shaft may land, meters. */
const SEG = 26;
const REACH = 250;
/** Share of cells that hold a shaft. */
const RATE = 0.3;
const LEN = 150;

const VS = /* glsl */ `
attribute vec3 aCorner;
uniform vec4 uBeams[${MAX}];
uniform vec4 uBase[${MAX}];
uniform vec3 uAxis;
uniform float uLen;
varying vec2 vC;
varying float vA;
void main() {
  int i = int(aCorner.z);
  vec4 bm = uBeams[i];
  vec3 base = uBase[i].xyz;
  vec3 p = base + uAxis * (uLen * aCorner.y);
  vec3 side = normalize(cross(uAxis, p - cameraPosition));
  p += side * aCorner.x * bm.z * (1.0 + 0.8 * aCorner.y);
  vC = aCorner.xy;
  float d = distance(p, cameraPosition);
  vA = bm.w * smoothstep(18.0, 55.0, d) * (1.0 - smoothstep(${(REACH * 0.7).toFixed(1)}, ${(REACH + 40).toFixed(1)}, distance(base, cameraPosition)));
  // Strongest looking into the light, faint looking away from it.
  vA *= 0.2 + 0.8 * smoothstep(-0.3, 0.85, dot(normalize(p - cameraPosition), uAxis));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const FS = /* glsl */ `
uniform vec3 uColor;
varying vec2 vC;
varying float vA;
void main() {
  float x = vC.x;
  float across = (1.0 - x * x);
  across *= across * across * (0.75 + 0.25 * sin(x * 7.0 + vC.y * 3.0));
  float along = smoothstep(0.0, 0.06, vC.y) * (1.0 - smoothstep(0.3, 1.0, vC.y));
  gl_FragColor = vec4(uColor * (across * along * vA), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function hash(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

export class SunShafts {
  /** A multiplier for tuning from the console or a test; 1 is the shipped look. */
  gain = 1;
  private readonly mesh: THREE.Mesh | null = null;
  private readonly u: Record<string, THREE.IUniform> = {};
  private readonly beams = Array.from({ length: MAX }, () => new THREE.Vector4());
  private readonly bases = Array.from({ length: MAX }, () => new THREE.Vector4());
  private readonly cand: { d: number; x: number; z: number; h: number }[] = [];

  constructor(private game: Game) {
    if (!look.atmo) return;
    const corners: number[] = [], index: number[] = [];
    for (let i = 0; i < MAX; i++) {
      const o = i * 4;
      corners.push(-1, 0, i, 1, 0, i, 1, 1, i, -1, 1, i);
      index.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('aCorner', new THREE.Float32BufferAttribute(corners, 3));
    // Three wants a position to count vertices by; the shader never reads it.
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(MAX * 4 * 3), 3));
    geo.setIndex(index);
    this.u.uBeams = { value: this.beams };
    this.u.uBase = { value: this.bases };
    this.u.uAxis = { value: new THREE.Vector3(0, 1, 0) };
    this.u.uLen = { value: LEN };
    this.u.uColor = { value: new THREE.Color() };
    const mat = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, uniforms: this.u,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    m.renderOrder = 5;
    m.visible = false;
    m.name = 'sunShafts';
    this.mesh = m;
    game.scene.add(m);
  }

  update(): void {
    const m = this.mesh, sky = this.game.sky;
    if (!m || !sky) return;
    const sd = sky.sunDir, sy = sd.y;
    // A low sun, actually shining (the key light is the sun's, and strong: no cloud lid).
    const sunny = sky.sun.intensity > 0 && sky.lightDir.dot(sd) > 0.98 ? Math.min(1, sky.sun.intensity / 2.2) : 0;
    const low = THREE.MathUtils.smoothstep(sy, 0.015, 0.08) * (1 - THREE.MathUtils.smoothstep(sy, 0.26, 0.46));
    const k = sunny * low;
    m.visible = k > 0.01;
    if (!m.visible) return;
    (this.u.uAxis.value as THREE.Vector3).copy(sd);
    (this.u.uColor.value as THREE.Color).copy(sky.sun.color).multiplyScalar(0.26 * this.gain * k * (this.game.post?.enabled ? 1 : 0.35));
    const cam = this.game.camera.position, sl = Math.hypot(sd.x, sd.z) || 1, sx = sd.x / sl, sz = sd.z / sl;
    const c = this.cand;
    c.length = 0;
    // Shafts land in the streets (the grid's avenues and cross streets), where there is open air for them to cross;
    // the depth test then cuts each where a building stands between it and the sun, as the real ones are cut.
    const push = (x: number, z: number, h: number): void => {
      const dx = x - cam.x, dz = z - cam.z, d = Math.hypot(dx, dz);
      // Not over the water: there a shaft has no street to land in and reads as a plank on the waves.
      if (d < REACH + 40 && dx * sx + dz * sz > 12 && groundAt(x, z) > WATER_Y + 0.6) c.push({ d, x, z, h: h / RATE });
    };
    for (let li = 0; li < XS.length + ZS.length; li++) {
      const av = li < XS.length, at = av ? XS[li] : ZS[li - XS.length];
      if (Math.abs(at - (av ? cam.x : cam.z)) > REACH) continue;
      const along = av ? cam.z : cam.x;
      for (let k = Math.floor((along - REACH) / SEG); k <= Math.floor((along + REACH) / SEG); k++) {
        const h = hash(li, k);
        if (h > RATE) continue;
        const a = (k + 0.5 * hash(k, li)) * SEG, off = (hash(li + 31, k) - 0.5) * 10;
        if (av) push(at + off, a, h); else push(a, at + off, h);
      }
    }
    c.sort((a, b) => a.d - b.d);
    for (let i = 0; i < MAX; i++) {
      const b = c[i];
      if (!b) { this.beams[i].w = 0; continue; }
      this.bases[i].set(b.x, groundAt(b.x, b.z) - 1, b.z, 0);
      this.beams[i].set(0, 0, 1.6 + 2.6 * b.h, 0.5 + 0.5 * b.h);
    }
  }
}
