# ADR-0002: Upstream pin at OpenTTD 15.3

**Status**: accepted (2026-07-20)

## Context

Porting needs a stable reference; upstream moves constantly. Constants and formulas differ across versions.

## Decision

Pin `ref/openttd` at tag `15.3`, commit `14ec60f248547d4d062a1160f0fc26d742319888` (latest stable at clone time, 2026-07-20). `ref/openloco` pinned at `v26.05` (`e0bbbb3e`) for occasional cross-reference only.

All specs, code comments, and fixtures cite `file:line` against this pin. Never port from memory or from a different version.

## Consequences

- Reproducible provenance: every citation resolves against one known tree.
- Upgrading the pin is a deliberate project-wide decision (new ADR + re-verification of affected fixtures), not a drive-by.
- `ref/` stays gitignored; anyone can re-clone at the pinned tag (commands in README).
