/**
 * V5 (spec 46 §5): apply a `LayerMode` to a three.js sub-tree.
 *
 * We have no blitter, so upstream's `PALETTE_TO_TRANSPARENT` remap becomes a
 * material opacity write; `invisible` is a group visibility flag. Original
 * material state is captured the first time a material is dimmed, so restoring
 * `solid` puts back exactly what the renderer authored (some layers are already
 * `transparent: true` at full opacity — water foam, halos).
 *
 * Constraint (spec 46 §5): a material must not be shared between two layers with
 * different options, or dimming one dims the other.
 */

import type * as THREE from 'three/webgpu';
import type { LayerMode } from './transparency';
import { TRANSPARENT_OPACITY } from './transparency';

interface Saved {
  transparent: boolean;
  opacity: number;
  depthWrite: boolean;
}

const saved = new WeakMap<THREE.Material, Saved>();

function remember(mat: THREE.Material): Saved {
  let s = saved.get(mat);
  if (!s) {
    const m = mat as THREE.Material & { opacity?: number; depthWrite?: boolean };
    s = {
      transparent: mat.transparent,
      opacity: m.opacity ?? 1,
      depthWrite: m.depthWrite ?? true,
    };
    saved.set(mat, s);
  }
  return s;
}

function applyToMaterial(mat: THREE.Material, mode: LayerMode): void {
  const s = remember(mat);
  const m = mat as THREE.Material & { opacity: number; depthWrite: boolean };
  if (mode === 'transparent') {
    // Multiply rather than overwrite so a layer that was already partly
    // see-through (halos, foam) gets dimmer, never brighter.
    mat.transparent = true;
    m.opacity = s.opacity * TRANSPARENT_OPACITY;
    m.depthWrite = false;
  } else {
    mat.transparent = s.transparent;
    m.opacity = s.opacity;
    m.depthWrite = s.depthWrite;
  }
  mat.needsUpdate = true;
}

/**
 * Set `root`'s mode. `invisible` hides the whole sub-tree; `transparent` dims
 * every material under it; `solid` restores. Idempotent — safe to call per frame,
 * though the app only calls it when the option bits actually change.
 */
export function applyLayerMode(root: THREE.Object3D, mode: LayerMode): void {
  root.visible = mode !== 'invisible';
  if (mode === 'invisible') return;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    if (Array.isArray(mat)) for (const m of mat) applyToMaterial(m, mode);
    else applyToMaterial(mat, mode);
  });
}
