Eleven phases shipped this session. Let me consolidate status honestly rather than start an L-sized timetable mirror late in a very long session.

Full session ledger — 11 phases, all gated + tagged + pushed

Graphics re-port plan — COMPLETE (v0.22.0-gp1 … v0.26.0-gp5):
WebGPU/TSL renderer + shadows + bloom · every entity drawn · per-type procedural models + smoke · real OpenGFX retro sprite mode · day-night + seasons + TSL water + zoom-to-cursor + LOD.

Sim-depth backlog — 6 faithful ports from the pinned ref/openttd clone:
- v0.27.0-p4f — ship + aircraft breakdowns
- v0.28.0-t3 — town construction rating deltas
- v0.29.0-t4 — town cargo-acceptance income gate (towns items 1-5 complete)
- v0.30.0-p4g — aircraft crashes
- v0.30.1-p17f — industry-close news
- v0.30.2-p13d — vehicle id-allocator bump on load (fixes the global-counter gotcha)

441 tests green · zero determinism-snapshot churn across all 11 phases (every sim mechanic opt-in-guarded; every graphics phase presentation-only). Verified on-device via the headless-Chrome CDP smoke harness I built. ref/openttd @ 14ec60f2 cloned for faithful porting; OpenGFX 8.0 fetched (both gitignored).

What's left in the backlog, sized honestly for a fresh session:
- RV/ship/aircraft timetables (L) — the biggest remaining vehicle-parity item; a full mirror of P11e's per-order travel/wait/lateness across three vehicle types.
- Airport FSM depth, 4 town road layouts, multi-tile houses (M each) — each needs our correspondingly-simplified model (aircraft FSM, town road-growth) deepened first to port faithfully.
- RV/ship/aircraft crashes + per-vehicle profit into the score (M) — extends shipped train mechanics.
- Owner-gated: real-GPU WebGPU fps + 512²/4096² flip + CSM; GitHub Pages deploy (repo must be public); OpenMSX MIDI soundfont.

I'll pick up RV timetables next — it's the highest-value unblocked item and deserves a clean, focused run rather than a rushed tail-end of this one. Everything is committed and pushed; the repo is at v0.30.2-p13d, 441 tests green.
