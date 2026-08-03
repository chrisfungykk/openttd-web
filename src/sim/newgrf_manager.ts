/**
 * NewGRF configuration list (P1, spec 61 §3-§4) — pure.
 *
 * `GRFConfig` / `GRFConfigList` (newgrf_config.h:158-210): an **ordered** list
 * of loaded GRFs with their parameters and status. Order is meaning — later
 * entries override earlier ones, because each applies its Action 0 property
 * sets in turn over the accumulated roster.
 */

import { parseGrf, readRecords, type GrfInfo } from './newgrf';
import {
  parseAction14, emptyStaticInfo, setParameterDefaults, getParamValue, setParamValue,
  type GrfStaticInfo, type GrfParamInfo,
} from './newgrf_act14';
import { RAIL_ENGINES, type RailEngineSpec } from './data/rail_engines';
import { GrfErrorList, GrfErrorSeverity, type GrfLoadError } from './newgrf_load';

/** `GRFStatus` (newgrf_config.h:33-38). */
export enum GrfStatus {
  Unknown = 0,
  Disabled,
  NotFound,
  Initialised,
  Activated,
}

/** One entry of the config list. */
export interface GrfConfig {
  /** The raw file, kept so the roster can be rebuilt on reorder or reload. */
  data: Uint8Array;
  /** Display filename, as the user supplied it. */
  filename: string;
  grfId: string;
  status: GrfStatus;
  /** Action 8 identity + Action 0 decode. */
  info: GrfInfo;
  /** Action 14 static info: name, description, declared parameters. */
  staticInfo: GrfStaticInfo;
  /** The GRF's parameter dwords. */
  params: number[];
  /**
   * Q1 (spec 93 §1): `GRFConfig::errors` (newgrf_config.h:167) — what
   * `DisableGrf` recorded, deduplicated by source line. Empty for a clean GRF.
   * The manager window shows these, which is what P1 deferred until there was
   * something to show.
   */
  errors: GrfLoadError[];
}

/**
 * The Action 14 payload of a GRF, if it has one. A malformed file yields null
 * rather than throwing: upstream treats Action 14 as advisory, and a GRF whose
 * static info is broken still loads.
 */
export function findAction14(data: Uint8Array): Uint8Array | null {
  let records: { data: Uint8Array; isRealSprite: boolean }[];
  try {
    ({ records } = readRecords(data));
  } catch {
    return null;
  }
  for (const rec of records) {
    if (rec.isRealSprite || rec.data.length === 0) continue;
    if (rec.data[0] === 0x14) return rec.data.subarray(1);
  }
  return null;
}

/**
 * Build a config entry from a raw file: Action 8 identity, the Action 0
 * decode, and the Action 14 static info with its parameter defaults applied
 * (`SetParameterDefaults`, newgrf_config.cpp:200-215).
 */
export function makeGrfConfig(data: Uint8Array, filename: string): GrfConfig {
  const info = parseGrf(data, RAIL_ENGINES);
  const a14 = findAction14(data);
  const staticInfo = a14 ? parseAction14(a14) : emptyStaticInfo();

  // Q1: a rejected decode now records *why*, not just that it happened. Our
  // train decode stops at the first unknown property without reporting which
  // one, so the property parameter is 0 here — the message shape is upstream's
  // and the number is the honest "not captured" rather than a guess. The
  // feature scanners in `newgrf_load.ts` report their property number properly.
  const errors = new GrfErrorList();
  if (info.disabled) {
    errors.add(GrfErrorSeverity.Fatal, 0, 'STR_NEWGRF_ERROR_UNKNOWN_PROPERTY');
  }

  return {
    data,
    filename,
    grfId: info.grfId,
    // A GRF the Action 0 decode rejected is Disabled; everything else has been
    // read but not yet applied.
    status: info.disabled ? GrfStatus.Disabled : GrfStatus.Initialised,
    info,
    staticInfo,
    params: setParameterDefaults(staticInfo),
    errors: errors.errors,
  };
}

/** The name to show: Action 14's, else Action 8's, else the filename. */
export function grfDisplayName(c: GrfConfig): string {
  if (c.staticInfo.name !== '') return c.staticInfo.name;
  if (c.info.name !== '') return c.info.name;
  return c.filename;
}

/** The parameters a GRF actually declares, capped by its own `NPAR`. */
export function declaredParams(c: GrfConfig): GrfParamInfo[] {
  return c.staticInfo.params.slice(0, c.staticInfo.numValidParams);
}

export function readParam(c: GrfConfig, p: GrfParamInfo): number {
  return getParamValue(c.params, p);
}
export function writeParam(c: GrfConfig, p: GrfParamInfo, value: number): void {
  setParamValue(c.params, p, value);
}

/**
 * The ordered GRF list. A browser has no filesystem scan, so there is no
 * `_all_grfs` equivalent: the list is exactly what the user has added.
 */
export class GrfConfigList {
  readonly items: GrfConfig[] = [];

  add(data: Uint8Array, filename: string): GrfConfig {
    const c = makeGrfConfig(data, filename);
    this.items.push(c);
    return c;
  }

  remove(index: number): boolean {
    if (index < 0 || index >= this.items.length) return false;
    this.items.splice(index, 1);
    return true;
  }

  /** Move an entry by `delta` places, clamped. Returns its new index. */
  move(index: number, delta: number): number {
    if (index < 0 || index >= this.items.length) return index;
    const to = Math.min(Math.max(index + delta, 0), this.items.length - 1);
    if (to === index) return index;
    const [item] = this.items.splice(index, 1);
    this.items.splice(to, 0, item!);
    return to;
  }

  /** Ids of every entry, in load order. */
  ids(): string[] {
    return this.items.map((c) => c.grfId);
  }

  /** The raw files, in load order — what the sim replays on load. */
  buffers(): Uint8Array[] {
    return this.items.map((c) => c.data);
  }
}

/**
 * Fold the whole list into a roster (spec 61 §4). Later entries override
 * earlier ones, which is why reordering changes the result: each GRF's
 * overrides are applied over what the previous ones produced, not over the
 * base table.
 */
export function rosterFromList(
  list: GrfConfigList, base: readonly RailEngineSpec[] = RAIL_ENGINES,
): RailEngineSpec[] {
  let roster: RailEngineSpec[] = [...base];
  for (const c of list.items) {
    if (c.status === GrfStatus.Disabled) continue;
    if (c.info.trainOverrides.size === 0) continue;
    roster = roster.map((e) => c.info.trainOverrides.get(e.id) ?? e);
  }
  return roster;
}
