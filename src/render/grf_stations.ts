/**
 * NewGRF station layout → drawable pieces (D8, spec 72 §4).
 *
 * The render tier's half: a parsed station tile layout becomes the same
 * `InfraPiece` list the built-in station art produces, so the retro renderer
 * draws it through the path it already has. Sprites that are the GRF's own
 * resolve to the `grf:<grf>:<index>` atlas key D1 introduced.
 *
 * Three.js-free — this is a projection, not a renderer.
 */

import {
  GSF_STATIONS, scanStationSpecs, stationTileLayout,
  type StationSpec, type StationScanRecord,
} from '../sim/newgrf_stations';
import {
  SPRITE_MODIFIER_CUSTOM_SPRITE, prepareLayout, processRegisters, drawableEntries,
  type SpriteLayout,
} from '../sim/newgrf_layout';
import {
  parseAction1, parseAction2, parseAction3,
  type SpriteGroup, type SpriteSet,
} from '../sim/newgrf_groups';
import { buildRegistry, type GroupRegistry } from '../sim/newgrf_resolve';
import {
  resolveStationRelocation, type StationVarState,
} from '../sim/newgrf_station_vars';
import { grfSpriteKey } from './grf_vehicles';
import type { InfraPiece } from './retro_infra';
import type { GrfAssets } from './grf_assets';

/**
 * A piece keyed by *atlas key* rather than sprite id, because a GRF's own
 * sprite has no global id (spec 65 §8). The retro renderer resolves either.
 */
export interface KeyedPiece {
  key: string;
  kind: 'ground' | 'billboard';
}

/** Where a station tile sits within its station, for layout selection. */
export interface StationTilePos {
  platforms: number;
  length: number;
  platform: number;
  tile: number;
  axis: number;
  /** D12 (spec 76): station gfx byte — bit 0 is the axis. */
  gfx?: number;
  /** D12: cargo waiting, for the sprite-group ramp. */
  waiting?: ReadonlyMap<string, number>;
  /** D12: days since the original base year (variable 0xFA). */
  buildDate?: number;
}

/** One sprite reference → an atlas key, or null when it cannot be drawn. */
function spriteKey(sprite: number, grf: number): string | null {
  if (sprite === 0) return null; // dropped by DODRAW, or simply absent
  if ((sprite & SPRITE_MODIFIER_CUSTOM_SPRITE) !== 0) {
    return grfSpriteKey(grf, (sprite & ~SPRITE_MODIFIER_CUSTOM_SPRITE) >>> 0);
  }
  return String(sprite);
}

export class GrfStationSprites {
  /** Per-GRF station specs, in load order. */
  private specs: Map<number, StationSpec>[] = [];
  private assets: (GrfAssets | null)[] = [];

  /**
   * Q2 (spec 94 §6): per-GRF Action 1/2/3 chains for the station feature.
   *
   * D12 built `resolveStationRelocation` and D11 built the register walk, but
   * nothing ever parsed the *chain* for stations, so `applyRegisters` ran over
   * a zero-filled array and every `TLF_DODRAW` entry read "do not draw". This
   * is the missing scan — the same shape `newgrf_vehicle_sprites.ts:87-125`
   * uses for vehicles.
   */
  private chains: (StationChain | null)[] = [];

  /** Replace the whole set — the GRF list is the source of truth. */
  setGrfs(entries: readonly { records: readonly StationScanRecord[]; assets: GrfAssets | null }[]): void {
    this.specs = entries.map((e) => scanStationSpecs(e.records));
    this.assets = entries.map((e) => e.assets);
    this.chains = entries.map((e) => scanStationChain(e.records));
  }

  /** Does any loaded GRF define station layouts? */
  get active(): boolean {
    return this.specs.some((m) => [...m.values()].some((s) => s.renderdata.length > 0));
  }

  /**
   * The pieces for one station tile, or null to fall back to the built-in art.
   *
   * `specId` is the GRF's **station spec id**, not our station id: upstream a
   * player picks a station *class and type* when building, and that choice is
   * stored per station. Our build command has no such picker, so every station
   * takes spec 0 — the GRF's first — which is what upstream's own default
   * selection resolves to. Wiring a picker is spec 72 §5's deferral.
   *
   * Later GRFs win, as everywhere else in the load order. A spec that yields no
   * drawable piece is treated as no spec at all — a station whose every sprite
   * failed to resolve should draw the default platform, not nothing.
   */
  pieces(specId: number, pos: StationTilePos): KeyedPiece[] | null {
    for (let g = this.specs.length - 1; g >= 0; g--) {
      if (!this.assets[g]) continue;
      const spec = this.specs[g]!.get(specId);
      if (!spec) continue;
      const layout = stationTileLayout(
        spec, pos.platforms, pos.length, pos.platform, pos.tile, pos.axis);
      if (!layout) continue;

      // D12 (spec 76 §5): an *advanced* layout (D11) carries registers, and
      // running them is what makes `TLF_DODRAW` and the sprite offsets do
      // something. A prop-09 layout has none, so this is a no-op for it.
      const resolved = layout.registers
        ? applyRegisters({
          ground: layout.ground, seq: layout.seq, registers: layout.registers,
          consistentMaxOffset: 0, invalid: false,
        }, pos, this.chains[g] ?? null, specId)
        : { ground: layout.ground, seq: layout.seq };

      const out: KeyedPiece[] = [];
      const ground = spriteKey(resolved.ground.sprite, g);
      if (ground) out.push({ key: ground, kind: 'ground' });
      for (const entry of resolved.seq) {
        const key = spriteKey(entry.image.sprite, g);
        if (key) out.push({ key, kind: 'billboard' });
      }
      if (out.length > 0) return out;
    }
    return null;
  }

  /**
   * Every GRF sprite any station layout can draw, for atlas pre-packing — the
   * same closed-set argument as the vehicle sprites (spec 65 §8). Station tiles
   * are static, so this only matters across rebuilds, but the atlas is built
   * once and a tile placed afterwards must find its sprite already in it.
   */
  allSprites(): { grf: number; spriteIndex: number }[] {
    const out: { grf: number; spriteIndex: number }[] = [];
    const seen = new Set<string>();
    for (let g = 0; g < this.specs.length; g++) {
      if (!this.assets[g]) continue;
      for (const spec of this.specs[g]!.values()) {
        for (const layout of spec.renderdata) {
          for (const s of [layout.ground.sprite, ...layout.seq.map((e) => e.image.sprite)]) {
            if ((s & SPRITE_MODIFIER_CUSTOM_SPRITE) === 0) continue;
            const idx = (s & ~SPRITE_MODIFIER_CUSTOM_SPRITE) >>> 0;
            const k = `${g}:${idx}`;
            if (seen.has(k)) continue;
            seen.add(k);
            out.push({ grf: g, spriteIndex: idx });
          }
        }
      }
    }
    return out;
  }

  assetsFor(grf: number): GrfAssets | null {
    return this.assets[grf] ?? null;
  }
}

/**
 * One GRF's station Action 1/2/3 chain — the registry plus the id→group map.
 */
interface StationChain {
  registry: GroupRegistry;
  /** GRF-local station spec id → its root sprite-group id (Action 3). */
  rootGroup: Map<number, number>;
  /** The Action 3 default, used for a spec id no map names. */
  defaultGroup: number | null;
}

/**
 * Scan a GRF's records for the station feature's Action 1/2/3 chain
 * (spec 94 §6). Returns null when the GRF defines no groups, which is the
 * common case and keeps `applyRegisters` on its old zero-register path.
 *
 * Deliberately tolerant per record, like every sibling scan: a group we cannot
 * parse contributes nothing rather than failing the file.
 */
function scanStationChain(records: readonly StationScanRecord[]): StationChain | null {
  const groups: SpriteGroup[] = [];
  const sets: SpriteSet[] = [];
  const rootGroup = new Map<number, number>();
  let defaultGroup: number | null = null;

  for (const rec of records) {
    if (rec.isRealSprite || rec.data.length === 0) continue;
    const action = rec.data[0]!;
    try {
      if (action === 0x01) {
        const set = parseAction1(rec.data);
        if (set.feature === GSF_STATIONS) sets.push(set);
      } else if (action === 0x02) {
        groups.push(parseAction2(rec.data));
      } else if (action === 0x03) {
        const m = parseAction3(rec.data);
        if (m.feature !== GSF_STATIONS) continue;
        for (const id of m.ids) rootGroup.set(id, m.defaultGroup);
        defaultGroup = m.defaultGroup;
      }
    } catch {
      // Malformed record: skip it, keep what parsed.
    }
  }

  if (groups.length === 0) return null;
  return { registry: buildRegistry(groups, sets), rootGroup, defaultGroup };
}

/**
 * D12 + Q2: run a layout's register pass (`GetCustomStationRelocation`,
 * newgrf_station.cpp:622-640).
 *
 * `prepareLayout` prepends the ground and records which var10 values need
 * resolving; `processRegisters` runs once per value. Upstream is explicit that
 * this must happen *whatever* the resolve returned (:627-631: "ProcessRegisters
 * must be called no matter the type of the sprite resolve result"), because the
 * register operations matter even when the sprite offset is never used.
 *
 * **Q2 supplies the register values.** D12 left this walking a zero-filled
 * array — the honest state at the time, since nothing parsed the station
 * feature's Action 2/3 chain, and a zero register means "do not draw" for a
 * `TLF_DODRAW` entry. With `chain` present, each var10 now resolves through
 * `resolveStationRelocation`, whose `TemporaryStorageArray` *is* the register
 * file. Without a chain the old behaviour stands, which is correct for a GRF
 * that defines layouts and no groups.
 */
function applyRegisters(
  layout: SpriteLayout, pos: StationTilePos, chain: StationChain | null, specId: number,
): { ground: SpriteLayout['ground']; seq: SpriteLayout['seq'] } {
  const prepared = prepareLayout(layout);
  const rootId = chain
    ? chain.rootGroup.get(specId) ?? chain.defaultGroup
    : null;

  for (let var10 = 0; var10 < 8; var10++) {
    if ((prepared.var10Values & (1 << var10)) === 0) continue;
    if (chain && rootId !== null && rootId !== undefined) {
      const { offset, registers } = resolveStationRelocation(
        rootId, chain.registry, stationVarStateFor(pos), var10, 0, null,
      );
      processRegisters(prepared, registers, var10, offset);
    } else {
      processRegisters(prepared, new Array<number>(0x110).fill(0), var10, 0);
    }
  }

  const entries = drawableEntries(prepared);
  // `prepareLayout` put the ground first (spec 71 §5).
  const ground = entries[0]?.image ?? layout.ground;
  return { ground, seq: entries.slice(1) };
}

/** The tile's position, in the shape the station variable scope reads. */
function stationVarStateFor(pos: StationTilePos): StationVarState {
  return {
    station: {
      platforms: pos.platforms,
      length: pos.length,
      platform: pos.platform,
      tile: pos.tile,
      gfx: pos.gfx ?? pos.axis,
      ...(pos.buildDate === undefined ? {} : { buildDate: pos.buildDate }),
    },
  };
}

/** Built-in pieces, re-keyed so both paths speak the same language. */
export function keyedFrom(pieces: readonly InfraPiece[]): KeyedPiece[] {
  return pieces.map((p) => ({ key: String(p.spriteId), kind: p.kind }));
}
