/**
 * Town local-authority constants + actions (P10b).
 *
 * Upstream: ref/openttd @ 15.3
 *   src/town_type.h:33-78 (rating range/thresholds/deltas)
 *   src/town.h:247-257 (TownAction enum)
 *   src/town_cmd.cpp:3397-3399 (_town_action_costs)
 *   src/town_cmd.cpp:3672-3717 (GetMaskOfTownActions)
 * Spec: docs/spec/25-town-authority.md.
 */

/** Rating range + named thresholds (town_type.h:33-45). */
export const RATING_MINIMUM = -1000;
export const RATING_MAXIMUM = 1000;
export const RATING_INITIAL = 500;
export const RATING_APPALLING = -400;
export const RATING_VERYPOOR = -200;
export const RATING_POOR = 0;
export const RATING_MEDIOCRE = 200;
export const RATING_GOOD = 400;
export const RATING_VERYGOOD = 600;
export const RATING_EXCELLENT = 800;
export const RATING_OUTSTANDING = 1000;

/** Rating deltas (town_type.h:48-78). */
export const RATING_TREE_DOWN_STEP = -35;
export const RATING_TREE_UP_STEP = 7;
export const RATING_TUNNEL_BRIDGE_UP_STEP = 50;
export const RATING_TUNNEL_BRIDGE_DOWN_STEP = -250;
export const RATING_ROAD_DOWN_STEP_INNER = -50;
export const RATING_ROAD_DOWN_STEP_EDGE = -18;
export const RATING_STATION_UP_STEP = 12;
export const RATING_STATION_DOWN_STEP = -15;
export const RATING_BRIBE_UP_STEP = 200;
export const RATING_BRIBE_MAXIMUM = 800;
export const RATING_BRIBE_DOWN_TO = -50;
/** House removal (ClearTile_Town): the local authority refuses the demolish when
 *  our rating is below this, and the rating drops by it on success. Upstream uses
 *  a per-house `remove_rating_decrease`; we use one representative value. */
export const RATING_HOUSE_REMOVED = -40;
export const HOUSE_REMOVE_RATING_DECREASE = 40;

/** Rating clamp bounds for construction deltas (town_type.h:49-74). */
export const RATING_TREE_MAXIMUM = 220;
export const RATING_TREE_MINIMUM = RATING_MINIMUM;
export const RATING_TUNNEL_BRIDGE_MINIMUM = 0;
export const RATING_HOUSE_MINIMUM = RATING_MINIMUM;
export const RATING_ROAD_MINIMUM = -100;
/** economy.dist_local_authority default (settings_type.h:545). */
export const DIST_LOCAL_AUTHORITY = 20;

/** Player authority actions (town.h:247-257). */
export enum TownAction {
  AdvertiseSmall = 0,
  AdvertiseMedium = 1,
  AdvertiseLarge = 2,
  RoadRebuild = 3,
  BuildStatue = 4,
  FundBuildings = 5,
  BuyRights = 6,
  Bribe = 7,
}

/** Cost factors, ×price(PR_TOWN_ACTION)>>8 (town_cmd.cpp:3397). */
export const TOWN_ACTION_COSTS: readonly number[] = [2, 4, 9, 35, 48, 53, 117, 175];

/** PR_TOWN_ACTION base value (pricebase.h:67). */
export const PR_TOWN_ACTION_BASE = 1000000;

/** Advertise radius + amount per size (town_cmd.cpp:3415-3443). */
export const ADVERTISE_PARAMS: readonly { radius: number; amount: number }[] = [
  { radius: 0x40, amount: 10 },
  { radius: 0x70, amount: 15 },
  { radius: 0xa0, amount: 20 },
];

/**
 * Whether an action is available at a rating (GetMaskOfTownActions, town_cmd.cpp:3672),
 * ignoring affordability (checked separately against money). Bribe blocked at/above
 * BRIBE_MAX; BuyRights blocked while exclusivity is already sold.
 */
export function isActionAvailable(action: TownAction, rating: number, exclusiveCounter: number): boolean {
  if (action === TownAction.Bribe) return rating < RATING_BRIBE_MAXIMUM;
  if (action === TownAction.BuyRights) return exclusiveCounter === 0;
  return true;
}

/**
 * ChangeTownRating one-sided clamp (town_cmd.cpp:4040): a positive `add` only lifts
 * toward `max`, a negative `add` only drops toward `max`.
 */
export function clampTownRating(rating: number, add: number, max: number): number {
  if (add < 0) {
    if (rating > max) {
      rating += add;
      if (rating < max) rating = max;
    }
  } else {
    if (rating < max) {
      rating += add;
      if (rating > max) rating = max;
    }
  }
  return rating;
}
