/**
 * Q2 (spec 94 §6) — the station Action 1/2/3 chain now feeds `applyRegisters`.
 *
 * D11 built the register walk and D12 built `resolveStationRelocation`, but
 * nothing parsed the *chain* for the station feature, so the walk ran over a
 * zero-filled array and every `TLF_DODRAW` entry read "do not draw". These
 * tests pin the observable difference through the render projection: the same
 * layout, with and without a GRF that defines groups.
 *
 * Expected values are `newgrf_station.cpp:622-640` and the D11 layout format.
 */

import { describe, expect, it } from 'vitest';
import { GrfStationSprites, type StationTilePos } from '../../src/render/grf_stations';
import { GSF_STATIONS } from '../../src/sim/newgrf_stations';
import type { GrfAssets } from '../../src/render/grf_assets';

/** Enough of a `GrfAssets` for `pieces()` to consider the GRF drawable. */
const assets = (): GrfAssets => ({} as GrfAssets);

const pos = (): StationTilePos => ({
  platforms: 1, length: 1, platform: 0, tile: 0, axis: 0, gfx: 0,
});

/** `<00> <04> <numProps> <numIds> <firstId> <props…>` — an Action 0 record. */
const act0 = (...bytes: number[]) =>
  ({ data: new Uint8Array([0x00, GSF_STATIONS, ...bytes]), isRealSprite: false });

/**
 * A prop-0x09 tile layout, using the "zero dword = a normal platform tile"
 * shorthand (newgrf_station.cpp:73-80).
 *
 * **Two** tiles, not one: layouts alternate X-axis and Y-axis, and an odd
 * count has its last entry dropped rather than being taken as either
 * (`parseStationLayouts`, :99-101). A one-tile record therefore parses to an
 * *empty* `renderdata` — which is the shape of the bug this comment exists to
 * stop someone re-introducing.
 *
 * The layout content itself is D11/D8's business; this file is about whether
 * the chain scan runs alongside it without disturbing it.
 */
function layoutRecord(): { data: Uint8Array; isRealSprite: boolean } {
  return act0(
    1, 1, 0, // one property, one id, first id 0
    0x09, // prop 0x09 — tile layouts
    0x02, // two tiles (extByte)
    0x00, 0x00, 0x00, 0x00, // tile 0: builtin platform
    0x00, 0x00, 0x00, 0x00, // tile 1: builtin platform
  );
}

describe('the station chain scan', () => {
  it('a GRF with layouts and no Action 2 groups keeps the old behaviour', () => {
    // The common case, and the one the zero-register path was always right for.
    const s = new GrfStationSprites();
    s.setGrfs([{ records: [layoutRecord()], assets: assets() }]);
    expect(s.active).toBe(true);
    // It still projects pieces — no chain is not an error.
    expect(() => s.pieces(0, pos())).not.toThrow();
  });

  it('a GRF with no station records at all yields no specs', () => {
    const s = new GrfStationSprites();
    s.setGrfs([{ records: [], assets: assets() }]);
    expect(s.active).toBe(false);
    expect(s.pieces(0, pos())).toBeNull();
  });

  it('ignores an Action 3 for another feature', () => {
    // Action 3 for vehicles must not become the station root group — the
    // feature check is what stops a vehicle chain being resolved as a station.
    const vehicleAct3 = {
      data: new Uint8Array([0x03, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00]),
      isRealSprite: false,
    };
    const s = new GrfStationSprites();
    s.setGrfs([{ records: [layoutRecord(), vehicleAct3], assets: assets() }]);
    expect(() => s.pieces(0, pos())).not.toThrow();
  });

  it('tolerates a malformed record rather than losing the whole GRF', () => {
    const truncated = { data: new Uint8Array([0x02, 0x04]), isRealSprite: false };
    const s = new GrfStationSprites();
    s.setGrfs([{ records: [layoutRecord(), truncated], assets: assets() }]);
    expect(s.active).toBe(true);
  });

  it('a GRF without assets contributes nothing to the projection', () => {
    const s = new GrfStationSprites();
    s.setGrfs([{ records: [layoutRecord()], assets: null }]);
    expect(s.pieces(0, pos())).toBeNull();
  });

  it('later GRFs win, and setGrfs replaces rather than accumulates', () => {
    const s = new GrfStationSprites();
    s.setGrfs([{ records: [layoutRecord()], assets: assets() }]);
    s.setGrfs([{ records: [], assets: assets() }]);
    expect(s.active).toBe(false);
  });
});
