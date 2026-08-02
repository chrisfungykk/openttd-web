/**
 * Engine previews (K4) — the exclusive-preview offer a manufacturer makes to
 * one company before an engine goes on general sale.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/engine.cpp:960-998   (EnginesDailyLoop — offer rotation + the 20-day wait)
 *   src/engine.cpp:909-939   (GetPreviewCompany — best-performer candidate)
 *   src/engine.cpp:1039-1047 (CmdWantEnginePreview — accept)
 *   src/engine.cpp:1079-1136 (NewVehicleAvailable — general release + block_preview)
 *   src/engine.cpp:1138-1184 (CalendarEnginesMonthlyLoop — preview start / release schedule)
 *   src/economy.cpp:688      (block_preview quarterly decay — see companies.ts)
 *   src/engine_type.h:223    (EngineFlag::ExclusivePreview)
 *   src/engine_gui.cpp:123-130 (the preview window's Yes/No — "No" is a local
 *     close with no command; see `decline` below)
 *
 * Surprise worth flagging: despite reading like a lottery, GetPreviewCompany
 * always hands the offer to the best-performance-history candidate that
 * hasn't been asked yet — never a random one. So unlike subsidies/disasters,
 * this subsystem draws no randomness at all; the opt-in flag exists purely to
 * keep the corpus's tick sequence untouched when the feature is off, the same
 * shape as `IndustryManager.enableDynamicOpen` minus the RNG stream.
 *
 * Scope: the offer/accept/decline/timeout/general-release state machine, over
 * a caller-supplied engine + company roster (mirrors `subsidy.ts`'s dependency
 * injection of `industries`/`distance`). Actually gating a vehicle-purchase
 * command on the result is train.ts/road.ts/watervehicles.ts territory and is
 * off-limits this phase — the state machine is wired up to state.ts (real
 * engine rosters + `dateDays`) but not enforced at the point of sale, exactly
 * like S4 deferred per-object ownership transfer (spec 58 §9).
 */

import { MAX_COMPANIES, type CompanyMask, maskHas, maskSet } from './companies';

/** `preview_wait = 20` (engine.cpp:987). */
export const PREVIEW_WAIT_DAYS = 20;
/** `CalendarTime::DAYS_IN_YEAR` (timer_game_common.h:149) — general release is
 *  one year after `intro_date` regardless of whether the preview was accepted. */
export const DAYS_IN_YEAR = 365;

/** One engine's schedule input (per tick call), keyed like K2's `engineNames`
 *  (`${kind}:${id}`) so callers can address a specific roster entry. */
export interface PreviewEngineInput {
  id: string;
  /** `Engine::intro_date` in absolute days (engine.cpp:1154/1157). */
  introDate: number;
  /** `ExtraEngineFlag::NoPreview` (engine.cpp:1168) — never gets a preview stage. */
  noPreview?: boolean;
  /** Wagons are never previewed nor separately announced (engine.cpp:1105/1165). */
  isWagon?: boolean;
  /** `IsVehicleTypeDisabled(type, false)` (engine.cpp:1162) — the whole vehicle
   *  type is off, so there is no point offering it to anyone. */
  typeDisabled?: boolean;
}

/** One company's scoring input for `GetPreviewCompany` (engine.cpp:909-939). */
export interface PreviewCompanyInput {
  id: number;
  /** `old_economy[0].performance_history` — the last *completed* quarter. */
  performanceHistory: number;
  /**
   * Stand-in for engine.cpp:927-933's live scan ("does this company already
   * run vehicles of this type that could carry this cargo?"). This port has
   * no per-company vehicle-type ledger yet, so the caller supplies the
   * verdict directly; `true` for every company reduces the filter to
   * "not blocked, not yet asked", a documented simplification.
   */
  usesType: boolean;
  /** `Company::block_preview != 0` (company_base.h:91). */
  blocked: boolean;
}

export type PreviewOutcome =
  /** Entered the exclusive-preview stage (`intro_date` reached). */
  | { kind: 'started'; id: string }
  /** The offer moved to `company` for the next `PREVIEW_WAIT_DAYS`. */
  | { kind: 'offered'; id: string; company: number }
  /** `company` accepted — it alone may build the engine until general release. */
  | { kind: 'accepted'; id: string; company: number }
  /** The 20-day window lapsed with no answer; the rotation tries someone else. */
  | { kind: 'timeout'; id: string }
  /** Every company has been asked (or none qualifies) — no further offers. */
  | { kind: 'exhausted'; id: string }
  /**
   * General release. `blockCompany` is the company that held the preview and
   * never built the engine, to be penalised via `decayBlockPreview`'s partner
   * (`companies.ts`'s `blockPreview = 20`) — `null` when nobody need be blamed.
   */
  | { kind: 'available'; id: string; blockCompany: number | null };

export interface EngineState {
  status: 'pending' | 'preview' | 'available';
  /** -1 = no open offer right now. */
  previewCompany: number;
  previewWait: number;
  /** `CompanyMask` of everyone already asked (engine.cpp:923/978/986). */
  asked: CompanyMask;
  /** `CompanyMask` of everyone allowed to build it right now (`company_avail`). */
  companyAvail: CompanyMask;
}

function freshState(): EngineState {
  return { status: 'pending', previewCompany: -1, previewWait: 0, asked: 0, companyAvail: 0 };
}

function maskCount(m: CompanyMask): number {
  let n = 0;
  for (let i = 0; i < MAX_COMPANIES; i++) if (maskHas(m, i)) n++;
  return n;
}

export class EnginePreviewManager {
  private engines = new Map<string, EngineState>();
  /** Off by default (K4 opt-in guard) — every tick method below no-ops until
   *  `enable()` is called, so the determinism corpus is untouched. */
  enabled = false;
  onEvent: ((outcome: PreviewOutcome) => void) | null = null;

  enable(): void {
    this.enabled = true;
  }

  private stateFor(id: string): EngineState {
    let st = this.engines.get(id);
    if (!st) { st = freshState(); this.engines.set(id, st); }
    return st;
  }

  /** Read-only view for tests/UI. `null` if the engine has never been ticked. */
  get(id: string): Readonly<EngineState> | null {
    return this.engines.get(id) ?? null;
  }

  /**
   * `CalendarEnginesMonthlyLoop`'s schedule half (engine.cpp:1138-1184):
   * `pending → preview` at `introDate`, and `→ available` a year later no
   * matter what — the exclusivity is time-boxed, not conditional on uptake.
   */
  monthlyLoop(date: number, engines: readonly PreviewEngineInput[]): void {
    if (!this.enabled) return;
    for (const e of engines) {
      const st = this.stateFor(e.id);
      if (st.status === 'available') continue;

      if (date >= e.introDate + DAYS_IN_YEAR) {
        const heldUnbuilt = st.status === 'preview' && st.companyAvail !== 0;
        // engine.cpp:1091: only the company that actually held build access is
        // ever blamed — everyone else never had the chance to build it.
        const blockCompany = heldUnbuilt ? Math.min(...allSetBits(st.companyAvail)) : null;
        st.status = 'available';
        st.previewCompany = -1;
        st.companyAvail = ((1 << MAX_COMPANIES) - 1) >>> 0; // MASK_ALL: generally available now
        this.onEvent?.({ kind: 'available', id: e.id, blockCompany });
        continue;
      }

      if (st.status === 'pending' && date >= e.introDate) {
        if (e.typeDisabled || e.isWagon || e.noPreview) continue; // stays pending until the 1-year mark forces release
        st.status = 'preview';
        st.previewCompany = -1;
        st.previewWait = 0;
        st.asked = 0;
        st.companyAvail = 0;
        this.onEvent?.({ kind: 'started', id: e.id });
      }
    }
  }

  /**
   * `EnginesDailyLoop` (engine.cpp:960-998): count down an open offer, or —
   * once every company has either been asked or is ineligible — pick the
   * next candidate by `GetPreviewCompany`.
   */
  dailyLoop(engines: readonly { id: string }[], companies: readonly PreviewCompanyInput[]): void {
    if (!this.enabled) return;
    for (const e of engines) {
      const st = this.engines.get(e.id);
      if (!st || st.status !== 'preview') continue;

      if (st.previewCompany !== -1) {
        if (--st.previewWait <= 0) {
          st.previewCompany = -1;
          this.onEvent?.({ kind: 'timeout', id: e.id });
        }
        continue;
      }

      if (maskCount(st.asked) >= MAX_COMPANIES) continue; // already exhausted

      const best = this.pickCandidate(st.asked, companies);
      if (best === null) {
        st.asked = ((1 << MAX_COMPANIES) - 1) >>> 0; // preview_asked.Set(): asked everyone
        this.onEvent?.({ kind: 'exhausted', id: e.id });
        continue;
      }
      st.asked = maskSet(st.asked, best);
      st.previewCompany = best;
      st.previewWait = PREVIEW_WAIT_DAYS;
      this.onEvent?.({ kind: 'offered', id: e.id, company: best });
    }
  }

  /** `GetPreviewCompany` (engine.cpp:909-939): best `performanceHistory` among
   *  companies not yet asked, not `blocked`, that already work this business. */
  private pickCandidate(asked: CompanyMask, companies: readonly PreviewCompanyInput[]): number | null {
    let best: number | null = null;
    let bestHist = -1;
    for (const c of companies) {
      if (c.blocked || maskHas(asked, c.id) || !c.usesType) continue;
      if (bestHist < c.performanceHistory) { bestHist = c.performanceHistory; best = c.id; }
    }
    return best;
  }

  /**
   * `CmdWantEnginePreview` (engine.cpp:1039-1047): only the company currently
   * holding the offer may accept it, and acceptance grants *only that company*
   * build access — general release still waits for the 1-year mark.
   */
  accept(id: string, companyId: number): boolean {
    const st = this.engines.get(id);
    if (!st || st.status !== 'preview' || st.previewCompany !== companyId) return false;
    st.previewCompany = -1;
    st.asked = ((1 << MAX_COMPANIES) - 1) >>> 0; // AcceptEnginePreview: preview_asked.Set() (engine.cpp:887)
    st.companyAvail = maskSet(st.companyAvail, companyId); // EnableEngineForCompany (engine.cpp:889)
    this.onEvent?.({ kind: 'accepted', id, company: companyId });
    return true;
  }

  /**
   * Non-upstream convenience: there is no `CmdDecline*` — the real preview
   * window's "No" button just closes the dialog locally with zero networked
   * effect (engine_gui.cpp:129), leaving the offer to lapse on its own 20-day
   * clock. A headless client has no dialog to silently ignore, so this exposes
   * an explicit early-out that is semantically identical to that same timeout
   * firing right now (the asked-mask keeps the bit, exactly as a natural
   * timeout would), rather than inventing a fake upstream command name.
   */
  decline(id: string, companyId: number): boolean {
    const st = this.engines.get(id);
    if (!st || st.status !== 'preview' || st.previewCompany !== companyId) return false;
    st.previewCompany = -1;
    this.onEvent?.({ kind: 'timeout', id });
    return true;
  }

  /** May `companyId` currently build this engine? (`company_avail` bit test.) */
  canBuild(id: string, companyId: number): boolean {
    const st = this.engines.get(id);
    return st !== undefined && maskHas(st.companyAvail, companyId);
  }

  serialize(): { enabled: boolean; engines: [string, EngineState][] } {
    return { enabled: this.enabled, engines: [...this.engines.entries()].map(([k, v]) => [k, { ...v }]) };
  }

  restore(data: { enabled: boolean; engines: [string, EngineState][] }): void {
    this.enabled = data.enabled;
    this.engines = new Map(data.engines.map(([k, v]) => [k, { ...v }]));
  }
}

function allSetBits(mask: CompanyMask): number[] {
  const out: number[] = [];
  for (let i = 0; i < MAX_COMPANIES; i++) if (maskHas(mask, i)) out.push(i);
  return out;
}
