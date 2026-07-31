/**
 * Extract the per-climate sprite-replacement index tables from upstream
 * ref/openttd/src/table/landscape_sprite.h into TypeScript.
 *
 * Non-temperate climates load a second GRF whose sprites overwrite specific
 * base-set sprite ids (gfxinit.cpp:186-197 `LoadGrfFileIndexed`). The ranges
 * are inclusive [first, last] pairs, consumed in table order against the
 * climate GRF's sprites read sequentially from index 0.
 *
 * Usage: node tools/extract-landscape-sprites.mjs
 */

import { readFileSync, writeFileSync } from 'node:fs';

const SRC = 'ref/openttd/src/table/landscape_sprite.h';
const OUT = 'src/render/data/landscape_sprites.ts';

const text = readFileSync(SRC, 'utf8');

function table(name) {
  const start = text.indexOf(`_landscape_spriteindexes_${name}[] = {`);
  if (start < 0) throw new Error(`table ${name} not found`);
  const end = text.indexOf('};', start);
  const body = text.slice(start, end);
  const pairs = [...body.matchAll(/\{\s*(0x[0-9A-Fa-f]+),\s*(0x[0-9A-Fa-f]+)\s*\}/g)].map((m) => [
    parseInt(m[1], 16),
    parseInt(m[2], 16),
  ]);
  if (pairs.length === 0) throw new Error(`table ${name} parsed empty`);
  return pairs;
}

const tables = {
  arctic: table('arctic'),
  tropic: table('tropic'),
  toyland: table('toyland'),
};

const render = (pairs) => pairs.map(([a, b]) => `  [0x${a.toString(16)}, 0x${b.toString(16)}],`).join('\n');

writeFileSync(
  OUT,
  `/**
 * Per-climate sprite-replacement ranges — GENERATED, do not edit.
 * Source: ref/openttd/src/table/landscape_sprite.h
 * Regenerate: node tools/extract-landscape-sprites.mjs
 *
 * Inclusive [firstSpriteId, lastSpriteId] pairs in upstream SpriteID space.
 * The climate GRF's sprites are read sequentially and written into these
 * ranges in order (gfxinit.cpp:82-105 \`LoadGrfFileIndexed\`).
 */

export type SpriteRange = readonly [number, number];

/** ${tables.arctic.length} ranges. */
export const LANDSCAPE_SPRITES_ARCTIC: readonly SpriteRange[] = [
${render(tables.arctic)}
];

/** ${tables.tropic.length} ranges. */
export const LANDSCAPE_SPRITES_TROPIC: readonly SpriteRange[] = [
${render(tables.tropic)}
];

/** ${tables.toyland.length} ranges. */
export const LANDSCAPE_SPRITES_TOYLAND: readonly SpriteRange[] = [
${render(tables.toyland)}
];

/** The climate GRF filename + replacement table for a landscape, or null for temperate. */
export function landscapeSpriteSet(
  landscape: string,
): { file: string; ranges: readonly SpriteRange[] } | null {
  switch (landscape) {
    case 'arctic': return { file: 'ogfxc_arctic.grf', ranges: LANDSCAPE_SPRITES_ARCTIC };
    case 'tropic': return { file: 'ogfxh_tropical.grf', ranges: LANDSCAPE_SPRITES_TROPIC };
    case 'toyland': return { file: 'ogfxt_toyland.grf', ranges: LANDSCAPE_SPRITES_TOYLAND };
    default: return null; // temperate uses the base set unmodified
  }
}
`,
  'utf8',
);

console.log(
  `wrote ${OUT} (arctic ${tables.arctic.length}, tropic ${tables.tropic.length}, toyland ${tables.toyland.length} ranges)`,
);
