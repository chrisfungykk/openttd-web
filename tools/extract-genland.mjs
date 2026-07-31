/**
 * Extract `_make_desert_or_rainforest_data` from upstream
 * ref/openttd/src/table/genland.h into a TypeScript table.
 *
 * Same approach as tools/extract-effects.mjs: the table is parsed from the C++
 * source rather than hand-typed, so a re-pin regenerates it verbatim.
 *
 * Usage: node tools/extract-genland.mjs
 */

import { readFileSync, writeFileSync } from 'node:fs';

const SRC = 'ref/openttd/src/table/genland.h';
const OUT = 'src/sim/data/genland.ts';

const text = readFileSync(SRC, 'utf8');
const body = text.slice(text.indexOf('_make_desert_or_rainforest_data'));
const end = body.indexOf('};');
if (end < 0) throw new Error('table terminator not found');

const entries = [...body.slice(0, end).matchAll(/M\(\s*(-?\d+),\s*(-?\d+)\s*\)/g)].map((m) => [
  Number(m[1]),
  Number(m[2]),
]);
if (entries.length === 0) throw new Error('no entries parsed');

const rows = entries.map(([x, y]) => `  [${x}, ${y}],`).join('\n');

writeFileSync(
  OUT,
  `/**
 * Desert/rainforest neighbourhood offsets — GENERATED, do not edit.
 * Source: ref/openttd/src/table/genland.h (\`_make_desert_or_rainforest_data\`)
 * Regenerate: node tools/extract-genland.mjs
 *
 * ${entries.length} (x, y) tile offsets approximating a circle of radius ~6:
 * the 11x11 square [-5..5]^2 plus corner-fill points out to radius 6.
 */

export const DESERT_OR_RAINFOREST_OFFSETS: ReadonlyArray<readonly [number, number]> = [
${rows}
];
`,
  'utf8',
);

console.log(`wrote ${OUT} (${entries.length} offsets)`);
