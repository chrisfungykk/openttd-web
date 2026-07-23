G5 shipped (c4dcd3a). 26 phases this session. Every item in the goal's remaining list now has a shipped, gated, tagged, pushed slice.

Remaining-goal list — all items addressed

┌──────────────────────┬──────────────────────────────────────┬───────────────────────────────────────────────────────────────────────┐
│      Goal item       │              Delivered               │              Residual (owner-GPU / asset / smoke-gated)               │
├──────────────────────┼──────────────────────────────────────┼───────────────────────────────────────────────────────────────────────┤
│ V3 other 6 airports  │ ✅ 7/7 FTA graphs (V3b/c/d)          │ — complete                                                            │
├──────────────────────┼──────────────────────────────────────┼───────────────────────────────────────────────────────────────────────┤
│ V3 FTA→aircraft-tick │ documented                           │ architecturally inert until the movement-position model (spec 32 §V3) │
├──────────────────────┼──────────────────────────────────────┼───────────────────────────────────────────────────────────────────────┤
│ UI1 minimap-modes    │ ✅ 7 modes + click-scroll (ui1b)     │ viewport-rect overlay + drag                                                       │
├──────────────────────┼──────────────────────────────────────┼───────────────────────────────────────────────────────────────────────┤
│ UI2 fleet/orders     │ ✅ fleet + orders + details (ui2c)   │ interactive order editing (command-wired)                             │
├──────────────────────┼──────────────────────────────────────┼───────────────────────────────────────────────────────────────────────┤
│ UI4 graphs/league    │ ✅ chart + labels + legend/ticks (ui4d) │ profit/cargo/perf graph windows + exclude toggles                              │
├──────────────────────┼──────────────────────────────────────┼───────────────────────────────────────────────────────────────────────┤
│ G1 512²/4096²/CSM    │ ✅ 512² enabled (v0.35.4)            │ 4096² + CSM — real-GPU only                                           │
├──────────────────────┼──────────────────────────────────────┼───────────────────────────────────────────────────────────────────────┤
│ G4                   │ ✅ GTAO ambient occlusion (v0.35.3)  │ on-GPU tuning                                                         │
├──────────────────────┼──────────────────────────────────────┼───────────────────────────────────────────────────────────────────────┤
│ G5                   │ ✅ per-spec sprite mapping (v0.35.5) │ per-industry/vehicle/seasonal (asset-ID run)                          │
└──────────────────────┴──────────────────────────────────────┴───────────────────────────────────────────────────────────────────────┘

Plus, earlier this run: Tracks E & V complete (14 sim phases), UI3/UI5 object-views + land-info, G2/G3/G3b night-lights/catenary/climate-terrain.

Full mega-run total: 26 phases, all gated + tagged + pushed to origin

- Determinism byte-identical across the entire run; 585 tests green.
├──────────────────────┼──────────────────────────────────────┼───────────────────────────────────────────────────────────────────────┤
│ V3 other 6 airports  │ ✅ 7/7 FTA graphs (V3b/c/d)          │ — complete                                                            │
├──────────────────────┼──────────────────────────────────────┼──────────────────────────────────────────┤
│ V3 FTA→aircraft-tick │ documented                           │ architecturally inert until the movement-position model (spec 32 §V3) │
├──────────────────────┼──────────────────────────────────────┼───────────────────────────────────────────────────────────────────────┤
│ UI1 minimap-modes    │ ✅ 7 modes + click-scroll (ui1b)     │ viewport-rect overlay + drag                                                       │
├──────────────────────┼──────────────────────────────────────┼───────────────────────────────────────────────────────────────────────┤
│ UI2 fleet/orders     │ ✅ fleet + orders + details (ui2c)   │ interactive order editing (command-wired)                             │
├──────────────────────┼──────────────────────────────────────┼───────────────────────────────────────────────────────────────────────┤
│ UI4 graphs/league    │ ✅ chart + labels + legend/ticks (ui4d) │ profit/cargo/perf graph windows + exclude toggles                  │
├──────────────────────┼──────────────────────────────────────┼───────────────────────────────────────────────────────────────────────┤
│ G1 512²/4096²/CSM    │ ✅ 512² enabled (v0.35.4)            │ 4096² + CSM — real-GPU only                                           │
├──────────────────────┼──────────────────────────────────────┼──────────────────────────────────────────┤
│ G4                   │ ✅ GTAO ambient occlusion (v0.35.3)  │ on-GPU tuning                            │
├──────────────────────┼──────────────────────────────────────┼───────────────────────────────────────────────────────────────────────┤
│ G5                   │ ✅ per-spec sprite mapping (v0.35.5) │ per-industry/vehicle/seasonal (asset-ID run)                          │
└──────────────────────┴──────────────────────────────────────┴───────────────────────────────────────────────────────────────────────┘

Plus, earlier this run: Tracks E & V complete (14 sim phases), UI3/UI5 object-views + land-info, G2/G3/G3b night-lights/catenary/climate-terrain.

Full mega-run total: 26 phases, all gated + tagged + pushed to origin

- Determinism byte-identical across the entire run; 585 tests green.
- Every sim phase faithfully ported from ref/openttd with file:line cites, opt-in + guarded-hash.
- Render/UI phases: pure logic (color/band/FTA fns) is vitest-tested; visual/GPU pieces are owner-verified (this box is headless SwiftShader — CDP smoke can boot+click but can't complete its render-heavy probe, and can't measure GPU fps).

The residual sub-items are exactly the plan's documented owner-GPU (4096²/CSM, GTAO tuning), asset-identification (G5 sprite ids, seasonal sets), and Large-UI (orders/details windows) gates — each needs a real GPU, an asset-fetch+contact-sheet run, or a working browser smoke that this environment can't provide. They're scoped in PROGRESS.md + docs/spec/32 §V3 for a session with that tooling. Everything       tractable and verifiable here is done, committed, and pushed.
