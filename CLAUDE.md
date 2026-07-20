# openttd-web — project rules

Faithful from-scratch TypeScript reimplementation of OpenTTD for the web. 3D presentation (Three.js), exact simulation fidelity. GPLv2 derivative work.

## Hard rules

1. **Phase protocol**: One phase per session ideally. Every phase ends at a STOP gate — run checks, update PROGRESS.md, commit + push + tag, then STOP for user review. **Never auto-continue into the next phase.**
2. **Never port from memory.** All formulas/constants/tables come from `ref/openttd` (pinned at 15.3, commit `14ec60f2` — see PROVENANCE.md). Cite upstream `file:line` in code comments and specs.
3. **Determinism**: `src/sim` is headless and integer-only. No `Math.random`, `Date.now`, `performance.now`, DOM, or three.js imports (lint-enforced). All randomness via `SimRandom`. All state mutation via commands.
4. **Provenance**: every ported subsystem gets a PROVENANCE.md entry (upstream files + pinned commit) and, when non-trivial, a spec in `docs/spec/NN-<subsystem>.md`.
5. **ref/ is gitignored** — never commit upstream clones.

## Porting method (per subsystem)

1. **Locate** — targeted Grep/Read of upstream files. Never wholesale reads (`src/` is ~300k lines). Use `caveman:cavecrew-investigator` subagent for "where is X" searches.
2. **Spec** — write `docs/spec/NN-<subsystem>.md`: formulas, constants, tables, state machines, bit layouts, with `file:line` citations. Spec is canonical thereafter — work from spec, not C++.
3. **Implement** — TypeScript from the spec.
4. **Verify** — vitest oracle fixtures encoding upstream-derived expected values; determinism replay.
5. **Log** — PROVENANCE.md + PROGRESS.md.

## Token efficiency

- Main agent implements. Subagents only for narrow `ref/` code location (`caveman:cavecrew-investigator`); sonnet/haiku models, never fable.
- Once a spec exists, don't re-read the C++.
- RTK proxy active for command-output compression.

## Session ritual

1. Read PROGRESS.md + current phase's spec files.
2. Work the phase.
3. Update PROGRESS.md, commit, push, tag `vX.Y.Z-pN`.
4. STOP for gate review.

## Commands

- `npm run dev` — dev server
- `npm test` — full test suite
- `npm run determinism` — determinism suite only
- `npm run typecheck` / `npm run lint` / `npm run build`

## Architecture (see docs/TECH_SPEC.md)

- `src/sim/` — headless deterministic core (no DOM/three; lint-enforced)
- `src/render/` — Three.js (WebGPU→WebGL2 fallback), instancing, PBR
- `src/ui/` — HTML/CSS overlay windows (not canvas-drawn)
- `src/app/` — Vite shell, game loop, input, viewport↔sim glue
- `src/net/` — (P16) lockstep client; `server/` Node dedicated server
- Number discipline: uint32 via `>>>0`/`Math.imul`; money ≤2^53 (ADR-0003)
