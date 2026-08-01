/**
 * Command palette (U2) — Ctrl+K overlay listing every registered command.
 *
 * No upstream equivalent (SOTA addition, Roadmap v4 U2). Ranking + the keyboard
 * state machine live in `palette_model.ts` (pure, vitest-oracled); this file is
 * only DOM. Styling comes from `theme.ts` tokens.
 *
 * While open, the palette owns the keyboard — our analogue of upstream's
 * `EditBoxInGlobalFocus` short-circuit (window.cpp:2674-2681, spec 48 §4).
 */

import {
  filterCommands, paletteKey, type PaletteEntry, type PaletteResult, type PaletteState,
} from './palette_model';

export interface PaletteHost {
  /** Every command, already rendered into palette entries. */
  entries: () => PaletteEntry[];
  /** Execute a command by id. */
  run: (id: string) => void;
  /** Fired on open/close so the app can park the camera's keyboard input. */
  onOpenChange?: (open: boolean) => void;
}

export class CommandPalette {
  private root: HTMLElement;
  private input: HTMLInputElement;
  private list: HTMLElement;
  private empty: HTMLElement;
  private state: PaletteState = { query: '', index: 0 };
  private results: PaletteResult[] = [];
  private open = false;

  constructor(parent: HTMLElement, private host: PaletteHost) {
    this.root = document.createElement('div');
    this.root.className = 'ottd-palette';
    this.root.style.display = 'none';

    const card = document.createElement('div');
    card.className = 'ottd-palette-card';

    const bar = document.createElement('div');
    bar.className = 'pal-bar';
    const glyph = document.createElement('span');
    glyph.className = 'pal-glyph';
    glyph.textContent = '›';
    this.input = document.createElement('input');
    this.input.className = 'pal-input';
    this.input.type = 'text';
    this.input.placeholder = 'Search commands…';
    this.input.spellcheck = false;
    this.input.autocomplete = 'off';
    bar.append(glyph, this.input);

    this.list = document.createElement('div');
    this.list.className = 'pal-list';
    this.list.setAttribute('role', 'listbox');

    this.empty = document.createElement('div');
    this.empty.className = 'pal-empty';
    this.empty.textContent = 'No matching command';
    this.empty.style.display = 'none';

    const hint = document.createElement('div');
    hint.className = 'pal-hint';
    hint.innerHTML =
      '<span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>' +
      '<span><kbd>↵</kbd> run</span>' +
      '<span><kbd>Esc</kbd> close</span>';

    card.append(bar, this.list, this.empty, hint);
    this.root.appendChild(card);
    parent.appendChild(this.root);

    // Clicking the backdrop dismisses; clicks inside must not bubble to it.
    this.root.addEventListener('mousedown', (e) => {
      if (e.target === this.root) this.close();
    });
    card.addEventListener('mousedown', (e) => e.stopPropagation());
    // The input is a real <input>, so printable characters and Backspace are
    // handled natively; the model only sees the navigation keys.
    this.input.addEventListener('input', () => {
      this.state = { query: this.input.value, index: 0 };
      this.render();
    });
    this.input.addEventListener('keydown', (e) => this.onKey(e));
  }

  get isOpen(): boolean {
    return this.open;
  }

  toggle(): void {
    if (this.open) this.close();
    else this.show();
  }

  show(): void {
    this.open = true;
    this.state = { query: '', index: 0 };
    this.input.value = '';
    this.root.style.display = 'grid';
    this.render();
    this.input.focus();
    this.host.onOpenChange?.(true);
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.root.style.display = 'none';
    this.input.blur();
    this.host.onOpenChange?.(false);
  }

  private onKey(e: KeyboardEvent): void {
    const NAV = ['Escape', 'ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter'];
    if (!NAV.includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const action = paletteKey(this.state, e.key, this.results);
    this.state = action.state;
    if (action.kind === 'close') {
      this.close();
      return;
    }
    if (action.kind === 'run') {
      this.close();
      this.host.run(action.id);
      return;
    }
    this.render();
  }

  /** Rebuild the result list + rows from the current query. */
  private render(): void {
    this.results = filterCommands(this.host.entries(), this.state.query);
    if (this.state.index >= this.results.length) {
      this.state.index = Math.max(0, this.results.length - 1);
    }
    this.list.replaceChildren();
    this.empty.style.display = this.results.length === 0 ? 'block' : 'none';
    this.results.forEach((r, i) => {
      const row = document.createElement('div');
      row.className = 'pal-row';
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(i === this.state.index));
      if (i === this.state.index) row.classList.add('sel');
      const cat = document.createElement('span');
      cat.className = 'pal-cat';
      cat.textContent = r.entry.category;
      const title = document.createElement('span');
      title.className = 'pal-title';
      title.textContent = r.entry.title;
      row.append(cat, title);
      if (r.entry.binding) {
        const kb = document.createElement('span');
        kb.className = 'pal-kb';
        kb.textContent = r.entry.binding;
        row.appendChild(kb);
      }
      row.addEventListener('mouseenter', () => {
        this.state.index = i;
        this.syncSelection();
      });
      row.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.close();
        this.host.run(r.entry.id);
      });
      this.list.appendChild(row);
    });
    this.scrollSelectionIntoView();
  }

  /** Move the highlight without rebuilding the rows (hover / arrow keys). */
  private syncSelection(): void {
    const rows = this.list.children;
    for (let i = 0; i < rows.length; i++) {
      const el = rows[i] as HTMLElement;
      const sel = i === this.state.index;
      el.classList.toggle('sel', sel);
      el.setAttribute('aria-selected', String(sel));
    }
    this.scrollSelectionIntoView();
  }

  private scrollSelectionIntoView(): void {
    const el = this.list.children[this.state.index] as HTMLElement | undefined;
    if (!el) return;
    const top = el.offsetTop;
    const bottom = top + el.offsetHeight;
    if (top < this.list.scrollTop) this.list.scrollTop = top;
    else if (bottom > this.list.scrollTop + this.list.clientHeight) {
      this.list.scrollTop = bottom - this.list.clientHeight;
    }
  }

  destroy(): void {
    this.root.remove();
  }
}
