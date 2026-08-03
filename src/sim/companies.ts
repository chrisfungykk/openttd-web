/**
 * Company lifecycle (S4, spec 58) — pure, integer-only.
 *
 * The registry the sim has never had: until now `SimState` owned one implicit
 * company's money/loan/ledger. This adds up to `MAX_COMPANIES` of them, the two
 * valuations (`economy.cpp:141-192`), the monthly bankruptcy clock
 * (`:545-635`), the takeover-offer rotation (`company_cmd.cpp:707-766`) and the
 * `CmdBuyCompany` rules (`:2013-2060`).
 *
 * Everything here is opt-in behind `SimState.companiesEnabled`; with the flag
 * off the sim keeps its single implicit company and the determinism corpus is
 * byte-identical.
 */

import { CompanyLedger } from './ledger';

/** company_type.h:32 — `MAX_COMPANIES = CompanyID::End()`. */
export const MAX_COMPANIES = 15;

/** gfx_type.h:282-302. */
export enum Colours {
  DarkBlue = 0, PaleGreen, Pink, Yellow, Red, LightBlue, Green, DarkGreen,
  Blue, Cream, Mauve, Purple, Orange, Brown, Grey, White,
}
export const COLOUR_END = 16;
export const INVALID_COLOUR = 0xff;

/** livery.h:20-58 — 23 schemes, indexed positionally by the UI. */
export enum LiveryScheme {
  Default = 0,
  Steam, Diesel, Electric, Monorail, Maglev, Dmu, Emu,
  PassengerWagonSteam, PassengerWagonDiesel, PassengerWagonElectric,
  PassengerWagonMonorail, PassengerWagonMaglev, FreightWagon,
  Bus, Truck,
  PassengerShip, FreightShip,
  Helicopter, SmallPlane, LargePlane,
  PassengerTram, FreightTram,
}
export const LS_END = 23;

/** livery.h:79-90 — a scheme's two colours plus their "explicitly set" flags. */
export interface Livery {
  colour1: number;
  colour2: number;
  primaryInUse: boolean;
  secondaryInUse: boolean;
}

/** company_manager_face.h — a face is a style index plus a 32-bit field. */
export interface CompanyFace {
  style: number;
  bits: number;
}

/** economy.cpp:596 — `bankrupt_asked` is a mask over company ids, not a count. */
export type CompanyMask = number;

export const MASK_ALL: CompanyMask = (1 << MAX_COMPANIES) - 1;
export function maskHas(m: CompanyMask, id: number): boolean {
  return (m & (1 << id)) !== 0;
}
export function maskSet(m: CompanyMask, id: number): CompanyMask {
  return (m | (1 << id)) >>> 0;
}

/** Why a company was removed (`CompanyRemoveReason`). */
export enum RemoveReason { Manual = 0, Bankrupt, Merger }

function defaultLiveries(): Livery[] {
  const out: Livery[] = [];
  for (let i = 0; i < LS_END; i++) {
    out.push({ colour1: Colours.DarkBlue, colour2: Colours.DarkBlue, primaryInUse: false, secondaryInUse: false });
  }
  return out;
}

/**
 * `CompanySettings` + `VehicleDefaultSettings` (settings_type.h:600-616) —
 * R5, spec 103 §3.
 *
 * Nine fields, and we already had every one of them — as *globals*: the four
 * autorenew flags (pY, `autoreplace.ts`) and the five service-interval defaults
 * (pV, `vehicle_manage.ts`). What was missing is the per-company dimension,
 * which is the whole content of `CmdChangeCompanySetting` (settings.cpp:1796).
 *
 * Defaulted from the same constants those globals hold, so a single-company
 * game computes identically and the determinism corpus is untouched.
 */
export interface CompanySettings {
  /** `engine_renew` — upstream defaults true; ours false (spec 38 §9). */
  engineRenew: boolean;
  /** `engine_renew_months` (−12..12): signed offset around max age. */
  engineRenewMonths: number;
  /** `engine_renew_money`: the reserve a replacement needs. */
  engineRenewMoney: number;
  /** `renew_keep_length`: sell wagons if autoreplace lengthened the train. */
  renewKeepLength: boolean;
  /** `vehicle.servint_ispercent`: intervals are a percentage, not days. */
  servintIsPercent: boolean;
  servintTrains: number;
  servintRoadveh: number;
  servintShips: number;
  servintAircraft: number;
}

/** The nine settable names, as `CmdChangeCompanySetting` resolves them. */
export const COMPANY_SETTING_NAMES = [
  'engine_renew', 'engine_renew_months', 'engine_renew_money', 'renew_keep_length',
  'servint_ispercent', 'servint_trains', 'servint_roadveh', 'servint_ships',
  'servint_aircraft',
] as const;

export type CompanySettingName = typeof COMPANY_SETTING_NAMES[number];

export function defaultCompanySettings(): CompanySettings {
  return {
    engineRenew: false,
    engineRenewMonths: 6,
    engineRenewMoney: 100000,
    renewKeepLength: false,
    servintIsPercent: false,
    // order_func.h:29-32, the same values `DEF_SERVINT_DAYS` carries.
    servintTrains: 150,
    servintRoadveh: 150,
    servintShips: 360,
    servintAircraft: 100,
  };
}

/**
 * `CmdChangeCompanySetting` (settings.cpp:1796) — write one named setting.
 *
 * Upstream resolves the name through the settings table and returns
 * `CMD_ERROR` for one it does not know; an explicit allowlist is the same
 * guarantee without a settings registry. Booleans take any non-zero as true,
 * as `ChangeValue` does through the int-setting path.
 *
 * @returns false when the name is unknown — the caller's `CMD_ERROR`.
 */
export function changeCompanySetting(
  s: CompanySettings, name: string, value: number,
): boolean {
  switch (name) {
    case 'engine_renew': s.engineRenew = value !== 0; return true;
    // −12..12 months around max age (company_settings.ini:59).
    case 'engine_renew_months': s.engineRenewMonths = Math.max(-12, Math.min(12, value | 0)); return true;
    case 'engine_renew_money': s.engineRenewMoney = Math.max(0, value | 0); return true;
    case 'renew_keep_length': s.renewKeepLength = value !== 0; return true;
    case 'servint_ispercent': s.servintIsPercent = value !== 0; return true;
    // 0 means "no servicing"; otherwise the MIN/MAX_SERVINT_DAYS window
    // (order_func.h:33-34), which is what `GetServiceIntervalClamped` enforces.
    case 'servint_trains': s.servintTrains = clampServint(value); return true;
    case 'servint_roadveh': s.servintRoadveh = clampServint(value); return true;
    case 'servint_ships': s.servintShips = clampServint(value); return true;
    case 'servint_aircraft': s.servintAircraft = clampServint(value); return true;
    default: return false;
  }
}

function clampServint(v: number): number {
  const n = v | 0;
  if (n === 0) return 0;
  return Math.max(30, Math.min(800, n));
}

/** One company. `company_base.h:60-125`, trimmed to what we model. */
export class Company {
  /**
   * R5 (spec 103 §3): the per-company settings. Every reader still consults
   * the global first and falls back here, so the migration is incremental and
   * a single-company game is unchanged.
   */
  settings: CompanySettings = defaultCompanySettings();
  readonly ledger = new CompanyLedger();
  money = 100000;
  loan = 100000;
  maxLoan = 300000;
  isAi = false;
  name = '';
  /** CmdRenamePresident (company_cmd.cpp:1220-1260). '' = auto-generated. */
  presidentName = '';
  face: CompanyFace = { style: 0, bits: 0 };
  /** LS_DEFAULT primary — the cached `c->colour`. */
  colour: number = Colours.DarkBlue;
  livery: Livery[] = defaultLiveries();

  /* --- bankruptcy state (company_base.h:99-103) --- */
  monthsOfBankruptcy = 0;
  bankruptAsked: CompanyMask = 0;
  bankruptValue = 0;
  bankruptTimeout = 0;

  /**
   * K4: quarters left before this company may hold another exclusive engine
   * preview (company_base.h:91). Set to 20 when a preview lapses unbuilt
   * (`NewVehicleAvailable`, engine.cpp:1093) and decremented once a quarter
   * (`CompaniesGenStatistics`, economy.cpp:688) — see `decayBlockPreview`.
   */
  blockPreview = 0;

  constructor(readonly id: number) {}
}

/** What `assetValue` needs to know about a company's holdings. */
export interface CompanyAssets {
  /** Σ over stations of `facilities.Count()` (economy.cpp:121-123). */
  stationFacilities: number;
  /** Per-vehicle current value, primary vehicles only (`:127-136`). */
  vehicleValues: readonly number[];
  /** Per-type live counts, for the takeover vehicle-limit check. */
  vehicleCounts: { trains: number; road: number; ships: number; aircraft: number };
}

/**
 * `CalculateCompanyAssetValue` (economy.cpp:115-139).
 *
 * `v->value * 3 >> 1` is `floor(1.5 * value)` — an arithmetic shift on a
 * positive product, so no rounding subtlety, but the order matters: multiply
 * then shift, not `1.5 *`.
 */
export function assetValue(a: CompanyAssets, stationValuePrice: number): number {
  let value = a.stationFacilities * stationValuePrice * 25;
  for (const v of a.vehicleValues) value += (v * 3) >> 1;
  return value;
}

/**
 * `CalculateCompanyValue` (economy.cpp:141-159). `includingLoan = false` is the
 * bankruptcy path — the buyer is not taking on the loan there.
 */
export function companyValueOf(
  assets: number, money: number, loan: number, includingLoan = true,
): number {
  let value = assets;
  if (includingLoan) value -= loan;
  value += money;
  return Math.max(value, 1);
}

/**
 * `CalculateHostileTakeoverValue` (economy.cpp:161-192): assets, plus the loan
 * (the investors want it back), plus any negative balance (which is a loan in
 * all but name), plus two years of profit priced off the last four quarters.
 */
export function hostileTakeoverValue(
  assets: number, money: number, loan: number, quarters: readonly { income: number; expenses: number }[],
): number {
  let value = assets + loan;
  if (money < 0) value += -money;
  for (let q = 0; q < 4; q++) {
    const e = quarters[q];
    if (!e) continue;
    value += Math.max(e.income + e.expenses, 0) * 2;
  }
  return Math.max(value, 1);
}

/** What the monthly bankruptcy check decided. */
export type BankruptcyEvent =
  /** The company recovered — counters cleared. */
  | { kind: 'recovered' }
  /** Nothing happened this month. */
  | { kind: 'none' }
  /** 3 months in the red: the "company in trouble" news. */
  | { kind: 'warned' }
  /** 6 months: the company is offered for sale at `value`. */
  | { kind: 'forSale'; value: number }
  /** 9 months: dissolve it. */
  | { kind: 'dissolve' };

/**
 * `CompanyCheckBankrupt` (economy.cpp:545-635), run once per company per month.
 *
 * The recovery threshold is `money - loan >= -maxLoan`: a company is solvent
 * while its net position is no worse than one further loan's worth of debt,
 * *not* while `money >= 0`. `bankruptValue` freezes the offer price at the
 * moment the company goes up for sale, which is why a buyer later pays that and
 * not the live number.
 */
export function checkBankrupt(
  c: Company, valueWithoutLoan: (c: Company) => number,
): BankruptcyEvent {
  if (c.money - c.loan >= -c.maxLoan) {
    const had = c.monthsOfBankruptcy !== 0;
    c.monthsOfBankruptcy = 0;
    c.bankruptAsked = 0;
    return had ? { kind: 'recovered' } : { kind: 'none' };
  }

  c.monthsOfBankruptcy++;
  switch (c.monthsOfBankruptcy) {
    case 4:
      return { kind: 'warned' };
    case 7: {
      // Bankruptcy prices the company *without* the loan (`:593`), and
      // `CalculateCompanyValue`'s `max(…, 1)` is why the offer is always > 0.
      const value = Math.max(valueWithoutLoan(c), 1);
      c.bankruptValue = value;
      c.bankruptAsked = maskSet(0, c.id); // don't ask the owner (`:596`)
      c.bankruptTimeout = 0;
      return { kind: 'forSale', value };
    }
    case 1: case 2: case 3: case 5: case 6: case 8: case 9:
      return { kind: 'none' };
    default:
      return { kind: 'dissolve' };
  }
}

/**
 * `TAKE_OVER_TIMEOUT` (company_cmd.cpp:723): a quarter (3 × 30 days) of ticks
 * spread over the companies that could buy. The count-down subtracts
 * MAX_COMPANIES per step because each company is ticked once every
 * MAX_COMPANIES ticks (`OnTick_Companies` round-robin).
 */
export function takeOverTimeout(dayTicks: number): number {
  return Math.trunc((3 * 30 * dayTicks) / (MAX_COMPANIES - 1));
}

/** A candidate buyer as the offer rotation sees it. */
export interface BuyerCandidate {
  id: number;
  /** `old_economy[1].performance_history` — the *last completed* quarter. */
  performance: number;
  /** False when merging the two fleets would exceed a vehicle limit. */
  withinVehicleLimit: boolean;
  /** True when this company is itself going bankrupt (never asked). */
  goingBankrupt: boolean;
}

export type TakeoverStep =
  /** The current offer is still open; `timeout` ticks remain. */
  | { kind: 'waiting'; timeout: number }
  /** The offer expired without an answer. */
  | { kind: 'expired' }
  /** `id` was just asked to buy the company. */
  | { kind: 'asked'; id: number }
  /** Everyone has been asked (or nobody qualifies); no further offers. */
  | { kind: 'exhausted' };

/**
 * `HandleBankruptcyTakeover` (company_cmd.cpp:707-766). Called only while
 * `bankruptAsked.Any()`.
 *
 * The offer goes to the best performer first, measured on the *last completed*
 * quarter rather than the running one, and a company that is itself in
 * bankruptcy proceedings is never asked to rescue another.
 */
export function stepTakeover(
  c: Company, candidates: readonly BuyerCandidate[], timeoutTicks: number,
): TakeoverStep {
  if (c.bankruptTimeout !== 0) {
    c.bankruptTimeout -= MAX_COMPANIES;
    if (c.bankruptTimeout > 0) return { kind: 'waiting', timeout: c.bankruptTimeout };
    c.bankruptTimeout = 0;
    return { kind: 'expired' };
  }

  if ((c.bankruptAsked & MASK_ALL) === MASK_ALL) return { kind: 'exhausted' };

  let best: BuyerCandidate | null = null;
  let bestPerformance = -1;
  for (const cand of candidates) {
    if (cand.goingBankrupt) continue;
    if (maskHas(c.bankruptAsked, cand.id)) continue;
    if (!cand.withinVehicleLimit) continue;
    // Strict `<` keeps the first candidate on a tie, which with an ascending
    // candidate order is upstream's Company::Iterate order.
    if (bestPerformance < cand.performance) {
      bestPerformance = cand.performance;
      best = cand;
    }
  }

  if (best === null) {
    c.bankruptAsked = MASK_ALL; // `bankrupt_asked.Set()` = "asked everyone"
    return { kind: 'exhausted' };
  }

  c.bankruptAsked = maskSet(c.bankruptAsked, best.id);
  c.bankruptTimeout = timeoutTicks;
  return { kind: 'asked', id: best.id };
}

/** `CheckTakeoverVehicleLimit` (company_cmd.cpp:690-705). */
export function checkTakeoverVehicleLimit(
  a: CompanyAssets['vehicleCounts'], b: CompanyAssets['vehicleCounts'],
  limits: { trains: number; road: number; ships: number; aircraft: number },
): boolean {
  return a.trains + b.trains <= limits.trains
    && a.road + b.road <= limits.road
    && a.ships + b.ships <= limits.ships
    && a.aircraft + b.aircraft <= limits.aircraft;
}

/** Why a `CmdBuyCompany` was refused. */
export type BuyCompanyError =
  | 'no-such-company' | 'not-offered' | 'not-ai' | 'self' | 'too-many-vehicles';

export interface BuyCompanyResult {
  ok: boolean;
  /** The price paid; only meaningful when `ok`. */
  cost: number;
  /** Whether the purchase resolved as a hostile takeover after the downgrade. */
  hostile: boolean;
  error?: BuyCompanyError;
}

/**
 * `CmdBuyCompany`'s validation and pricing (economy.cpp:2013-2060). The caller
 * performs the ownership transfer.
 *
 * A hostile-takeover request against a company that already offered itself to
 * you is silently downgraded to the bankruptcy path — otherwise you would pay
 * the (higher) live price for something already on the table at a frozen one.
 */
export function buyCompany(
  buyer: Company, target: Company | null, hostileTakeover: boolean,
  price: { hostile: number },
  vehicleLimitOk: boolean,
): BuyCompanyResult {
  if (target === null) return { ok: false, cost: 0, hostile: false, error: 'no-such-company' };

  let hostile = hostileTakeover;
  if (hostile && maskHas(target.bankruptAsked, buyer.id)) hostile = false;
  if (!hostile && !maskHas(target.bankruptAsked, buyer.id)) {
    return { ok: false, cost: 0, hostile, error: 'not-offered' };
  }
  if (hostile && !target.isAi) return { ok: false, cost: 0, hostile, error: 'not-ai' };
  if (target.id === buyer.id) return { ok: false, cost: 0, hostile, error: 'self' };
  if (!vehicleLimitOk) return { ok: false, cost: 0, hostile, error: 'too-many-vehicles' };

  return { ok: true, cost: hostile ? price.hostile : target.bankruptValue, hostile };
}

/* ------------------------------------------------------------------ livery */

/**
 * `UpdateCompanyLiveries` (company_cmd.cpp:1077-1084): every scheme that has
 * not explicitly set a colour follows LS_DEFAULT.
 */
export function updateCompanyLiveries(c: Company): void {
  const def = c.livery[LiveryScheme.Default]!;
  for (let i = 1; i < LS_END; i++) {
    const l = c.livery[i]!;
    if (!l.primaryInUse) l.colour1 = def.colour1;
    if (!l.secondaryInUse) l.colour2 = def.colour2;
  }
}

export type SetColourError = 'bad-scheme' | 'bad-colour' | 'default-not-invalid' | 'colour-taken';

/**
 * `CmdSetCompanyColour` (company_cmd.cpp:1094-1170).
 *
 * `others` is every *other* company, for the "no two companies share a primary
 * default colour" rule — the one bit of this command that is not local state.
 */
export function setCompanyColour(
  c: Company, scheme: number, primary: boolean, colour: number,
  others: readonly Company[] = [],
): { ok: true } | { ok: false; error: SetColourError } {
  if (scheme < 0 || scheme >= LS_END) return { ok: false, error: 'bad-scheme' };
  if (colour !== INVALID_COLOUR && (colour < 0 || colour >= COLOUR_END)) {
    return { ok: false, error: 'bad-colour' };
  }
  if (scheme === LiveryScheme.Default && colour === INVALID_COLOUR) {
    return { ok: false, error: 'default-not-invalid' };
  }
  if (scheme === LiveryScheme.Default && primary) {
    for (const cc of others) {
      if (cc.id !== c.id && cc.colour === colour) return { ok: false, error: 'colour-taken' };
    }
  }

  const def = c.livery[LiveryScheme.Default]!;
  const l = c.livery[scheme]!;
  let value = colour;
  if (primary) {
    if (scheme !== LiveryScheme.Default) l.primaryInUse = colour !== INVALID_COLOUR;
    if (value === INVALID_COLOUR) value = def.colour1;
    l.colour1 = value;
    if (scheme === LiveryScheme.Default) {
      updateCompanyLiveries(c);
      c.colour = value;
    }
  } else {
    if (scheme !== LiveryScheme.Default) l.secondaryInUse = colour !== INVALID_COLOUR;
    if (value === INVALID_COLOUR) value = def.colour2;
    l.colour2 = value;
    if (scheme === LiveryScheme.Default) updateCompanyLiveries(c);
  }

  // LS_DEFAULT's primary flag is derived: on iff *some* scheme is in use.
  if (l.primaryInUse || l.secondaryInUse) {
    def.primaryInUse = true;
  } else {
    def.primaryInUse = false;
    def.secondaryInUse = false;
    for (let i = LiveryScheme.Default; i < LS_END; i++) {
      const s = c.livery[i]!;
      if (s.primaryInUse || s.secondaryInUse) { def.primaryInUse = true; break; }
    }
  }
  return { ok: true };
}

/* -------------------------------------------------------------------- face */

/**
 * `FaceVar` (company_manager_face.h:28-35), trimmed to the validation fields.
 * `type` is kept because only Sprite/Palette/Toggle vars are drawn, and the UI
 * orders controls by `position`.
 */
export interface FaceVar {
  type: 'sprite' | 'palette' | 'toggle';
  position: number;
  offset: number;
  length: number;
  validValues: number;
  /** Base SpriteID (Sprite), palette base (Palette), unused for Toggle. */
  data: number;
  /** Toggle only: the `activeVars` bits this toggle clears when off / on. */
  toggleOff?: number;
  toggleOn?: number;
  /** The row's `STR_FACE_*` label; empty on the fixed base layers. */
  name?: string;
}

/** `GB(bits, offset, length)`. */
export function faceBits(bits: number, v: FaceVar): number {
  if (v.length === 0) return 0;
  return (bits >>> v.offset) & ((1 << v.length) - 1);
}

/** `SB(bits, offset, length, val)`. */
export function setFaceBits(bits: number, v: FaceVar, val: number): number {
  if (v.length === 0) return bits;
  const mask = ((1 << v.length) - 1) << v.offset;
  return (((bits & ~mask) | ((val << v.offset) & mask)) >>> 0);
}

/**
 * `ChangeBits` (company_manager_face.h:60-72) — wraps into `[0, validValues)`,
 * in both directions.
 */
export function changeFaceBits(bits: number, v: FaceVar, amount: number): number {
  let val = faceBits(bits, v) + amount;
  while (val < 0) val += v.validValues;
  val %= v.validValues;
  return setFaceBits(bits, v, val);
}

/**
 * `GetActiveFaceVars` (company_manager_face.h:140-151): start with every
 * variable active, then let each Toggle clear the variables its current state
 * hides — a face with no moustache does not carry a moustache *style*, so those
 * bits are free and must not be validated.
 *
 * Returned as a bitmask over *variable indices* (max 32 vars per style, which
 * all four originals are well under).
 */
export function activeFaceVars(bits: number, vars: readonly FaceVar[]): number {
  let active = vars.length >= 32 ? 0xffffffff : ((1 << vars.length) - 1) >>> 0;
  for (const v of vars) {
    if (v.type !== 'toggle') continue;
    const on = (bits >>> v.offset) & 1;
    const clear = (on ? v.toggleOn : v.toggleOff) ?? 0;
    active = (active & ~clear) >>> 0;
  }
  return active;
}

/**
 * `IsValidCompanyManagerFace` — every *active* variable's value is inside its
 * range. Validating inactive ones would reject perfectly good faces whose
 * hidden-feature bits happen to be set.
 */
export function isValidFace(bits: number, vars: readonly FaceVar[]): boolean {
  const active = activeFaceVars(bits, vars);
  for (let i = 0; i < vars.length; i++) {
    if ((active & (1 << i)) === 0) continue;
    const v = vars[i]!;
    if (v.length === 0) continue;
    if (faceBits(bits, v) >= v.validValues) return false;
  }
  return true;
}

/**
 * `ScaleAllCompanyManagerFaceBits` (:158-163) — clamp every active variable
 * into range by wrapping it, which is how upstream repairs a face rather than
 * rejecting it.
 */
export function scaleFaceBits(bits: number, vars: readonly FaceVar[]): number {
  const active = activeFaceVars(bits, vars);
  let out = bits;
  for (let i = 0; i < vars.length; i++) {
    if ((active & (1 << i)) === 0) continue;
    const v = vars[i]!;
    if (v.length === 0) continue;
    out = changeFaceBits(out, v, 0);
  }
  return out >>> 0;
}

/* --------------------------------------------------------- rename / money */

/** company_type.h:33-34 — both company + president name caps are 32. */
export const MAX_LENGTH_COMPANY_NAME_CHARS = 32;
export const MAX_LENGTH_PRESIDENT_NAME_CHARS = 32;

export type RenameResult = { ok: true } | { ok: false; error: 'too-long' | 'not-unique' };

/** `CmdRenameCompany` (company_cmd.cpp:1193-1215) — empty resets, else unique
 *  (IsUniqueCompanyName) under the 32-char cap. */
export function renameCompany(
  c: Company, text: string, others: readonly Company[],
): RenameResult {
  if (text === '') { c.name = ''; return { ok: true }; }
  if ([...text].length >= MAX_LENGTH_COMPANY_NAME_CHARS) return { ok: false, error: 'too-long' };
  for (const cc of others) {
    if (cc.id !== c.id && cc.name !== '' && cc.name === text) {
      return { ok: false, error: 'not-unique' };
    }
  }
  c.name = text;
  return { ok: true };
}

/** `CmdRenamePresident` (company_cmd.cpp:1220-1260) — empty resets, else unique
 *  (IsUniquePresidentName) under the 32-char cap. Separate namespace from
 *  company names upstream (a president and a company may share text). */
export function renamePresident(
  c: Company, text: string, others: readonly Company[],
): RenameResult {
  if (text === '') { c.presidentName = ''; return { ok: true }; }
  if ([...text].length >= MAX_LENGTH_PRESIDENT_NAME_CHARS) return { ok: false, error: 'too-long' };
  for (const cc of others) {
    if (cc.id !== c.id && cc.presidentName !== '' && cc.presidentName === text) {
      return { ok: false, error: 'not-unique' };
    }
  }
  c.presidentName = text;
  return { ok: true };
}

/** `CmdGiveMoney`'s cap (company_cmd.cpp:1321). */
export const MAX_GIVE_MONEY = 20000000;

/**
 * `CmdGiveMoney` (company_cmd.cpp:1316-1343): only the excess over your loan
 * may be sent, so a company running on borrowed money cannot launder it away.
 */
export function giveMoney(
  from: Company, to: Company | null, amount: number,
): { ok: true; amount: number } | { ok: false; error: 'insufficient-funds' | 'no-such-company' } {
  const capped = Math.min(amount, MAX_GIVE_MONEY);
  if (from.money - from.loan < capped || capped < 0) {
    return { ok: false, error: 'insufficient-funds' };
  }
  if (to === null) return { ok: false, error: 'no-such-company' };
  from.money -= capped;
  to.money += capped;
  return { ok: true, amount: capped };
}

/* ------------------------------------------------------------ K4: max loan */

/**
 * `COMPANY_MAX_LOAN_DEFAULT` (company_base.h:21) is upstream's `INT64_MIN`
 * sentinel meaning "follow the difficulty setting". `-1` is never a valid
 * loan cap (the real range is `[0, MAX_LOAN_LIMIT]`), so it is free to reuse
 * as the sentinel here without a 64-bit type.
 */
export const COMPANY_MAX_LOAN_DEFAULT = -1;
/** `MAX_LOAN_LIMIT` (economy_type.h:215). */
export const MAX_LOAN_LIMIT = 2000000000;
/** `LOAN_INTERVAL` (economy_type.h:211) — same value as `GameState.LOAN_INTERVAL`;
 *  a company max loan is always rounded down to a multiple of it. */
export const LOAN_ROUNDING_INTERVAL = 10000;

export type SetMaxLoanError = 'no-such-company' | 'out-of-range';

/**
 * `CmdSetCompanyMaxLoan` (misc_cmd.cpp:125-143) — a Game Script command
 * upstream (`_current_company != OWNER_DEITY` is rejected); this port has no
 * separate deity actor, so the caller is responsible for gating who may issue
 * it. `amount === COMPANY_MAX_LOAN_DEFAULT` resets to the difficulty default
 * without the range check, exactly as the sentinel does upstream.
 */
export function setCompanyMaxLoan(
  c: Company | null, amount: number, defaultMaxLoan: number,
): { ok: true } | { ok: false; error: SetMaxLoanError } {
  if (c === null) return { ok: false, error: 'no-such-company' };
  if (amount !== COMPANY_MAX_LOAN_DEFAULT && (amount < 0 || amount > MAX_LOAN_LIMIT)) {
    return { ok: false, error: 'out-of-range' };
  }
  c.maxLoan = amount === COMPANY_MAX_LOAN_DEFAULT
    ? defaultMaxLoan
    : amount - (amount % LOAN_ROUNDING_INTERVAL);
  return { ok: true };
}

/** `CompaniesGenStatistics`'s quarterly `block_preview` decay (economy.cpp:688). */
export function decayBlockPreview(c: Company): void {
  if (c.blockPreview !== 0) c.blockPreview--;
}

/* ---------------------------------------------------------- town transfer */

/**
 * `ChangeOwnershipOfCompanyItems`' town block (economy.cpp:363-390): the new
 * owner takes the better of the two ratings where it already had one, and the
 * old owner's rating resets. `newOwner === null` is deletion, which cancels
 * exclusive rights rather than transferring them.
 */
export function transferTownRatings(
  town: { ratings: Map<number, number>; exclusiveCounter: number; exclusivity: number },
  oldOwner: number, newOwner: number | null,
): void {
  const old = town.ratings.get(oldOwner);
  if (newOwner !== null && old !== undefined) {
    const cur = town.ratings.get(newOwner);
    town.ratings.set(newOwner, cur === undefined ? old : Math.max(cur, old));
  }
  // `t->ratings[old] = RATING_INITIAL; have_ratings.Reset(old)`. Our map models
  // `have_ratings` by key presence, and a missing key already reads back as
  // RATING_INITIAL (town.ts `getRating`), so deleting is both steps.
  town.ratings.delete(oldOwner);

  if (town.exclusiveCounter > 0 && town.exclusivity === oldOwner) {
    if (newOwner !== null) {
      town.exclusivity = newOwner;
    } else {
      town.exclusiveCounter = 0;
      town.exclusivity = 0;
    }
  }
}

/* ------------------------------------------------------------------ registry */

/** The company pool. Empty until `SimState.enableCompanies()` seeds it. */
export class CompanyManager {
  readonly companies = new Map<number, Company>();

  /** Create a company at the lowest free id, or null when the pool is full. */
  create(isAi = false): Company | null {
    for (let id = 0; id < MAX_COMPANIES; id++) {
      if (this.companies.has(id)) continue;
      const c = new Company(id);
      c.isAi = isAi;
      // Distinct default colours, as `GenerateCompanyColour` effectively gives.
      c.colour = id % COLOUR_END;
      c.livery[LiveryScheme.Default]!.colour1 = c.colour;
      updateCompanyLiveries(c);
      this.companies.set(id, c);
      return c;
    }
    return null;
  }

  get(id: number): Company | null {
    return this.companies.get(id) ?? null;
  }

  /** Ascending id order — `Company::Iterate()`, and the deterministic order. */
  all(): Company[] {
    return [...this.companies.keys()].sort((a, b) => a - b).map((id) => this.companies.get(id)!);
  }

  remove(id: number): void {
    this.companies.delete(id);
    // A dissolved company must not stay on anyone's asked-mask, or a later
    // `bankruptAsked.All()` test would never fire.
    for (const c of this.companies.values()) {
      c.bankruptAsked = (c.bankruptAsked & ~(1 << id)) >>> 0;
    }
  }
}
