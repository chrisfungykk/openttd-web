# Porting guide

How mechanics move from upstream C++ (`ref/openttd`, pinned — see PROVENANCE.md) into TypeScript. This is the study core of the project; follow it for every subsystem.

## The five steps

### 1. Locate

Find the upstream implementation with targeted `Grep`/narrow `Read`. Never read upstream files wholesale — `src/` is ~300k lines. Delegate "where is X" searches to the `caveman:cavecrew-investigator` subagent.

Key entry points:
- `docs/landscape.html` + `docs/landscape_grid.html` — complete tile-array bit encoding reference
- `src/table/` — data tables (vehicle stats, prices, house/industry definitions)
- `src/timer/` — tick/date constants
- `src/core/` — primitives (RNG, math, bit ops)

### 2. Spec

Write `docs/spec/NN-<subsystem>.md` before implementing: exact formulas, constants, tables, state machines, bit layouts — each with upstream `file:line` citation. Compressed, complete, canonical. After the spec exists, work from it, never re-read the C++ (token discipline + stable reference).

### 3. Implement

TypeScript from the spec. Rules:
- Header comment citing upstream files + pin (see `src/sim/random.ts` for the template).
- Integer discipline: `>>> 0` for uint32 wrap, `Math.imul` for 32-bit multiply, 16-bit limb splitting for u64 (BigInt only at test/porting seams, not hot paths).
- Structure may be idiomatic TS (classes/modules instead of globals), but formulas, constants, and evaluation order stay exact.

### 4. Verify

- **Oracle fixtures**: vitest cases with expected values derived from upstream source (cite `file:line` in the test). Where feasible, generate references from an independent implementation (e.g. BigInt) to cross-check the 32-bit emulation.
- **Determinism**: extend the replay suite when the subsystem adds state; pinned hash snapshots catch drift.

### 5. Log

- `PROVENANCE.md`: date, subsystem, our files, upstream files, notes.
- `PROGRESS.md`: phase log entry.

## Never port from memory

Even for "obvious" constants (day length, price bases): grep the pinned source, cite the line. Upstream has changed these across versions; memory is not a source.
