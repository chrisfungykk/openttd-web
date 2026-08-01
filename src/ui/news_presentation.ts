/**
 * News presentation model (U7, spec 53 §1-§3) — pure.
 *
 * Ports `NewsStyle` (news_type.h:77-83) and the helper→style mapping
 * (news_func.h:18-53), `_news_type_data`'s per-type maximum age
 * (news_gui.cpp:322-342), the `NewsDisplay` dispatch (:768-780) and the ticker
 * timeline (:774).
 */

/** `NewsType`, mirroring `src/sim/news.ts` (which mirrors news_type.h:29-46). */
export enum NewsType {
  ArrivalCompany = 0,
  ArrivalOther = 1,
  Accident = 2,
  AccidentOther = 3,
  CompanyInfo = 4,
  IndustryOpen = 5,
  IndustryClose = 6,
  Economy = 7,
  IndustryCompany = 8,
  IndustryOther = 9,
  IndustryNobody = 10,
  Advice = 11,
  NewVehicles = 12,
  Acceptance = 13,
  Subsidies = 14,
  General = 15,
}

/** `NewsStyle` (news_type.h:77-83) — the five window layouts. */
export enum NewsStyle {
  Thin = 0,
  Small = 1,
  Normal = 2,
  Vehicle = 3,
  Company = 4,
}

export const NEWS_STYLE_NAMES: readonly string[] = [
  'Thin', 'Small', 'Normal', 'Vehicle', 'Company',
];

/** `NewsFlag` (news_type.h:87-93). `VehicleParam0` is not ported (spec 53 §1). */
export const NF_IN_COLOUR = 1 << 0;
export const NF_NO_TRANSPARENCY = 1 << 1;
export const NF_SHADED = 1 << 2;

/** `NewsDisplay` (news_type.h:99-103). */
export enum NewsDisplay {
  Off = 0,
  Summary = 1,
  Full = 2,
}

export const NEWS_DISPLAY_NAMES: readonly string[] = ['Off', 'Ticker', 'Newspaper'];

/**
 * `_news_type_data`'s maximum age per type, in days (news_gui.cpp:324-339).
 * Index by `NewsType`.
 */
export const NEWS_MAX_AGE: readonly number[] = [
  60,  // ArrivalCompany   news_display.arrival_player
  60,  // ArrivalOther     news_display.arrival_other
  90,  // Accident
  90,  // AccidentOther
  60,  // CompanyInfo
  90,  // IndustryOpen     news_display.open
  90,  // IndustryClose    news_display.close
  30,  // Economy
  30,  // IndustryCompany  news_display.production_player
  30,  // IndustryOther    news_display.production_other
  30,  // IndustryNobody   news_display.production_nobody
  150, // Advice
  30,  // NewVehicles
  90,  // Acceptance
  180, // Subsidies
  60,  // General
];

/** Per-type setting name, as upstream's config keys (news_gui.cpp:324-339). */
export const NEWS_TYPE_NAMES: readonly string[] = [
  'Arrival (own)', 'Arrival (other)', 'Accident', 'Accident (other)',
  'Company info', 'Industry open', 'Industry close', 'Economy',
  'Production (own)', 'Production (other)', 'Production (nobody)',
  'Advice', 'New vehicles', 'Cargo acceptance', 'Subsidies', 'General',
];

/**
 * The window style for a news type.
 *
 * Upstream fixes the style at the *call site* rather than on the type
 * (news_func.h:18-53): the tile/industry/vehicle helpers all raise `Thin`,
 * advice raises `Small`, company news raises `Company`, a new engine raises
 * `Vehicle` (engine.cpp:1126), and a bare `AddNewsItem` — economy, subsidies,
 * currency — is `Normal`. Our items record the type, so the mapping is
 * reconstructed here.
 */
export function styleFor(type: NewsType): NewsStyle {
  switch (type) {
    case NewsType.Advice:
    case NewsType.Acceptance:
      return NewsStyle.Small;
    case NewsType.CompanyInfo:
      return NewsStyle.Company;
    case NewsType.NewVehicles:
      return NewsStyle.Vehicle;
    case NewsType.ArrivalCompany:
    case NewsType.ArrivalOther:
    case NewsType.Accident:
    case NewsType.AccidentOther:
    case NewsType.IndustryOpen:
    case NewsType.IndustryClose:
    case NewsType.IndustryCompany:
    case NewsType.IndustryOther:
    case NewsType.IndustryNobody:
      return NewsStyle.Thin;
    default:
      return NewsStyle.Normal;
  }
}

/** The flags a type's raising helper sets (news_func.h:32,42,47,52). */
export function flagsFor(type: NewsType): number {
  const style = styleFor(type);
  if (style === NewsStyle.Thin) return NF_NO_TRANSPARENCY | NF_SHADED;
  if (type === NewsType.Advice) return NF_IN_COLOUR;
  return 0;
}

/** Has an item aged out of the list (news_gui.cpp:766)? */
export function isExpired(type: NewsType, ageDays: number): boolean {
  return ageDays > (NEWS_MAX_AGE[type] ?? 60);
}

/** Per-type display settings, defaulting to `Full` as upstream does. */
export type NewsDisplaySettings = Record<number, NewsDisplay>;

export function defaultNewsDisplay(): NewsDisplaySettings {
  const out: NewsDisplaySettings = {};
  for (let t = 0; t < NEWS_TYPE_NAMES.length; t++) out[t] = NewsDisplay.Full;
  return out;
}

/**
 * The dispatch (news_gui.cpp:768-780, :800-817): `Off` only sets the status-bar
 * reminder, `Summary` shows the ticker, `Full` opens the newspaper.
 */
export type NewsAction = 'reminder' | 'ticker' | 'newspaper';

export function newsAction(
  type: NewsType, settings: NewsDisplaySettings,
): NewsAction {
  switch (settings[type] ?? NewsDisplay.Full) {
    case NewsDisplay.Off: return 'reminder';
    case NewsDisplay.Summary: return 'ticker';
    default: return 'newspaper';
  }
}

const STORAGE_KEY = 'ottd.newsDisplay';

/** Client preference — never sim state, so a corrupt store just resets it. */
export function loadNewsDisplay(): NewsDisplaySettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultNewsDisplay();
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return defaultNewsDisplay();
    const out = defaultNewsDisplay();
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const t = Number(k);
      if (Number.isInteger(t) && t >= 0 && t < NEWS_TYPE_NAMES.length
        && typeof v === 'number' && v >= 0 && v <= 2) {
        out[t] = v as NewsDisplay;
      }
    }
    return out;
  } catch {
    return defaultNewsDisplay();
  }
}

export function saveNewsDisplay(s: NewsDisplaySettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* storage disabled — the preference stays in memory */
  }
}

/** Cycle one type through Off → Ticker → Newspaper → Off. */
export function cycleDisplay(
  s: NewsDisplaySettings, type: NewsType,
): NewsDisplaySettings {
  const cur = s[type] ?? NewsDisplay.Full;
  return { ...s, [type]: ((cur + 1) % 3) as NewsDisplay };
}

// ---- ticker (spec 53 §3) ------------------------------------------------

/** Fractions of the ticker's total duration spent scrolling in / holding. */
export const TICKER_IN = 0.25;
export const TICKER_OUT = 0.75;

/**
 * Ticker x-offset at progress `t` ∈ [0,1], in units of the item's width:
 * `+1` is fully off to the right, `0` centred, `-1` fully off to the left.
 */
export function tickerProgress(t: number): number {
  if (t <= 0) return 1;
  if (t >= 1) return -1;
  if (t < TICKER_IN) return 1 - t / TICKER_IN;
  if (t > TICKER_OUT) return -((t - TICKER_OUT) / (1 - TICKER_OUT));
  return 0;
}

/** Is the ticker item still on screen? */
export function tickerVisible(t: number): boolean {
  return t >= 0 && t < 1;
}
