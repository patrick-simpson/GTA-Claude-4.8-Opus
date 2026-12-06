// The film look (quality-dec4 unit 9): a colour grade and cheap atmosphere, on every quality level.
//
//   Grade   medium/high: one 32^3 colour cube (public/lut/grade.png, baked by tools/phone/lut.mjs from lookGrades.json)
//           sampled once in the post composite (core/post.ts), its four moods (day, golden hour, night, storm) blended
//           on the CPU into one 3D texture when the sky's mood moves. low/phones have no post pass, so the day grade is
//           a dozen ALU ops folded into three's tone-mapping chunk: it runs in each material right after the tone map,
//           and the fog colour is put through the same maths here (gradeLinear), as it is mixed in after.
//   Air     every fogged material: height fog (thick low by the water, morning mist, fog weather) integrated along
//           the view ray in closed form, aerial perspective (the first stretch of air leans to the sky's blue, only
//           deep haze takes the horizon's cream) and a glow in the haze toward the sun. All in three's fog chunk,
//           behind one uniform branch, fed by a struct uniform every fogged material shares by reference.
//
// ?grade=0 is the before picture (nothing here is installed). ?atmo=0 keeps the grade and drops the air.

import * as THREE from 'three';
import GRADES from './lookGrades.json';

const qs = new URLSearchParams(location.search);
export const look = {
  grade: qs.get('grade') !== '0',
  atmo: qs.get('grade') !== '0' && qs.get('atmo') !== '0',
};

type Grade = { contrast: number; pivot: number; sat: number; shadow: number[]; high: number[]; lift: number[] };
const DAY = GRADES.day as Grade;

/**
 * The air, shared by reference by every fogged material (a plain object is not cloned by three's uniform copies, and a
 * struct uniform reads its fields by name). a: height-fog density at the base, falloff per meter, base height, fog cap.
 * b: sun direction, in-scatter strength. c: in-scatter colour. d: aerial colour, aerial amount. a.x + d.w = 0 is off.
 */
export const LOOK_AIR = {
  a: new THREE.Vector4(0, 0.15, -0.8, 0.9),
  b: new THREE.Vector4(0, 1, 0, 0),
  c: new THREE.Vector4(1, 1, 1, 0),
  d: new THREE.Vector4(0.5, 0.6, 0.7, 0),
};

const f = (v: number): string => v.toFixed(5);
const v3 = (a: number[]): string => `vec3( ${f(a[0])}, ${f(a[1])}, ${f(a[2])} )`;

function install(): void {
  const C = THREE.ShaderChunk;
  if (look.atmo && !C.fog_vertex.includes('vFogWorld')) {
    C.fog_pars_vertex = C.fog_pars_vertex.replace('varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying vec3 vFogWorld;');
    // World position from view space: the transpose of the view rotation, plus the eye. Works for instanced and skinned alike.
    C.fog_vertex = C.fog_vertex.replace('vFogDepth = - mvPosition.z;',
      'vFogDepth = - mvPosition.z;\n\tvFogWorld = cameraPosition + ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;');
    C.fog_pars_fragment = C.fog_pars_fragment.replace('varying float vFogDepth;',
      'varying float vFogDepth;\n\tvarying vec3 vFogWorld;\n\tstruct LookAir { vec4 a; vec4 b; vec4 c; vec4 d; };\n\tuniform LookAir lookAir;');
    C.fog_fragment = C.fog_fragment.replace('gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );', /* glsl */ `
	vec3 fogC = fogColor;
	if ( lookAir.a.x + lookAir.d.w > 0.0 ) {
		vec3 fRay = vFogWorld - cameraPosition;
		float fLen = length( fRay );
		// Height fog: density a.x at the base, an e-fold thinner every 1/a.y m up; the ray's optical depth in closed form.
		float fk = lookAir.a.y;
		float fy0 = max( cameraPosition.y - lookAir.a.z, 0.0 ), fy1 = max( vFogWorld.y - lookAir.a.z, 0.0 );
		float fe0 = exp( - fk * fy0 ), fdy = fk * ( fy1 - fy0 );
		float fOd = lookAir.a.x * fLen * ( abs( fdy ) > 1e-3 ? ( fe0 - exp( - fk * fy1 ) ) / fdy : fe0 );
		fogFactor = min( 1.0 - ( 1.0 - fogFactor ) * exp( - fOd ), max( fogFactor, lookAir.a.w ) );
		// Aerial perspective: thin air is the sky's blue, only deep haze is the horizon's colour.
		fogC = mix( fogColor, lookAir.d.rgb, lookAir.d.w * ( 1.0 - sqrt( fogFactor ) ) );
		float fs = max( dot( fRay, lookAir.b.xyz ) / max( fLen, 1e-3 ), 0.0 );
		fs *= fs; fs *= fs;
		fogC = mix( fogC, lookAir.c.rgb, lookAir.b.w * fs * fs );
	}
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogC, fogFactor );`);
    const u = { value: LOOK_AIR };
    (THREE.UniformsLib.fog as Record<string, THREE.IUniform>).lookAir = u;
    for (const s of Object.values(THREE.ShaderLib)) {
      const su = s.uniforms as Record<string, THREE.IUniform>;
      if (su.fogColor) su.lookAir = u;
    }
  }
  if (look.grade && !C.tonemapping_pars_fragment.includes('lookGrade')) {
    const P = DAY;
    // The low preset's grade: lookGrades.json's day, the same maths as tools/phone/lut.mjs and gradeLinear below.
    C.tonemapping_pars_fragment += /* glsl */ `
vec3 lookGrade( vec3 c ) {
	vec3 p = sqrt( max( c, 0.0 ) );
	p += ${f(P.contrast * 2)} * ( p - ${f(P.pivot)} ) * p * ( 1.0 - p );
	float l = dot( p, vec3( 0.2126, 0.7152, 0.0722 ) );
	p += ${v3(P.shadow)} * ( ( 1.0 - l ) * ( 1.0 - l ) * min( l * 8.0, 1.0 ) ) + ${v3(P.high)} * ( l * l );
	l = dot( p, vec3( 0.2126, 0.7152, 0.0722 ) );
	vec3 lift = ${v3(P.lift)};
	p = clamp( lift + ( l + ( p - l ) * ( 1.0 + ${f(P.sat * 4)} * l * ( 1.0 - l ) ) ) * ( 1.0 - lift ), 0.0, 1.0 );
	return p * p;
}`;
    C.tonemapping_fragment = C.tonemapping_fragment.replace('gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );',
      'gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );\n\t#ifndef LOOK_NO_MAT_GRADE\n\tgl_FragColor.rgb = lookGrade( gl_FragColor.rgb );\n\t#endif');
  }
}
// Before any material is made (this module is imported by world/sky.ts, which the game imports first).
install();
// For the timing tools (tools/lead/gpubench.mjs noLut / noAir).
(globalThis as Record<string, unknown>).__look = { look, LOOK_AIR, get lutOn() { return lutOn; } };

/** The day grade on a linear colour that has been through the tone map: for colours mixed in after it (the low preset's fog). */
export function gradeLinear(c: THREE.Color, P: Grade = DAY): THREE.Color {
  if (!look.grade) return c;
  const p = [Math.sqrt(Math.max(c.r, 0)), Math.sqrt(Math.max(c.g, 0)), Math.sqrt(Math.max(c.b, 0))];
  for (let i = 0; i < 3; i++) p[i] += P.contrast * (p[i] - P.pivot) * p[i] * (1 - p[i]) * 2;
  let l = 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
  const ws = (1 - l) * (1 - l) * Math.min(l * 8, 1), wh = l * l;
  for (let i = 0; i < 3; i++) p[i] += P.shadow[i] * ws + P.high[i] * wh;
  l = 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
  const s = 1 + P.sat * 4 * l * (1 - l);
  for (let i = 0; i < 3; i++) p[i] = Math.min(1, Math.max(0, P.lift[i] + (l + (p[i] - l) * s) * (1 - P.lift[i])));
  return c.setRGB(p[0] * p[0], p[1] * p[1], p[2] * p[2]);
}

// ── The colour cube for the post pass ─────────────────────────────────────────────────────────────────────────────

const N = GRADES.size;
const MOODS = GRADES.order.length;
/** The blended cube the composite samples. Identity until the strip has loaded. */
export const lutTex = (() => {
  const d = new Uint8Array(N * N * N * 4);
  for (let b = 0, o = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++, o += 4) {
    d[o] = Math.round(r * 255 / (N - 1)); d[o + 1] = Math.round(g * 255 / (N - 1)); d[o + 2] = Math.round(b * 255 / (N - 1)); d[o + 3] = 255;
  }
  const t = new THREE.Data3DTexture(d, N, N, N);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
  t.unpackAlignment = 1; t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
})();
/** The cube's share in the composite: 0 until the strip has loaded (the composite then keeps its old grade). */
export const lutOn = { value: 0 };
let moods: Float32Array | null = null;
const baked = new Float32Array(MOODS).fill(-1);
const want = new Float32Array(MOODS);
let bakedAt = -1e9;

/** Fetch the strip (medium/high only; the composite asks). */
export function loadLut(): void {
  if (!look.grade || moods) return;
  moods = new Float32Array(0);
  const lock = moods;
  fetch(`${import.meta.env.BASE_URL}lut/grade.png`)
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
    .then((b) => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
    .then((img) => {
      const cv = document.createElement('canvas');
      cv.width = img.width; cv.height = img.height;
      const cx = cv.getContext('2d', { willReadFrequently: true });
      if (!cx || img.width !== N * N || img.height !== N * MOODS) throw new Error('lut size');
      cx.drawImage(img, 0, 0);
      const px = cx.getImageData(0, 0, img.width, img.height).data;
      img.close();
      // To [mood][b][g][r][rgb], as floats for the blend.
      const m = new Float32Array(MOODS * N * N * N * 3);
      for (let k = 0; k < MOODS; k++) for (let g = 0; g < N; g++) for (let b = 0; b < N; b++) for (let r = 0; r < N; r++) {
        const s = ((k * N + g) * N * N + b * N + r) * 4, o = (((k * N + b) * N + g) * N + r) * 3;
        m[o] = px[s]; m[o + 1] = px[s + 1]; m[o + 2] = px[s + 2];
      }
      moods = m;
      baked.fill(-1);
      lutOn.value = 1;
    })
    .catch((e) => { console.warn('look: no colour cube', e); if (moods === lock) moods = null; }); // a later ask tries again
}

/**
 * The sky's mood, as weights for day, golden hour, night and storm (any scale; normalised here). The cube is re-blended
 * when they have moved by more than a little, at most four times a second: about a millisecond of script, then 128 kB up.
 */
export function setMood(day: number, golden: number, night: number, storm: number, now: number): void {
  if (!moods || moods.length === 0) return;
  const s = day + golden + night + storm || 1;
  want[0] = day / s; want[1] = golden / s; want[2] = night / s; want[3] = storm / s;
  let moved = 0;
  for (let i = 0; i < MOODS; i++) moved = Math.max(moved, Math.abs(want[i] - baked[i]));
  if (moved < 0.012 || (moved < 0.2 && now - bakedAt < 0.25)) return;
  bakedAt = now;
  baked.set(want);
  const d = lutTex.image.data as Uint8Array, M = moods, L = N * N * N * 3;
  const w0 = want[0], w1 = want[1], w2 = want[2], w3 = want[3];
  for (let i = 0, o = 0; i < L; i += 3, o += 4) {
    d[o] = w0 * M[i] + w1 * M[L + i] + w2 * M[2 * L + i] + w3 * M[3 * L + i] + 0.5;
    d[o + 1] = w0 * M[i + 1] + w1 * M[L + i + 1] + w2 * M[2 * L + i + 1] + w3 * M[3 * L + i + 1] + 0.5;
    d[o + 2] = w0 * M[i + 2] + w1 * M[L + i + 2] + w2 * M[2 * L + i + 2] + w3 * M[3 * L + i + 2] + 0.5;
  }
  lutTex.needsUpdate = true;
}
