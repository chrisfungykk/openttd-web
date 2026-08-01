/**
 * NewGRF cargo translation — D6, spec 70 §3-§4. Pure.
 *
 * A NewGRF refers to cargoes by a small index, and what that index *means* is
 * decided by a table of four-character labels. The indirection is the whole
 * point: it is what lets a GRF written for temperate work in arctic, because it
 * names `GOOD` rather than "slot 5".
 *
 * D1 matched Action 3 cargo ids raw, which is the deferral this closes.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf.cpp:521-531            (GetCargoTranslationTable)
 *   src/newgrf_cargo.cpp:80-95        (GetCargoTranslation)
 *   src/newgrf/newgrf_act3.cpp:36-65  (TranslateCargo)
 *   src/cargotype.cpp:45-125          (the two default tables)
 */

import {
  cargoByLabel, climateDependentCargoTable, climateIndependentCargoTable,
} from './data/cargo';

/** Action 3's purchase-list sentinel (`SG_PURCHASE`, act3.cpp:40). */
export const CTYPE_PURCHASE = 0xff;
/** Action 3's stations/road-stops "default, not available" (`SG_DEFAULT_NA`). */
export const CTYPE_DEFAULT_NA = 0xfe;

/** What a translated cargo type resolves to. */
export type TranslatedCargo =
  | { kind: 'cargo'; cargo: string }
  | { kind: 'purchase' }
  | { kind: 'default-na' }
  | { kind: 'invalid' };

/** Features whose 0xFE means "default, not available" rather than a cargo. */
const NA_FEATURES = new Set([0x04 /* stations */, 0x0f /* road stops */]);

/**
 * `GetCargoTranslationTable` (newgrf.cpp:521-531): the GRF's own table if it
 * has one, else the climate-dependent table below version 7, else the
 * climate-independent one.
 */
export function cargoTranslationTable(
  own: readonly string[] | undefined, grfVersion: number,
): readonly string[] {
  if (own && own.length > 0) return own;
  return grfVersion < 7 ? climateDependentCargoTable() : climateIndependentCargoTable();
}

/**
 * `TranslateCargo` (act3.cpp:36-65).
 *
 * The two sentinels are checked **before** the table lookup, because 254 and
 * 255 are also perfectly good table indices — reading the table first would
 * turn a purchase-list mapping into whatever cargo happens to sit at slot 255.
 */
export function translateCargo(
  ctype: number, table: readonly string[], feature = 0x00,
): TranslatedCargo {
  if (ctype === CTYPE_DEFAULT_NA && NA_FEATURES.has(feature)) return { kind: 'default-na' };
  if (ctype === CTYPE_PURCHASE) return { kind: 'purchase' };

  // Out of the table's range, or a slot this climate does not have
  // (`CT_INVALID`, which we spell as the empty label).
  const label = table[ctype];
  if (label === undefined || label === '') return { kind: 'invalid' };

  const cargo = cargoByLabel(label);
  return cargo === null ? { kind: 'invalid' } : { kind: 'cargo', cargo };
}

/**
 * The reverse map (`BuildCargoTranslationMap`, newgrf.cpp:533-545): our cargo
 * id → the index a GRF would use for it. Undefined for a cargo the table does
 * not carry, which is how a GRF says "I do not handle this cargo".
 */
export function buildCargoMap(table: readonly string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (let i = 0; i < table.length; i++) {
    const label = table[i];
    if (label === undefined || label === '') continue;
    const cargo = cargoByLabel(label);
    if (cargo !== null && !out.has(cargo)) out.set(cargo, i);
  }
  return out;
}
