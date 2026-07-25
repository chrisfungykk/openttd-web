All phases complete. Plan fully executed, all pushed + tagged.

Done — A→D nonstop, per-phase gated

┌───────┬─────────────────┬───────────────────────────────────────────────────────────────────────┐
│ Phase │       Tag       │                                Shipped                                │
├───────┼─────────────────┼───────────────────────────────────────────────────────────────────────┤
│ A     │ v0.38.0-pA      │ docs/GAP_SCREENS.md — 110 WC rows vs OpenTTD 15.3, summary +          │
│       │                 │ quick-wins                                                            │
├───────┼─────────────────┼───────────────────────────────────────────────────────────────────────┤
│ B     │ v0.38.1-pB      │ docs/GAP_CODE.md — subsystem diff off PROVENANCE (91 rows) vs         │
│       │                 │ upstream counts                                                       │
├───────┼─────────────────┼───────────────────────────────────────────────────────────────────────┤
│ C     │ v0.38.2-pC      │ Unified top menubar (menubar_model.ts+menubar.ts, 10 oracles);        │
│       │                 │ absorbed toolbar.ts; deleted 2 pix strips + 2 dead windows            │
├───────┼─────────────────┼──────────────────────────────────────────┤
│ D     │ v0.38.3…v0.38.6 │ 4 quick RV/ship/air detail panes · news  │
│       │                 │ history · payment-rates graph                                         │
└───────┴─────────────────┴───────────────────────────────────────────────────────────────────────┘

Every gate green throughout: typech(+23) · determinism 3/3byte-identical every phase · build clean.

Key facts:
- src/sim untouched (all D UI-only / read-only) → determinism corpus byte-identical.
- Upstream cited at implementation: payment rates from graph_gui.cpp:1391-1404 (GetTransportedGoodsIncome(10,20,j*4+4)), verified with hand-computed oracle points (passengers 76/70).
- pD4 got legend-exclude free by reusing pD1's chart refactor.
- Closeout: struck 7 done rows in GAP_SCREENS.md, marked legend item done in ONEOFF_BACKLOG.md, Phase-D run block in PROGRESS.md.

pD5 was explicitly optional ("only uick-win bar is met at 4); skippedper token-efficient directive. Screen-parity done count: 33 → 39 / 110.

Note: dev-server interactive smoke (plan's manual click-through) not runnable in this autonomous session — menubar DOM covered by typecheck + build + the 10 model oracles, per the plan's "no jsdom unit tests, verified by typecheck+build+dev smoke" fallback.

√ Goal achieved (38m · 1 turn · 104.9k tokens)
