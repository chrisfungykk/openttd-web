/**
 * Deterministic state hashing for desync detection and determinism tests.
 *
 * FNV-1a 32-bit over a stream of uint32 words. Fast, dependency-free,
 * stable across platforms (integer-only). Not cryptographic — it only
 * needs to catch state divergence.
 */

export class StateHasher {
  private h = 0x811c9dc5;

  /** Mix one uint32 into the hash, byte by byte (FNV-1a). */
  u32(value: number): this {
    let v = value >>> 0;
    for (let i = 0; i < 4; i++) {
      this.h = (this.h ^ (v & 0xff)) >>> 0;
      this.h = Math.imul(this.h, 0x01000193) >>> 0;
      v >>>= 8;
    }
    return this;
  }

  /** Mix every element of a typed array. */
  array(arr: Uint8Array | Uint16Array | Uint32Array | Int32Array): this {
    for (let i = 0; i < arr.length; i++) {
      this.u32(arr[i]! >>> 0);
    }
    return this;
  }

  /** Final 32-bit hash. */
  digest(): number {
    return this.h >>> 0;
  }

  /** Hash as fixed-width hex for logs and fixtures. */
  digestHex(): string {
    return this.digest().toString(16).padStart(8, '0');
  }
}
