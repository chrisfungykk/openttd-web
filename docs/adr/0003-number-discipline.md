# ADR-0003: Number discipline in the simulation core

**Status**: accepted (2026-07-20)

## Context

Upstream uses C++ integer types (uint8…int64) with defined wraparound. JS has one `number` (f64, exact integers ≤ 2^53) and BigInt (arbitrary but slow). Determinism requires bit-exact arithmetic.

## Decision

- **uint32 semantics** where upstream wraps at 32 bits: `>>> 0` after every wrapping op; `Math.imul` for 32-bit multiplies; `(x >>> n | x << (32 - n)) >>> 0` for rotates.
- **u64 intermediates** (e.g. `ScaleToLimit`'s `(u64)value * limit >> 32`): 16-bit limb splitting in production code — every intermediate stays < 2^49, exact in f64. BigInt only in tests as an independent cross-check reference.
- **Money**: plain `number`, treated as integer, clamped to ±2^53-safe range. *Deviation from upstream int64* — upstream's money cap (±2^63) exceeds f64 exactness; games realistically never exceed 2^53 (~9·10^15). Clamp at the money type, documented in the money subsystem when it lands (P6).
- **Floats banned in `src/sim`** except where upstream itself uses float math (none in core game state; if found at porting time, spec documents the exact bit behavior). Division results truncated explicitly (`Math.trunc` / `| 0`) matching C++ integer division.
- **Lint enforcement**: `Math.random`, `Date.now`, `performance.now`, `new Date`, DOM globals, three.js imports all error in `src/sim` (see `eslint.config.js`).

## Consequences

- All ported formulas need explicit wrap annotations — slower to write, trivially reviewable against upstream.
- Oracle fixtures cross-checked against BigInt references catch emulation mistakes (already caught none-so-far in Randomizer port; suite stays).
- If a subsystem genuinely needs int64 state (unlikely outside money), it gets a dedicated representation decision in its spec.
