# ADR-0001: From-scratch TypeScript reimplementation

**Status**: accepted (2026-07-20)

## Context

Goal: full OpenTTD functionality in the browser with a modern 3D presentation. Two viable routes: (a) compile upstream C++ via Emscripten/WASM, (b) reimplement natively in TypeScript.

## Decision

From-scratch TypeScript reimplementation, subsystem-by-subsystem, using `ref/openttd` (pinned) as the mechanics bible.

## Rationale

- Emscripten builds already exist and are locked to the 2D sprite renderer; grafting a 3D renderer onto the C++ viewport internals inside WASM is harder than reimplementing, and teaches nothing about the mechanics (this is a study project).
- Native TS gives a clean sim/render boundary, first-class web tooling, readable code, and a Node dedicated server (P16) sharing the sim module.
- Fidelity is preserved by process, not by binary reuse: exact ports with provenance citations, oracle fixtures, determinism CI (see PORTING_GUIDE.md).

## Consequences

- Large effort (19 phases) — accepted; phased with always-playable gates.
- Risk of subtle mechanical divergence — mitigated by oracle fixtures + the aspirational same-seed-same-map check.
- Performance ceiling of JS — mitigated by typed arrays/SoA/instancing; Rust/WASM escape hatch for hot paths (pathfinder) if profiling demands.
