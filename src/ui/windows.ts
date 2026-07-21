/**
 * HTML/CSS window system — draggable overlay windows reproducing the OpenTTD
 * window model (title bar, close, stacking, drag, resize). Styling lives in the
 * design-system stylesheet (theme.ts); this only builds structure + behaviour.
 */

export class WindowManager {
  private container: HTMLElement;
  private zCounter = 100;
  private windows = new Map<string, HTMLElement>();

  constructor(parent: HTMLElement) {
    this.container = document.createElement('div');
    this.container.id = 'ui-windows';
    this.container.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:22;';
    parent.appendChild(this.container);
  }

  /** Open (or focus) a window. `render` fills the body; called on open + refresh(). */
  open(id: string, title: string, render: (body: HTMLElement) => void, x = 64, y = 64, icon = '▸'): HTMLElement {
    const existing = this.windows.get(id);
    if (existing) {
      existing.style.zIndex = String(++this.zCounter);
      render(existing.querySelector('.win-body') as HTMLElement);
      return existing;
    }

    const win = document.createElement('div');
    win.className = 'ui-window';
    win.style.left = `${x}px`;
    win.style.top = `${y}px`;
    win.style.zIndex = String(++this.zCounter);

    const bar = document.createElement('div');
    bar.className = 'win-title';
    bar.innerHTML = `<span class="t"><span class="ic">${icon}</span>${title}</span>`;

    const close = document.createElement('button');
    close.className = 'win-close';
    close.textContent = '×';
    close.addEventListener('click', () => this.close(id));
    bar.appendChild(close);

    const body = document.createElement('div');
    body.className = 'win-body';
    render(body);

    win.appendChild(bar);
    win.appendChild(body);
    this.container.appendChild(win);
    this.windows.set(id, win);

    win.addEventListener('mousedown', () => (win.style.zIndex = String(++this.zCounter)));

    // Dragging via the title bar.
    let dragging = false;
    let ox = 0;
    let oy = 0;
    bar.addEventListener('mousedown', (e) => {
      if (e.target === close) return;
      dragging = true;
      ox = e.clientX - win.offsetLeft;
      oy = e.clientY - win.offsetTop;
      e.preventDefault();
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      win.style.left = `${Math.max(0, e.clientX - ox)}px`;
      win.style.top = `${Math.max(0, e.clientY - oy)}px`;
    });
    window.addEventListener('mouseup', () => (dragging = false));

    return win;
  }

  close(id: string): void {
    const win = this.windows.get(id);
    if (win) {
      win.remove();
      this.windows.delete(id);
    }
  }

  toggle(id: string, title: string, render: (b: HTMLElement) => void, x?: number, y?: number, icon?: string): boolean {
    if (this.windows.has(id)) {
      this.close(id);
      return false;
    }
    this.open(id, title, render, x, y, icon);
    return true;
  }

  refresh(id: string, render: (body: HTMLElement) => void): void {
    const win = this.windows.get(id);
    if (!win) return;
    render(win.querySelector('.win-body') as HTMLElement);
  }

  isOpen(id: string): boolean {
    return this.windows.has(id);
  }
}
