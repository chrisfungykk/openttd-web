/**
 * Cargo payment-rates graph data (pD4) — the WC_PAYMENT_RATES graph OTTD draws
 * (graph_gui.cpp PaymentRatesGraphWindow). Each cargo's curve is the delivery
 * income for a fixed shipment (10 units over 20 tiles) as transit time grows.
 *
 * Upstream sampling: ref/openttd @ 15.3, src/graph_gui.cpp:1391-1404
 *   for (j = 0; j != num_on_x_axis; j++)
 *     dataset.values[j] = GetTransportedGoodsIncome(10, 20, j * 4 + 4, cs);
 *   num_on_x_axis = GRAPH_PAYMENT_RATE_STEPS = 20 (:179,1349).
 *
 * The income formula is the ported GetTransportedGoodsIncome
 * (src/sim/data/cargo.ts ← economy.cpp:965-1025). Pure + read-only over the
 * static cargo table — no sim mutation, so determinism is unaffected.
 */

import { CARGO_SPECS, transportedGoodsIncome, type CargoSpec } from '../sim/data/cargo';
import type { ChartSeries } from './pix/chart';

/** graph_gui.cpp:179 GRAPH_PAYMENT_RATE_STEPS. */
export const PAYMENT_RATE_STEPS = 20;

/** Fixed shipment sampled by the graph (graph_gui.cpp:1402). */
const PIECES = 10;
const DIST = 20;

/** Payment-rate curve for one cargo: income per step (x = transit periods j*4+4). */
export function paymentRateValues(cargo: CargoSpec, steps = PAYMENT_RATE_STEPS): number[] {
  const out: number[] = [];
  for (let j = 0; j < steps; j++) {
    out.push(transportedGoodsIncome(PIECES, DIST, j * 4 + 4, cargo));
  }
  return out;
}

/**
 * Distinct legend colours per default cargo (approx. OTTD legend_colour).
 *
 * Exported since R7: the town-supply and industry-production graphs colour by
 * cargo too, and a cargo that is red here and green there would make the two
 * windows disagree about what "coal" looks like.
 */
export const CARGO_COLOUR: Record<string, string> = {
  passengers: '#d7263d',
  coal: '#3a3a3a',
  mail: '#e0aa3e',
  oil: '#5b3a29',
  livestock: '#a86f3c',
  goods: '#3fa34d',
  grain: '#c8b560',
  wood: '#7a5230',
  iron_ore: '#b0552f',
  steel: '#8892a0',
  valuables: '#e8c547',
};

/** One labelled+coloured chart series per default cargo (legend click toggles per pD1). */
export function paymentRateSeries(steps = PAYMENT_RATE_STEPS): ChartSeries[] {
  return Object.values(CARGO_SPECS).map((cs) => ({
    values: paymentRateValues(cs, steps),
    colour: CARGO_COLOUR[cs.id] ?? '#8aa0b4',
    label: cs.id,
  }));
}
