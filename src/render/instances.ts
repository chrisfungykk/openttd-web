/**
 * Growable instanced-mesh pool (R1.3).
 *
 * The G0 renderers previously allocated fixed worst-case `InstancedMesh`
 * buffers (trees 200k×2, houses 100k×3, vehicles 4096) on boot, most of it
 * never used and none of it frustum-culled — ~45 MB of dead instance matrices.
 * `InstancePool` starts small and grows on demand to `nextPow2(ceil(n×1.25))`,
 * so a buffer tracks actual usage (and stays tiny on a 64² map). Geometry and
 * material are shared across reallocations; only the instance buffer is
 * reallocated, and the old `InstancedMesh` is disposed so the GPU buffer frees.
 */

import * as THREE from 'three/webgpu';

/** Smallest power of two ≥ n (n ≥ 1). */
export function nextPow2(n: number): number {
  if (n <= 1) return 1;
  return 1 << (32 - Math.clz32(n - 1));
}

export class InstancePool {
  mesh: THREE.InstancedMesh;
  private cap: number;

  constructor(
    private geo: THREE.BufferGeometry,
    private mat: THREE.Material,
    private group: THREE.Group,
    initial = 256,
    // G-P1: shadow casting/receiving is preserved across pool reallocations.
    private shadow: { cast?: boolean; receive?: boolean } = { cast: true, receive: true },
  ) {
    this.cap = nextPow2(Math.max(1, initial));
    this.mesh = this.make(this.cap);
    this.group.add(this.mesh);
  }

  private make(cap: number): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(this.geo, this.mat, cap);
    m.frustumCulled = false;
    m.count = 0;
    m.castShadow = this.shadow.cast ?? true;
    m.receiveShadow = this.shadow.receive ?? true;
    return m;
  }

  /** Grow (never shrink) to hold n instances. Returns true if it reallocated. */
  ensure(n: number): boolean {
    if (n <= this.cap) return false;
    this.cap = nextPow2(Math.ceil(n * 1.25));
    this.group.remove(this.mesh);
    this.mesh.dispose(); // frees the old instance buffer; geo + mat are shared
    this.mesh = this.make(this.cap);
    this.group.add(this.mesh);
    return true;
  }

  get capacity(): number {
    return this.cap;
  }
  get count(): number {
    return this.mesh.count;
  }
  set count(c: number) {
    this.mesh.count = c;
  }
  setMatrixAt(i: number, m: THREE.Matrix4): void {
    this.mesh.setMatrixAt(i, m);
  }
  /** Per-instance tint (company livery hook). three lazily allocates the buffer. */
  setColorAt(i: number, color: THREE.Color): void {
    this.mesh.setColorAt(i, color);
  }
  flush(): void {
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /** Dispose the mesh + shared geo/mat (call when the renderer goes away). */
  dispose(): void {
    this.group.remove(this.mesh);
    this.mesh.dispose();
    this.geo.dispose();
    this.mat.dispose();
  }
}
