/**
 * U3 oracles — the build-picker models (spec 49).
 * Ports of rail_gui.cpp:196-230 (station size), :1575-1607 (signal grid +
 * density), bridge_gui.cpp:95-155 (bridge sorters + row string),
 * tree_gui.cpp:135-136,262-264 + tree_cmd.cpp:431-436 (tree grid + forest
 * offsets), industry_cmd.cpp:3203-3208 (fund cost), town_cmd.cpp:2090-2093,
 * :2232-2236 (initial size + price table).
 */
import { describe, it, expect } from 'vitest';
import {
  defaultStationPicker, setPlatforms, setLength, dragSize, stationToolOpts,
  plannedTiles, plannedCatchment, stationSummary, MAX_PLATFORMS, MAX_LENGTH,
} from '../../src/ui/pickers/station_picker';
import {
  defaultSignalPicker, buttonToSignal, signalToButton, stepDensity, densityDisabled,
  signalToolOpts, SIGNAL_TYPES, SIGTYPE_END, SIG_ELECTRIC, SIG_SEMAPHORE,
  MIN_DENSITY, MAX_DENSITY,
} from '../../src/ui/pickers/signal_picker';
import {
  bridgeCandidates, bridgeRow, SPEED_UNLIMITED, BRIDGE_SORTS,
  type BridgeCandidateSpec,
} from '../../src/ui/pickers/bridge_picker';
import {
  treeRange, treeTypes, treeGridColumns, isPlantableType, toggleType, forestParams,
  forestOffset, forestOffsets, plantMethod, modeAvailable, PlantMode, TREE_INVALID,
  TREE_BASE_BY_LANDSCAPE, TREE_COUNT_BY_LANDSCAPE, FOREST_SMALL, FOREST_LARGE,
} from '../../src/ui/pickers/tree_picker';
import {
  industryConstructionCost, fundCandidates, fundInfoLines,
  defaultFoundTown, foundTownCost, initialHouses, initialGrowPasses,
  sizeAvailable, TOWN_PRICE_MULT, TownSize, TownLayout,
  type FundableSpec,
} from '../../src/ui/pickers/fund_picker';

// ---- station picker (spec 49 §1) ----------------------------------------

describe('station picker (rail_gui.cpp:196-230)', () => {
  it('clamps platforms and length to the 1..7 button range', () => {
    const s = defaultStationPicker();
    expect(setPlatforms(s, 0).platforms).toBe(1);
    expect(setPlatforms(s, 99).platforms).toBe(MAX_PLATFORMS);
    expect(setLength(s, 0).length).toBe(1);
    expect(setLength(s, 99).length).toBe(MAX_LENGTH);
  });

  it('picking a size leaves drag-drop mode (upstream raises that button)', () => {
    const s = { ...defaultStationPicker(), dragdrop: true };
    expect(setPlatforms(s, 3).dragdrop).toBe(false);
    expect(setLength(s, 3).dragdrop).toBe(false);
  });

  it('dragSize maps the rect onto platforms/length, swapped by axis (:205-213)', () => {
    // A 4-wide, 2-tall rect: axis X → 2 platforms of length 4; axis Y swaps.
    expect(dragSize(0, 0, 0, 3, 1)).toEqual({ platforms: 2, length: 4 });
    expect(dragSize(1, 0, 0, 3, 1)).toEqual({ platforms: 4, length: 2 });
  });

  it('dragSize is drag-direction agnostic and clamps to 1..7', () => {
    expect(dragSize(0, 3, 1, 0, 0)).toEqual({ platforms: 2, length: 4 });
    expect(dragSize(0, 0, 0, 20, 20)).toEqual({ platforms: 7, length: 7 });
  });

  it('tool opts match what the station tool consumes', () => {
    const s = setLength(setPlatforms(defaultStationPicker(), 2), 4);
    expect(stationToolOpts(s)).toEqual({ axis: 0, platforms: 2, length: 4 });
  });

  it('plannedTiles matches StationManager.build\'s own footprint', () => {
    const tileXY = (x: number, y: number): number => y * 256 + x;
    const s = { ...defaultStationPicker(), platforms: 2, length: 3 };
    // Axis X: length runs +x, platforms run +y (station.ts:237-241).
    expect(plannedTiles(s, 10, 20, tileXY)).toEqual([
      20 * 256 + 10, 20 * 256 + 11, 20 * 256 + 12,
      21 * 256 + 10, 21 * 256 + 11, 21 * 256 + 12,
    ]);
    // Axis Y swaps the two.
    expect(plannedTiles({ ...s, axis: 1 }, 10, 20, tileXY)).toHaveLength(6);
  });

  it('plannedCatchment grows the planned footprint by the radius, clamped', () => {
    const tileXY = (x: number, y: number): number => y * 256 + x;
    const tileX = (t: number): number => t % 256;
    const tileY = (t: number): number => Math.floor(t / 256);
    const s = { ...defaultStationPicker(), platforms: 2, length: 3 };
    expect(plannedCatchment(s, 10, 20, 4, 256, 256, tileXY, tileX, tileY))
      .toEqual({ left: 6, top: 16, right: 16, bottom: 25 });
    // At the map corner the rect clamps rather than going negative.
    expect(plannedCatchment(s, 0, 0, 4, 256, 256, tileXY, tileX, tileY))
      .toEqual({ left: 0, top: 0, right: 6, bottom: 5 });
  });

  it('the summary reflects drag mode and pluralises', () => {
    expect(stationSummary(defaultStationPicker())).toBe('1 platform × 1 tile (X)');
    expect(stationSummary({ ...defaultStationPicker(), dragdrop: true })).toBe('Drag to size');
  });
});

// ---- signal picker (spec 49 §2) -----------------------------------------

describe('signal picker (rail_gui.cpp:1575-1607)', () => {
  it('has the 6 upstream signal types in SignalType order', () => {
    expect(SIGTYPE_END).toBe(6);
    expect(SIGNAL_TYPES.map((t) => t.type)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('the grid is semaphore row first, electric second (:1552 variant reversal)', () => {
    // First row (0..5) is semaphore; second (6..11) is electric.
    expect(buttonToSignal(0)).toEqual({ type: 0, variant: SIG_SEMAPHORE });
    expect(buttonToSignal(5)).toEqual({ type: 5, variant: SIG_SEMAPHORE });
    expect(buttonToSignal(6)).toEqual({ type: 0, variant: SIG_ELECTRIC });
    expect(buttonToSignal(11)).toEqual({ type: 5, variant: SIG_ELECTRIC });
  });

  it('signalToButton inverts buttonToSignal for every cell', () => {
    for (let i = 0; i < SIGTYPE_END * 2; i++) {
      const s = buttonToSignal(i);
      expect(signalToButton(s.type, s.variant)).toBe(i);
    }
  });

  it('density steps by one and clamps to [1,20] (:1596-1605)', () => {
    let s = { ...defaultSignalPicker(), density: 1 };
    expect(stepDensity(s, -1).density).toBe(MIN_DENSITY);
    s = { ...s, density: MAX_DENSITY };
    expect(stepDensity(s, +1).density).toBe(MAX_DENSITY);
    expect(stepDensity({ ...s, density: 4 }, +1).density).toBe(5);
  });

  it('the stepper buttons disable at each end (:1627-1628)', () => {
    expect(densityDisabled({ ...defaultSignalPicker(), density: 1 }))
      .toEqual({ dec: true, inc: false });
    expect(densityDisabled({ ...defaultSignalPicker(), density: 20 }))
      .toEqual({ dec: false, inc: true });
    expect(densityDisabled({ ...defaultSignalPicker(), density: 7 }))
      .toEqual({ dec: false, inc: false });
  });

  it('tool opts carry the density as the drag spacing', () => {
    const s = { ...defaultSignalPicker(), type: 4, density: 6 };
    const o = signalToolOpts(s);
    expect(o['sigtype']).toBe(4);
    expect(o['spacing']).toBe(6);
  });
});

// ---- bridge list (spec 49 §3) -------------------------------------------

const SPECS: BridgeCandidateSpec[] = [
  { index: 0, name: 'Wooden', year: 0, minLength: 0, maxLength: 0xffff, price: 80, speed: 32 },
  { index: 1, name: 'Concrete', year: 0, minLength: 0, maxLength: 2, price: 112, speed: 48 },
  { index: 2, name: 'Girder', year: 1930, minLength: 0, maxLength: 5, price: 144, speed: 64 },
  { index: 3, name: 'Tubular', year: 1995, minLength: 2, maxLength: 0xffff, price: 380, speed: SPEED_UNLIMITED },
];

describe('bridge list (bridge_gui.cpp:95-155)', () => {
  it('filters by introduction year', () => {
    const at1900 = bridgeCandidates(SPECS, 1, 1900, 64, 100, 1);
    expect(at1900.map((c) => c.index)).toEqual([0, 1]);
    const at1950 = bridgeCandidates(SPECS, 1, 1950, 64, 100, 1);
    expect(at1950.map((c) => c.index)).toEqual([0, 1, 2]);
  });

  it('filters by the span\'s length window, including the global cap', () => {
    // Length 4 excludes Concrete (max 2) and Tubular (min 2 is fine, but 1995).
    expect(bridgeCandidates(SPECS, 4, 1950, 64, 100, 1).map((c) => c.index))
      .toEqual([0, 2]);
    // A global cap below a spec's own max still excludes it.
    expect(bridgeCandidates(SPECS, 4, 1950, 3, 100, 1).map((c) => c.index))
      .toEqual([]);
  });

  it('charges what the build command charges (factor × price × mult / 256)', () => {
    const [c] = bridgeCandidates(SPECS, 1, 1900, 64, 275, 3);
    // floor(3 * 275 * 80 / 256) = floor(257.8) = 257
    expect(c!.cost).toBe(Math.floor((3 * 275 * 80) / 256));
  });

  it('sorts by index / price / speed, and reverses (bridge_gui.cpp:95-110)', () => {
    const byPrice = bridgeCandidates(SPECS, 1, 2000, 64, 100, 1, 'price');
    expect(byPrice.map((c) => c.index)).toEqual([0, 1, 2]);
    const bySpeedDesc = bridgeCandidates(SPECS, 3, 2000, 64, 100, 1, 'speed', true);
    // Tubular's unlimited speed sorts highest.
    expect(bySpeedDesc[0]!.index).toBe(3);
    expect(BRIDGE_SORTS).toEqual(['index', 'price', 'speed']);
  });

  it('ties break on index, so the order is total', () => {
    const same: BridgeCandidateSpec[] = [
      { ...SPECS[0]!, index: 5, price: 80 },
      { ...SPECS[0]!, index: 2, price: 80 },
    ];
    expect(bridgeCandidates(same, 1, 2000, 64, 100, 1, 'price').map((c) => c.index))
      .toEqual([2, 5]);
  });

  it('the row string drops the speed when it is unlimited (:139-155)', () => {
    const money = (n: number): string => `$${n}`;
    expect(bridgeRow({ ...SPECS[0]!, cost: 5 }, money)).toBe('Wooden  32 km/h  $5');
    expect(bridgeRow({ ...SPECS[3]!, cost: 9 }, money)).toBe('Tubular  $9');
  });
});

// ---- tree picker (spec 49 §5) -------------------------------------------

describe('tree picker (tree_gui.cpp + tree_land.h:13-14)', () => {
  it('ports the per-climate type range verbatim', () => {
    expect(TREE_BASE_BY_LANDSCAPE).toEqual([0, 12, 20, 32]);
    expect(TREE_COUNT_BY_LANDSCAPE).toEqual([12, 8, 12, 9]);
    expect(treeRange(1)).toEqual({ base: 12, count: 8 });
    expect(treeTypes(1)).toEqual([12, 13, 14, 15, 16, 17, 18, 19]);
  });

  it('toyland lays out 3 across, every other climate 4 (:262-264)', () => {
    expect(treeGridColumns(3)).toBe(3); // toyland, 9 types
    expect(treeGridColumns(0)).toBe(4);
    expect(treeGridColumns(1)).toBe(4);
  });

  it('CmdPlantTree\'s range check accepts in-climate types and TREE_INVALID', () => {
    expect(isPlantableType(0, 0)).toBe(true);
    expect(isPlantableType(11, 0)).toBe(true);
    expect(isPlantableType(12, 0)).toBe(false); // arctic type in a temperate game
    expect(isPlantableType(TREE_INVALID, 0)).toBe(true);
  });

  it('clicking the selected type deselects it (:205-209)', () => {
    const s = { type: 3, mode: PlantMode.Normal };
    expect(toggleType(s, 3).type).toBe(-1);
    expect(toggleType(s, 4).type).toBe(4);
  });

  it('forest modes carry upstream\'s radius/count (:135-136)', () => {
    expect(forestParams(PlantMode.Normal)).toBeNull();
    expect(forestParams(PlantMode.ForestSmall)).toEqual(FOREST_SMALL);
    expect(forestParams(PlantMode.ForestLarge)).toEqual(FOREST_LARGE);
    expect(FOREST_SMALL).toEqual({ radius: 5, count: 5 });
    expect(FOREST_LARGE).toEqual({ radius: 12, count: 12 });
  });

  it('forestOffset is the four-byte quasi-normal draw (tree_cmd.cpp:431-436)', () => {
    // All bytes 0 → the minimum offset, -radius.
    expect(forestOffset(0x00000000, 5)).toBe(-5);
    // All bytes 0xff → dist 1020, 1020*5/512 = 9 (trunc) → +4.
    expect(forestOffset(0xffffffff, 5)).toBe(4);
    // Mid: 0x80 ×4 = 512 → 512*5/512 = 5 → 0.
    expect(forestOffset(0x80808080, 5)).toBe(0);
  });

  it('every offset stays within [-radius, radius)', () => {
    for (const r of [5, 12]) {
      for (let i = 0; i < 64; i++) {
        const word = Math.imul(i + 1, 0x9e3779b1) >>> 0;
        const o = forestOffset(word, r);
        expect(o).toBeGreaterThanOrEqual(-r);
        expect(o).toBeLessThan(r);
      }
    }
  });

  it('forestOffsets draws x and y independently', () => {
    expect(forestOffsets(0x00000000, 0xffffffff, 5)).toEqual({ x: -5, y: 4 });
  });

  it('normal mode drags a rect in game, points in the editor (:216-222)', () => {
    expect(plantMethod(PlantMode.Normal, false)).toBe('rect');
    expect(plantMethod(PlantMode.Normal, true)).toBe('point');
    expect(plantMethod(PlantMode.ForestSmall, true)).toBe('point');
  });

  it('forest modes are editor-only (:193-201)', () => {
    expect(modeAvailable(PlantMode.Normal, false)).toBe(true);
    expect(modeAvailable(PlantMode.ForestSmall, false)).toBe(false);
    expect(modeAvailable(PlantMode.ForestLarge, true)).toBe(true);
  });
});

// ---- fund industry (spec 49 §6) -----------------------------------------

const IND: FundableSpec[] = [
  { id: 'coal_mine', name: 'Coal Mine', costMultiplier: 210, appearCreation: [8, 8, 0, 0], accepts: [], produces: [{ cargo: 'coal' }] },
  { id: 'oil_refinery', name: 'Oil Refinery', costMultiplier: 244, appearCreation: [4, 4, 4, 0], accepts: ['oil'], produces: [{ cargo: 'goods' }] },
  { id: 'toy_shop', name: 'Toy Shop', costMultiplier: 100, appearCreation: [0, 0, 0, 5], accepts: ['toys'], produces: [] },
];

describe('fund industry (industry_cmd.cpp:3203-3208)', () => {
  it('cost is (price * cost_multiplier) >> 8', () => {
    expect(industryConstructionCost(210, 1000)).toBe((1000 * 210) >> 8);
    expect(industryConstructionCost(0, 1000)).toBe(0);
  });

  it('offers only industries that can appear in this climate', () => {
    expect(fundCandidates(IND, 0, 1000).map((c) => c.id))
      .toEqual(['coal_mine', 'oil_refinery']);
    expect(fundCandidates(IND, 2, 1000).map((c) => c.id)).toEqual(['oil_refinery']);
    expect(fundCandidates(IND, 3, 1000).map((c) => c.id)).toEqual(['toy_shop']);
  });

  it('the info panel lists cost, accepts and produces', () => {
    const lines = fundInfoLines(IND[1], 953, (n) => `$${n}`);
    expect(lines[0]).toBe('Oil Refinery');
    expect(lines[1]).toBe('Cost: $953');
    expect(lines[2]).toBe('Requires: oil');
    expect(lines[3]).toBe('Produces: goods');
  });

  it('an industry with no cargo shows "Nothing" on both lines', () => {
    const lines = fundInfoLines(
      { ...IND[0]!, accepts: [], produces: [] }, 0, (n) => `$${n}`,
    );
    expect(lines[2]).toBe('Requires: Nothing');
    expect(lines[3]).toBe('Produces: Nothing');
  });

  it('no selection yields a prompt rather than throwing', () => {
    expect(fundInfoLines(undefined, 0)).toEqual(['(select an industry)']);
  });
});

// ---- found town (spec 49 §7) --------------------------------------------

describe('found town (town_cmd.cpp:2090-2093, :2232-2236)', () => {
  it('ports the price multiplier table verbatim', () => {
    expect(TOWN_PRICE_MULT[0]).toEqual([15, 25, 40, 25]);
    expect(TOWN_PRICE_MULT[1]).toEqual([20, 35, 55, 35]);
  });

  it('cost is PR_BUILD_TOWN × price_mult[city][size]', () => {
    const s = defaultFoundTown(); // medium town
    expect(foundTownCost(s, 100)).toBe(100 * 25);
    expect(foundTownCost({ ...s, city: true }, 100)).toBe(100 * 35);
    expect(foundTownCost({ ...s, size: TownSize.Large }, 100)).toBe(100 * 40);
    expect(foundTownCost({ ...s, size: TownSize.Large, city: true }, 100)).toBe(100 * 55);
  });

  it('initial houses follow size*16+3, with TSZ_RANDOM drawing (rand&0xF)+8', () => {
    expect(initialHouses(TownSize.Small, false, 0, 2)).toBe(3);
    expect(initialHouses(TownSize.Medium, false, 0, 2)).toBe(19);
    expect(initialHouses(TownSize.Large, false, 0, 2)).toBe(35);
    expect(initialHouses(TownSize.Random, false, 0x0, 2)).toBe(8);
    expect(initialHouses(TownSize.Random, false, 0xf, 2)).toBe(23);
  });

  it('a city multiplies the initial size by initial_city_size', () => {
    expect(initialHouses(TownSize.Medium, true, 0, 2)).toBe(19 * 2);
  });

  it('grow passes are 4× the house count (:2098-2101)', () => {
    expect(initialGrowPasses(19)).toBe(76);
  });

  it('a player may not found a large town (:2207)', () => {
    expect(sizeAvailable(TownSize.Large, false)).toBe(false);
    expect(sizeAvailable(TownSize.Large, true)).toBe(true);
    expect(sizeAvailable(TownSize.Medium, false)).toBe(true);
  });

  it('the layout enum matches town_type.h:82-88', () => {
    expect(TownLayout.Original).toBe(0);
    expect(TownLayout.BetterRoads).toBe(1);
    expect(TownLayout.Grid2x2).toBe(2);
    expect(TownLayout.Grid3x3).toBe(3);
    expect(TownLayout.Random).toBe(4);
  });
});
