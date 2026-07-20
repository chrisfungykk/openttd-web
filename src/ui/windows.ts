/**
 * HTML/CSS window system — draggable overlay windows reproducing the
 * OpenTTD window model (title bar, close, stacking, pin).
 */

export class WindowManager {
  private container: HTMLElement;
  private zCounter = 100;
  private windows = new Map<string, HTMLElement>();

  constructor(parent: HTMLElement) {
    this.container = document.createElement('div');
    this.container.id = 'ui-windows';
    this.container.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:10;';
    parent.appendChild(this.container);
  }

  /** Open (or focus) a window. `render` fills the body; called on open + refresh(). */
  open(id: string, title: string, render: (body: HTMLElement) => void, x = 60, y = 60): HTMLElement {
    const existing = this.windows.get(id);
    if (existing) {
      existing.style.zIndex = String(++this.zCounter);
      const body = existing.querySelector('.win-body') as HTMLElement;
      render(body);
      return existing;
    }

    const win = document.createElement('div');
    win.className = 'ui-window';
    win.style.cssText = `position:absolute;left:${x}px;top:${y}px;min-width:260px;max-width:420px;` +
      'background:#20262e;border:1px solid #47525f;border-radius:6px;box-shadow:0 6px 24px rgba(0,0,0,.5);' +
      `pointer-events:auto;color:#cfd8e3;font:12px/1.5 system-ui,sans-serif;z-index:${++this.zCounter};`;

    const bar = document.createElement('div');
    bar.className = 'win-title';
    bar.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:6px 10px;' +
      'background:#2c3542;border-radius:6px 6px 0 0;cursor:move;user-select:none;font-weight:600;';
    bar.textContent = title;

    const close = document.createElement('button');
    close.textContent = '×';
    close.style.cssText = 'background:none;border:none;color:#cfd8e3;font-size:15px;cursor:pointer;padding:0 2px;';
    close.addEventListener('click', () => this.close(id));
    bar.appendChild(close);

    const body = document.createElement('div');
    body.className = 'win-body';
    body.style.cssText = 'padding:10px;max-height:340px;overflow:auto;';
    render(body);

    win.appendChild(bar);
    win.appendChild(body);
    this.container.appendChild(win);
    this.windows.set(id, win);

    // Dragging
    let dragging = false;
    let ox = 0;
    let oy = 0;
    bar.addEventListener('mousedown', (e) => {
      if (e.target === close) return;
      dragging = true;
      ox = e.clientX - win.offsetLeft;
      oy = e.clientY - win.offsetTop;
      win.style.zIndex = String(++this.zCounter);
      e.preventDefault();
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      win.style.left = `${e.clientX - ox}px`;
      win.style.top = `${e.clientY - oy}px`;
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

  refresh(id: string, render: (body: HTMLElement) => void): void {
    const win = this.windows.get(id);
    if (!win) return;
    render(win.querySelector('.win-body') as HTMLElement);
  }

  isOpen(id: string): boolean {
    return this.windows.has(id);
  }
}
