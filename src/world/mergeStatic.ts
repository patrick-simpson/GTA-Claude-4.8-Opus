// Fewer draw calls for small things that never move (round 3 unit 4).
//
// Many props are built as a group of little meshes: a dock is a pad, a rail, two posts, a mast, an arm and two boards,
// seven draw calls for something a few pixels tall from the next street. mergeStatic() bakes every plain mesh under
// the given objects into one mesh per (material, shadow flags, render order, city tile): meshes that share a material
// become one draw, drawn exactly as before (same material object, same vertices, same flags), and each tile's merged
// mesh is still culled on its own, so nothing turns into one town-wide mesh that is never culled.
//
// Only for things nobody moves, hides or re-materials one part of later: the merged originals are taken out of the
// scene. Collision is never touched (it is built from the plan, not from these meshes).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Tile size (metres) for merging: the same squares batch.ts chunks the city into. */
const TILE = 220;

const INV = new THREE.Matrix4(), M = new THREE.Matrix4(), P = new THREE.Vector3();

/** Can this mesh be baked into a merged one? */
function plain(o: THREE.Object3D): o is THREE.Mesh {
  const m = o as THREE.Mesh;
  if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh || (m as unknown as THREE.BatchedMesh).isBatchedMesh) return false;
  if (Array.isArray(m.material) || !m.geometry.attributes.position || Object.keys(m.geometry.morphAttributes).length) return false;
  // Groups only matter with an array of materials (BoxGeometry carries six): one material draws the whole geometry.
  if (m.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender || m.geometry.drawRange.start !== 0 || m.geometry.drawRange.count !== Infinity) return false;
  for (let p: THREE.Object3D | null = m; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/**
 * Merge the plain meshes under `objects` (which must already be in their final place under `parent`'s tree or be
 * positioned in `parent`'s space) into one mesh per material and tile, added to `parent`. Returns how many draw
 * calls it saved. Groups of one are left alone.
 */
export function mergeStatic(parent: THREE.Object3D, objects: THREE.Object3D[], tile = TILE): number {
  parent.updateMatrixWorld(true);
  INV.copy(parent.matrixWorld).invert();
  const sets = new Map<string, THREE.Mesh[]>();
  for (const root of objects) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!plain(o)) return;
      const g = o.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      P.copy(g.boundingSphere!.center).applyMatrix4(o.matrixWorld);
      const attrs = Object.keys(g.attributes).sort().map((k) => k + g.attributes[k].itemSize + (g.attributes[k].normalized ? 'n' : '')).join(',');
      const key = [(o.material as THREE.Material).uuid, o.castShadow ? 1 : 0, o.receiveShadow ? 1 : 0, o.renderOrder, o.frustumCulled ? 1 : 0, g.index ? 1 : 0, attrs, Math.floor(P.x / tile), Math.floor(P.z / tile)].join('|');
      let s = sets.get(key);
      if (!s) sets.set(key, (s = []));
      s.push(o);
    });
  }
  let saved = 0;
  for (const list of sets.values()) {
    if (list.length < 2) continue;
    const geos: THREE.BufferGeometry[] = [];
    for (const o of list) {
      const g = o.geometry.clone();
      g.clearGroups();
      M.multiplyMatrices(INV, o.matrixWorld);
      g.applyMatrix4(M);
      // A mirrored transform turns the triangles inside out: wind them back.
      if (M.determinant() < 0 && g.index) {
        const ix = g.index.array;
        for (let i = 0; i + 2 < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
      } else if (M.determinant() < 0) {
        // No index: swap the second and third vertex of each triangle in every attribute.
        for (const k of Object.keys(g.attributes)) {
          const at = g.attributes[k] as THREE.BufferAttribute, n = at.itemSize, a = at.array;
          if ((at as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) continue;
          for (let v = 0; v + 2 < at.count; v += 3)
            for (let c = 0; c < n; c++) { const i1 = (v + 1) * n + c, i2 = (v + 2) * n + c, t = a[i1]; a[i1] = a[i2]; a[i2] = t; }
        }
      }
      geos.push(g);
    }
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere(); merged.computeBoundingBox();
    const a = list[0];
    const mesh = new THREE.Mesh(merged, a.material);
    mesh.name = a.name || 'merged';
    mesh.castShadow = a.castShadow; mesh.receiveShadow = a.receiveShadow; mesh.renderOrder = a.renderOrder; mesh.frustumCulled = a.frustumCulled;
    mesh.matrixAutoUpdate = false;
    parent.add(mesh);
    for (const o of list) o.removeFromParent();
    saved += list.length - 1;
  }
  return saved;
}
