/**
 * D6 (spec 70) — cargo classes, the express test and the NewGRF cargo
 * translation table.
 *
 * Expected values are `_default_cargo` (table/cargo_const.h:58-76),
 * `CargoClass` (cargotype.h:49-67), the MCF's express test (mcf.cpp:288-290)
 * and `TranslateCargo` (newgrf/newgrf_act3.cpp:36-65).
 */

import { describe, expect, it } from 'vitest';
import {
  CARGO_SPECS, CargoClass, isCargoInClass, isExpressCargo, cargoByLabel,
  climateDependentCargoTable, climateIndependentCargoTable, cargoesForClimate,
} from '../../src/sim/data/cargo';
import {
  translateCargo, cargoTranslationTable, buildCargoMap,
  CTYPE_PURCHASE, CTYPE_DEFAULT_NA,
} from '../../src/sim/newgrf_cargo';

describe('D6 cargo classes (cargo_const.h:58-76)', () => {
  it('gives every default cargo its upstream class set', () => {
    const expected: Record<string, number> = {
      passengers: CargoClass.Passengers,
      coal: CargoClass.Bulk | CargoClass.NonPotable,
      mail: CargoClass.Mail,
      oil: CargoClass.Liquid | CargoClass.NonPotable,
      livestock: CargoClass.PieceGoods | CargoClass.NonPotable,
      goods: CargoClass.Express,
      grain: CargoClass.Bulk | CargoClass.Potable,
      wood: CargoClass.PieceGoods,
      iron_ore: CargoClass.Bulk | CargoClass.NonPotable,
      steel: CargoClass.PieceGoods,
      valuables: CargoClass.Armoured,
    };
    for (const [cargo, classes] of Object.entries(expected)) {
      expect(CARGO_SPECS[cargo]!.classes).toBe(classes);
    }
  });

  it('gives every default cargo its four-character label', () => {
    const labels: Record<string, string> = {
      passengers: 'PASS', coal: 'COAL', mail: 'MAIL', oil: 'OIL_',
      livestock: 'LVST', goods: 'GOOD', grain: 'GRAI', wood: 'WOOD',
      iron_ore: 'IORE', steel: 'STEL', valuables: 'VALU',
    };
    for (const [cargo, label] of Object.entries(labels)) {
      expect(CARGO_SPECS[cargo]!.label).toBe(label);
    }
  });

  it('numbers the temperate bitnums 0-10 in roster order', () => {
    // N1 (spec 79): the table now declares every climate's cargo, so this is
    // the *temperate roster's* bitnums rather than the whole table's. The
    // non-temperate entries continue from 11, and three of them deliberately
    // share a slot with a temperate cargo (grain/wheat/maize at 6, and the
    // valuables family at 10) — the bitnum is the translation slot, not an id.
    expect(cargoesForClimate('temperate').map((id) => CARGO_SPECS[id]!.bitnum))
      .toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('tests a single class bit', () => {
    expect(isCargoInClass('coal', CargoClass.Bulk)).toBe(true);
    expect(isCargoInClass('coal', CargoClass.Liquid)).toBe(false);
    expect(isCargoInClass('oil', CargoClass.Liquid)).toBe(true);
  });

  it('returns false for a cargo that does not exist', () => {
    expect(isCargoInClass('unobtainium', CargoClass.Bulk)).toBe(false);
  });
});

describe('D6 the express test (mcf.cpp:288-290)', () => {
  it('is passengers, mail or the Express class', () => {
    expect(isExpressCargo('passengers')).toBe(true);
    expect(isExpressCargo('mail')).toBe(true);
    expect(isExpressCargo('goods')).toBe(true);
  });

  it('is false for the bulk and piece-goods cargoes', () => {
    for (const c of ['coal', 'oil', 'grain', 'wood', 'iron_ore', 'steel', 'livestock']) {
      expect(isExpressCargo(c)).toBe(false);
    }
  });

  it('disagrees with S1\'s !freight approximation on goods (spec 70 §2)', () => {
    // This is the bug the class port fixes: goods is freight *and* Express,
    // so upstream routes it by time where !freight routed it by distance.
    const goods = CARGO_SPECS['goods']!;
    expect(goods.freight).toBe(true);
    expect(isExpressCargo('goods')).toBe(true);
    expect(!goods.freight).not.toBe(isExpressCargo('goods'));
  });

  it('agrees with !freight on every other cargo, bar the Express ones', () => {
    // N1: the non-temperate rosters add two more cargoes that are freight *and*
    // Express — toyland's sweets (upstream `CT_CANDY`, the toyland "goods") and
    // arctic/tropic food. Same disagreement as goods, same cause, so they are
    // named here rather than widening the rule.
    const expressFreight = new Set(['goods', 'sweets', 'food']);
    for (const spec of Object.values(CARGO_SPECS)) {
      if (expressFreight.has(spec.id)) continue;
      expect(isExpressCargo(spec.id), spec.id).toBe(!spec.freight);
    }
    for (const id of expressFreight) {
      expect(CARGO_SPECS[id]!.freight).toBe(true);
      expect(isExpressCargo(id)).toBe(true);
    }
  });

  it('keeps freight independent of the classes', () => {
    // is_freight is its own field (cargotype.h:85), feeding only the train
    // weight multiplier — it is not derived from the class bits.
    expect(CARGO_SPECS['valuables']!.freight).toBe(true);
    expect(isCargoInClass('valuables', CargoClass.Armoured)).toBe(true);
  });
});

describe('D6 label lookup', () => {
  it('maps a label back to its cargo', () => {
    expect(cargoByLabel('GOOD')).toBe('goods');
    expect(cargoByLabel('OIL_')).toBe('oil');
  });

  it('returns null for an unknown label', () => {
    expect(cargoByLabel('XXXX')).toBeNull();
  });
});

describe('D6 default translation tables (cargotype.cpp:45-125)', () => {
  it('has 12 climate-dependent slots, indexed by cargo index', () => {
    const t = climateDependentCargoTable();
    expect(t).toHaveLength(12);
    expect(t[0]).toBe('PASS');
    expect(t[5]).toBe('GOOD');
    // A slot this climate does not have is CT_INVALID, our empty string.
    expect(t[11]).toBe('');
  });

  it('has 32 climate-independent slots, indexed by bitnum', () => {
    const t = climateIndependentCargoTable();
    expect(t).toHaveLength(32);
    expect(t[0]).toBe('PASS');
    expect(t[10]).toBe('VALU');
    expect(t[31]).toBe('');
  });

  it('agrees on content for the temperate set we carry', () => {
    // Both tables are built from the *active climate's* roster
    // (`SetupCargoForClimate`, cargotype.cpp:71-101), so they hold the same
    // labels and differ only in how they are indexed.
    const dep = climateDependentCargoTable().filter((l) => l !== '');
    const ind = climateIndependentCargoTable().filter((l) => l !== '');
    expect(new Set(dep)).toEqual(new Set(ind));
  });

  it('gives each climate its own tables, in both indexings (N1, spec 79)', () => {
    // Slot 6 is the grain family: the *dependent* index says which slot the
    // climate put it in, the *independent* one says which cargo the shared
    // bitnum resolves to. Both move with the climate.
    expect(climateDependentCargoTable('arctic')[6]).toBe('WHEA');
    expect(climateDependentCargoTable('tropic')[6]).toBe('MAIZ');
    expect(climateDependentCargoTable('toyland')[6]).toBe('TOFF');
    expect(climateIndependentCargoTable('arctic')[6]).toBe('WHEA');
    expect(climateIndependentCargoTable('tropic')[6]).toBe('MAIZ');
    expect(climateIndependentCargoTable('toyland')[21]).toBe('TOFF');
  });

  it('leaves a bitnum no active cargo claims empty', () => {
    // Rubber is bitnum 16 and tropic-only, so a temperate GRF reading slot 16
    // must get nothing rather than a cargo the map cannot carry.
    expect(climateIndependentCargoTable('temperate')[16]).toBe('');
    expect(climateIndependentCargoTable('tropic')[16]).toBe('RUBR');
  });
});

describe('D6 GetCargoTranslationTable (newgrf.cpp:521-531)', () => {
  it('prefers the GRF\'s own table when it has one', () => {
    const own = ['GOOD', 'COAL'];
    expect(cargoTranslationTable(own, 8)).toBe(own);
    expect(cargoTranslationTable(own, 6)).toBe(own);
  });

  it('uses the climate-dependent table below version 7', () => {
    expect(cargoTranslationTable(undefined, 6)).toHaveLength(12);
  });

  it('uses the climate-independent table at version 7 and above', () => {
    expect(cargoTranslationTable(undefined, 7)).toHaveLength(32);
    expect(cargoTranslationTable(undefined, 8)).toHaveLength(32);
  });

  it('ignores an empty own table', () => {
    expect(cargoTranslationTable([], 8)).toHaveLength(32);
  });
});

describe('D6 TranslateCargo (newgrf_act3.cpp:36-65)', () => {
  const table = climateIndependentCargoTable();

  it('translates an index through the table to a cargo', () => {
    expect(translateCargo(0, table)).toEqual({ kind: 'cargo', cargo: 'passengers' });
    expect(translateCargo(5, table)).toEqual({ kind: 'cargo', cargo: 'goods' });
  });

  it('follows a GRF\'s own table rather than the default order', () => {
    // The whole point of the indirection: the GRF names GOOD, not "slot 5".
    const own = ['GOOD', 'PASS'];
    expect(translateCargo(0, own)).toEqual({ kind: 'cargo', cargo: 'goods' });
    expect(translateCargo(1, own)).toEqual({ kind: 'cargo', cargo: 'passengers' });
  });

  it('recognises 0xFF as the purchase list before reading the table', () => {
    // 255 is also a valid table index, so the sentinel must win.
    expect(translateCargo(CTYPE_PURCHASE, table)).toEqual({ kind: 'purchase' });
    const bigTable = new Array<string>(256).fill('COAL');
    expect(translateCargo(CTYPE_PURCHASE, bigTable)).toEqual({ kind: 'purchase' });
  });

  it('recognises 0xFE as default-NA for stations and road stops only', () => {
    expect(translateCargo(CTYPE_DEFAULT_NA, table, 0x04)).toEqual({ kind: 'default-na' });
    expect(translateCargo(CTYPE_DEFAULT_NA, table, 0x0f)).toEqual({ kind: 'default-na' });
    // For a vehicle feature it is an ordinary (out-of-range) index.
    expect(translateCargo(CTYPE_DEFAULT_NA, table, 0x00)).toEqual({ kind: 'invalid' });
  });

  it('rejects an index past the end of the table', () => {
    expect(translateCargo(40, table)).toEqual({ kind: 'invalid' });
    expect(translateCargo(2, ['PASS', 'COAL'])).toEqual({ kind: 'invalid' });
  });

  it('rejects a slot this climate does not carry', () => {
    expect(translateCargo(20, table)).toEqual({ kind: 'invalid' });
    // N1: the same index is a real cargo elsewhere — temperate has no slot 11,
    // arctic's is food.
    expect(translateCargo(11, climateDependentCargoTable('temperate')))
      .toEqual({ kind: 'invalid' });
    expect(translateCargo(11, climateDependentCargoTable('arctic')))
      .toEqual({ kind: 'cargo', cargo: 'food' });
  });

  it('rejects a label we have no cargo for', () => {
    expect(translateCargo(0, ['NUKE'])).toEqual({ kind: 'invalid' });
  });
});

describe('D6 buildCargoMap (the reverse table)', () => {
  it('maps our cargo ids to the GRF\'s indices', () => {
    const m = buildCargoMap(['GOOD', 'COAL']);
    expect(m.get('goods')).toBe(0);
    expect(m.get('coal')).toBe(1);
  });

  it('omits a cargo the table does not carry', () => {
    expect(buildCargoMap(['GOOD']).has('coal')).toBe(false);
  });

  it('keeps the first index when a label repeats', () => {
    expect(buildCargoMap(['COAL', 'COAL']).get('coal')).toBe(0);
  });

  it('skips empty slots', () => {
    const m = buildCargoMap(['', 'COAL']);
    expect(m.get('coal')).toBe(1);
    expect(m.size).toBe(1);
  });
});
