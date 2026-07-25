/**
 * Company economy ledger (P12c) — the quarterly income / expense / delivery
 * history that feeds `performanceRating` + `companyValue` (rating.ts). Exact port
 * of the CompanyEconomyEntry ring, the quarterly rotation, and the score-gathering
 * reads. Observational: not part of `sim.hash()` (a deterministic function of the
 * already-deterministic income/deliver events); replay-verified by a dedicated
 * two-run test. Persisted in save/load in P13b.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/company_type.h:36        (MAX_HISTORY_QUARTERS = 24)
 *   src/company_base.h:24-30,117-119 (CompanyEconomyEntry; cur/old_economy; num_valid_stat_ent)
 *   src/economy.cpp:677-685      (CompaniesGenStatistics — quarterly rotation)
 *   src/economy.cpp:202-285      (UpdateCompanyRatingAndValue — score reads)
 */

/** company_type.h:36. */
export const MAX_HISTORY_QUARTERS = 24;
/** Quarters read for min/max income (economy.cpp:250). */
const INCOME_QUARTERS = 12;
/** Quarters read for delivered cargo (economy.cpp:261). */
const DELIVERED_QUARTERS = 4;

/** company_base.h:24-30 (delivered_cargo kept as a cargo→units map). */
export interface EconomyEntry {
  /** Positive revenue (economy.cpp:296 cur_economy.income). */
  income: number;
  /** Negative running/property/interest costs (economy.cpp:303 cur_economy.expenses). */
  expenses: number;
  /** Delivered cargo units this quarter, by cargo type. */
  delivered: Record<string, number>;
}

function emptyEntry(): EconomyEntry {
  return { income: 0, expenses: 0, delivered: {} };
}
function cloneEntry(e: EconomyEntry): EconomyEntry {
  return { income: e.income, expenses: e.expenses, delivered: { ...e.delivered } };
}

export class CompanyLedger {
  cur: EconomyEntry = emptyEntry();
  /** old[0] = the most recently completed quarter (economy.cpp:682). */
  old: EconomyEntry[] = [];
  numValid = 0;
  /**
   * Per-quarter company-value + performance-rating history (company_base.h
   * old_economy: company_value / performance_history). old[0] = most recent.
   * Observational — not hashed (feeds the value/performance graph windows).
   */
  valueHistory: number[] = [];
  perfHistory: number[] = [];

  /**
   * Route a signed income event (economy.cpp:296,303): revenue (+) → income,
   * cost (−) → expenses.
   */
  addMoney(delta: number): void {
    if (delta >= 0) this.cur.income += delta;
    else this.cur.expenses += delta;
  }

  /** Accumulate delivered cargo (economy.cpp:1112 cur_economy.delivered_cargo). */
  addDelivered(cargo: string, amount: number): void {
    this.cur.delivered[cargo] = (this.cur.delivered[cargo] ?? 0) + amount;
  }

  /**
   * Quarterly rotation on months 0/3/6/9 (economy.cpp:677-685). `value` +
   * `performance` snapshot the company value + rating for the value/performance
   * history rings (observational, unhashed).
   */
  newQuarter(value = 0, performance = 0): void {
    this.old.unshift(cloneEntry(this.cur)); // copy_backward + old[0]=cur
    if (this.old.length > MAX_HISTORY_QUARTERS) this.old.length = MAX_HISTORY_QUARTERS;
    this.cur = emptyEntry();
    if (this.numValid !== MAX_HISTORY_QUARTERS) this.numValid++;
    this.valueHistory.unshift(value);
    if (this.valueHistory.length > MAX_HISTORY_QUARTERS) this.valueHistory.length = MAX_HISTORY_QUARTERS;
    this.perfHistory.unshift(performance);
    if (this.perfHistory.length > MAX_HISTORY_QUARTERS) this.perfHistory.length = MAX_HISTORY_QUARTERS;
  }

  /**
   * min/max quarterly net (income + expenses) over the last ≤12 completed
   * quarters (economy.cpp:250-256). Empty history → both 0.
   */
  incomeMinMax(): { min: number; max: number } {
    const numec = Math.min(this.numValid, INCOME_QUARTERS);
    if (numec === 0) return { min: 0, max: 0 };
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < numec; i++) {
      const net = this.old[i]!.income + this.old[i]!.expenses;
      if (net < min) min = net;
      if (net > max) max = net;
    }
    return { min, max };
  }

  /** Σ delivered cargo units over the last ≤4 completed quarters (economy.cpp:261-266). */
  deliveredSum(): number {
    const numec = Math.min(this.numValid, DELIVERED_QUARTERS);
    let total = 0;
    for (let i = 0; i < numec; i++) {
      const d = this.old[i]!.delivered;
      for (const k in d) total += d[k]!;
    }
    return total;
  }

  /** Distinct cargo types delivered in the most recent quarter (economy.cpp:272). */
  cargoVariety(): number {
    if (this.old.length === 0) return 0;
    return Object.keys(this.old[0]!.delivered).length;
  }
}
