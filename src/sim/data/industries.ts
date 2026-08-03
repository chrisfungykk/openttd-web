/**
 * Industry specs — temperate set, exact port.
 *
 * Upstream: ref/openttd @ 15.3, src/table/build_industry.h:1150+
 * (_origin_industry_specs MI rows). appearCreation = random worldgen
 * probability weight [temperate,arctic,tropic,toyland]; rates = units/step.
 */

export type IndustryLife = 'extractive' | 'organic' | 'processing' | 'blackhole';

export interface IndustrySpec {
  id: string;
  name: string;
  costMultiplier: number;
  /** [temperate, arctic, tropic, toyland] worldgen weights. */
  appearCreation: [number, number, number, number];
  produces: Array<{ cargo: string; rate: number }>;
  accepts: string[];
  life: IndustryLife;
  /** Tile footprint (w×h simplification of upstream tile tables). */
  size: [number, number];
  /**
   * Q3 (spec 95 §4): `IndustrySpec::behaviour` (industrytype.h:59-82) as a
   * bitmask over `IndustryBehaviour`. Absent = no flags, which is exactly the
   * pre-Q3 model, so only the rows that name one change.
   *
   * Two flags actually do something today: `PlantFields` (the farm's fields)
   * and `CutTrees` (the lumber mill's only source of production — N1's note
   * that a lumber mill cannot be founded usefully without it).
   */
  behaviour?: number;
  /**
   * Q3 (spec 95 §5): `input_cargo_multiplier[input][output]`
   * (industrytype.h:118) — a **matrix**, not the single flat 256 our
   * `acceptCargo` applied. Absent = all-256, i.e. today's arithmetic exactly.
   */
  inputMultiplier?: readonly (readonly number[])[];
}

export const INDUSTRY_SPECS: readonly IndustrySpec[] = [
  { id: 'coal_mine', name: 'Coal Mine', costMultiplier: 210, appearCreation: [8, 8, 0, 0], produces: [{ cargo: 'coal', rate: 15 }], accepts: [], life: 'extractive', size: [4, 4] },
  { id: 'power_station', name: 'Power Station', costMultiplier: 240, appearCreation: [5, 5, 0, 0], produces: [], accepts: ['coal'], life: 'blackhole', size: [4, 4] },
  { id: 'sawmill', name: 'Sawmill', costMultiplier: 224, appearCreation: [5, 0, 0, 0], produces: [{ cargo: 'goods', rate: 0 }], accepts: ['mixed:wood'], life: 'processing', size: [4, 4] },
  { id: 'forest', name: 'Forest', costMultiplier: 200, appearCreation: [5, 5, 0, 0], produces: [{ cargo: 'mixed:wood', rate: 13 }], accepts: [], life: 'organic', size: [4, 4] },
  { id: 'oil_refinery', name: 'Oil Refinery', costMultiplier: 244, appearCreation: [4, 4, 4, 0], produces: [{ cargo: 'goods', rate: 0 }], accepts: ['mixed:oil'], life: 'processing', size: [4, 4] },
  // N1: `MCT_LIVESTOCK_FRUIT` / `MCT_GRAIN_WHEAT_MAIZE` — cargoes named by role
  // and resolved against the climate (cargo.ts `resolveCargo`, spec 79 §1).
  // Temperate resolves them to livestock and grain, which is what this row said
  // before N1, so nothing changes for a temperate game.
  { id: 'factory', name: 'Factory', costMultiplier: 208, appearCreation: [5, 0, 0, 0], produces: [{ cargo: 'goods', rate: 0 }], accepts: ['mixed:livestock', 'mixed:grain', 'steel'], life: 'processing', size: [4, 4] },
  { id: 'steel_mill', name: 'Steel Mill', costMultiplier: 215, appearCreation: [5, 0, 0, 0], produces: [{ cargo: 'steel', rate: 0 }], accepts: ['iron_ore'], life: 'processing', size: [4, 4] },
  // Q3: IndustryBehaviour::PlantFields (bit 0) — the farm plants the fields
  // around it (industry_cmd.cpp:1048-1097), which nothing did before.
  { id: 'farm', name: 'Farm', costMultiplier: 250, appearCreation: [9, 9, 0, 0], produces: [{ cargo: 'mixed:grain', rate: 10 }, { cargo: 'mixed:livestock', rate: 10 }], accepts: [], life: 'organic', size: [3, 3], behaviour: 1 << 0 },
  { id: 'oil_wells', name: 'Oil Wells', costMultiplier: 220, appearCreation: [4, 5, 5, 0], produces: [{ cargo: 'mixed:oil', rate: 12 }], accepts: [], life: 'extractive', size: [3, 3] },
  { id: 'iron_mine', name: 'Iron Ore Mine', costMultiplier: 210, appearCreation: [5, 0, 0, 0], produces: [{ cargo: 'iron_ore', rate: 10 }], accepts: [], life: 'extractive', size: [4, 4] },
  { id: 'bank', name: 'Bank', costMultiplier: 255, appearCreation: [7, 4, 0, 0], produces: [{ cargo: 'mixed:valuables', rate: 6 }], accepts: ['mixed:valuables'], life: 'blackhole', size: [2, 2] },

  // ---- N1 (spec 79 §2): the non-temperate rows (build_industry.h:1150-1480) ----
  // `appearCreation` is upstream's `ag1..ag4` group — the random-worldgen weight
  // per landscape, and a zero there is what actually keeps an industry off a
  // map. A `mixed:` cargo is one named by role and resolved against the climate
  // (spec 79 §1), which is how `mixed:wood` becomes the higher-paying subtropic
  // wood on a tropic map without a second row.

  // Arctic.
  { id: 'printing_works', name: 'Printing Works', costMultiplier: 208, appearCreation: [0, 5, 0, 0], produces: [{ cargo: 'goods', rate: 0 }], accepts: ['paper'], life: 'processing', size: [4, 4] },
  { id: 'paper_mill', name: 'Paper Mill', costMultiplier: 227, appearCreation: [0, 5, 0, 0], produces: [{ cargo: 'paper', rate: 0 }], accepts: ['mixed:wood'], life: 'processing', size: [4, 4] },
  { id: 'gold_mine', name: 'Gold Mine', costMultiplier: 208, appearCreation: [0, 4, 0, 0], produces: [{ cargo: 'mixed:valuables', rate: 7 }], accepts: [], life: 'extractive', size: [4, 4] },
  // Arctic + tropic. Upstream's `food_process`.
  { id: 'food_processing_plant', name: 'Food Processing Plant', costMultiplier: 206, appearCreation: [0, 3, 4, 0], produces: [{ cargo: 'food', rate: 0 }], accepts: ['mixed:livestock', 'mixed:grain'], life: 'processing', size: [4, 4] },
  // `bank2` — the tropic/arctic bank. It **accepts** valuables where the
  // temperate bank produces them: the same building with the cargo direction
  // inverted, which is why it is a separate row rather than a climate flag.
  { id: 'bank_tropic', name: 'Bank', costMultiplier: 151, appearCreation: [0, 6, 5, 0], produces: [], accepts: ['mixed:valuables'], life: 'blackhole', size: [2, 2] },

  // Tropic.
  { id: 'copper_mine', name: 'Copper Ore Mine', costMultiplier: 205, appearCreation: [0, 0, 4, 0], produces: [{ cargo: 'copper_ore', rate: 10 }], accepts: [], life: 'extractive', size: [4, 4] },
  { id: 'diamond_mine', name: 'Diamond Mine', costMultiplier: 213, appearCreation: [0, 0, 4, 0], produces: [{ cargo: 'mixed:valuables', rate: 7 }], accepts: [], life: 'extractive', size: [4, 4] },
  { id: 'fruit_plantation', name: 'Fruit Plantation', costMultiplier: 225, appearCreation: [0, 0, 4, 0], produces: [{ cargo: 'mixed:livestock', rate: 10 }], accepts: [], life: 'organic', size: [4, 4] },
  { id: 'rubber_plantation', name: 'Rubber Plantation', costMultiplier: 218, appearCreation: [0, 0, 4, 0], produces: [{ cargo: 'rubber', rate: 10 }], accepts: [], life: 'organic', size: [4, 4] },
  { id: 'water_supply', name: 'Water Supply', costMultiplier: 199, appearCreation: [0, 0, 4, 0], produces: [{ cargo: 'water', rate: 12 }], accepts: [], life: 'extractive', size: [3, 3] },
  { id: 'water_tower', name: 'Water Tower', costMultiplier: 115, appearCreation: [0, 0, 8, 0], produces: [], accepts: ['water'], life: 'blackhole', size: [2, 2] },
  // `factory2` — the tropic factory, on a different input chain entirely.
  { id: 'factory_tropic', name: 'Factory', costMultiplier: 208, appearCreation: [0, 0, 4, 0], produces: [{ cargo: 'goods', rate: 0 }], accepts: ['rubber', 'copper_ore', 'mixed:wood'], life: 'processing', size: [4, 4] },
  // `farm2` — maize only, rate 11 (the temperate farm is 10+10).
  { id: 'farm_tropic', name: 'Farm', costMultiplier: 250, appearCreation: [0, 0, 2, 0], produces: [{ cargo: 'mixed:grain', rate: 11 }], accepts: [], life: 'organic', size: [3, 3] },
  // Weight 0 in every climate: the lumber mill is placed by the player, not by
  // worldgen (upstream's `CHECK_LUMBERMILL` + `CutTrees` behaviour).
  // Q3: IndustryBehaviour::CutTrees (bit 1). Its production rate is 0 because
  // *all* of its output comes from chopping (industry_cmd.cpp:1113-1141) — N1
  // recorded that without this flag the lumber mill produces nothing at all.
  { id: 'lumber_mill', name: 'Lumber Mill', costMultiplier: 135, appearCreation: [0, 0, 0, 0], produces: [{ cargo: 'mixed:wood', rate: 0 }], accepts: [], life: 'processing', size: [4, 4], behaviour: 1 << 1 },

  // Toyland.
  { id: 'candyfloss_forest', name: 'Candyfloss Forest', costMultiplier: 195, appearCreation: [0, 0, 0, 5], produces: [{ cargo: 'candyfloss', rate: 13 }], accepts: [], life: 'organic', size: [4, 4] },
  { id: 'candy_factory', name: 'Candy Factory', costMultiplier: 206, appearCreation: [0, 0, 0, 5], produces: [{ cargo: 'sweets', rate: 0 }], accepts: ['sugar', 'toffee', 'candyfloss'], life: 'processing', size: [4, 4] },
  { id: 'battery_farm', name: 'Battery Farm', costMultiplier: 187, appearCreation: [0, 0, 0, 4], produces: [{ cargo: 'batteries', rate: 11 }], accepts: [], life: 'organic', size: [4, 4] },
  { id: 'cola_wells', name: 'Cola Wells', costMultiplier: 193, appearCreation: [0, 0, 0, 5], produces: [{ cargo: 'cola', rate: 12 }], accepts: [], life: 'extractive', size: [4, 4] },
  { id: 'toy_shop', name: 'Toy Shop', costMultiplier: 133, appearCreation: [0, 0, 0, 4], produces: [], accepts: ['toys'], life: 'blackhole', size: [2, 2] },
  { id: 'toy_factory', name: 'Toy Factory', costMultiplier: 163, appearCreation: [0, 0, 0, 5], produces: [{ cargo: 'toys', rate: 0 }], accepts: ['plastic', 'batteries'], life: 'processing', size: [4, 4] },
  { id: 'plastic_fountains', name: 'Plastic Fountains', costMultiplier: 192, appearCreation: [0, 0, 0, 5], produces: [{ cargo: 'plastic', rate: 14 }], accepts: [], life: 'extractive', size: [4, 4] },
  { id: 'fizzy_drink_factory', name: 'Fizzy Drink Factory', costMultiplier: 177, appearCreation: [0, 0, 0, 4], produces: [{ cargo: 'fizzy_drinks', rate: 0 }], accepts: ['cola', 'bubbles'], life: 'processing', size: [4, 4] },
  { id: 'bubble_generator', name: 'Bubble Generator', costMultiplier: 203, appearCreation: [0, 0, 0, 5], produces: [{ cargo: 'bubbles', rate: 13 }], accepts: [], life: 'extractive', size: [4, 4] },
  { id: 'toffee_quarry', name: 'Toffee Quarry', costMultiplier: 213, appearCreation: [0, 0, 0, 5], produces: [{ cargo: 'toffee', rate: 10 }], accepts: [], life: 'extractive', size: [4, 4] },
  { id: 'sugar_mine', name: 'Sugar Mine', costMultiplier: 210, appearCreation: [0, 0, 0, 4], produces: [{ cargo: 'sugar', rate: 11 }], accepts: [], life: 'extractive', size: [4, 4] },
];

/** N1 (spec 79 §2): the landscapes, in `LandscapeType` order. */
export type IndustryLandscape = 'temperate' | 'arctic' | 'tropic' | 'toyland';

/** Which `appearCreation` column a landscape reads. */
export const CLIMATE_WEIGHT_INDEX: Record<IndustryLandscape, 0 | 1 | 2 | 3> = {
  temperate: 0, arctic: 1, tropic: 2, toyland: 3,
};

/**
 * The industries a climate's worldgen may place.
 *
 * Keyed on the `appearCreation` weight rather than on a separate climate flag:
 * upstream carries both (`clim` and the `ag1..ag4` group) and they agree in
 * every row, and the weight is what the placement loop already reads.
 */
export function industriesForClimate(landscape: IndustryLandscape): IndustrySpec[] {
  return INDUSTRY_SPECS.filter((s) => industryInClimate(s, landscape));
}

/** Whether a climate's worldgen may place this industry. */
export function industryInClimate(spec: IndustrySpec, landscape: IndustryLandscape): boolean {
  return (spec.appearCreation[CLIMATE_WEIGHT_INDEX[landscape]] ?? 0) > 0;
}
