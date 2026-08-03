/**
 * H1 (Roadmap v5): the game's window registry.
 *
 * Every `__open*` opener `src/app/main.ts` used to assign onto `window` inline
 * lives here, unchanged in behaviour. They are declared as one record so the
 * set is enumerable — main.ts installs it on `window` for the QA drivers, and
 * the structural test asserts every registry key is reachable.
 *
 * Openers refer to each other through the registry itself (`R.__openOrders`)
 * rather than through `window`, so the set is self-contained and testable
 * without a DOM global. main.ts still publishes it on `window` for the CDP QA
 * drivers, which address these by name.
 */

import { DAY_TICKS } from '../../sim';
import { openErrorWindow } from '../../ui/pix/dialog';
import { openLandInfo } from '../../ui/pix/window_landinfo';
import { openStationView } from '../../ui/pix/window_stationview';
import { openListWindow } from '../../ui/pix/window_list';
import { openDepotWindow, type DepotAction } from '../../ui/pix/window_depot';
import {
  countInfrastructure, infrastructureRows, infrastructureLines,
} from '../../sim/infrastructure';
import { depotButtons, type DepotVehicle } from '../../ui/depot_model';
import { refitOptions, refitOptionLine, refitInfoLine } from '../../ui/refit_pane';
import {
  groupLines, groupLineAt, groupButtons, groupInfoLine, toggleFolded,
  type GroupLine, type GroupRow, type GroupButtons,
} from '../../ui/group_list';
import {
  REPLACE_SORT_NAMES, ReplaceSort, leftMatrixRows, replaceButtons, replaceInfoLine,
  replacementCandidates, rightMatrixRows, sortReplaceEngines, type ReplaceEngine,
} from '../../ui/autoreplace_pane';
import { ALL_GROUP, DEFAULT_GROUP, GroupFlag } from '../../sim/groups';
import { checkAutoreplaceValidity, type RenewEngine } from '../../sim/autoreplace';
import {
  refitMask, refitCost, refitCostFactor,
  serviceIntervalClamped, DEF_SERVINT_DAYS,
} from '../../sim/vehicle_manage';
import { TrainState } from '../../sim/train';
import {
  RailVehType, PR_BUILD_VEHICLE_TRAIN, PR_BUILD_VEHICLE_WAGON, engineRunningCost,
} from '../../sim/data/rail_engines';
import { catchmentTiles, toggleCatchment } from '../../ui/catchment';
// R7 (spec 106 §10): the local-authority zone overlay.
import { authorityZoneTiles, toggleZone } from '../../ui/authority_zone';
import { getHouseTownId } from '../../sim/town';
// R7 (spec 106 §3): the produced/transported series pair both graphs draw.
import { cargoHistorySeries, historyXLabels } from '../../ui/cargo_history';
// R7 (spec 106 §8): the vehicle-list manage dropdown.
import {
  manageItems, manageCommands, ManageAction, type ManageVehicle,
} from '../../ui/vehicle_manage_actions';
// R7 (spec 106 §11): the waypoint view window.
import { openWaypointView } from '../../ui/pix/window_waypointview';
// R7 (spec 106 §4): the part-level depot matrix + its drag-and-drop.
import {
  depotDragMove, depotPartRows, depotPartLines, depotContents, type DepotPart,
} from '../../ui/depot_model';
import {
  buildVehicleList, vehicleListLines, vehicleAtLine, VehicleSort, VehicleGroupBy,
  VEHICLE_SORT_NAMES, type VehicleRow, type VehicleListSection,
} from '../../ui/vehicle_list_sort';
import { openOrders } from '../../ui/pix/window_orders';
import { orderLines } from '../../ui/order_format';
import { openVehicleDetails } from '../../ui/pix/window_vehicledetails';
import {
  serviceIntervalLine, nextServiceInterval,
  vehicleDetailLines, simpleVehicleDetailLines,
  TrainDetailTab, TRAIN_DETAIL_TAB_NAMES, trainDetailTabLines, type ConsistPart,
} from '../../ui/vehicle_details';
import { newsHistoryRows, newsItemText, type NewsHistoryItem } from '../../ui/news_history';
import { openIndustryView } from '../../ui/pix/window_industryview';
import { openCompanyStats } from '../../ui/pix/window_companystats';
import { openGraph } from '../../ui/pix/window_graph';
import { openTownAuthority } from '../../ui/pix/window_townauthority';
import { str } from '../../ui/lang/strings'; // H4 (spec 78): the string table
import type { WindowContext } from './context';

/** Every opener in the registry takes an optional entity id. */
export type Opener = (a?: number) => void;
export type WindowRegistry = Record<string, Opener>;

/** The toolbars main.ts owns (they close over the tool FSM), injected here. */
export interface ToolbarOpeners {
  openLand: () => void;
  openSmallmapWindow: () => void;
  openRail: () => void;
  openRoad: () => void;
  openWater: () => void;
  openAir: () => void;
  openEditor: () => void;
}

export function createWindowRegistry(
  ctx: WindowContext,
  toolbars: ToolbarOpeners,
): WindowRegistry {
  const { sim, map, pixMgr, openOnce, submitCmd, cam, catchmentOverlay, rename } = ctx;
  const {
    openLand, openSmallmapWindow, openRail, openRoad, openWater, openAir, openEditor,
  } = toolbars;
  // Forward reference: openers call each other through the finished registry.
  const R: WindowRegistry = {};

  /**
   * R7 (spec 106 §10): towns whose authority zone is painted (`show_zone`).
   *
   * A *set*, not a single id like the station catchment: upstream's `show_zone`
   * is a per-town flag and several towns can be lit at once (town_gui.cpp:
   * 281-291 maintains a kdtree of them, not one global).
   */
  let zoneTowns: ReadonlySet<number> = new Set();

  const openVehDetails = (kind: 'train' | 'road' | 'ship' | 'aircraft', id?: number): void => {
    const s = sim.state;
    if (kind === 'train') {
      const trainOf = () => typeof id === 'number'
        ? s.trainManager.trains.get(id) : [...s.trainManager.trains.values()][0];
      const t0 = trainOf();
      const title = t0 ? `Train #${t0.id}` : 'Vehicle';
      // Q6 (spec 97 §6): the train detail tabs (`WID_VD_DETAILS_*`). A train
      // is the only vehicle type with them, because it is the only one with a
      // consist — the other three show their details flat.
      let detailTab = TrainDetailTab.CargoCarried;
      const consistParts = (): ConsistPart[] => {
        const t = trainOf();
        if (!t) return [];
        const priceOf = (base: number): number => s.prices.computeBase(base);
        return t.parts.map((p) => ({
          name: p.spec.name,
          ageDays: s.tick - t.buildTick,
          runningCost: engineRunningCost(p.spec, priceOf),
          cargo: p.refitCargo ?? p.spec.cargo,
          capacity: p.spec.capacity,
          carried: t.cargo
            .filter((c) => c.type === (p.refitCargo ?? p.spec.cargo))
            .reduce((n, c) => n + c.amount, 0),
        }));
      };

      const provider = (): string[] => {
        const t = trainOf();
        if (!t) return [];
        const capMap = new Map<string, number>();
        for (const p of t.parts) {
          if (p.spec.cargo && p.spec.capacity > 0) {
            capMap.set(p.spec.cargo, (capMap.get(p.spec.cargo) ?? 0) + p.spec.capacity);
          }
        }
        const priceOf = (base: number): number => s.prices.computeBase(base);
        const runningCost = t.parts.reduce((sum, p) => sum + engineRunningCost(p.spec, priceOf), 0);
        return vehicleDetailLines({
          ageYears: Math.floor((s.tick - t.buildTick) / (DAY_TICKS * 365)),
          maxAgeYears: t.parts[0]?.spec.baseLife ?? 0,
          runningCost,
          maxSpeed: t.cache.maxSpeed === 0xffff ? 0 : t.cache.maxSpeed,
          weight: t.cache.weight,
          power: t.cache.power,
          profitThisYear: t.profitThisYear,
          profitLastYear: t.profitLastYear,
          reliability: t.breakdown ? Math.trunc((t.breakdown.reliability * 100) / 0xffff) : 100,
          breakdownsSince: t.breakdown?.breakdownsSinceService ?? 0,
          capacities: [...capMap.entries()].map(([cargo, amount]) => ({ cargo, amount })),
        }).concat(
          // pU (GAP_SCREENS row 2): the servicing-interval readout
          // (WID_VD_SERVICING_INTERVAL, vehicle_gui.cpp:2519).
          serviceIntervalLine(
            t.servintIsCustom ? t.serviceInterval : DEF_SERVINT_DAYS.train,
            t.servintIsCustom,
            t.servintIsPercent,
          ),
        ).concat(
          // Q6: the selected tab's rows, under the summary.
          '',
          `— ${TRAIN_DETAIL_TAB_NAMES[detailTab]} —`,
          ...trainDetailTabLines(consistParts(), detailTab),
        );
      };
      // pU: the ± servicing-interval arrows (WID_VD_INCREASE/DECREASE_SERVICING_
      // INTERVAL, :2711) — step +/-10, clamped, posted as a custom interval via
      // the pV vehicle_service_int command.
      const nudgeServint = (up: boolean): void => {
        const t = trainOf();
        if (!t) return;
        const cur = t.servintIsCustom ? t.serviceInterval : DEF_SERVINT_DAYS.train;
        const next = nextServiceInterval(cur, up, t.servintIsPercent, false, serviceIntervalClamped);
        if (next === null) return;
        submitCmd('vehicle_service_int', {
          kind: 'train', id: t.id, interval: next, custom: 1, percent: t.servintIsPercent ? 1 : 0,
        });
      };
      const actions = t0
        ? [
            // Q6: one button per tab, projecting the same consist.
            ...TRAIN_DETAIL_TAB_NAMES.map((name, i) => ({
              text: name,
              onClick: (): void => { detailTab = i as TrainDetailTab; },
            })),
            { text: 'Orders', onClick: (): void => R['__openOrders']!(t0.id) },
            { text: 'Start/Stop', onClick: (): void => submitCmd('vehicle_start_stop', { train: t0.id }) },
            { text: 'Depot', onClick: (): void => submitCmd('vehicle_send_to_depot', { train: t0.id }) },
            { text: 'Clone', onClick: (): void => submitCmd('vehicle_clone', { train: t0.id }) },
            { text: 'Serv -', onClick: (): void => nudgeServint(false) },
            { text: 'Serv +', onClick: (): void => nudgeServint(true) },
          ]
        : [];
      openOnce(`vehdetails:train:${t0?.id ?? '-'}`, () => openVehicleDetails(pixMgr, title, provider, actions));
      return;
    }
    if (typeof id !== 'number') return;
    if (kind === 'road') {
      const get = () => s.roadVehicles.vehicles.get(id);
      if (!get()) return;
      const provider = (): string[] => {
        const v = get();
        if (!v) return [];
        return simpleVehicleDetailLines({
          kind: 'Road', name: v.spec.name ?? String(v.spec.id), state: v.state,
          maxSpeed: v.spec.maxSpeed, speedUnit: 'km/h (½-units)', loaded: v.cargoAmount,
          stops: v.stops.length, crashed: v.crashed,
          capacities: v.spec.capacity > 0 ? [{ cargo: v.spec.cargo, amount: v.spec.capacity }] : [],
        });
      };
      const actions = [
        { text: 'Start/Stop', onClick: (): void => submitCmd('vehicle_start_stop', { id, kind: 'road' }) },
        { text: 'Clone', onClick: (): void => submitCmd('vehicle_clone', { id, kind: 'road' }) },
      ];
      openOnce(`vehdetails:road:${id}`, () => openVehicleDetails(pixMgr, `Road #${id}`, provider, actions));
      return;
    }
    if (kind === 'ship') {
      const get = () => s.waterAir.ships.get(id);
      if (!get()) return;
      const provider = (): string[] => {
        const v = get();
        if (!v) return [];
        return simpleVehicleDetailLines({
          kind: 'Ship', name: v.spec.name ?? String(v.spec.id), state: v.state,
          maxSpeed: v.spec.maxSpeed, speedUnit: 'km/h', loaded: v.cargoAmount,
          stops: v.stops.length,
          capacities: v.spec.capacity > 0 ? [{ cargo: v.spec.cargo, amount: v.spec.capacity }] : [],
        });
      };
      const actions = [
        { text: 'Start/Stop', onClick: (): void => submitCmd('vehicle_start_stop', { id, kind: 'ship' }) },
      ];
      openOnce(`vehdetails:ship:${id}`, () => openVehicleDetails(pixMgr, `Ship #${id}`, provider, actions));
      return;
    }
    // aircraft
    const get = () => s.waterAir.aircraft.get(id);
    if (!get()) return;
    const provider = (): string[] => {
      const v = get();
      if (!v) return [];
      return simpleVehicleDetailLines({
        kind: 'Aircraft', name: v.spec.name ?? String(v.spec.id), state: v.state,
        maxSpeed: v.spec.maxSpeedUnits, speedUnit: 'units', loaded: v.paxAboard + v.mailAboard,
        stops: v.stops.length, crashed: v.crashed,
        capacities: [
          { cargo: 'passengers', amount: v.spec.passengerCapacity },
          { cargo: 'mail', amount: v.spec.mailCapacity },
        ],
      });
    };
    const actions = [
      { text: 'Start/Stop', onClick: (): void => submitCmd('vehicle_start_stop', { id, kind: 'air' }) },
    ];
    openOnce(`vehdetails:air:${id}`, () => openVehicleDetails(pixMgr, `Aircraft #${id}`, provider, actions));
  };

  // pD3: message/news history — a scrollable, live list over the news archive
  // (news_gui.cpp MessageHistoryWindow). A row click reopens that item's text.
  const openNewsHistory = (): void => {
    let items: NewsHistoryItem[] = [];
    const provider = (): string[] => {
      items = [...sim.state.news.items].reverse() as NewsHistoryItem[];
      return newsHistoryRows(items);
    };
    openOnce('news', () => openListWindow(pixMgr, provider, {
      title: str('STR_NEWS_HISTORY_CAPTION'),
      width: 340,
      visibleRows: 12,
      persistKey: 'news',
      onRowClick: (i): void => {
        const it = items[i];
        if (it) void openErrorWindow(pixMgr, newsItemText(it));
      },
    }));
  };

  Object.assign(R, {
    // H1: the news-history opener was a bare local main.ts's action map called
    // by name; it is a registry entry like the rest now.
    __openNewsHistory: openNewsHistory,
    __openLand: openLand,
    __openSmallmap: openSmallmapWindow, // U1
    __openRail: openRail,
    __openRoad: openRoad,
    __openWater: openWater,
    __openAir: openAir,
    __openEditor: openEditor,
    // UI5: Land Info window for a tile (defaults to the map centre).
    __openLandInfo: (tile?: number): void => {
      const t = typeof tile === 'number' ? tile : map.tileXY(map.sizeX >> 1, map.sizeY >> 1);
      const TYPE_NAME = ['Open land', 'Railway', 'Road', 'House', 'Trees', 'Station', 'Water', 'Void'];
      const type = map.getTileType(t);
      const owner = map.m1[t]! & 0x1f;
      const rows = [
        `Tile: ${t}  (${map.tileX(t)}, ${map.tileY(t)})`,
        `Type: ${TYPE_NAME[type] ?? '#' + type}`,
        `Height: ${map.tileHeight(t)}`,
        `Owner: ${owner === 0 ? 'town/none' : 'company ' + owner}` +
          (sim.state.land.isOwned(t) ? ` · land owned by co ${sim.state.land.ownerOf(t)}` : ''),
      ];
      openOnce('landinfo', () => openLandInfo(pixMgr, rows));
    },
    // UI3: Town Directory window (population / houses / growth / city).
    // UI-I1: provider re-reads the town manager each day-boundary refresh.
    // UI-I3 cont: scrollable list; a row click centres the viewport on the town.
    __openTownView: (): void => {
      let entries: { text: string; x: number; y: number; id: number }[] = [];
      const provider = (): string[] => {
        entries = [...sim.state.townManager.towns.values()]
          .sort((a, b) => b.population - a.population)
          .map((t) => ({
            text: (t.isCity ? '★ ' : '') + str(
              'STR_TOWN_DIRECTORY_ROW',
              t.name, t.population, t.numHouses,
              str(t.growing ? 'STR_TOWN_GROWING' : 'STR_TOWN_STABLE'),
            ),
            x: map.tileX(t.xy),
            y: map.tileY(t.xy),
            id: t.id,
          }));
        return entries.map((e) => e.text);
      };
      openOnce('townview', () => openListWindow(pixMgr, provider, {
        title: str('STR_TOWN_DIRECTORY_CAPTION'),
        width: 300,
        visibleRows: 12,
        persistKey: 'townview',
        // Row click: centre the viewport + open the town's local-authority window.
        onRowClick: (i): void => {
          const e = entries[i];
          if (e) { cam.centerOn(e.x, e.y); R['__openTownAuthority']!(e.id); }
        },
      }));
    },
    // UI3 cont: per-town local-authority window (rating + fund/advertise/bribe).
    __openTownAuthority: (id?: number): void => {
      const townOf = () => typeof id === 'number'
        ? sim.state.townManager.towns.get(id)
        : [...sim.state.townManager.towns.values()][0];
      const t0 = townOf();
      if (!t0) return;
      const title = `${t0.name}`;
      const provider = (): string[] => {
        const t = townOf();
        if (!t) return [];
        const rating = sim.state.townManager.getRating(t, 1);
        const bars = Math.max(0, Math.min(10, Math.round(((rating + 1000) / 2000) * 10)));
        // H4 (spec 78): "1 house" vs "2 houses" comes from the pack's plural
        // form, not from an English `s`.
        return [
          str('STR_TOWN_VIEW_POPULATION', t.population, t.numHouses),
          `${str('STR_TOWN_VIEW_LOCAL_AUTHORITY', rating)}  [${'█'.repeat(bars)}${'·'.repeat(10 - bars)}]`,
          str(t.growing ? 'STR_TOWN_GROWING' : 'STR_TOWN_STABLE'),
        ];
      };
      // TownAction ids: AdvertiseSmall 0 / Medium 1 / Large 2 / FundBuildings 5 /
      // BuyRights 6 / Bribe 7 (town_authority.ts).
      const act = (action: number): void => submitCmd('town_action', { town: t0.id, action });
      const actions = [
        { text: 'Advertise S', onClick: (): void => act(0) },
        { text: 'Advertise M', onClick: (): void => act(1) },
        { text: 'Advertise L', onClick: (): void => act(2) },
        { text: 'Fund builds', onClick: (): void => act(5) },
        { text: 'Buy rights', onClick: (): void => act(6) },
        { text: 'Bribe', onClick: (): void => act(7) },
        // Q6 (spec 97 §4): town_gui.cpp:491's rename button — K2's
        // `rename_town` has had no way to reach it.
        {
          text: 'Rename',
          onClick: (): void => {
            const t = townOf();
            if (t) rename('town', t.name, { town: t.id });
          },
        },
        // R7 (spec 106 §10): `WID_TA_ZONE_BUTTON` (town_gui.cpp:141,281-291) —
        // paint the town's local-authority area. Reuses the catchment overlay
        // mesh: same translucent-quads-on-terrain job, different tile set.
        {
          text: str('STR_LOCAL_AUTHORITY_ZONE'),
          onClick: (): void => {
            const t = townOf();
            if (!t) return;
            zoneTowns = toggleZone(zoneTowns, t.id);
            if (!zoneTowns.has(t.id)) { catchmentOverlay.clear(); return; }
            catchmentOverlay.show(authorityZoneTiles(
              { id: t.id, tile: t.xy },
              {
                towns: [...sim.state.townManager.towns.values()]
                  .map((x) => ({ id: x.id, tile: x.xy })),
                mapW: map.sizeX,
                mapH: map.sizeY,
                tileX: (tt) => map.tileX(tt),
                tileY: (tt) => map.tileY(tt),
                tileXY: (x, y) => map.tileXY(x, y),
                isHouseOf: (tt, townId) => map.getTileType(tt) === 3
                  && getHouseTownId(map, tt) === townId,
              },
            ));
          },
        },
      ];
      openOnce(`townauth:${t0.id}`, () => openTownAuthority(pixMgr, title, provider, actions));
    },
    // UI3 cont: Station directory — every station, click a row to open its view.
    __openStationList: (): void => {
      let entries: { text: string; id: number; x: number; y: number }[] = [];
      const provider = (): string[] => {
        entries = [...sim.state.stationManager.stations.values()].map((st) => {
          const waiting = [...st.goods.values()].reduce((a, g) => a + g.waiting, 0);
          return {
            text: str('STR_STATION_LIST_ROW', st.id, waiting),
            id: st.id,
            x: map.tileX(st.signTile),
            y: map.tileY(st.signTile),
          };
        });
        return entries.map((e) => e.text);
      };
      openOnce('stationlist', () => openListWindow(pixMgr, provider, {
        title: 'Stations',
        width: 260,
        visibleRows: 12,
        persistKey: 'stationlist',
        onRowClick: (i): void => {
          const e = entries[i];
          if (e) { cam.centerOn(e.x, e.y); R['__openStationView']!(e.id); }
        },
      }));
    },
    // UI3: Station view (waiting cargo + rating per cargo). Defaults to first station.
    __openStationView: (sid?: number): void => {
      const stationOf = () => typeof sid === 'number'
        ? sim.state.stationManager.stations.get(sid)
        : [...sim.state.stationManager.stations.values()][0];
      const st0 = stationOf();
      const title = st0 ? str('STR_STATION_VIEW_CAPTION', st0.id) : 'Station';
      // R7 (spec 106 §6): `WID_SV_ACCEPTS_RATINGS` (station_gui.cpp:839,
      // :1979-1993) — one panel showing *either* what the station accepts or
      // its per-cargo ratings, never both.
      let showRatings = false;
      const provider = (): string[] => {
        const st = stationOf();
        if (!st) return [];
        if (showRatings) {
          return [...st.goods.entries()]
            .filter(([, g]) => g.hasRating)
            .map(([cargo, g]) => str(
              'STR_STATION_VIEW_WAITING',
              cargo, g.waiting, Math.round((g.rating / 255) * 100),
            ));
        }
        // The accepts side: the cargoes the station's catchment supplies it
        // with, which is the list a player checks before building.
        const accepted = [...st.goods.entries()].filter(([, g]) => g.waiting > 0);
        if (accepted.length === 0) return [str('STR_STATION_VIEW_ACCEPTS'), '(nothing waiting)'];
        return [
          str('STR_STATION_VIEW_ACCEPTS'),
          ...accepted.map(([cargo, g]) => `${cargo}: ${g.waiting}`),
        ];
      };
      // pU (GAP_SCREENS row 1): the catchment toggle. At most one station is
      // highlighted at a time and re-clicking clears it (station_gui.cpp:1435).
      const actions = st0
        ? [{
            text: str('STR_STATION_CATCHMENT'),
            onClick: (): void => {
              const st = stationOf();
              if (!st) return;
              ctx.setHighlightStation(toggleCatchment(ctx.highlightStation(), st.id));
              if (ctx.highlightStation() === null) { catchmentOverlay.clear(); return; }
              catchmentOverlay.show(catchmentTiles(
                { id: st.id, tiles: st.platformTiles, radius: st.catchmentRadius },
                map.sizeX, map.sizeY,
                (t) => map.tileX(t), (t) => map.tileY(t),
                (x, y) => map.tileXY(x, y),
              ));
            },
          },
          // Q6 (spec 97 §4, §6): rename — station_gui.cpp:1995's WID_SV_RENAME,
          // which K2's `rename_station` command has had no button for since it
          // shipped. And close-airport over K1's `open_close_airport`, whose
          // per-station `airportClosed` flag has been saved since v12 with
          // nothing able to set it.
          {
            text: 'Rename',
            onClick: (): void => {
              const st = stationOf();
              if (!st) return;
              rename('station', st.name ?? '', { station: st.id });
            },
          },
          {
            text: 'Close airport',
            onClick: (): void => {
              const st = stationOf();
              if (!st) return;
              submitCmd('open_close_airport', { id: st.id });
            },
          },
          // R7 (spec 106 §6): the accepts/ratings flip. The label names what
          // the click will *show*, not what is showing — upstream flips caption
          // and panel together (station_gui.cpp:1979-1993).
          {
            text: showRatings
              ? str('STR_STATION_VIEW_ACCEPTS')
              : str('STR_STATION_VIEW_RATINGS'),
            onClick: (): void => { showRatings = !showRatings; },
          },
          // R7: the four per-vehicle-type list buttons (`WID_SV_TRAINS` etc.).
          // They open the fleet list filtered to that type — upstream also
          // filters to this station, which our vehicle list cannot express yet,
          // so the type filter is what they carry.
          ...(['Trains', 'Road', 'Ships', 'Planes'] as const).map((label, i) => ({
            text: label,
            onClick: (): void => R['__openFleet']!(i),
          }))]
        : [];
      openOnce(`stationview:${st0?.id ?? '-'}`, () => openStationView(pixMgr, title, provider, actions));
    },
    // pW (GAP_SCREENS row 9): company infrastructure window — per-kind piece
    // counts with upstream's monthly maintenance formulas (spec 36 §2). The
    // counts are derived read-only from the map, so the hash is untouched.
    __openInfrastructure: (): void => {
      const provider = (): string[] => infrastructureLines(
        infrastructureRows(
          countInfrastructure(sim.state.map),
          (base) => sim.state.prices.computeBase(base, 'running'),
        ),
      );
      openOnce('infrastructure', () => openListWindow(pixMgr, provider, {
        title: 'Company Infrastructure',
        width: 300,
        visibleRows: 14,
        persistKey: 'infrastructure',
      }));
    },
    // pW (GAP_SCREENS row 6): depot window — the vehicles a depot holds plus the
    // sell / sell-all / start-all / stop-all / clone actions (WID_D_*, spec 36
    // §1). Every action enqueues an existing command.
    __openDepots: (tile?: number): void => {
      const s = sim.state;
      // Default to the first rail depot that holds something, else any depot.
      const depotTile = tile ?? [...s.trainManager.trains.values()]
        .find((t) => t.state === TrainState.InDepot)?.depotTile;
      if (depotTile === undefined) {
        openOnce('depot:none', () => openListWindow(pixMgr, () => ['(no depot with vehicles)'], {
          title: 'Depot', width: 260, visibleRows: 3,
        }));
        return;
      }
      let selected: number | null = null;
      const held = (): DepotVehicle[] => [...s.trainManager.trains.values()]
        .filter((t) => t.depotTile === depotTile)
        .map((t) => ({
          id: t.id,
          text: `Train #${t.id}${t.name ? ` "${t.name}"` : ''} · ${t.parts.length} cars`,
          inDepot: t.state === TrainState.InDepot,
          stopped: t.state === TrainState.InDepot || t.state === TrainState.Stopped,
        }));
      /**
       * R7 (spec 106 §4): the matrix at upstream's granularity — one row per
       * *part*, not per consist. Sell-chain and drag-reorder only mean anything
       * at this level.
       */
      const partRows = (): DepotPart[] => depotPartRows(
        [...s.trainManager.trains.values()]
          .filter((t) => t.depotTile === depotTile)
          .map((t) => ({
            id: t.id,
            label: `Train #${t.id}${t.name ? ` "${t.name}"` : ''}`,
            inDepot: t.state === TrainState.InDepot,
            parts: t.parts.map((p) => ({ name: p.spec.name })),
          })),
      );
      /** The selected *part*, or null. */
      const selPart = (): DepotPart | null =>
        selected === null ? null : partRows()[selected] ?? null;
      const sel = (): DepotVehicle | null => {
        const p = selPart();
        if (!p) return null;
        return depotContents(held()).find((v) => v.id === p.trainId) ?? null;
      };
      const btns = (): ReturnType<typeof depotButtons> =>
        depotButtons(held(), selPart() ? 0 : null);
      const actions = [
        // Sell one part (`WID_D_SELL`, depot_gui.cpp:1099-1110) — not the whole
        // consist, which is what "sell all" is for.
        { text: 'Sell', enabled: () => btns().sell,
          onClick: (): void => {
            const p = selPart();
            if (p) submitCmd('sell_rail_vehicle', { train: p.trainId, index: p.index, chain: 0 });
            selected = null;
          } },
        // R7: `WID_D_SELL_CHAIN` — this part and everything behind it (:1109).
        { text: str('STR_BUTTON_SELL_CHAIN'), enabled: () => btns().sellChain,
          onClick: (): void => {
            const p = selPart();
            if (p) submitCmd('sell_rail_vehicle', { train: p.trainId, index: p.index, chain: 1 });
            selected = null;
          } },
        { text: 'Sell all', enabled: () => btns().sellAll,
          onClick: (): void => { submitCmd('depot_sell_all', { kind: 'train', tile: depotTile }); selected = null; } },
        { text: 'Clone', enabled: () => btns().clone,
          onClick: (): void => { const v = sel(); if (v) submitCmd('vehicle_clone', { kind: 'train', id: v.id }); } },
        { text: 'Start all', enabled: () => btns().startAll,
          onClick: (): void => submitCmd('vehicle_mass_start_stop', { kind: 'train', start: 1, tile: depotTile }) },
        { text: 'Stop all', enabled: () => btns().stopAll,
          onClick: (): void => submitCmd('vehicle_mass_start_stop', { kind: 'train', start: 0, tile: depotTile }) },
        { text: 'Refit', enabled: () => btns().sell,
          onClick: (): void => { const v = sel(); if (v) R['__openRefit']!(v.id); } },
        // Q6 (spec 97 §6): the two depot buttons upstream has and we did not.
        // `depotButtons` has reported `rename` since pW with nothing to open —
        // the dialog exists now (spec 97 §4).
        { text: 'Rename', enabled: () => btns().rename,
          onClick: (): void => {
            const v = sel();
            if (!v) return;
            const t = sim.state.trainManager.trains.get(v.id);
            rename('vehicle', t?.name ?? '', { kind: 'train', id: v.id });
          } },
        { text: 'Replace', enabled: () => true,
          onClick: (): void => R['__openAutoreplace']!() },
      ];
      openOnce(`depot:${depotTile}`, () => openDepotWindow(
        pixMgr,
        `Depot @ ${map.tileX(depotTile)},${map.tileY(depotTile)}`,
        () => depotPartLines(partRows()),
        actions,
        (row) => { selected = selected === row ? null : row; },
        `depot:${depotTile}`,
        // R7 (spec 106 §4): drag a part onto another to reorder the consist
        // (`OnDragDrop` → `TrainDepotMoveVehicle`, depot_gui.cpp:1070).
        // Dragging across two consists in the same depot joins them, which is
        // what `moveRailVehicle` already does when src and dst differ.
        (fromRow, toRow): void => {
          const mv = depotDragMove(partRows(), fromRow, toRow);
          if (!mv) return;
          submitCmd('move_rail_vehicle', {
            srcTrain: mv.srcTrain,
            srcIndex: mv.srcIndex,
            dstTrain: mv.dstTrain,
            dstIndex: mv.dstIndex,
            moveChain: 0,
          });
          selected = null;
        },
      ));
    },
    // pW (GAP_SCREENS row 10): vehicle refit pane — one row per cargo in the
    // consist's refit mask with the query-cost capacity/price preview, and a
    // REFIT button that posts the pV vehicle_refit command (spec 36 §3).
    __openRefit: (id?: number): void => {
      const s = sim.state;
      const trainOf = () => typeof id === 'number'
        ? s.trainManager.trains.get(id) : [...s.trainManager.trains.values()][0];
      const t0 = trainOf();
      if (!t0) return;
      let selected = 0;
      const options = (): ReturnType<typeof refitOptions> => {
        const t = trainOf();
        if (!t) return [];
        // The consist's refittable part decides the mask + capacity.
        const part = t.parts.find((p) => p.spec.capacity > 0);
        if (!part) return [];
        const isWagon = part.spec.vehType === RailVehType.Wagon;
        const mask = refitMask(isWagon
          ? { kind: 'wagonOrRoad', defaultCargo: part.spec.cargo ?? '' }
          : { kind: 'trainEngine' });
        const current = part.refitCargo ?? part.spec.cargo;
        const base = s.prices.computeBase(
          isWagon ? PR_BUILD_VEHICLE_WAGON : PR_BUILD_VEHICLE_TRAIN,
        );
        return refitOptions(
          mask,
          current,
          () => t.parts.reduce((n, p) => n + p.spec.capacity, 0),
          // refit_cost is 0 on the stock roster, so this previews 0 — but it is
          // the same pipeline the command applies, so it can never disagree.
          (cargo) => refitCost(base, refitCostFactor(0, current, cargo), true),
        );
      };
      const provider = (): string[] => {
        const opts = options();
        if (opts.length === 0) return ['(nothing refittable in this consist)'];
        if (selected >= opts.length) selected = 0;
        return [
          ...opts.map((o, i) => `${i === selected ? '>' : ' '}${refitOptionLine(o)}`),
          '',
          refitInfoLine(opts[selected] ?? null),
        ];
      };
      const actions = [
        { text: 'Refit', onClick: (): void => {
          const o = options()[selected];
          if (o) submitCmd('vehicle_refit', { kind: 'train', id: t0.id, cargo: o.cargo });
        } },
      ];
      openOnce(`refit:${t0.id}`, () => openVehicleDetails(
        pixMgr, `Refit — Train #${t0.id}`, provider, actions,
      ));
    },
    // pZ (spec 37 §3): the group tree pane — the two pseudo-group entries, the
    // real groups depth-first with indent + recursive counts, and the create /
    // delete / rename / protection buttons over the pX commands.
    __openGroups: (): void => {
      const s = sim.state;
      let selected: GroupLine | null = null;
      let folded = new Set<number>();
      let renameSeq = 1;

      const rows = (): GroupRow[] => s.groups.listOf('train').map((g) => ({
        id: g.id,
        name: s.groups.displayName(g.id),
        parent: g.parent,
        vehicleCount: s.groups.numVehicles(g.id, 'train'),
        protected: s.groups.hasFlag(g.id, GroupFlag.ReplaceProtection),
        folded: folded.has(g.id),
      }));
      const lines = (): GroupLine[] => groupLines(rows(), {
        all: s.groups.numVehicles(ALL_GROUP, 'train'),
        ungrouped: s.groups.numVehicles(DEFAULT_GROUP, 'train'),
      });
      const selCount = (): number =>
        selected === null ? 0 : s.groups.numVehicles(selected.id, 'train');
      const btns = (): GroupButtons => groupButtons(selected, selCount());

      const provider = (): string[] => {
        const ls = lines();
        // Keep the selection pointing at a group that still exists.
        if (selected && !selected.pseudo && !s.groups.groups.has(selected.id)) selected = null;
        return [
          ...ls.map((l) => `${selected && l.id === selected.id ? '>' : ' '}${l.text}`),
          '',
          groupInfoLine(selected, selected === null ? null : {
            vehicles: selCount(),
            profitLastYear: s.groups.profitLastYearMinAge(selected.id, 'train'),
          }),
        ];
      };
      const actions = [
        { text: 'New', enabled: () => btns().create,
          onClick: (): void => submitCmd('group_create', { kind: 'train' }) },
        { text: 'Delete', enabled: () => btns().delete,
          onClick: (): void => { if (selected) submitCmd('group_delete', { group: selected.id }); selected = null; } },
        { text: 'Rename', enabled: () => btns().rename,
          onClick: (): void => {
            if (selected) submitCmd('group_alter', { group: selected.id, mode: 'rename', name: `Group ${renameSeq++}` });
          } },
        { text: 'Protect', enabled: () => btns().protection,
          onClick: (): void => {
            if (!selected) return;
            const on = s.groups.hasFlag(selected.id, GroupFlag.ReplaceProtection);
            submitCmd('group_set_flag', { group: selected.id, flag: 'protection', value: on ? 0 : 1 });
          } },
        { text: 'Start all', enabled: () => btns().startAll,
          onClick: (): void => submitCmd('vehicle_mass_start_stop', { kind: 'train', start: 1 }) },
        { text: 'Stop all', enabled: () => btns().stopAll,
          onClick: (): void => submitCmd('vehicle_mass_start_stop', { kind: 'train', start: 0 }) },
      ];
      openOnce('groups', () => openDepotWindow(
        pixMgr, 'Vehicle Groups', provider, actions,
        (row) => {
          const l = groupLineAt(lines(), row);
          if (!l) return;
          // Ctrl-less re-click on a real group folds it, as upstream's tree does.
          if (selected && selected.id === l.id && !l.pseudo) folded = toggleFolded(folded, l.id);
          selected = l;
        },
      ));
    },
    // pZ (GAP_SCREENS row 18): the autoreplace window — the left matrix of
    // engines in service, the right matrix of legal replacements, the info tab
    // and START/STOP posting the pY `autoreplace_set` command (spec 38 §7).
    __openAutoreplace: (): void => {
      const s = sim.state;
      const tm = s.trainManager;
      let selLeft: ReplaceEngine | null = null;
      let selRight: ReplaceEngine | null = null;
      let sortBy = ReplaceSort.EngineName;
      let descending = false;
      let group = ALL_GROUP;

      const nameOf = (id: number): string => tm.roster[id]?.name ?? `#${id}`;
      const asEngine = (id: number): RenewEngine | null => {
        const sp = tm.roster[id];
        if (!sp) return null;
        return {
          id: sp.id, type: 'train', introDate: sp.introDate, railType: sp.railType,
          isWagon: sp.vehType === RailVehType.Wagon,
          refitMask: sp.cargo === null ? [] : [sp.cargo], defaultCargo: sp.cargo,
        };
      };
      const ruleFor = (id: number): { to: number; whenOld: boolean } | null => {
        const r = tm.renewList.replacementFor(
          id, group,
          (a, b) => s.groups.isInGroup(a, b),
          (g, f) => s.groups.hasFlag(g, f),
          (g) => s.groups.groups.has(g),
        );
        return r.to === null ? null : { to: r.to, whenOld: r.replaceWhenOld };
      };

      // WID_RV_LEFT_MATRIX: the engines the company actually operates.
      const inService = (): ReplaceEngine[] => {
        const counts = new Map<number, number>();
        for (const t of tm.trains.values()) {
          for (const p of t.parts) counts.set(p.spec.id, (counts.get(p.spec.id) ?? 0) + 1);
        }
        return [...counts.entries()].map(([id, count]) => ({
          id, name: nameOf(id), count, replacedBy: ruleFor(id)?.to ?? null,
        }));
      };
      const left = (): ReplaceEngine[] => sortReplaceEngines(
        inService(), sortBy, descending, (id) => tm.roster[id]?.introDate ?? 0,
      );
      // WID_RV_RIGHT_MATRIX: only engines a rule could legally point at.
      const right = (): ReplaceEngine[] => sortReplaceEngines(
        replacementCandidates(
          tm.roster.map((sp) => ({ id: sp.id, name: sp.name })),
          selLeft,
          (fromId, toId) => {
            const a = asEngine(fromId); const b = asEngine(toId);
            return a !== null && b !== null && checkAutoreplaceValidity(a, b, tm.dateDays);
          },
        ),
        sortBy, descending, (id) => tm.roster[id]?.introDate ?? 0,
      );

      const provider = (): string[] => {
        const l = left(); const r = right();
        const btns = replaceButtons(
          selLeft, selRight,
          selLeft !== null && ruleFor(selLeft.id) !== null,
          selRight !== null && ruleFor(selRight.id) !== null,
        );
        return [
          'In service:',
          ...leftMatrixRows(l, nameOf).map((t, i) =>
            `${selLeft && l[i]?.id === selLeft.id ? '>' : ' '}${t}`),
          '',
          'Replace with:',
          ...rightMatrixRows(r).map((t, i) =>
            `${selRight && r[i]?.id === selRight.id ? '>' : ' '}${t}`),
          '',
          replaceInfoLine(selLeft, selLeft === null ? null : ruleFor(selLeft.id), nameOf),
          `Sort: ${REPLACE_SORT_NAMES[sortBy]} ${descending ? '▼' : '▲'}` +
            ` · ${btns.start ? 'START ready' : 'START off'} · ${btns.stop ? 'STOP ready' : 'STOP off'}`,
        ];
      };

      const actions: DepotAction[] = [
        { text: 'Start', enabled: () => replaceButtons(
            selLeft, selRight, false, selRight !== null && ruleFor(selRight.id) !== null).start,
          onClick: (): void => {
            if (selLeft && selRight) {
              submitCmd('autoreplace_set', { from: selLeft.id, to: selRight.id, group });
            }
          } },
        { text: 'When old', enabled: () => replaceButtons(
            selLeft, selRight, false, selRight !== null && ruleFor(selRight.id) !== null).start,
          onClick: (): void => {
            if (selLeft && selRight) {
              submitCmd('autoreplace_set', { from: selLeft.id, to: selRight.id, group, when_old: 1 });
            }
          } },
        { text: 'Stop', enabled: () => selLeft !== null && ruleFor(selLeft.id) !== null,
          onClick: (): void => { if (selLeft) submitCmd('autoreplace_set', { from: selLeft.id, group }); } },
        // U1 (spec 47 §4): sort + group are pulldowns, matching upstream's
        // WID_RV_SORT_DROPDOWN / group selector rather than cycling buttons.
        { text: `Sort: ${REPLACE_SORT_NAMES[sortBy]}`, enabled: () => true,
          tooltip: 'Sort the engine lists',
          items: () => REPLACE_SORT_NAMES.map((n, i) => ({ label: n, value: i })),
          selected: () => sortBy,
          onSelect: (v): void => { sortBy = Number(v); } },
        { text: descending ? '▼ Desc' : '▲ Asc', enabled: () => true,
          tooltip: 'Reverse the sort order',
          onClick: (): void => { descending = !descending; } },
        { text: 'Group', enabled: () => true,
          tooltip: 'Apply the replacement to this group only',
          items: (): Array<{ label: string; value: number }> => [
            { label: 'All vehicles', value: ALL_GROUP },
            { label: 'Ungrouped', value: DEFAULT_GROUP },
            ...s.groups.listOf('train').map((g) => ({ label: g.name, value: g.id })),
          ],
          selected: (): number => {
            const ids = [ALL_GROUP, DEFAULT_GROUP, ...s.groups.listOf('train').map((g) => g.id)];
            return ids.indexOf(group);
          },
          onSelect: (v): void => { group = Number(v); } },
      ];

      openOnce('autoreplace', () => openDepotWindow(
        pixMgr, 'Autoreplace Vehicles', provider, actions,
        (row) => {
          const l = left(); const r = right();
          // Row 0 is the "In service:" header, then the left matrix.
          if (row >= 1 && row <= l.length) { selLeft = l[row - 1]!; selRight = null; return; }
          const rightStart = l.length + 3; // header + list + blank + header
          if (row >= rightStart && row < rightStart + r.length) selRight = r[row - rightStart]!;
        },
      ));
    },
    // UI2: Fleet / vehicle list across all vehicle types.
    // UI-I1: provider re-walks every manager (profits/states tick live).
    // UI-I3: scrollable list; a row click opens that train's details pane.
    /**
     * R2 (spec 101 §4): upstream has four windows — `WC_TRAINS_LIST`,
     * `WC_ROADVEH_LIST`, `WC_SHIPS_LIST`, `WC_AIRCRAFT_LIST` — all instances of
     * one `VehicleListWindow` (vehicle_gui.cpp) parameterised by `VehicleType`,
     * and the icon toolbar gives each its own button. Ours is one window whose
     * snapshot already tags every row with `kind`, so the four buttons pass a
     * filter into the same opener.
     *
     * The `openOnce` key carries the filter, so the four can be open at once —
     * which is what "four upstream windows" means. No argument keeps the
     * cross-type list that has existed since UI2; upstream has no equivalent
     * but the palette and the hotkey table already name it.
     */
    __openFleet: (typeFilter?: number): void => {
      const KINDS = ['train', 'road', 'ship', 'aircraft'] as const;
      const only = typeFilter === undefined ? null : KINDS[typeFilter] ?? null;
      // pU (GAP_SCREENS row 3): the list gains upstream's sort / sort-order /
      // group-by / cargo-filter controls (vehicle_gui.cpp WID_VL_*). All pure
      // presentation over a row snapshot — the sim is only read.
      let sections: VehicleListSection[] = [];
      let sortBy = VehicleSort.Number;
      let descending = false;
      let groupBy = VehicleGroupBy.None;
      let cargoFilter: string | null = null;

      const snapshot = (): VehicleRow[] => {
        const s = sim.state;
        const out: VehicleRow[] = [];
        const base = {
          age: 0, timeToLive: 0, profitLastYear: 0, reliability: 100,
          value: 0, length: 1, lateness: 0, sharedOrderId: 0,
        };
        // R7 (spec 106 §9): the shared-order key. Two trains share orders when
        // they share the *same array object* — which is exactly what the save's
        // order pool keys on (save.ts `buildOrderPool`), and why identity is the
        // right test: two equal-looking but separate lists are not shared.
        // Numbered by first encounter so the key is a small stable integer.
        const sharedIds = new Map<unknown, number>();
        const sharedKey = (orders: unknown): number => {
          let k = sharedIds.get(orders);
          if (k === undefined) { k = sharedIds.size + 1; sharedIds.set(orders, k); }
          return k;
        };
        for (const t of s.trainManager.trains.values()) {
          const cargo = t.parts.find((p) => p.spec.capacity > 0);
          out.push({
            ...base,
            sharedOrderId: sharedKey(t.orders),
            text: `Train #${t.id}${t.name ? ` "${t.name}"` : ''}: ${t.parts.length} cars · state ${t.state} · £${t.profitThisYear}`,
            kind: 'train', id: t.id, name: t.name,
            profitThisYear: t.profitThisYear, profitLastYear: t.profitLastYear,
            capacity: t.parts.reduce((n, p) => n + p.spec.capacity, 0),
            cargo: (cargo?.refitCargo ?? cargo?.spec.cargo) ?? '',
            reliability: t.breakdown ? Math.trunc((t.breakdown.reliability * 100) / 0xffff) : 100,
            maxSpeed: t.cache.maxSpeed, model: t.parts[0]?.spec.id ?? 0,
            length: t.parts.length, lateness: t.latenessCounter,
          });
        }
        for (const rv of s.roadVehicles.vehicles.values()) {
          out.push({
            ...base,
            text: `Road #${rv.id}${rv.name ? ` "${rv.name}"` : ''}: ${rv.spec.name} · state ${rv.state}${rv.crashed ? ' · CRASHED' : ''}`,
            kind: 'road', id: rv.id, name: rv.name,
            profitThisYear: 0, capacity: rv.spec.capacity, cargo: rv.cargoType,
            reliability: rv.breakdown ? Math.trunc((rv.breakdown.reliability * 100) / 0xffff) : 100,
            maxSpeed: rv.spec.maxSpeed, model: rv.spec.id, lateness: rv.latenessCounter,
          });
        }
        for (const sh of s.waterAir.ships.values()) {
          out.push({
            ...base,
            text: `Ship #${sh.id}${sh.name ? ` "${sh.name}"` : ''}: ${sh.spec.name} · state ${sh.state}`,
            kind: 'ship', id: sh.id, name: sh.name,
            profitThisYear: 0, capacity: sh.spec.capacity, cargo: sh.cargoType,
            maxSpeed: sh.spec.maxSpeed, model: sh.spec.id, lateness: sh.latenessCounter,
          });
        }
        for (const ac of s.waterAir.aircraft.values()) {
          out.push({
            ...base,
            text: `Aircraft #${ac.id}${ac.name ? ` "${ac.name}"` : ''}: ${ac.spec.name} · state ${ac.state}${ac.crashed ? ' · CRASHED' : ''}`,
            kind: 'aircraft', id: ac.id, name: ac.name,
            profitThisYear: 0,
            capacity: ac.spec.passengerCapacity + ac.spec.mailCapacity,
            cargo: 'passengers', maxSpeed: ac.spec.maxSpeedUnits,
            model: ac.spec.id, lateness: ac.latenessCounter,
          });
        }
        return only === null ? out : out.filter((v) => v.kind === only);
      };

      const provider = (): string[] => {
        sections = buildVehicleList(snapshot(), { sortBy, descending, groupBy, cargo: cargoFilter });
        return vehicleListLines(sections);
      };

      // U1 (spec 47 §4): the cargo filter is a dropdown over the cargoes actually
      // present plus "all" — upstream's WID_VL_FILTER_BY_CARGO pulldown.
      const cargoOptions = (): string[] =>
        [...new Set(snapshot().map((v) => v.cargo).filter(Boolean))].sort();

      /**
       * R7 (spec 106 §8): the vehicles the list currently shows, in the manage
       * dropdown's shape.
       *
       * Rebuilt from the filters rather than read off `sections`, because
       * `sections` is only populated once `provider()` has run and the dropdown
       * can be opened before a refresh has happened.
       */
      const listedVehicles = (): ManageVehicle[] =>
        buildVehicleList(snapshot(), { sortBy, descending, groupBy, cargo: cargoFilter })
          .flatMap((sec) => sec.rows.map((v) => ({ kind: v.kind, id: v.id })));

      const TITLES = ['Trains', 'Road Vehicles', 'Ships', 'Aircraft'] as const;
      const key = only === null ? 'fleet' : `fleet:${only}`;
      openOnce(key, () => openListWindow(pixMgr, provider, {
        title: typeFilter === undefined ? 'Vehicle List' : TITLES[typeFilter] ?? 'Vehicle List',
        width: 340,
        visibleRows: 12,
        persistKey: key,
        controls: [
          // WID_VL_SORT_BY_PULLDOWN
          { text: () => `Sort: ${VEHICLE_SORT_NAMES[sortBy]}`, width: 132,
            tooltip: 'Sort the vehicle list',
            items: () => VEHICLE_SORT_NAMES.map((n, i) => ({ label: n, value: i })),
            selected: () => sortBy,
            onSelect: (v) => { sortBy = Number(v); } },
          // WID_VL_SORT_ORDER (a button upstream too)
          { text: () => (descending ? '▼ Desc' : '▲ Asc'), width: 56,
            tooltip: 'Reverse the sort order',
            onClick: () => { descending = !descending; } },
          // WID_VL_GROUP_BY_PULLDOWN
          { text: () => (groupBy === VehicleGroupBy.None ? 'No groups' : 'Shared'), width: 68,
            tooltip: 'Group vehicles by shared orders',
            items: () => [
              { label: 'No groups', value: VehicleGroupBy.None },
              { label: 'Shared orders', value: VehicleGroupBy.SharedOrders },
            ],
            selected: () => (groupBy === VehicleGroupBy.None ? 0 : 1),
            onSelect: (v) => { groupBy = Number(v) as VehicleGroupBy; } },
          // WID_VL_FILTER_BY_CARGO
          { text: () => `Cargo: ${cargoFilter ?? 'all'}`, width: 96,
            tooltip: 'Show only vehicles carrying this cargo',
            items: () => [
              { label: 'All cargoes', value: '' },
              ...cargoOptions().map((c) => ({ label: c, value: c })),
            ],
            selected: () => (cargoFilter === null ? 0 : cargoOptions().indexOf(cargoFilter) + 1),
            onSelect: (v) => { cargoFilter = v === '' ? null : String(v); } },
          // R7 (spec 106 §8): WID_VL_MANAGE_VEHICLES_DROPDOWN
          // (vehicle_gui.cpp:526-551, :2189-2207). Acts on **the filtered
          // list** — whatever the controls above have narrowed it to is the
          // selection, which is the whole point of putting it on this window.
          { text: () => str('STR_MANAGE_LIST'), width: 96,
            tooltip: 'Act on every vehicle currently listed',
            items: () => manageItems(listedVehicles().length)
              .map((it) => ({ label: it.label, value: it.action })),
            selected: () => -1,
            onSelect: (v) => {
              const action = String(v) as ManageAction;
              const listed = listedVehicles();
              if (action === ManageAction.Replace) { R['__openAutoreplace']!(); return; }
              for (const c of manageCommands(action, listed)) submitCmd(c.type, c.payload);
            } },
        ],
        onRowClick: (i): void => {
          // pD2 + pU: resolve the flattened line to a vehicle (headers → null).
          const v = vehicleAtLine(sections, i);
          if (v) openVehDetails(v.kind as 'train' | 'road' | 'ship' | 'aircraft', v.id);
        },
      }));
    },
    // UI2: Vehicle orders window. Defaults to the first train.
    __openOrders: (id?: number): void => {
      const trainOf = () => typeof id === 'number'
        ? sim.state.trainManager.trains.get(id)
        : [...sim.state.trainManager.trains.values()][0];
      const t0 = trainOf();
      const title = t0 ? `Orders — Train #${t0.id}` : 'Orders';
      const provider = (): string[] => {
        const t = trainOf();
        return t ? orderLines(t.orders) : [];
      };
      // UI-I2 cross-nav: jump to this train's details pane.
      // R7 (spec 106 §9): `WID_O_SHARED_ORDER_LIST` (order_gui.cpp:1610,1316) —
      // every vehicle sharing this order list. Upstream keys the window on
      // `FirstShared()` (vehicle_gui.cpp:2305) so every member opens the *same*
      // window; ours is the fleet list grouped by shared orders, which is the
      // same set by a different route.
      const actions = t0
        ? [
            { text: 'Details', onClick: (): void => R['__openVehicleDetails']!(t0.id) },
            { text: str('STR_SHARED_ORDERS'), onClick: (): void => R['__openSharedOrders']!(t0.id) },
          ]
        : [];
      // UI-I4 order editing: the buttons enqueue order_* commands for this train
      // (command-stream only → determinism-safe). Edits appear on the next
      // day-boundary live refresh.
      const edit = t0
        ? {
            onDelete: (sel: number): void => submitCmd('order_delete', { train: t0.id, at: sel }),
            onMoveUp: (sel: number): void => { if (sel > 0) submitCmd('order_move', { train: t0.id, from: sel, to: sel - 1 }); },
            onMoveDown: (sel: number): void => submitCmd('order_move', { train: t0.id, from: sel, to: sel + 1 }),
            onSkip: (sel: number): void => submitCmd('order_skip_to', { train: t0.id, at: sel }),
            onToggle: (sel: number, flag: string): void => {
              const t = sim.state.trainManager.trains.get(t0.id);
              const o = t?.orders[sel] as Record<string, unknown> | undefined;
              const cur = o?.[flag] === true ? 1 : 0;
              submitCmd('order_set_flags', { train: t0.id, at: sel, flag, value: cur ? 0 : 1 });
            },
            // UI-I4 cont: arm a viewport station pick that inserts a stop here.
            onInsertMode: (sel: number): void => { ctx.setPendingInsert({ train: t0.id, at: sel }); },
            onInsertCond: (sel: number): void => submitCmd('order_insert', { train: t0.id, at: sel, otype: 'c', tile: 0 }),
          }
        : undefined;
      openOnce(`orders:${t0?.id ?? '-'}`, () => openOrders(pixMgr, title, provider, actions, edit));
    },
    // UI2/pD2: Vehicle details pane. Defaults to the first train; the fleet list
    // dispatches per-kind via openVehDetails (train/road/ship/aircraft).
    __openVehicleDetails: (id?: number): void => openVehDetails('train', id),
    // UI3: Industry view (production + accepted cargo). Defaults to first industry.
    __openIndustryView: (id?: number): void => {
      const indOf = () => typeof id === 'number'
        ? sim.state.industryManager.industries.get(id)
        : [...sim.state.industryManager.industries.values()][0];
      const ind0 = indOf();
      const title = ind0 ? `Industry #${ind0.id}` : 'Industry';
      const provider = (): string[] => {
        const ind = indOf();
        if (!ind) return [];
        // N1: the climate-resolved lists — a `mixed:` placeholder is a table
        // detail, not something to show a player.
        const prod = ind.produces.map((p, i) => `produces ${p.cargo}: ${ind.waiting[i] ?? 0} waiting (rate ${ind.rates[i] ?? 0})`);
        const acc = ind.accepts.length ? [`accepts: ${ind.accepts.join(', ')}`] : [];
        return [`${ind.spec.name} ${ind.closed ? '(CLOSED)' : ''}`, ...prod, ...acc];
      };
      openOnce(`industryview:${ind0?.id ?? '-'}`, () => openIndustryView(pixMgr, title, provider));
    },
    // UI4: company league / graph figures (performance, value, quarter economy).
    // UI-I1: provider rebuilds figures + chart series each refresh (graphs grow).
    __openCompanyStats: (): void => {
      const provider = () => {
        const s = sim.state;
        const perf = s.performanceRating();
        const q = s.ledger.cur;
        const delivered = Object.values(q.delivered).reduce((a, b) => a + b, 0);
        const rows = [
          `Performance: ${perf.total} / 1000`,
          `Company value: £${s.companyValue()}`,
          `Cash: £${s.money}  ·  Loan: £${s.loan}`,
          `This quarter — income £${q.income}, expenses £${q.expenses}`,
          `Delivered this quarter: ${delivered} units`,
        ];
        // UI4 chart: quarter-net (income+expenses) history, oldest→newest (old[0]
        // is the most recent quarter, so reverse for a left-to-right timeline).
        const net = s.ledger.old.map((e) => e.income + e.expenses).reverse();
        const series = net.length > 0
          ? [{ values: net, colour: '#5fd08a', label: 'Company net' }]
          : [];
        // X-axis date ticks (UI4d): the leftmost column is `net.length` quarters
        // before the current game month; each column steps forward one quarter.
        const startMonths = s.economy.year * 12 + s.economy.month - net.length * 3;
        const startYear = Math.floor(startMonths / 12);
        const xLabels = net.length > 0
          ? { month: startMonths - startYear * 12, year: startYear, increment: 3 }
          : undefined;
        return { rows, series, ...(xLabels ? { xLabels } : {}) };
      };
      openOnce('companystats', () => openCompanyStats(pixMgr, provider));
    },
    // UI4: standalone economy graph windows (Operating Profit / Delivered Cargo)
    // — the same chart widget over different ledger series (graph_gui.cpp menu).
    __openProfitGraph: (): void => {
      const provider = () => {
        const s = sim.state;
        const net = s.ledger.old.map((e) => e.income + e.expenses).reverse();
        const series = net.length > 0
          ? [{ values: net, colour: '#5fd08a', label: 'Operating profit' }]
          : [];
        const startMonths = s.economy.year * 12 + s.economy.month - net.length * 3;
        const startYear = Math.floor(startMonths / 12);
        const xLabels = net.length > 0
          ? { month: startMonths - startYear * 12, year: startYear, increment: 3 }
          : undefined;
        return { series, ...(xLabels ? { xLabels } : {}) };
      };
      openOnce('profitgraph', () => openGraph(pixMgr, 'Operating Profit Graph', provider));
    },
    __openCargoGraph: (): void => {
      const provider = () => {
        const s = sim.state;
        const cargo = s.ledger.old
          .map((e) => Object.values(e.delivered).reduce((a, b) => a + b, 0))
          .reverse();
        const series = cargo.length > 0
          ? [{ values: cargo, colour: '#e0b64a', label: 'Delivered cargo' }]
          : [];
        const startMonths = s.economy.year * 12 + s.economy.month - cargo.length * 3;
        const startYear = Math.floor(startMonths / 12);
        const xLabels = cargo.length > 0
          ? { month: startMonths - startYear * 12, year: startYear, increment: 3 }
          : undefined;
        return { series, ...(xLabels ? { xLabels } : {}) };
      };
      openOnce('cargograph', () => openGraph(pixMgr, 'Delivered Cargo Graph', provider));
    },
    // UI4: income / company-value / performance-history graph windows (the rest
    // of the graph_gui.cpp menu) over the quarter history rings.
    __openIncomeGraph: (): void => {
      const provider = () => {
        const s = sim.state;
        const vals = s.ledger.old.map((e) => e.income).reverse();
        const series = vals.length > 0 ? [{ values: vals, colour: '#6fb7ff', label: 'Income' }] : [];
        const startMonths = s.economy.year * 12 + s.economy.month - vals.length * 3;
        const startYear = Math.floor(startMonths / 12);
        const xLabels = vals.length > 0 ? { month: startMonths - startYear * 12, year: startYear, increment: 3 } : undefined;
        return { series, ...(xLabels ? { xLabels } : {}) };
      };
      openOnce('incomegraph', () => openGraph(pixMgr, 'Income Graph', provider));
    },
    __openValueGraph: (): void => {
      const provider = () => {
        const s = sim.state;
        const vals = s.ledger.valueHistory.slice().reverse();
        const series = vals.length > 0 ? [{ values: vals, colour: '#c98af0', label: 'Company value' }] : [];
        const startMonths = s.economy.year * 12 + s.economy.month - vals.length * 3;
        const startYear = Math.floor(startMonths / 12);
        const xLabels = vals.length > 0 ? { month: startMonths - startYear * 12, year: startYear, increment: 3 } : undefined;
        return { series, ...(xLabels ? { xLabels } : {}) };
      };
      openOnce('valuegraph', () => openGraph(pixMgr, 'Company Value Graph', provider));
    },
    __openPerformanceGraph: (): void => {
      const provider = () => {
        const s = sim.state;
        const vals = s.ledger.perfHistory.slice().reverse();
        const series = vals.length > 0 ? [{ values: vals, colour: '#e88a5f', label: 'Performance' }] : [];
        const startMonths = s.economy.year * 12 + s.economy.month - vals.length * 3;
        const startYear = Math.floor(startMonths / 12);
        const xLabels = vals.length > 0 ? { month: startMonths - startYear * 12, year: startYear, increment: 3 } : undefined;
        return { series, ...(xLabels ? { xLabels } : {}) };
      };
      openOnce('perfgraph', () => openGraph(pixMgr, 'Performance History Graph', provider));
    },
    // R7 (spec 106 §3): the town cargo supply graph — `WC_TOWN_CARGO_GRAPH`
    // (graph_gui.cpp:1887,1926-1940). Two series per cargo: what the town's
    // houses produced, and what a station actually took. The gap between them
    // is the reason the window exists.
    __openTownCargoGraph: (id?: number): void => {
      const townOf = () => typeof id === 'number'
        ? sim.state.townManager.towns.get(id)
        : [...sim.state.townManager.towns.values()][0];
      const t0 = townOf();
      if (!t0) return;
      const provider = () => {
        const t = townOf();
        if (!t) return { series: [] };
        // :1887 — the cargo set comes from the history itself, so a cargo this
        // town has never supplied contributes no series at all rather than a
        // flat zero line.
        const cargoes = new Set<string>();
        for (const m of t.suppliedHistory) for (const c of m.keys()) cargoes.add(c);
        for (const c of t.suppliedThisMonth.keys()) cargoes.add(c);
        const series = [...cargoes].sort().flatMap((cargo) =>
          cargoHistorySeries(
            cargo,
            t.suppliedHistory.map((m) => m.get(cargo) ?? { production: 0, transported: 0 }),
          ));
        const s = sim.state;
        const xLabels = historyXLabels(s.economy.year, s.economy.month, t.suppliedHistory.length);
        return { series, ...(xLabels ? { xLabels } : {}) };
      };
      openOnce(`towncargograph:${t0.id}`, () => openGraph(
        pixMgr, `${str('STR_GRAPH_TOWN_CARGO_CAPTION')} — ${t0.name}`, provider,
      ));
    },
    // R7 (spec 106 §3): the industry production graph — `WC_INDUSTRY_PRODUCTION`.
    __openIndustryProduction: (id?: number): void => {
      const indOf = () => typeof id === 'number'
        ? sim.state.industryManager.industries.get(id)
        : [...sim.state.industryManager.industries.values()][0];
      const ind0 = indOf();
      if (!ind0) return;
      const provider = () => {
        const ind = indOf();
        if (!ind) return { series: [] };
        const series = ind.produces.flatMap((p, i) =>
          cargoHistorySeries(
            p.cargo,
            ind.history.map((month) => {
              const rec = month[i];
              return { production: rec?.produced ?? 0, transported: rec?.transported ?? 0 };
            }),
          ));
        const s = sim.state;
        const xLabels = historyXLabels(s.economy.year, s.economy.month, ind.history.length);
        return { series, ...(xLabels ? { xLabels } : {}) };
      };
      openOnce(`indproduction:${ind0.id}`, () => openGraph(
        pixMgr, `${str('STR_GRAPH_INDUSTRY_PRODUCTION_CAPTION')} — ${ind0.spec.name}`, provider,
      ));
    },
    // R7 (spec 106 §9): the shared-order vehicle list — `VL_SHARED_ORDERS`
    // (vehicle_gui.cpp:2305). Keyed on the order *list*, so every member opens
    // the same window rather than one window each, and a train that shares with
    // nobody still gets a list — of itself, which is the honest answer.
    __openSharedOrders: (id?: number): void => {
      const s = sim.state;
      const t0 = typeof id === 'number'
        ? s.trainManager.trains.get(id)
        : [...s.trainManager.trains.values()][0];
      if (!t0) return;
      let ids: number[] = [];
      const provider = (): string[] => {
        const cur = s.trainManager.trains.get(t0.id);
        if (!cur) return [];
        const shared = [...s.trainManager.trains.values()]
          // Identity, not contents: see the note in `__openFleet`'s snapshot.
          .filter((t) => t.orders === cur.orders);
        ids = shared.map((t) => t.id);
        return shared.map((t) =>
          `Train #${t.id}${t.name ? ` "${t.name}"` : ''} · ${t.parts.length} cars · state ${t.state}`);
      };
      openOnce(`sharedorders:${t0.id}`, () => openListWindow(pixMgr, provider, {
        title: `${str('STR_SHARED_ORDERS')} — Train #${t0.id}`,
        width: 300,
        visibleRows: 8,
        onRowClick: (i): void => {
          const vid = ids[i];
          if (vid !== undefined) R['__openVehicleDetails']!(vid);
        },
      }));
    },
    // R7 (spec 106 §11): the waypoint view — `WC_WAYPOINT_VIEW`
    // (waypoint_gui.cpp:201-226). Rail waypoints, buoys and R5's road waypoints
    // all land here, as they do upstream: to an order list they are one thing.
    __openWaypointView: (wid?: number): void => {
      const wpOf = () => typeof wid === 'number'
        ? sim.state.stationManager.waypoints.get(wid)
        : [...sim.state.stationManager.waypoints.values()][0];
      const w0 = wpOf();
      if (!w0) return;
      openOnce(`waypointview:${w0.id}`, () => openWaypointView(pixMgr, {
        title: w0.name || `Waypoint #${w0.id}`,
        provider: (): string[] => {
          const w = wpOf();
          if (!w) return [];
          return [
            `Kind: ${w.kind}`,
            `Tile: ${w.tile}  (${map.tileX(w.tile)}, ${map.tileY(w.tile)})`,
            `Name: ${w.name || '(auto)'}`,
          ];
        },
        onCenter: (): void => {
          const w = wpOf();
          if (w) cam.centerOn(map.tileX(w.tile), map.tileY(w.tile));
        },
        onRename: (): void => {
          const w = wpOf();
          if (w) rename('waypoint', w.name, { waypoint: w.id });
        },
      }));
    },
  });

  return R;
}
