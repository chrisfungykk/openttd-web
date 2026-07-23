/**
 * Message/news history formatting (pD3) — the WC_MESSAGE_HISTORY list OTTD's
 * news_gui.cpp draws (MessageHistoryWindow): newest-first, one row per archived
 * news item. Pure string formatting over a plain snapshot so it's unit-testable
 * independent of the pix list window. Presentation-only — no sim import (the app
 * passes the plain items), matching the src/ui non-pix boundary.
 *
 * Upstream: src/news_gui.cpp MessageHistoryWindow::DrawWidget draws the archive
 * newest-first with the news date + summary string.
 */

/** A plain snapshot of one archived news item (app-built from sim news). */
export interface NewsHistoryItem {
  /** Game tick the item fired. */
  tick: number;
  /** Rendered summary text (falls back to the numeric type). */
  text?: string;
  type: number;
}

/** The visible summary for one item (used by both the list row and the reopen popup). */
export function newsItemText(it: NewsHistoryItem): string {
  return it.text ?? `News #${it.type}`;
}

/** Newest-first list rows: `[tick] summary`, or a single empty-state row. */
export function newsHistoryRows(items: readonly NewsHistoryItem[]): string[] {
  if (items.length === 0) return ['(no news yet)'];
  return items.map((it) => `[${it.tick}] ${newsItemText(it)}`);
}
