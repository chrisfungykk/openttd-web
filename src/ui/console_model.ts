/**
 * Console window model — Q6, spec 97 §5. Pure, no DOM.
 *
 * `src/sim/console.ts` (P17b) has had the command registry and the executor
 * since it landed, and no window: the whole subsystem was reachable only from
 * a test. This supplies what a window needs — the input line, the backlog, the
 * history walk and tab completion — over that same executor.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/console_gui.cpp:147-379   (IConsoleWindow: layout, scroll, OnKeyPress)
 *   src/console_gui.cpp:74-107    (ConsoleAutoCompletion)
 *   src/console_gui.cpp:476-487   (IConsoleHistoryNavigate)
 *   src/console_gui.cpp:511-530   (TruncateBuffer)
 *   src/console.cpp:90            (IConsolePrint)
 *   src/console.cpp:269           (IConsoleCmdExec)
 */

import { KeyPressResult, Textbuf } from './textbuf';

/**
 * `console_backlog_length` (settings) — how many lines the backlog keeps.
 * Upstream also ages lines out on a 3 s timer (`TruncateBuffer`,
 * console_gui.cpp:511-530); we drop only by count, because a line's age is not
 * something a headless test can observe and the count is what bounds memory.
 */
export const DEFAULT_BACKLOG_LENGTH = 200;

/** One backlog line. */
export interface ConsoleLine {
  text: string;
  /** True for the echoed `] command` line, which upstream colours differently. */
  isEcho: boolean;
}

/**
 * The console's own `Textbuf` plus its backlog and history.
 *
 * Upstream keeps a **static `Textbuf`, not a `QueryString`**
 * (console_gui.cpp:239-319) — the console has no OK/Cancel buttons to
 * synthesise clicks on, so it handles keys directly. That is why this and
 * `QueryStringModel` are separate models over one shared buffer rather than
 * one model with a flag.
 */
export class ConsoleModel {
  readonly input: Textbuf;
  /** Newest last — the order a window renders top-down after scrolling. */
  readonly lines: ConsoleLine[] = [];
  private readonly history: string[] = [];
  /** -1 = editing a fresh line; 0.. = walking back through history. */
  private historyPos = -1;
  /** Lines scrolled up from the bottom (0 = pinned to newest). */
  scroll = 0;

  constructor(
    private readonly exec: (line: string) => string[],
    private readonly commandNames: () => string[],
    readonly backlogLength = DEFAULT_BACKLOG_LENGTH,
  ) {
    // A console line has no meaningful character cap upstream; the buffer's
    // limits exist to stop unbounded growth, not to constrain the user.
    this.input = new Textbuf(1024, 4096);
  }

  /** `IConsolePrint` (console.cpp:90) — append output, trimming the backlog. */
  print(text: string, isEcho = false): void {
    for (const t of text.split('\n')) this.lines.push({ text: t, isEcho });
    // `TruncateBuffer` (console_gui.cpp:511-530).
    while (this.lines.length > this.backlogLength) this.lines.shift();
  }

  /**
   * Return: echo the command, record it, clear the line, execute
   * (console_gui.cpp:270-282). The echo carries upstream's `] ` prefix, and
   * happens *before* execution so output reads in order.
   */
  submit(): void {
    const line = this.input.value.trim();
    this.input.deleteAll();
    this.historyPos = -1;
    this.scroll = 0; // any new output jumps back to the bottom
    if (line === '') return;
    this.print(`] ${line}`, true);
    this.addHistory(line);
    for (const out of this.exec(line)) this.print(out);
  }

  /** `IConsoleHistoryAdd` — a repeat of the newest entry is not re-recorded. */
  private addHistory(line: string): void {
    if (this.history[this.history.length - 1] === line) return;
    this.history.push(line);
  }

  /**
   * `IConsoleHistoryNavigate` (console_gui.cpp:476-487).
   *
   * `direction` is +1 for older (Up) and -1 for newer (Down). Walking past the
   * newest entry returns to the empty editing line rather than sticking, which
   * is what makes Down usable as "abandon the history walk".
   */
  navigateHistory(direction: 1 | -1): void {
    if (this.history.length === 0) return;
    const next = this.historyPos + direction;
    if (next < 0) {
      this.historyPos = -1;
      this.input.assign('');
      return;
    }
    if (next >= this.history.length) return; // already at the oldest
    this.historyPos = next;
    this.input.assign(this.history[this.history.length - 1 - next]!);
  }

  /**
   * `ConsoleAutoCompletion` (console_gui.cpp:74-107) — completes the **first
   * token only**, against command names, and appends a trailing space so the
   * next argument can be typed straight away (`ApplySuggestion`).
   *
   * Repeated Tab cycles the candidates, which is why the current prefix is
   * recomputed from the *first* word rather than from the whole line.
   */
  private tabIndex = 0;
  private tabPrefix: string | null = null;

  complete(): boolean {
    const line = this.input.value;
    // The prefix is captured on the *first* Tab and held for the cycle: after
    // one completion the line reads `help ` and re-deriving from it would
    // match nothing, so every subsequent Tab would stick on the first
    // candidate. Only the first token completes, so a line that already
    // contains a space is past that point — but not while cycling, because
    // `ApplySuggestion` appends one.
    if (this.tabPrefix === null) {
      if (line.includes(' ')) return false;
      this.tabPrefix = line;
    }
    const matches = this.commandNames().filter((c) => c.startsWith(this.tabPrefix!));
    if (matches.length === 0) return false;
    const pick = matches[this.tabIndex % matches.length]!;
    this.tabIndex++;
    this.input.assign(`${pick} `);
    return true;
  }

  /** Any edit that is not a Tab restarts the completion cycle. */
  private resetCompletion(): void {
    this.tabPrefix = null;
    this.tabIndex = 0;
  }

  /** Scroll the backlog (`IConsoleWindow::Scroll`, console_gui.cpp:180-192). */
  scrollBy(delta: number, visibleLines: number): void {
    const max = Math.max(0, this.lines.length - visibleLines);
    this.scroll = Math.min(Math.max(0, this.scroll + delta), max);
  }

  /** The lines a window of `visibleLines` rows shows, oldest first. */
  visible(visibleLines: number): ConsoleLine[] {
    const end = this.lines.length - this.scroll;
    return this.lines.slice(Math.max(0, end - visibleLines), Math.max(0, end));
  }

  /**
   * `IConsoleWindow::OnKeyPress` (console_gui.cpp:239-319). Returns whether
   * the key was consumed.
   *
   * The order matters: the console's own bindings are checked before the
   * buffer sees the key, because Up/Down mean history here rather than caret
   * movement — the opposite of a query box.
   */
  handleKey(
    key: string,
    mods: { ctrl?: boolean; shift?: boolean } = {},
    visibleLines = 20,
  ): boolean {
    const ctrl = mods.ctrl ?? false;
    const shift = mods.shift ?? false;

    if (shift && (key === 'PageUp' || key === 'ArrowUp')) {
      this.scrollBy(key === 'PageUp' ? visibleLines : 1, visibleLines);
      return true;
    }
    if (shift && (key === 'PageDown' || key === 'ArrowDown')) {
      this.scrollBy(key === 'PageDown' ? -visibleLines : -1, visibleLines);
      return true;
    }
    if (!shift && key === 'ArrowUp') {
      this.resetCompletion();
      this.navigateHistory(1);
      return true;
    }
    if (!shift && key === 'ArrowDown') {
      this.resetCompletion();
      this.navigateHistory(-1);
      return true;
    }
    if (key === 'Tab') {
      this.complete();
      return true;
    }
    if (ctrl && (key === 'l' || key === 'L')) {
      this.resetCompletion();
      this.lines.length = 0;
      this.scroll = 0;
      return true;
    }

    this.resetCompletion();
    const res = this.input.handleKeyPress(key, mods);
    if (res === KeyPressResult.Confirm) {
      this.submit();
      return true;
    }
    return res !== KeyPressResult.NotHandled;
  }
}
