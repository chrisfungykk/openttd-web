/**
 * Status-bar news ticker + onboarding hint overlay (U7, spec 53 §3-§4).
 *
 * The ticker is `ShowTicker` (news_gui.cpp:774) over the status bar we already
 * own: an item scrolls in, holds, and scrolls out on the timeline in
 * `news_presentation.ts` (pure), advanced by the render loop.
 *
 * The hint overlay has no upstream equivalent — see spec 53 §4.
 */

import { tickerProgress, tickerVisible } from './news_presentation';
import {
  nextHint, dismiss, loadDismissed, saveDismissed,
  type OnboardingSnapshot, type OnboardingHint,
} from './onboarding';

/** Seconds an item spends on the ticker, end to end. */
export const TICKER_SECONDS = 6;

export class NewsTicker {
  private el: HTMLElement;
  private inner: HTMLElement;
  private queue: string[] = [];
  private current: string | null = null;
  private elapsed = 0;
  /** `SBI_SHOW_REMINDER` (news_gui.cpp:771) — the "unread news" dot. */
  private reminderEl: HTMLElement;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'ottd-ticker';
    this.inner = document.createElement('span');
    this.inner.className = 'ottd-ticker-text';
    this.el.appendChild(this.inner);
    this.reminderEl = document.createElement('span');
    this.reminderEl.className = 'ottd-ticker-reminder';
    this.reminderEl.textContent = '●';
    this.reminderEl.title = 'Unread messages';
    this.reminderEl.style.display = 'none';
    this.el.appendChild(this.reminderEl);
    parent.appendChild(this.el);
  }

  /** Queue a headline for the ticker (`NewsDisplay::Summary`). */
  push(text: string): void {
    this.queue.push(text);
  }

  /** Show only the status-bar reminder (`NewsDisplay::Off`). */
  reminder(): void {
    this.reminderEl.style.display = '';
  }

  clearReminder(): void {
    this.reminderEl.style.display = 'none';
  }

  /** Advance the ticker; `dt` in seconds. */
  tick(dt: number): void {
    if (this.current === null) {
      const next = this.queue.shift();
      if (next === undefined) {
        this.inner.textContent = '';
        return;
      }
      this.current = next;
      this.elapsed = 0;
      this.inner.textContent = next;
    }
    this.elapsed += dt;
    const t = this.elapsed / TICKER_SECONDS;
    if (!tickerVisible(t)) {
      this.current = null;
      this.inner.textContent = '';
      return;
    }
    // `tickerProgress` is in units of the item's own width.
    const offset = tickerProgress(t) * (this.inner.offsetWidth || 200);
    this.inner.style.transform = `translateX(${offset.toFixed(1)}px)`;
  }

  destroy(): void {
    this.el.remove();
  }
}

/**
 * The onboarding hint card. Shows the highest-priority applicable hint, with a
 * button that runs its command and a dismiss that persists.
 */
export class OnboardingOverlay {
  private el: HTMLElement;
  private dismissed: Set<string>;
  private shown: string | null = null;

  /**
   * P4 (spec 64 §5): how a command id becomes the element to outline. Optional —
   * without it, or when it resolves to nothing, the hint shows its text alone.
   */
  resolveHighlight: ((commandId: string) => HTMLElement | null) | null = null;
  private highlighted: HTMLElement | null = null;

  constructor(parent: HTMLElement, private run: (commandId: string) => void) {
    this.dismissed = loadDismissed();
    this.el = document.createElement('div');
    this.el.className = 'ottd-hint';
    this.el.style.display = 'none';
    parent.appendChild(this.el);
  }

  /** Re-evaluate against a fresh snapshot (cheap; called on the day boundary). */
  update(s: OnboardingSnapshot): void {
    const hint = nextHint(s, this.dismissed);
    if (!hint) {
      this.shown = null;
      this.el.style.display = 'none';
      this.clearHighlight();
      return;
    }
    if (hint.id === this.shown) return; // already rendered
    this.shown = hint.id;
    this.render(hint);
  }

  /**
   * P4: show an explicit hint — what the tutorial posts, in place of the
   * stateless ladder's pick.
   */
  show(hint: OnboardingHint): void {
    if (hint.id === this.shown) return;
    this.shown = hint.id;
    this.render(hint);
  }

  private clearHighlight(): void {
    this.highlighted?.classList.remove('ottd-highlight');
    this.highlighted = null;
  }

  private applyHighlight(commandId: string | undefined): void {
    this.clearHighlight();
    if (!commandId || !this.resolveHighlight) return;
    const el = this.resolveHighlight(commandId);
    if (!el) return; // degrades to the hint text alone
    el.classList.add('ottd-highlight');
    this.highlighted = el;
  }

  private render(hint: OnboardingHint): void {
    this.el.replaceChildren();
    this.el.style.display = '';
    const title = document.createElement('div');
    title.className = 'hint-title';
    title.textContent = hint.title;
    const body = document.createElement('div');
    body.className = 'hint-body';
    body.textContent = hint.body;
    const row = document.createElement('div');
    row.className = 'hint-row';
    if (hint.action) {
      const go = document.createElement('button');
      go.className = 'ottd-btn ghost';
      go.textContent = hint.actionLabel ?? 'Show me';
      go.addEventListener('click', () => this.run(hint.action!));
      row.appendChild(go);
    }
    const close = document.createElement('button');
    close.className = 'ottd-btn ghost';
    close.textContent = 'Got it';
    close.addEventListener('click', () => {
      this.dismissed = dismiss(this.dismissed, hint.id);
      saveDismissed(this.dismissed);
      this.shown = null;
      this.el.style.display = 'none';
    });
    row.appendChild(close);
    this.el.append(title, body, row);
    this.applyHighlight(hint.highlight);
  }

  /** QA probe: the control currently outlined, if any. */
  get highlightedId(): string | null {
    return this.highlighted?.dataset['cmd'] ?? null;
  }

  /** QA probe: the hint currently on screen, if any. */
  get visibleHint(): string | null {
    return this.el.style.display === 'none' ? null : this.shown;
  }

  destroy(): void {
    this.clearHighlight();
    this.el.remove();
  }
}
