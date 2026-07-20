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
}

export const INDUSTRY_SPECS: readonly IndustrySpec[] = [
  { id: 'coal_mine', name: 'Coal Mine', costMultiplier: 210, appearCreation: [8, 8, 0, 0], produces: [{ cargo: 'coal', rate: 15 }], accepts: [], life: 'extractive', size: [4, 4] },
  { id: 'power_station', name: 'Power Station', costMultiplier: 240, appearCreation: [5, 5, 0, 0], produces: [], accepts: ['coal'], life: 'blackhole', size: [4, 4] },
  { id: 'sawmill', name: 'Sawmill', costMultiplier: 224, appearCreation: [5, 0, 0, 0], produces: [{ cargo: 'goods', rate: 0 }], accepts: ['wood'], life: 'processing', size: [4, 4] },
  { id: 'forest', name: 'Forest', costMultiplier: 200, appearCreation: [5, 5, 0, 0], produces: [{ cargo: 'wood', rate: 13 }], accepts: [], life: 'organic', size: [4, 4] },
  { id: 'oil_refinery', name: 'Oil Refinery', costMultiplier: 244, appearCreation: [4, 4, 4, 0], produces: [{ cargo: 'goods', rate: 0 }], accepts: ['oil'], life: 'processing', size: [4, 4] },
  { id: 'factory', name: 'Factory', costMultiplier: 208, appearCreation: [5, 0, 0, 0], produces: [{ cargo: 'goods', rate: 0 }], accepts: ['livestock', 'grain', 'steel'], life: 'processing', size: [4, 4] },
  { id: 'steel_mill', name: 'Steel Mill', costMultiplier: 215, appearCreation: [5, 0, 0, 0], produces: [{ cargo: 'steel', rate: 0 }], accepts: ['iron_ore'], life: 'processing', size: [4, 4] },
  { id: 'farm', name: 'Farm', costMultiplier: 250, appearCreation: [9, 9, 0, 0], produces: [{ cargo: 'grain', rate: 10 }, { cargo: 'livestock', rate: 10 }], accepts: [], life: 'organic', size: [3, 3] },
  { id: 'oil_wells', name: 'Oil Wells', costMultiplier: 220, appearCreation: [4, 5, 5, 0], produces: [{ cargo: 'oil', rate: 12 }], accepts: [], life: 'extractive', size: [3, 3] },
  { id: 'iron_mine', name: 'Iron Ore Mine', costMultiplier: 210, appearCreation: [5, 0, 0, 0], produces: [{ cargo: 'iron_ore', rate: 10 }], accepts: [], life: 'extractive', size: [4, 4] },
  { id: 'bank', name: 'Bank', costMultiplier: 255, appearCreation: [7, 4, 0, 0], produces: [{ cargo: 'valuables', rate: 6 }], accepts: ['valuables'], life: 'blackhole', size: [2, 2] },
];
