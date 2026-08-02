/**
 * N1 (Roadmap v5, spec 79): the non-temperate industry and cargo rosters.
 *
 * Oracles from upstream: `_default_climate_cargo` (`cargo_const.h:103-110`),
 * the `_default_cargo` payment rows (`:57-100`), and each industry's climate
 * availability and rates (`build_industry.h:1150-1480`).
 *
 * The load-bearing test is the last one: a temperate map must generate the
 * *identical* industries it did before N1, because the temperate weights are
 * unchanged and every non-temperate row carries weight 0 there. If that drifts,
 * the whole determinism corpus is invalidated by a data-only phase.
 */

import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim';
import {
  CARGO_SPECS, CLIMATE_CARGO, MIXED_CARGO, cargoesForClimate, climateHasCargo,
  cargoByLabel, climateDependentCargoTable, climateIndependentCargoTable,
  resolveCargo, isMixedCargo, type Landscape,
} from '../../src/sim/data/cargo';
import {
  INDUSTRY_SPECS, industriesForClimate, industryInClimate,
} from '../../src/sim/data/industries';
import { Industry } from '../../src/sim/industry';

const CLIMATES: Landscape[] = ['temperate', 'arctic', 'tropic', 'toyland'];

describe('climate cargo rosters (cargo_const.h:103-110)', () => {
  it('gives every climate twelve slots', () => {
    for (const c of CLIMATES) expect(CLIMATE_CARGO[c]).toHaveLength(12);
  });

  it('matches upstream\'s temperate roster, unchanged from before N1', () => {
    expect([...CLIMATE_CARGO.temperate]).toEqual([
      'passengers', 'coal', 'mail', 'oil', 'livestock', 'goods',
      'grain', 'wood', 'iron_ore', 'steel', 'valuables', '',
    ]);
  });

  it('matches upstream\'s arctic roster', () => {
    expect([...CLIMATE_CARGO.arctic]).toEqual([
      'passengers', 'coal', 'mail', 'oil', 'livestock', 'goods',
      'wheat', 'wood', '', 'paper', 'gold', 'food',
    ]);
  });

  it('matches upstream\'s tropic roster, with the higher-paying oil and wood', () => {
    expect([...CLIMATE_CARGO.tropic]).toEqual([
      'passengers', 'rubber', 'mail', 'oil_tropic', 'fruit', 'goods',
      'maize', 'wood_tropic', 'copper_ore', 'water', 'diamonds', 'food',
    ]);
  });

  it('matches upstream\'s toyland roster', () => {
    expect([...CLIMATE_CARGO.toyland]).toEqual([
      'passengers', 'sugar', 'mail', 'toys', 'batteries', 'sweets',
      'toffee', 'cola', 'candyfloss', 'bubbles', 'plastic', 'fizzy_drinks',
    ]);
  });

  it('leaves the void slots empty: 11 in temperate, 8 in arctic', () => {
    // Upstream's indices 33 and 34 — real `_default_cargo` rows that exist only
    // to fill a slot the climate does not use.
    expect(CLIMATE_CARGO.temperate[11]).toBe('');
    expect(CLIMATE_CARGO.arctic[8]).toBe('');
    expect(cargoesForClimate('temperate')).toHaveLength(11);
    expect(cargoesForClimate('arctic')).toHaveLength(11);
    expect(cargoesForClimate('tropic')).toHaveLength(12);
    expect(cargoesForClimate('toyland')).toHaveLength(12);
  });

  it('names only cargoes that exist', () => {
    for (const c of CLIMATES) {
      for (const id of cargoesForClimate(c)) {
        expect(CARGO_SPECS[id], `${c} names a missing cargo ${id}`).toBeDefined();
      }
    }
  });

  it('carries passengers, mail and goods in every climate — toyland renames goods', () => {
    for (const c of CLIMATES) {
      expect(climateHasCargo(c, 'passengers')).toBe(true);
      expect(climateHasCargo(c, 'mail')).toBe(true);
    }
    // Toyland's slot 5 is sweets, not goods — the "town goods" slot is renamed.
    expect(climateHasCargo('toyland', 'goods')).toBe(false);
    expect(climateHasCargo('toyland', 'sweets')).toBe(true);
  });
});

describe('subtropic oil and wood pay more (cargo_const.h:64, :73)', () => {
  it('gives tropic oil the higher initial payment', () => {
    expect(CARGO_SPECS['oil']!.initialPayment).toBe(4437);
    expect(CARGO_SPECS['oil_tropic']!.initialPayment).toBe(4892);
  });

  it('gives tropic wood a much higher initial payment', () => {
    expect(CARGO_SPECS['wood']!.initialPayment).toBe(5005);
    expect(CARGO_SPECS['wood_tropic']!.initialPayment).toBe(7964);
  });

  it('keeps the shared label, which is why label lookup needs the climate', () => {
    expect(CARGO_SPECS['oil_tropic']!.label).toBe('OIL_');
    expect(CARGO_SPECS['wood_tropic']!.label).toBe('WOOD');
  });

  it('resolves a shared label to the entry the climate carries', () => {
    expect(cargoByLabel('OIL_', 'temperate')).toBe('oil');
    expect(cargoByLabel('OIL_', 'tropic')).toBe('oil_tropic');
    expect(cargoByLabel('WOOD', 'arctic')).toBe('wood');
    expect(cargoByLabel('WOOD', 'tropic')).toBe('wood_tropic');
  });

  it('falls back to the temperate entry with no climate given', () => {
    // The historical behaviour, and correct for every unique label.
    expect(cargoByLabel('OIL_')).toBe('oil');
    expect(cargoByLabel('COAL')).toBe('coal');
  });

  it('returns null for a label the climate does not carry', () => {
    expect(cargoByLabel('COAL', 'toyland')).toBeNull();
    expect(cargoByLabel('NOPE', 'temperate')).toBeNull();
  });
});

describe('cargo bitnums (the climate-independent translation slots)', () => {
  it('shares slot 6 between grain, wheat and maize', () => {
    expect(CARGO_SPECS['grain']!.bitnum).toBe(6);
    expect(CARGO_SPECS['wheat']!.bitnum).toBe(6);
    expect(CARGO_SPECS['maize']!.bitnum).toBe(6);
  });

  it('shares slot 10 between valuables, gold and diamonds', () => {
    expect(CARGO_SPECS['valuables']!.bitnum).toBe(10);
    expect(CARGO_SPECS['gold']!.bitnum).toBe(10);
    expect(CARGO_SPECS['diamonds']!.bitnum).toBe(10);
  });

  it('gives the renamed cargoes different payments — the slot is not the price', () => {
    expect(CARGO_SPECS['wheat']!.initialPayment).toBe(4778); // as grain
    expect(CARGO_SPECS['maize']!.initialPayment).toBe(4322); // ~10% less
  });
});

describe('the GRF translation tables', () => {
  it('gives the twelve climate-dependent slots per climate', () => {
    expect(climateDependentCargoTable('temperate')).toEqual([
      'PASS', 'COAL', 'MAIL', 'OIL_', 'LVST', 'GOOD',
      'GRAI', 'WOOD', 'IORE', 'STEL', 'VALU', '',
    ]);
    expect(climateDependentCargoTable('toyland')[1]).toBe('SUGR');
  });

  it('defaults to temperate, which is the pre-N1 behaviour', () => {
    expect(climateDependentCargoTable()).toEqual(climateDependentCargoTable('temperate'));
  });

  it('keeps the climate-independent table indexed by bitnum, per climate', () => {
    // "Climate-independent" names the *indexing*, not the contents:
    // `SetupCargoForClimate` (cargotype.cpp:71-101) fills this one from the
    // active roster too, so a bitnum no active cargo claims stays empty.
    expect(climateIndependentCargoTable('temperate')[0]).toBe('PASS');
    expect(climateIndependentCargoTable('temperate')[16]).toBe('');
    expect(climateIndependentCargoTable('tropic')[16]).toBe('RUBR');
    expect(climateIndependentCargoTable('toyland')[26]).toBe('FZDR');
  });
});

describe('MixedCargoType (cargo_type.h:81-86, newgrf.cpp:626-642)', () => {
  it('resolves the grain family per climate', () => {
    expect(resolveCargo('mixed:grain', 'temperate')).toBe('grain');
    expect(resolveCargo('mixed:grain', 'arctic')).toBe('wheat');
    expect(resolveCargo('mixed:grain', 'tropic')).toBe('maize');
  });

  it('resolves the livestock family per climate', () => {
    expect(resolveCargo('mixed:livestock', 'temperate')).toBe('livestock');
    expect(resolveCargo('mixed:livestock', 'arctic')).toBe('livestock');
    expect(resolveCargo('mixed:livestock', 'tropic')).toBe('fruit');
  });

  it('resolves the valuables family per climate', () => {
    expect(resolveCargo('mixed:valuables', 'temperate')).toBe('valuables');
    expect(resolveCargo('mixed:valuables', 'arctic')).toBe('gold');
    expect(resolveCargo('mixed:valuables', 'tropic')).toBe('diamonds');
  });

  it('takes the first candidate the climate carries, in upstream order', () => {
    // `GetActiveCargoLabel` walks the list; arctic carries neither grain nor
    // maize, so wheat wins by being the only one present, not by position.
    expect(MIXED_CARGO['mixed:grain']).toEqual(['grain', 'wheat', 'maize']);
  });

  it('returns null where no candidate exists — toyland has no grain family', () => {
    expect(resolveCargo('mixed:grain', 'toyland')).toBeNull();
    expect(resolveCargo('mixed:valuables', 'toyland')).toBeNull();
  });

  it('routes oil and wood through the same mechanism, by climate', () => {
    // These vary through a *shared label* rather than a `MixedCargoType`, but
    // the resolution is the same: the entry the active climate carries. Reading
    // them as literals is what would give a tropic refinery the temperate
    // payment (spec 79 §1).
    expect(resolveCargo('mixed:oil', 'temperate')).toBe('oil');
    expect(resolveCargo('mixed:oil', 'arctic')).toBe('oil');
    expect(resolveCargo('mixed:oil', 'tropic')).toBe('oil_tropic');
    expect(resolveCargo('mixed:wood', 'temperate')).toBe('wood');
    expect(resolveCargo('mixed:wood', 'tropic')).toBe('wood_tropic');
    expect(resolveCargo('mixed:oil', 'toyland')).toBeNull();
  });

  it('passes a plain cargo through, and rejects one the climate lacks', () => {
    expect(resolveCargo('coal', 'temperate')).toBe('coal');
    expect(resolveCargo('coal', 'toyland')).toBeNull();
  });

  it('recognises a placeholder', () => {
    expect(isMixedCargo('mixed:grain')).toBe(true);
    expect(isMixedCargo('grain')).toBe(false);
  });
});

describe('resolved industry cargo (Industry construction)', () => {
  const build = (specId: string, climate: Landscape): Industry => {
    const spec = INDUSTRY_SPECS.find((s) => s.id === specId)!;
    return new Industry(1, spec, 0, climate);
  };

  it('gives a temperate farm grain and livestock, exactly as before N1', () => {
    const farm = build('farm', 'temperate');
    expect(farm.produces.map((p) => p.cargo)).toEqual(['grain', 'livestock']);
    expect(farm.rates).toEqual([10, 10]);
  });

  it('gives an arctic farm wheat instead of grain', () => {
    expect(build('farm', 'arctic').produces.map((p) => p.cargo)).toEqual(['wheat', 'livestock']);
  });

  it('gives a tropic farm maize and fruit', () => {
    expect(build('farm_tropic', 'tropic').produces.map((p) => p.cargo)).toEqual(['maize']);
    expect(build('fruit_plantation', 'tropic').produces.map((p) => p.cargo)).toEqual(['fruit']);
  });

  it('resolves accepted cargo too', () => {
    expect(build('factory', 'temperate').accepts).toEqual(['livestock', 'grain', 'steel']);
    expect(build('food_processing_plant', 'arctic').accepts).toEqual(['livestock', 'wheat']);
    expect(build('food_processing_plant', 'tropic').accepts).toEqual(['fruit', 'maize']);
  });

  it('drops a cargo whose family the climate does not carry', () => {
    // Not a case worldgen produces (the specs and rosters agree), but the
    // arrays must stay in step with `rates`/`waiting` if it ever did.
    const bank = build('bank', 'toyland');
    expect(bank.produces).toHaveLength(0);
    expect(bank.rates).toHaveLength(0);
    expect(bank.waiting).toHaveLength(0);
  });
});

describe('industry climate availability (build_industry.h)', () => {
  it('keeps every pre-N1 industry available in temperate', () => {
    const ids = industriesForClimate('temperate').map((s) => s.id);
    for (const id of [
      'coal_mine', 'power_station', 'sawmill', 'forest', 'oil_refinery',
      'factory', 'steel_mill', 'farm', 'oil_wells', 'iron_mine', 'bank',
    ]) {
      expect(ids, `temperate lost ${id}`).toContain(id);
    }
  });

  it('places no non-temperate industry on a temperate map', () => {
    const ids = industriesForClimate('temperate').map((s) => s.id);
    for (const id of ['gold_mine', 'copper_mine', 'toy_factory', 'water_tower']) {
      expect(ids).not.toContain(id);
    }
  });

  it('gives arctic its own roster: paper and gold, no steel', () => {
    const ids = industriesForClimate('arctic').map((s) => s.id);
    expect(ids).toContain('paper_mill');
    expect(ids).toContain('printing_works');
    expect(ids).toContain('gold_mine');
    expect(ids).not.toContain('steel_mill');
    expect(ids).not.toContain('iron_mine');
  });

  it('gives tropic its own chain: rubber, copper, water, no coal', () => {
    const ids = industriesForClimate('tropic').map((s) => s.id);
    expect(ids).toContain('rubber_plantation');
    expect(ids).toContain('copper_mine');
    expect(ids).toContain('water_supply');
    expect(ids).toContain('water_tower');
    expect(ids).toContain('factory_tropic');
    expect(ids).not.toContain('coal_mine');
    expect(ids).not.toContain('power_station');
  });

  it('gives toyland a roster that shares nothing with temperate', () => {
    const toy = new Set(industriesForClimate('toyland').map((s) => s.id));
    const temp = new Set(industriesForClimate('temperate').map((s) => s.id));
    for (const id of toy) expect(temp.has(id)).toBe(false);
    expect(toy.has('candy_factory')).toBe(true);
    expect(toy.has('bubble_generator')).toBe(true);
  });

  it('shares oil wells and the refinery across three climates', () => {
    for (const c of ['temperate', 'arctic', 'tropic'] as const) {
      expect(industryInClimate(INDUSTRY_SPECS.find((s) => s.id === 'oil_wells')!, c)).toBe(true);
      expect(industryInClimate(INDUSTRY_SPECS.find((s) => s.id === 'oil_refinery')!, c)).toBe(true);
    }
    expect(industryInClimate(INDUSTRY_SPECS.find((s) => s.id === 'oil_wells')!, 'toyland')).toBe(false);
  });

  it('inverts the bank\'s cargo direction in the tropic/arctic variant', () => {
    // The temperate bank *produces* the valuables-family cargo; bank2 *accepts*
    // it. Same building, opposite direction — which is why it is a separate row.
    const temperate = INDUSTRY_SPECS.find((s) => s.id === 'bank')!;
    const other = INDUSTRY_SPECS.find((s) => s.id === 'bank_tropic')!;
    expect(temperate.produces.map((p) => p.cargo)).toContain('mixed:valuables');
    expect(other.produces).toHaveLength(0);
    expect(other.accepts).toContain('mixed:valuables');
    // …and the family resolves to a different cargo in each climate.
    expect(resolveCargo('mixed:valuables', 'arctic')).toBe('gold');
    expect(resolveCargo('mixed:valuables', 'tropic')).toBe('diamonds');
  });

  it('gives the tropic factory a different input chain', () => {
    const f = INDUSTRY_SPECS.find((s) => s.id === 'factory_tropic')!;
    expect(f.accepts).toEqual(['rubber', 'copper_ore', 'mixed:wood']);
    // …and its wood is the higher-paying subtropic entry.
    expect(resolveCargo('mixed:wood', 'tropic')).toBe('wood_tropic');
  });

  it('gives the tropic farm one cargo at rate 11, resolving to maize', () => {
    const f = INDUSTRY_SPECS.find((s) => s.id === 'farm_tropic')!;
    expect(f.produces).toEqual([{ cargo: 'mixed:grain', rate: 11 }]);
    expect(resolveCargo(f.produces[0]!.cargo, 'tropic')).toBe('maize');
    // The temperate farm is two cargoes at 10 each — a separate row, not an override.
    const temperate = INDUSTRY_SPECS.find((s) => s.id === 'farm')!;
    expect(temperate.produces).toHaveLength(2);
  });

  it('keeps the lumber mill out of worldgen in every climate', () => {
    // Upstream places it via CHECK_LUMBERMILL, not by random weight.
    const mill = INDUSTRY_SPECS.find((s) => s.id === 'lumber_mill')!;
    for (const c of CLIMATES) expect(industryInClimate(mill, c)).toBe(false);
  });

  it('names only cargoes its climate carries, once mixed families resolve', () => {
    // The check that found the `MixedCargoType` requirement: read as literals,
    // an arctic farm "produces grain", a cargo arctic does not carry.
    for (const c of CLIMATES) {
      for (const spec of industriesForClimate(c)) {
        for (const p of spec.produces) {
          const resolved = resolveCargo(p.cargo, c);
          expect(resolved, `${c}/${spec.id} produces ${p.cargo}`).not.toBeNull();
          expect(climateHasCargo(c, resolved!)).toBe(true);
        }
        for (const a of spec.accepts) {
          const resolved = resolveCargo(a, c);
          expect(resolved, `${c}/${spec.id} accepts ${a}`).not.toBeNull();
          expect(climateHasCargo(c, resolved!)).toBe(true);
        }
      }
    }
  });
});

describe('worldgen', () => {
  const generate = (landscape: Landscape, climateRosters: boolean): string[] => {
    const sim = new Simulation(4242, { mapSizeX: 64, mapSizeY: 64, landscape });
    sim.generateWorld({ terrainType: 1, quantitySeaLakes: 0, smoothness: 1 });
    if (climateRosters) sim.state.enableClimateRosters();
    sim.state.industryManager.generate(8);
    return [...sim.state.industryManager.industries.values()].map((i) => i.spec.id).sort();
  };

  it('leaves a temperate map identical whether or not the flag is set', () => {
    // The load-bearing check for a data-only phase: the temperate weights did
    // not change and every new row is weight 0 there, so the RNG sequence and
    // the placed industries must be the same either way. If this drifts, the
    // determinism corpus is invalidated.
    expect(generate('temperate', true)).toEqual(generate('temperate', false));
  });

  it('places only temperate industries on a temperate map', () => {
    const temperate = new Set(industriesForClimate('temperate').map((s) => s.id));
    for (const id of generate('temperate', true)) expect(temperate.has(id)).toBe(true);
  });

  it('places only that climate\'s industries with the flag on', () => {
    for (const c of ['arctic', 'tropic', 'toyland'] as const) {
      const allowed = new Set(industriesForClimate(c).map((s) => s.id));
      const placed = generate(c, true);
      expect(placed.length).toBeGreaterThan(0);
      for (const id of placed) expect(allowed.has(id), `${c} placed ${id}`).toBe(true);
    }
  });

  it('falls back to the temperate roster without the flag, whatever the map', () => {
    // A toyland map with the flag off still generates temperate industries —
    // wrong for the world, but exactly what pre-N1 did, which is what keeps an
    // existing save reproducible.
    const temperate = new Set(industriesForClimate('temperate').map((s) => s.id));
    for (const id of generate('toyland', false)) expect(temperate.has(id)).toBe(true);
  });

  it('is deterministic for a given seed and climate', () => {
    expect(generate('tropic', true)).toEqual(generate('tropic', true));
  });
});
