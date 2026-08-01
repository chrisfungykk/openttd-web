/**
 * Bridge-type list model (U3, spec 49 §3) — pure.
 *
 * Upstream's `BuildBridgeWindow` (bridge_gui.cpp:88-175, :262-300) lists every
 * bridge type buildable over the chosen span, sorted by index / price / speed
 * (`:95-110`), and builds the clicked one. The row string is
 * `material — max speed — cost`, with the speed dropped when the spec has no
 * meaningful limit (`:139-155`).
 *
 * The candidate filter and cost must match the *build command's* own rules, so
 * both are expressed here in the same terms the sim uses (year / length window /
 * `calcBridgeLenCostFactor`), and the app passes those in rather than this
 * module importing the sim.
 */

/** The bridge facts the list needs (a projection of `BRIDGE_SPECS`). */
export interface BridgeCandidateSpec {
  /** Index into BRIDGE_SPECS — the `bridgeType` the command takes. */
  index: number;
  name: string;
  /** Introduction year. */
  year: number;
  minLength: number;
  maxLength: number;
  /** Price multiplier (`spec.price`). */
  price: number;
  /** Max speed in km/h; `SPEED_UNLIMITED` means "no meaningful limit". */
  speed: number;
}

/** Upstream's `UINT16_MAX` speed sentinel (bridge_gui.cpp:142). */
export const SPEED_UNLIMITED = 0xffff;

export interface BridgeCandidate extends BridgeCandidateSpec {
  /** Cost for this span, in money units. */
  cost: number;
}

/** Sort criteria (`BuildBridgeWindow::sorter_names`, bridge_gui.cpp:306-310). */
export type BridgeSort = 'index' | 'price' | 'speed';
export const BRIDGE_SORTS: readonly BridgeSort[] = ['index', 'price', 'speed'];
export const BRIDGE_SORT_LABELS: Record<BridgeSort, string> = {
  index: 'Bridge type',
  price: 'Cost',
  speed: 'Max speed',
};

/**
 * Buildable bridge types for a span, with their costs, sorted.
 *
 * `length` is the *bridge length* the command computes (tiles strictly between
 * the two heads), and `costFactor` is `calcBridgeLenCostFactor(length + 2)` —
 * both supplied by the app so this stays sim-free while charging exactly what
 * the command will charge (`tunnelbridge.ts:450-451`).
 */
export function bridgeCandidates(
  specs: readonly BridgeCandidateSpec[],
  length: number,
  year: number,
  maxLength: number,
  bridgePrice: number,
  costFactor: number,
  sort: BridgeSort = 'index',
  descending = false,
): BridgeCandidate[] {
  const out: BridgeCandidate[] = [];
  for (const s of specs) {
    if (s.year > year) continue;
    if (length < s.minLength || length > Math.min(s.maxLength, maxLength)) continue;
    out.push({ ...s, cost: Math.floor((costFactor * bridgePrice * s.price) / 256) });
  }
  out.sort((a, b) => {
    const by =
      sort === 'price' ? a.cost - b.cost
      : sort === 'speed' ? a.speed - b.speed
      : a.index - b.index;
    // Ties fall back to the index so the order is total (upstream's list is
    // stable-sorted over a fixed-order source).
    return (descending ? -by : by) || a.index - b.index;
  });
  return out;
}

/** Row string — `GetBridgeSelectString` (bridge_gui.cpp:139-155). */
export function bridgeRow(c: BridgeCandidate, money = (n: number): string => `£${n.toLocaleString()}`): string {
  return c.speed === SPEED_UNLIMITED
    ? `${c.name}  ${money(c.cost)}`
    : `${c.name}  ${c.speed} km/h  ${money(c.cost)}`;
}
