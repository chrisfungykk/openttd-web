# 52 — Extra viewport + cargo chain (U6)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
`src/widgets/viewport_widget.h:14-21` (`WID_EV_*`),
`src/viewport_gui.cpp:36-110` (`ExtraViewportWindow`),
`src/industry_gui.cpp:1958-1968` (`CargoesFieldType`, `MAX_CARGOES`),
`:2027-2060` (`MakeIndustry` / `MakeCargo` / `ConnectIndustry*`),
`:2790-2860` (`ComputeIndustryDisplay`),
`:2864-2930` (`ComputeCargoDisplay`),
`src/town_gui.cpp` (the town cargo rows).

---

## 1. Extra viewport (`WID_EV_*`)

`viewport_widget.h:14-21` is a small window: a caption, the viewport itself, and
four buttons — `ZOOM_IN`, `ZOOM_OUT`, `MAIN_TO_VIEW` ("move the main view here")
and `VIEW_TO_MAIN` ("move this view to the main view"). `viewport_gui.cpp:79-95`
is the dispatch; `:61` disables the zoom-in button at the minimum zoom.

Upstream renders a second real viewport into the window. We have one WebGPU
canvas and one camera, so a detached 3D view would mean a second render target
and a second scene traversal every frame — a renderer change out of proportion to
the window. Instead the extra viewport draws the **minimap** at its own
independent centre and zoom, reusing U1's smallmap blit (`window_smallmap.ts`
already renders the map to an offscreen canvas and blits it in `postDraw`).

That keeps the two upstream properties that make the window useful: it has its
own scroll position and zoom, independent of the main view, and the two transfer
buttons move a location between them. What it does not keep is the 3D rendering,
which §4 records.

The independent camera state is:

```
centre  { x, y }   tile coordinates the view is centred on
zoom    number     tiles across the window's width
```

`MAIN_TO_VIEW` copies the extra viewport's centre to the main camera;
`VIEW_TO_MAIN` copies the main camera's target into the extra viewport. Zoom
steps by ×2 / ÷2 clamped to `[8, mapSize]`, and the buttons disable at the ends
exactly as `:61` does.

## 2. Cargo chain (`industry_gui.cpp:2790-2860`)

`ComputeIndustryDisplay` builds a **five-column** field grid around one central
industry:

```
col 0        col 1          col 2          col 3          col 4
suppliers    cargo lines    the industry   cargo lines    customers
```

The row count (`:2810`):

```
num_supp    = #industries producing any cargo the centre accepts   (+1 if houses supply)
num_cust    = #industries accepting any cargo the centre produces  (+1 if houses accept)
num_indrows = max(3, max(num_supp, num_cust))
```

The 3 is a floor because the centre needs one row and the two cargo-label rows
need one each. The centre sits at `central_row = 1 + num_indrows / 2` (`:2820`,
integer division), with the "accepts" labels one row above and the "produces"
labels one row below (`:2826-2827`).

Suppliers and customers are then spread down their column (`:2837`, `:2842`):

```
row(i) = 1 + i * num_indrows / num_supp      (integer division)
```

which distributes `num_supp` entries over `num_indrows` rows evenly, biased to
the top. `chainLayout` is that computation, pure.

`ComputeCargoDisplay` (`:2866`) is the same grid for a *cargo* rather than an
industry: producers on the left, consumers on the right, and the cargo itself in
the middle column.

**Houses** count as a supplier of any cargo a house produces (passengers, mail)
and a customer of any it accepts (`HousesCanSupply` / `HousesCanAccept`,
`:2805-2806`), which is why the passenger chain is not empty on a map with no
industries. Ours reads the house cargo lists from `data/houses.ts`.

## 3. Town cargo rows

The town window's cargo section lists what the town produced and accepted last
month. We already track `cargoServedLastMonth` per town (T2), so this is a
presentation of existing state, not new simulation.

## 4. Deferred, documented

- **A real second 3D viewport.** Upstream's extra viewport renders the world
  again from a second camera. Doing that here means a second render target,
  a second scene traversal per frame and a second picking path — a renderer-level
  change. The minimap-based view keeps the independent-scroll/zoom behaviour and
  the two transfer buttons; the 3D rendering is the part deferred.
- **`WID_IC_NOTIFY`** (the "select industry on the smallmap" toggle) needs the
  smallmap to accept an industry-type highlight set; the smallmap has an industry
  mode already (pU) but no per-type selection.
- **NewGRF cargo suffixes** (`GetAllCargoSuffixes`) decorate the cargo labels
  with NewGRF-provided text; no NewGRF cargo here yet (P1/P2).
- **Chain navigation by click.** Upstream lets you click a neighbouring industry
  to re-centre the diagram on it. Ours renders the neighbours and the dropdown
  re-centres; click-through is a small follow-up rather than a fidelity gap.
