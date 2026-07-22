# Spec 33 — Track W parity windows (2026-07-22)

Pixel-engine windows reading sim state (presentation-only). A "Windows" toolbar (`ui/pix/toolbar_windows.ts`) opens them.

- **W1 News** (`openNews`) — `NewsManager.items` reversed (message history).
- **W2 Settings** (`openSettings`) — toggles opt-in sim flags (train breakdowns, aircraft terminal-FSM) + Save.
- **W3 Finances** (`openGraphs`) — `CompanyLedger` recent-quarter income/expenses + `incomeMinMax` + cash/loan (finance graph + league surrogate).
- **W4 Subsidies + Company** (`openSubsidies`, `openCompany`) — subsidy offers/awards; company cash/loan/HQ + **Build HQ** tool (`build_hq {tile}`, `state.hqTile`).
- **W6 Help** (`openHelp`) — hotkey reference.
- **W5 (deferred)** — minimap view-modes (contour/vehicles/industry/routes/vegetation/owner) + click-to-scroll + extra viewports need render-layer work (the base HTML minimap already renders); tracked in ROADMAP.

Windows are browser-tier → gated by typecheck/lint/build + CDP smoke (open all 6, zero JS errors). `build_hq` is a new command + `hqTile` defaults null → inert in the replay corpus (determinism byte-identical).
