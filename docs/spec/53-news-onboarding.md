# 53 — News presentation + onboarding (U7)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
`src/news_type.h:29-47` (`NewsType`), `:50-62` (`AdviceType`),
`:77-83` (`NewsStyle`), `:87-93` (`NewsFlag`), `:99-103` (`NewsDisplay`),
`:108-127` (`NewsTypeData`),
`src/news_func.h:18-53` (the `Add*NewsItem` helpers that fix style per source),
`src/news_gui.cpp:300-316` (`_news_window_layout` / `GetNewsWindowLayout`),
`:322-342` (`_news_type_data` — the per-type max age),
`:760-782` (the status-bar / ticker / newspaper dispatch),
`:784-820` (`MoveToNextNewsItem`).

Onboarding has no upstream equivalent — OpenTTD ships a tutorial *scenario*, not
an in-game hint layer. §4 is our design; §5 records what that means.

---

## 1. `NewsStyle` (`news_type.h:77-83`)

Five window layouts (`news_gui.cpp:303-309`):

```
Thin     0   newspaper with a headline and a viewport
Small    1   information window: text + viewport
Normal   2   newspaper, text only
Vehicle  3   vehicle news (a new engine is available)
Company  4   newspaper with a company face
```

The style is **not** a property of the news type — it is fixed by the *helper*
that raises the item (`news_func.h:18-53`):

| helper | style | used for |
|---|---|---|
| `AddVehicleNewsItem` (`:32`) | `Thin` | vehicle events with a viewport |
| `AddTileNewsItem` (`:47`) | `Thin` | tile events (accidents, acceptance changes) |
| `AddIndustryNewsItem` (`:52`) | `Thin` | industry open/close/production |
| `AddVehicleAdviceNewsItem` (`:42`) | `Small` | the advice messages |
| `AddCompanyNewsItem` (`:22`) | `Company` | new company / bankruptcy |
| bare `AddNewsItem` | `Normal` | economy, subsidies, currency |
| `engine.cpp:1126` | `Vehicle` | a new engine is available |

`styleFor` reproduces that mapping from our `NewsType`, since our news items
record the type rather than the call site.

**Flags** (`news_type.h:87-93`): `InColour`, `NoTransparency`, `Shaded`,
`VehicleParam0`. The tile/industry/vehicle helpers all set
`{NoTransparency, Shaded}`; advice sets `{InColour, VehicleParam0}`. We keep the
first two (they change how the item is drawn) and drop `VehicleParam0`, which
exists for upstream's autoreplace string-parameter rewriting.

## 2. Per-type age + display (`news_gui.cpp:322-342`, `news_type.h:99-103`)

`_news_type_data` gives each type a **maximum age in days**, after which the item
stops being shown:

```
arrival_player 60   arrival_other 60   accident 90   accident_other 90
company_info   60   open          90   close        90   economy        30
production_player 30  production_other 30  production_nobody 30
advice        150   new_vehicles  30   acceptance   90   subsidies     180
general        60
```

Each type also has a per-player display setting (`NewsDisplay`):

```
Off      0   only a reminder in the status bar
Summary  1   the status-bar ticker
Full     2   the newspaper window
```

The dispatch (`:768-780`, `:800-817`) is: `Off` → set the status-bar reminder and
stop; `Summary` → show the ticker; `Full` → show the newspaper. `newsDisplay`
holds the per-type settings, defaulting to `Full` as upstream does, and persists
to `localStorage` (it is a client preference, never sim state).

## 3. Ticker (`news_gui.cpp:774`)

`ShowTicker` scrolls the headline across the status bar. Ours reuses the status
bar `toolbar.ts` already owns: an item enters, holds, and leaves on a fixed
schedule the render loop advances. `tickerProgress` is that timeline, pure:

```
scroll in   0.0 .. 0.25   x from  +width to 0
hold        0.25 .. 0.75  x = 0
scroll out  0.75 .. 1.0   x from 0 to -width
```

expressed as a fraction of the item's total on-screen duration.

## 4. Onboarding (no upstream equivalent)

An **empty state** is a hint shown when the player has nothing of a kind yet:
no track, no station, no vehicle, no money coming in. Each hint has an id, a
trigger predicate over a small game snapshot, a message and the command or window
that acts on it. A hint is shown at most once and dismissal persists in
`localStorage['ottd.onboarding']`.

The rules (in priority order — the first matching hint is the one shown):

1. no rail track → "Build a track between two industries"
2. track but no station → "Add a station at each end"
3. stations but no depot → "Build a depot to buy vehicles"
4. depot but no vehicle → "Buy a train"
5. vehicle but no orders → "Give it orders: load here, unload there"
6. everything, but no income last quarter → "Check the finances graph"

Priority order matters and is the property the oracle pins: a player with track
but no station must see hint 2 and not hint 1, even though both predicates
involve the same absence of progress.

## 5. Deferred, documented

- **The newspaper *look*.** Upstream's `Thin`/`Normal`/`Company` styles are
  literal newspaper graphics with a masthead and a company face sprite. Ours
  render as the five distinct pix window layouts the styles imply (headline +
  viewport row, text-only, engine preview, face placeholder), not as scanned
  newsprint — the art is a base-set sprite set we do not decode into windows.
- **`AdviceType` de-duplication.** Upstream removes a superseded advice item when
  the same `AdviceType` fires for the same vehicle (`news_type.h:50-62`). Our
  news manager has no per-vehicle advice channel yet; the type is recorded so
  the de-dup can be added when advice messages are raised in bulk.
- **News sounds.** `_news_type_data` carries a `SoundFx` per type; our audio
  layer exists (P17) but the news path never raised sounds, and wiring them is a
  separate pass.
- **The tutorial.** Roadmap P4 is a built-in tutorial over the GS host (P3). U7's
  hints are the empty-state layer that card calls out, not the scripted tutorial.
