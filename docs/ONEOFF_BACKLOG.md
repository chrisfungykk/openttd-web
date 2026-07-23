# One-off development backlog (2026-07-23)

Consolidated from every open **Deferred** note in `PROGRESS.md` + `docs/ROADMAP.md`
after the UI-I → G6 → V6 mega-run (674 tests, determinism byte-identical). Each
item is scoped as a **one-off** (single self-contained session). Sizes: S <½
session · M ≈1 · L ≈2–3.

The gate ritual is unchanged for every item: typecheck · lint · vitest oracles ·
`npm run determinism` (3/3) · build · PROGRESS.md · commit · tag · push. New sim
behaviour stays opt-in-flagged / command-created / guarded-hash so the pinned
replay snapshot never moves.

---

## Just shipped (this closeout slice, tag v0.37.12-oneoff)

- **Town Directory → scrollable + row→camera-centre** — the directory now uses
  `openListWindow`; a row click centres the viewport on that town
  (`cam.centerOn(town.xy)`). Closes the UI-I2/UI-I3 directory-row deferrals.
- **Minimap view-box overlay** — pure `minimapViewRect` (camera footprint →
  minimap-pixel rect, clamped) + a white frame drawn in `renderMinimap` from a
  `getViewBox` hook. Closes the UI1 viewport-rectangle deferral (snapshot on
  open; live per-frame redraw is the follow-on below).

---

## Unblocked — implementable now (recommended order)

### UI / windows (browser-tier, zero `src/sim` touch)
1. **S — Minimap live view-box + drag-to-scroll.** Redraw the minimap (or an
   overlay canvas) each frame so the view-box tracks the camera; add
   press-drag-to-scroll (continuous) beside the existing click. `minimapViewRect`
   already exists; needs a per-frame redraw hook + a `mousemove`-while-down path.
2. **S — Settings window live flag read-back.** Show each opt-in toggle's current
   state (`[on]`/`[off]`) in its label. Needs the Track-W settings window to gain
   a live-refresh provider (like UI-I1) so the label updates after the
   `set_setting` command lands.
3. **S — UI4 Income / operating graphs polish.** An **Income** graph window
   (`ledger.old[].income` series) beside Profit/Cargo; dataset highlight/exclude
   toggles on the chart legend (`GraphLegendWindow` click-to-exclude). Company-
   value / performance-history graphs need a per-quarter history the ledger does
   **not** record yet — add a small ring buffer first (S) then the windows.
4. **M — Per-object view richness.** A proper per-town view window (authority
   actions: fund/advertise/bribe + rating bars) instead of opening the directory;
   station-view click-through from a station directory list; industry click-
   through already lands the view.
5. **S — Order editor: viewport insert-stop.** The orders window offers
   select/delete/move/skip/flag; wire an "insert-stop" mode that arms a viewport
   station pick and submits `order_insert {tile}` (the command already carries the
   tile). Also: conditional-order variable/comparator editing in-window.
6. **M — Vehicle actions for road/ship/aircraft.** `startStop`/`sendToDepot`/
   `clone` are train-only; extend the three commands + the manager methods to the
   RV + water/air managers (same faithful subset), and expose the buttons in their
   detail panes (needs the RV/ship/aircraft detail variants — articulated-RV /
   ship / aircraft capacity lines).

### Graphics (render-only, ship-blind — owner eyeballs on-device)
7. **S — G6b per-lamp orientation + point-light halos.** Rotate each streetlight
   toward its road edge; add a cheap warm point-light or additive sprite halo.
8. **M — G6c distinct river/rock/field geometry.** Colour is done; add geometry —
   river z-flow displacement, raised rock facets, furrowed field rows (per-tile
   instanced detail meshes, deterministic from tile coords).
9. **S — G6d train-car silhouettes + prop/rotor spin.** Trains still use the P3
   model; give loco/wagon distinct merged silhouettes (shared `vehicle_models.ts`)
   and spin plane props / heli rotors in the per-frame update.
10. **S — Beach sand→snow transition + desert heat-haze** (G6c continuation).

### Sim depth (opt-in-flagged / command-created — determinism-safe)
11. **L — Aircraft full node-by-node taxi (V6a follow-on).** Advance each plane
    through its airport's FTA graph node-by-node with per-terminal blocks + the
    movement-position tables → renderer taxi paths (planes visibly taxi). The
    runway-block contention subset already lands; this is the full integration.
12. **S — Per-airport-spec air catchment (V6b follow-on).** Use each airport
    spec's catchment value instead of the single `CA_AIR`; bus/truck bay-stop
    catchment once bay stops register a Station entity.
13. **M — Pre-signal-aware pathfinder penalties (V4 follow-on).** Add a YAPF-style
    red-presignal cost to `pathfind.ts`. **Risk**: changes hashed train paths — do
    it behind a guard or only for pre-signal-typed trackdirs (no fixture uses
    them, so it can stay byte-identical, like V4).
14. **S — Ship/aircraft depot-service routing** (V5 follow-on); dynamic industry
    **opening** news (only closure fires today).

---

## Blocked — not a one-off (owner action required)

- **Owner-GPU** (SwiftShader can't measure fps / eyeball): real render-target
  planar water reflection (TSL `reflector`) + refraction; GTAO strength/radius
  tuning + SSAO WebGL2 fallback; the `DISABLED_SIZES` 4096² flip + CSM shadow
  cascades; full `three/webgpu` WGSL fps verification; wave-height displacement.
- **Owner-assets**: real base-set `.grf` graphics (live sprite billboards, the
  contact-sheet sprite-id run) + OpenMSX soundfont MIDI; low-poly GLB model packs.
- **Owner-deploy**: GitHub Pages deploy (`deploy.yml` ready — repo must be public).
- **Large infra** (not one-off): `.sav` importer slice 2 (OTTX/lzma + station/
  vehicle/order chunks); multiplayer resync-from-snapshot + join-in-progress;
  localisation framework + full string set; ship-collision/disaster FSMs.

---

## Notes

- `src/ui/pix/window_fleetlist.ts` and `src/ui/pix/window_townview.ts` are now
  superseded by `window_list.ts` (kept, unreferenced) — safe to delete in a
  cleanup pass.
- Every unblocked item above has an existing pure-logic seam (chart/scroll/list
  engine, `vehicle_models`, `orders_edit`, the FTA engine, the guarded-flag +
  guarded-hash pattern) so each is genuinely one session with an oracle.
