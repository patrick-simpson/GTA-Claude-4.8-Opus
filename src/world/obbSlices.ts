/**
 * Collision for a rotated rectangle. collide.ts holds only axis-aligned boxes, so a building set at an angle is
 * cut into narrow slices across its long side, and each slice is the biggest axis box that fits INSIDE the true
 * footprint (never the bounds of the slice, which stuck out into the road). The gap left under a slanted edge is
 * at most slope x slice width, a few centimetres to half a metre.
 *
 * Only a rectangle square to the axes within 5 cm gets one box. It used to be any rectangle within ~2.4 degrees,
 * whose bounding box stood 2.5 m past the true corners of a long building (invisible wedges, audit WLD1-BUG-01).
 * The slices start and end at the corners' own positions along the axis, so the end triangles are sliced too
 * instead of being dropped whole, and a thin shape at a steep angle gets slices narrow enough to keep its body.
 */
export type SliceCb = (x0: number, z0: number, x1: number, z1: number) => void;

/** Corners c = [x0,z0, x1,z1, x2,z2, x3,z3] in order around the rectangle. */
export function obbSlices(c: ArrayLike<number>, cb: SliceCb, width = 1): void {
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (let i = 0; i < 8; i += 2) { minX = Math.min(minX, c[i]); maxX = Math.max(maxX, c[i]); minZ = Math.min(minZ, c[i + 1]); maxZ = Math.max(maxZ, c[i + 1]); }
  if (maxX - minX < 1e-3 || maxZ - minZ < 1e-3) return;
  // Square to the axes (each edge off by under 5 cm across its length): the bounds are the footprint.
  const ax01 = Math.min(Math.abs(c[2] - c[0]), Math.abs(c[3] - c[1])), ax12 = Math.min(Math.abs(c[4] - c[2]), Math.abs(c[5] - c[3]));
  if (ax01 < 0.05 && ax12 < 0.05) { cb(minX, minZ, maxX, maxZ); return; }
  // Slice along the axis the long edge leans toward.
  const l01 = Math.hypot(c[2] - c[0], c[3] - c[1]), l12 = Math.hypot(c[4] - c[2], c[5] - c[3]);
  const lx = l01 >= l12 ? c[2] - c[0] : c[4] - c[2], lz = l01 >= l12 ? c[3] - c[1] : c[5] - c[3];
  const alongX = Math.abs(lx) >= Math.abs(lz);
  const P: number[] = alongX ? Array.from(c).slice(0, 8) : [c[1], c[0], c[3], c[2], c[5], c[4], c[7], c[6]];
  /** Range of the second coordinate where the line u = a meets the polygon. */
  const span = (a: number): [number, number] => {
    let lo = 1e9, hi = -1e9;
    for (let i = 0; i < 8; i += 2) {
      const j = (i + 2) % 8, ux = P[i], uz = P[i + 1], vx = P[j], vz = P[j + 1];
      if ((ux - a) * (vx - a) > 0) continue;
      const t = vx === ux ? 0 : (a - ux) / (vx - ux), z = uz + (vz - uz) * t;
      lo = Math.min(lo, z); hi = Math.max(hi, z);
      if (vx === ux) { lo = Math.min(lo, vz); hi = Math.max(hi, vz); }
    }
    return [lo, hi];
  };
  // A slice of width w loses w x slope off each long side; keep that under a third of the shape's span across.
  const slope = Math.abs(alongX ? lz / lx : lx / lz);
  const across = Math.min(l01, l12) / Math.sqrt(1 / (1 + slope * slope));
  const step = Math.max(0.2, Math.min(width, slope > 1e-6 ? across / (3 * slope) : width));
  // The corners' positions along the axis: the end triangles, then the full-width middle, each sliced on its own.
  const us = [P[0], P[2], P[4], P[6]].sort((a, b) => a - b);
  // Neighbouring slices are joined while that narrows them by under 10 cm (a tenth of a thin wall; a building turned a degree is a few long
  // boxes, not one per metre). Still inside: the joined box spans only what every slice in it spans.
  let gs = 0, ge = 0, glo = 0, ghi = 0, gw = 0, open = false;
  const flush = (): void => { if (open) { if (alongX) cb(gs, glo, ge, ghi); else cb(glo, gs, ghi, ge); } open = false; };
  let left = 240;
  for (let k = 0; k < 3; k++) {
    const u0 = us[k], u1 = us[k + 1];
    if (u1 - u0 < 1e-3) continue;
    const n = Math.min(left - (2 - k), Math.max(1, Math.ceil((u1 - u0) / step)));
    left -= n;
    for (let i = 0; i < n; i++) {
      const s = u0 + ((u1 - u0) * i) / n, e = u0 + ((u1 - u0) * (i + 1)) / n;
      const A = span(s), B = span(e);
      const lo = Math.max(A[0], B[0]), hi = Math.min(A[1], B[1]);
      if (!(hi - lo > 0.05) || A[0] > 1e8 || B[0] > 1e8) { flush(); continue; }
      const jlo = Math.max(glo, lo), jhi = Math.min(ghi, hi);
      const wmax = Math.max(gw, hi - lo);
      if (open && wmax - (jhi - jlo) < Math.min(0.1, wmax * 0.1)) { ge = e; glo = jlo; ghi = jhi; gw = Math.max(gw, hi - lo); continue; }
      flush();
      gs = s; ge = e; glo = lo; ghi = hi; gw = hi - lo; open = true;
    }
  }
  flush();
}
