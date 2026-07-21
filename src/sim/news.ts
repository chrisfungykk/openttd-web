/**
 * News system (P17e) — a deterministic, bounded event log the UI renders. The
 * sim records events that already happen deterministically (crashes, subsidy
 * offers/awards/expiries, …); the presentation layer is browser-tier.
 *
 * Upstream: ref/openttd @ 15.3, src/news_type.h:29-46 (NewsType).
 * Observational: not part of sim.hash() (a deterministic function of already-
 * deterministic events), so it never perturbs the pinned fixtures.
 */

/** NewsType, order matching news_type.h:29-46. */
export enum NewsType {
  ArrivalCompany = 0,
  ArrivalOther,
  Accident,
  AccidentOther,
  CompanyInfo,
  IndustryOpen,
  IndustryClose,
  Economy,
  IndustryCompany,
  IndustryOther,
  IndustryNobody,
  Advice,
  NewVehicles,
  Acceptance,
  Subsidies,
  General,
}

export interface NewsItem {
  type: NewsType;
  /** Game tick the item was raised. */
  tick: number;
  /** Referenced entity id (vehicle / station / industry / town), if any. */
  ref?: number;
  /** Optional human-readable string (the UI may localise from type+ref instead). */
  text?: string;
}

/** Upstream keeps a bounded recent-news history (news_gui MAX). */
export const MAX_NEWS_ITEMS = 30;

export class NewsManager {
  items: NewsItem[] = [];

  add(type: NewsType, tick: number, ref?: number, text?: string): void {
    const item: NewsItem = { type, tick };
    if (ref !== undefined) item.ref = ref;
    if (text !== undefined) item.text = text;
    this.items.push(item);
    if (this.items.length > MAX_NEWS_ITEMS) this.items.shift();
  }

  latest(): NewsItem | undefined {
    return this.items[this.items.length - 1];
  }

  ofType(type: NewsType): NewsItem[] {
    return this.items.filter((i) => i.type === type);
  }
}
