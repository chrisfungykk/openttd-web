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

## Shipped in the deferred-item sweep (tags v0.37.12 … v0.37.22-oneoff11)

Twelve of the fourteen unblocked one-offs are done — each gated (typecheck · lint ·
vitest · determinism 3/3 · build) + committed + tagged + pushed:

- **Town Directory → scrollable + row→camera-centre + per-town authority window**
  (fund/advertise/buy-rights/bribe via `town_action`) + **Station directory** with
  click-through.
- **Minimap live view-box + drag-to-scroll** (pure `minimapViewRect` + per-frame
  overlay redraw).
- **Settings window live flag read-back** (`[on]`/`[off]` via a refresh provider).
- **UI4 Income / Company-Value / Performance-History graphs** + the ledger
  value/performance history rings (observational, unhashed).
- **Order editor viewport insert-stop** (armed station pick → `order_insert{tile}`)
  + insert-conditional.
- **Vehicle start/stop for road/ship/aircraft** (VS_STOPPED) + **RV clone**;
  commands dispatch by `kind`.
- **G6b lamp orientation + warm halos**; **G6d train-car (loco/wagon) silhouettes**;
  **G6c rock/field/river detail geometry**; **beach→grass blend**.
- **Per-airport-spec catchment**; **dynamic industry opening** (opt-in, dedicated
  RNG) + IndustryOpen news; **pre-signal pathfinder penalty** (guarded → corpus
  byte-identical).

620 → **690 tests** (+70). Determinism byte-identical throughout.

---

## Remaining large / owner-gated (NOT single-session one-offs)

- **Aircraft full node-by-node taxi (V6a follow-on) — L.** The runway-block
  contention landed (V6a). The remainder needs the `airport_movement.h`
  movement-position tables transcribed for all 7 airports (~50 nodes each: node
  coords + per-terminal blocks) and the aircraft tick rewritten to advance an
  `FtaCursor` node-by-node, then the renderer to taxi planes along those node
  positions. A dedicated multi-session phase (data-entry heavy), per the V3 slice
  order in spec 32.
- **Bay-stop Station registration (V6b follow-on) — M, guarded.** Registering
  bus/truck bay stops as Station entities changes the hashed industry-cargo path;
  needs its own opt-in guard + oracle to stay byte-identical.
- **Depot-service order routing for ships/aircraft — M.** They use stop lists, not
  an order model; adding a serviced-depot order is a movement-model addition.

## Owner-gated (cannot be done or verified in this environment)

- **Real render-target planar water reflection (TSL `reflector`)** — needs a real
  GPU to author/verify; SwiftShader (~2 fps) can't eyeball it, and importing an
  unavailable node would break the build. The `reflectionsEnabled` guard + the
  reflectivity approximation are in place for when the owner enables it on-device.
- **1024²+ map sizes / 4096² + CSM shadow cascades / WebGPU WGSL fps** — offering
  a size the GPU can't render is a footgun; the sim is proven fine (0.017 ms/tick),
  the flip is the owner's on-device call. `SIZES`/`DISABLED_SIZES` ready.
- **Real base-set `.grf` graphics + OpenMSX soundfont MIDI + GLB model packs** —
  licensed / owner-provided assets.
- **GitHub Pages deploy** (`deploy.yml` ready) — repo must be public.

## Unblocked — still open (smaller follow-ons)

- **S — Chart legend click-to-exclude.** The graph windows draw a legend in
  `postDraw`; add legend-swatch hit-testing so a click hides/shows a series
  (`GraphLegendWindow`). Needs the legend rects stored for hit-test.
- **S — Prop / rotor spin.** Spin plane props + heli rotors in the per-frame
  aircraft update (a small extra instanced mesh with a per-frame yaw).
- **S — Depot-service order routing for ships/aircraft** (they use stop lists —
  a small serviced-depot addition to the water/air movement).
- **RV/ship/aircraft detail panes** — the start/stop/clone commands exist; expose
  buttons in per-type detail windows (articulated-RV / ship / aircraft capacity
  lines) so the actions are reachable for non-train vehicles.

## Notes

- `src/ui/pix/window_fleetlist.ts` and `src/ui/pix/window_townview.ts` are now
  superseded by `window_list.ts` (kept, unreferenced) — safe to delete in a
  cleanup pass.
- Every unblocked item above has an existing pure-logic seam (chart/scroll/list
  engine, `vehicle_models`, `orders_edit`, the FTA engine, the guarded-flag +
  guarded-hash pattern) so each is genuinely one session with an oracle.
