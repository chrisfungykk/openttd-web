/**
 * The NewGRF load boundary — Q1, spec 93 §1, §3, §6. Pure, deterministic.
 *
 * Roadmap v5 shipped nine Action 0 feature parsers and every one of them is
 * *unreachable from gameplay*: the only caller of any `scan*Specs` in the tree
 * is a test. This module is the missing boundary — the thing that runs the
 * scanners over one GRF's records, honours the `grfDisabled` flag they have
 * all carried since Z1, translates GRF-local ids to game ids, and resolves the
 * raw string ids the parsers store.
 *
 * The order matters and is upstream's: scan (which may disable), then check
 * disabled, then translate, then resolve strings. A disabled GRF stops at step
 * two and contributes nothing — `newgrf.cpp:1830` skips it on every later
 * stage, so its specs must never reach the registries a caller reads.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf.cpp:135-157                        (DisableGrf)
 *   src/newgrf.cpp:1830-1848                      (LoadNewGRF's per-stage skip)
 *   src/newgrf_config.h:109-119                   (GRFError)
 *   src/newgrf/newgrf_act0.cpp:112-139            (HandleChangeInfoResult)
 *   src/newgrf_commons.h:198-227                  (OverrideManagerBase)
 *   src/newgrf_commons.cpp:160-185,248-295,303-326 (SetEntitySpec, per feature)
 *   src/newgrf_airport.cpp:137-159                (AirportOverrideManager)
 *   src/newgrf_airporttiles.cpp:69-91             (AirportTileOverrideManager)
 *   src/newgrf/newgrf_stringmapping.cpp:129-165   (MapGRFStringID, Finalise)
 *   src/newgrf_text.cpp:580-589                   (GetGRFStringID)
 */

/* ------------------------------------------------------------------ *
 * §1 — Errors and the disable boundary
 * ------------------------------------------------------------------ */

/**
 * `GRFError::severity` (newgrf_config.h:113). The four `STR_NEWGRF_ERROR_MSG_*`
 * ids, as an enum rather than raw string ids because the severity picks the
 * *wrapper* string, not the message.
 */
export enum GrfErrorSeverity {
  Info = 0,
  Warning = 1,
  Error = 2,
  Fatal = 3,
}

/** The severity's upstream string id (english.txt:3610-3613). */
export const SEVERITY_STRING_ID: readonly string[] = [
  'STR_NEWGRF_ERROR_MSG_INFO',
  'STR_NEWGRF_ERROR_MSG_WARNING',
  'STR_NEWGRF_ERROR_MSG_ERROR',
  'STR_NEWGRF_ERROR_MSG_FATAL',
];

/**
 * One recorded error (`GRFError`, newgrf_config.h:109-119).
 *
 * `params` mirrors upstream's `param_value[2]` and its numbering is upstream's
 * too: `STR_NEWGRF_ERROR_UNKNOWN_PROPERTY` is
 * `"Unknown Action 0 property {4:HEX} (sprite {3:NUM})"`, so `params[0]` is the
 * sprite/NFO line at `{3}` and `params[1]` the property at `{4}`.
 */
export interface GrfLoadError {
  severity: GrfErrorSeverity;
  /** Upstream's `nfo_line`. We walk records, so this is the record index — the
   * same monotonic per-file identity, and the same dedup key. */
  nfoLine: number;
  /** The message's string id, e.g. `STR_NEWGRF_ERROR_UNKNOWN_PROPERTY`. */
  stringId: string;
  params: [number, number];
}

/**
 * The error list with upstream's dedup rule (`DisableGrf`, newgrf.cpp:148-152):
 * an error is appended only if no error for that `nfo_line` exists yet, so a
 * property list that trips repeatedly on one line reports once.
 */
export class GrfErrorList {
  readonly errors: GrfLoadError[] = [];

  add(severity: GrfErrorSeverity, nfoLine: number, stringId: string, param1 = 0): GrfLoadError {
    const existing = this.errors.find((e) => e.nfoLine === nfoLine);
    if (existing) return existing;
    const e: GrfLoadError = { severity, nfoLine, stringId, params: [nfoLine, param1] };
    this.errors.push(e);
    return e;
  }

  get length(): number {
    return this.errors.length;
  }
}

/**
 * `ChangeInfoResult` (newgrf_internal.h:20-26). Our parsers return booleans,
 * but the *policy* they encode is this enum, and the load boundary needs the
 * distinction between "unknown property" and "invalid id" to pick a message.
 */
export enum ChangeInfoResult {
  Success = 0,
  Disabled = 1,
  Unhandled = 2,
  Unknown = 3,
  InvalidId = 4,
}

/**
 * `HandleChangeInfoResult` (act0.cpp:112-139) — returns true when parsing must
 * stop, and records the error as `DisableGrf` would.
 *
 * `CIR_UNKNOWN` falls through into the `CIR_INVALID_ID` arm upstream, which is
 * why one branch handles both; the only difference is the message and the fact
 * that `param_value[1] = property` is stamped for `CIR_UNKNOWN` **only** (an
 * invalid id has no offending property to name).
 */
export function handleChangeInfoResult(
  cir: ChangeInfoResult, errors: GrfErrorList, nfoLine: number, property: number,
): boolean {
  switch (cir) {
    case ChangeInfoResult.Success:
    case ChangeInfoResult.Unhandled:
      return false;
    case ChangeInfoResult.Disabled:
      // Already reported by whoever disabled it; just stop parsing.
      return true;
    case ChangeInfoResult.Unknown:
      errors.add(GrfErrorSeverity.Fatal, nfoLine, 'STR_NEWGRF_ERROR_UNKNOWN_PROPERTY', property);
      return true;
    case ChangeInfoResult.InvalidId:
      errors.add(GrfErrorSeverity.Fatal, nfoLine, 'STR_NEWGRF_ERROR_INVALID_ID');
      return true;
  }
}

/* ------------------------------------------------------------------ *
 * §3 — Override managers: (GRF-local id, GRF id) → game id
 * ------------------------------------------------------------------ */

/** One recorded mapping (`EntityIDMapping`, newgrf_commons.h:186-193). */
export interface EntityIdMapping {
  grfLocalId: number;
  grfId: string;
  substituteId: number;
  /** True once a spec has actually been set for this game id. */
  assigned: boolean;
}

/**
 * `OverrideManagerBase` (newgrf_commons.h:198-227).
 *
 * `maxOffset` is the length of the *original* spec array (the ids a GRF may
 * override); `maxEntities` is originals plus new. A new entity is allocated at
 * the first free slot at or above `maxOffset`, so originals keep their ids.
 */
export class OverrideManager {
  /** `entity_overrides[i]` — which GRF-local id claims original id `i`. */
  private readonly entityOverrides: number[];
  /** `grfid_overrides[i]` — which GRF claims original id `i`. */
  private readonly grfidOverrides: string[];
  private readonly mappings = new Map<number, EntityIdMapping>();

  constructor(
    readonly maxOffset: number,
    readonly maxEntities: number,
    readonly invalidId: number,
  ) {
    this.entityOverrides = new Array<number>(maxOffset).fill(invalidId);
    this.grfidOverrides = new Array<string>(maxOffset).fill('');
  }

  /**
   * `Add` (newgrf_commons.cpp) — a GRF declares that it overrides original id
   * `entityType` with its own local id. Recorded now, consumed by
   * `setEntitySpec` when the spec itself arrives.
   */
  add(localId: number, grfId: string, entityType: number): void {
    if (entityType >= this.maxOffset) return;
    this.entityOverrides[entityType] = localId;
    this.grfidOverrides[entityType] = grfId;
  }

  /**
   * `CheckValidNewID` (newgrf_commons.h:207) — the base accepts everything;
   * `ObjectOverrideManager` overrides it to reject 0xFF (:287).
   */
  protected checkValidNewId(_testId: number): boolean {
    return true;
  }

  /**
   * `AddEntityID` (newgrf_commons.cpp) — resolve, or allocate a game id for, a
   * (local id, GRF id) pair. Returns `invalidId` when the space is full, which
   * every `SetEntitySpec` treats as "ignore this spec" rather than an error.
   */
  addEntityId(grfLocalId: number, grfId: string, substituteId: number): number {
    const existing = this.getId(grfLocalId, grfId);
    if (existing !== this.invalidId) return existing;

    for (let id = this.maxOffset; id < this.maxEntities; id++) {
      if (this.mappings.has(id)) continue;
      if (!this.checkValidNewId(id)) continue;
      this.mappings.set(id, { grfLocalId, grfId, substituteId, assigned: false });
      return id;
    }
    return this.invalidId;
  }

  /** `GetID` (newgrf_commons.cpp:91-101) — the reverse lookup, no allocation. */
  getId(grfLocalId: number, grfId: string): number {
    for (const [id, m] of this.mappings) {
      if (m.grfLocalId === grfLocalId && m.grfId === grfId) return id;
    }
    return this.invalidId;
  }

  /** `GetGRFID` — which GRF owns a game id. */
  getGrfId(entityId: number): string {
    return this.mappings.get(entityId)?.grfId ?? '';
  }

  /** `GetSubstituteID` — the original this game id was copied from. */
  getSubstituteId(entityId: number): number {
    return this.mappings.get(entityId)?.substituteId ?? this.invalidId;
  }

  /** Every allocated game id, ascending — for callers walking the result. */
  allocatedIds(): number[] {
    return [...this.mappings.keys()].sort((a, b) => a - b);
  }

  /**
   * The "claim an override slot" loop shared by the House, IndustryTile,
   * Airport and AirportTile managers (newgrf_commons.cpp:176-184, :285-294;
   * newgrf_airport.cpp:149-158; newgrf_airporttiles.cpp:81-90).
   *
   * Returns the original ids this spec now overrides, in ascending order, and
   * clears each claimed slot so a second spec cannot take it. `disableOverridden`
   * says whether the overridden original is withdrawn — **the House manager is
   * the one that does not withdraw it** (:176-184 has no `enabled = false`),
   * because a house override replaces the graphics of an original that stays in
   * the rotation, while an overridden industry tile / airport / airport tile is
   * removed from play.
   */
  claimOverrides(gameId: number): number[] {
    const m = this.mappings.get(gameId);
    if (!m) return [];
    const claimed: number[] = [];
    for (let i = 0; i < this.maxOffset; i++) {
      if (this.entityOverrides[i] !== m.grfLocalId || this.grfidOverrides[i] !== m.grfId) continue;
      claimed.push(i);
      this.entityOverrides[i] = this.invalidId;
      this.grfidOverrides[i] = '';
    }
    m.assigned = true;
    return claimed;
  }
}

/**
 * `ObjectOverrideManager` (newgrf_commons.h:285-293). Two differences from the
 * base, both real: object id 0xFF is reserved, and `SetEntitySpec` defaults the
 * substitute to `OBJECT_TRANSMITTER` rather than taking one from the spec
 * (:313).
 */
export class ObjectOverrideManager extends OverrideManager {
  /** `OBJECT_TRANSMITTER` (object_type.h) — object id 0. */
  static readonly OBJECT_TRANSMITTER = 0;

  protected override checkValidNewId(testId: number): boolean {
    return testId !== 0xff;
  }

  /**
   * `ObjectOverrideManager::SetEntitySpec` (newgrf_commons.cpp:303-326) — look
   * up first, allocate only if absent, and **no override-claim loop**: objects
   * simply occupy their slot. Returns the game id, or `invalidId`.
   */
  setEntitySpec(grfLocalId: number, grfId: string): number {
    let type = this.getId(grfLocalId, grfId);
    if (type === this.invalidId) {
      type = this.addEntityId(grfLocalId, grfId, ObjectOverrideManager.OBJECT_TRANSMITTER);
    }
    return type;
  }
}

/**
 * `IndustryOverrideManager` (newgrf_commons.cpp:248-271) — also loop-free, but
 * for a different reason than objects: it resolves first so that a second GRF
 * touching the same industry updates in place, and it finishes by *enabling*
 * the spec rather than disabling anything.
 */
export class IndustryOverrideManager extends OverrideManager {
  /** Returns `{ id, fresh }`; `fresh` marks the allocate path, which is the one
   * that sets `grf_prop.override_id = invalid_id` (:259). */
  setEntitySpec(grfLocalId: number, grfId: string, substituteId: number): { id: number; fresh: boolean } {
    const found = this.getId(grfLocalId, grfId);
    if (found !== this.invalidId) return { id: found, fresh: false };
    return { id: this.addEntityId(grfLocalId, grfId, substituteId), fresh: true };
  }
}

/* ------------------------------------------------------------------ *
 * §6 — GRF string ids
 * ------------------------------------------------------------------ */

/** What `GetGRFStringID` returns for an id the GRF never defined (:588). */
export const STR_UNDEFINED = 'STR_UNDEFINED';

/**
 * A GRF's own text table: `{grfid, stringid} → text`, filled by Action 4
 * (`AddGRFString`, newgrf_text.cpp:536).
 */
export class GrfStringTable {
  private readonly texts = new Map<string, string>();

  private static key(grfId: string, stringId: number): string {
    return `${grfId}:${stringId}`;
  }

  /** `AddGRFString` — record one translated string. */
  add(grfId: string, stringId: number, text: string): void {
    this.texts.set(GrfStringTable.key(grfId, stringId), text);
  }

  /**
   * `GetGRFStringID` (newgrf_text.cpp:580-589) — the lookup. Absent is
   * `STR_UNDEFINED`, not an error: an unresolved reference is a GRF bug that
   * upstream renders visibly rather than refusing to load.
   */
  get(grfId: string, stringId: number): string | null {
    return this.texts.get(GrfStringTable.key(grfId, stringId)) ?? null;
  }
}

/** The outcome of resolving one raw GRF string id. */
export interface ResolvedGrfString {
  /** The text, when the GRF supplied one. */
  text: string | null;
  /** Which of `MapGRFStringID`'s three arms handled it — for tests and the UI. */
  kind: 'grf-text' | 'grf-callback-text' | 'ttd-original' | 'undefined';
}

/**
 * `MapGRFStringID` (newgrf_stringmapping.cpp:129-154). Three ranges, tested in
 * this order:
 *
 *   0xD800-0xFFFF  general GRF text (the old 0xDCxx range, since extended)
 *   0xD000-0xD7FF  callback text — control codes 0x80/0x81 add 0x400 to the id
 *                  and upstream masks that bit out, not caring about the
 *                  difference
 *   everything else  a reference to an original TTD string
 *
 * We do not port `TTDPStringIDToOTTDStringIDMapping`'s table: there is no TTD
 * string table here to map into. Such a reference resolves to
 * `kind: 'ttd-original'` with no text, which a caller renders as a visible
 * marker rather than silently blank (spec 93 §7).
 */
export function mapGrfStringId(
  table: GrfStringTable, grfId: string, rawId: number,
): ResolvedGrfString {
  if (rawId >= 0xd800 && rawId < 0x10000) {
    const text = table.get(grfId, rawId);
    return text === null ? { text: null, kind: 'undefined' } : { text, kind: 'grf-text' };
  }
  if (rawId >= 0xd000 && rawId < 0xd800) {
    const masked = rawId & ~0x400;
    const text = table.get(grfId, masked);
    return text === null ? { text: null, kind: 'undefined' } : { text, kind: 'grf-callback-text' };
  }
  return { text: null, kind: 'ttd-original' };
}

/**
 * One deferred name binding (`AddStringForMapping`, stringmapping.cpp:42-56).
 *
 * The two-phase shape is required, not a convenience: a name property may
 * reference an Action 4 string that appears *later* in the same file, so
 * resolution cannot happen at parse time. Parsers store the raw word; this
 * records where it must land; `finaliseStringMapping` runs the resolve pass
 * once every record has been read (`FinaliseStringMapping`, :159-165).
 */
export interface StringMapping {
  rawId: number;
  apply: (resolved: ResolvedGrfString) => void;
}

/** `FinaliseStringMapping` — resolve every recorded binding. */
export function finaliseStringMapping(
  table: GrfStringTable, grfId: string, mappings: readonly StringMapping[],
): void {
  for (const m of mappings) {
    m.apply(mapGrfStringId(table, grfId, m.rawId));
  }
}
