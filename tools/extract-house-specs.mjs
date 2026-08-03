// R2/R3: extract the *rest* of `HouseSpec` from
// ref/openttd/src/table/town_land.h `_original_house_specs` into
// src/sim/data/houses_ext.ts.
//
// The original extraction (spec 10, `src/sim/data/houses.ts`) took the eleven
// fields the growth code needed at the time: years, population, costs, names,
// acceptance, size, climate and zone. R3 needs the ones it left: the
// probability the weighted pick is weighted *by*, the building flags that say
// church/stadium/no-slope/animated, the four random colours, the minimum life,
// and `max_year` — which is not a formality, twenty-odd houses have a real one
// and stop being buildable partway through a game.
//
//   node tools/extract-house-specs.mjs
//
// The MS() macro (town_land.h:1793-1817) supplies fixed values for everything
// it does not take as a parameter:
//
//   probability     16      (the standard value; every original house)
//   random_colour   {COLOUR_BEGIN x4}
//   minimum_life    0
//   extra_flags     {}
//   class_id        HOUSE_NO_CLASS
//   enabled         true
//
// so the only per-row data in the table is min_year / max_year / building_flags
// / building_availability. That is *why* this file exists rather than a hand
// edit: it makes the "everything else is a constant, and here is the constant"
// claim checkable against the macro rather than asserted in a comment.
import { readFileSync, writeFileSync } from 'node:fs';

const src = readFileSync('ref/openttd/src/table/town_land.h', 'utf8');

const start = src.indexOf('_original_house_specs[] = {');
if (start < 0) throw new Error('_original_house_specs not found');
const body = src.slice(start, src.indexOf('\n};', start));

/** `BuildingFlag::X` bit numbers, house.h:37-46. */
const FLAG_BIT = {
  Size1x1: 0, NotSloped: 1, Size2x1: 2, Size1x2: 3,
  Size2x2: 4, IsAnimated: 5, IsChurch: 6, IsStadium: 7,
};

/** `HouseZone` bit numbers, house.h:54-68. Climate bits are 11..15. */
const ZONE_BIT = {
  TownEdge: 0, TownOutskirt: 1, TownOuterSuburb: 2,
  TownInnerSuburb: 3, TownCentre: 4,
  ClimateSubarcticAboveSnow: 11, ClimateTemperate: 12,
  ClimateSubarcticBelowSnow: 13, ClimateSubtropic: 14, ClimateToyland: 15,
};

/** Split a MS(...) argument list at top level, respecting nesting. */
function splitArgs(text) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of text) {
    if (ch === '(' || ch === '{') depth++;
    else if (ch === ')' || ch === '}') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Every `MS( ... )` invocation body, in table order. */
function invocations(text) {
  const out = [];
  let i = 0;
  while ((i = text.indexOf('MS(', i)) >= 0) {
    let depth = 0;
    let j = i + 2;
    for (; j < text.length; j++) {
      if (text[j] === '(') depth++;
      else if (text[j] === ')') {
        depth--;
        if (depth === 0) break;
      }
    }
    out.push(text.slice(i + 3, j));
    i = j + 1;
  }
  return out;
}

const MAX_YEAR = 5000000; // CalendarTime::MAX_YEAR — beyond any playable date.

const rows = invocations(body).map((raw, index) => {
  const a = splitArgs(raw);
  // MS(mnd, mxd, p, rc, bn, rr, mg, ca1, ca2, ca3, bf, ba, cg1, cg2, cg3)
  const [mnd, mxd, , , , , , , , , bf, ba] = a;

  const year = (s) => (s.includes('MAX_YEAR') ? MAX_YEAR : Number(s.trim()));

  let flags = 0;
  for (const m of bf.matchAll(/BuildingFlag::(\w+)/g)) {
    const bit = FLAG_BIT[m[1]];
    if (bit === undefined) throw new Error(`unknown BuildingFlag::${m[1]}`);
    flags |= 1 << bit;
  }

  let availability = 0;
  for (const m of ba.matchAll(/HouseZone::(\w+)/g)) {
    const bit = ZONE_BIT[m[1]];
    if (bit === undefined) throw new Error(`unknown HouseZone::${m[1]}`);
    availability |= 1 << bit;
  }

  return { id: index, minYear: year(mnd), maxYear: year(mxd), flags, availability };
});

if (rows.length !== 110) throw new Error(`expected 110 house specs, got ${rows.length}`);

const lines = rows
  .map((r) => `  { id: 0x${r.id.toString(16).toUpperCase().padStart(2, '0')}, minYear: ${r.minYear}, maxYear: ${r.maxYear}, flags: 0x${r.flags.toString(16).padStart(2, '0')}, availability: 0x${r.availability.toString(16).padStart(4, '0')} },`)
  .join('\n');

writeFileSync(
  'src/sim/data/houses_ext.ts',
  `/**
 * House spec fields the spec-10 extraction left behind (R3, spec 102 §1).
 *
 * Upstream: ref/openttd @ 15.3, src/table/town_land.h:1819 (_original_house_specs)
 * and src/house.h:37-96 (the BuildingFlag / HouseZone bit numbers).
 *
 * \`flags\` is the \`BuildingFlags\` bitfield: bit 0 Size1x1, 1 NotSloped,
 * 2 Size2x1, 3 Size1x2, 4 Size2x2, 5 IsAnimated, 6 IsChurch, 7 IsStadium.
 *
 * \`availability\` is the 16-bit \`HouseZones\` mask carrying **both** halves of
 * upstream's single test: bits 0-4 are the town radius zones (edge..centre) and
 * bits 11-15 the climates (11 subarctic-above-snow, 12 temperate, 13
 * subarctic-below-snow, 14 subtropic, 15 toyland). \`TryBuildTownHouse\`
 * (town_cmd.cpp:2843) tests \`building_availability.All(zones)\` where \`zones\`
 * holds the tile's zone bit and the map's climate bit — so a house is a
 * candidate only when its mask contains both.
 *
 * Fields the MS() macro fixes for every original house, and which therefore
 * are not per-row here (town_land.h:1793-1817): probability 16, random_colour
 * all COLOUR_BEGIN, minimum_life 0, extra_flags {}, class_id HOUSE_NO_CLASS,
 * enabled true. \`houses.ts\` exposes them as named constants.
 *
 * Generated by tools/extract-house-specs.mjs — do not edit by hand.
 */

export interface HouseSpecExt {
  id: number;
  /** First calendar year the house may be built. */
  minYear: number;
  /** Last year; ${MAX_YEAR} = CalendarTime::MAX_YEAR (never expires). */
  maxYear: number;
  /** BuildingFlags bitfield — see the file comment. */
  flags: number;
  /** HouseZones mask — zones in bits 0-4, climates in bits 11-15. */
  availability: number;
}

export const HOUSE_SPECS_EXT: readonly HouseSpecExt[] = [
${lines}
];
`,
);

const withMax = rows.filter((r) => r.maxYear !== MAX_YEAR).length;
const multi = rows.filter((r) => r.flags & 0b11100).length;
console.log(`wrote 110 rows: ${withMax} with a real max_year, ${multi} multi-tile`);
