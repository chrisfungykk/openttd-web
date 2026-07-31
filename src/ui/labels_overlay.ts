/**
 * V2 (spec 43): HTML in-world label layer — town/station/waypoint/sign name
 * plates tracking their world anchors each frame, plus rising cost/income
 * floats (upstream TextEffect MODE_RISING behaviour, texteff.cpp).
 *
 * DOM strategy: one absolutely-positioned container under the pix canvas;
 * labels are a keyed pool of divs (create on first sight, remove when the
 * entity disappears), so a steady frame only writes `transform` — no churn.
 * Presentation-only; zero sim writes.
 */

import type * as THREE from 'three/webgpu';
import type { Simulation } from '../sim';
import { collectLabels, projectToScreen, type LabelKind } from '../render/labels';

const KIND_CSS: Record<LabelKind, string> = {
  town: 'background:rgba(11,15,20,.85);color:#fff;border:1px solid #2a3644;font-weight:600;',
  station: 'background:rgba(11,25,36,.85);color:#9fd7ff;border:1px solid #23506e;',
  waypoint: 'background:rgba(16,26,18,.85);color:#b8e6b8;border:1px solid #2d5231;',
  sign: 'background:rgba(28,24,12,.82);color:#e8dca8;border:1px solid #5a5030;font-style:italic;',
};

export class LabelsOverlay {
  readonly root: HTMLDivElement;
  private pool = new Map<string, HTMLDivElement>();
  /** Zoom gate: past this camera distance labels hide (far-LOD declutter). */
  maxDistance = 120;
  visible = true;

  constructor(
    container: HTMLElement,
    private sim: Simulation,
    private onLocate?: (x: number, z: number) => void,
  ) {
    this.root = document.createElement('div');
    this.root.id = 'world-labels';
    Object.assign(this.root.style, {
      position: 'absolute',
      inset: '0',
      overflow: 'hidden',
      pointerEvents: 'none',
      zIndex: '15', // above three.js canvas, below pix windows / toolbars
    } as CSSStyleDeclaration);
    container.appendChild(this.root);
  }

  /** Reposition every label; call once per rendered frame. */
  update(camera: THREE.PerspectiveCamera, camDistance: number): void {
    const show = this.visible && camDistance <= this.maxDistance;
    this.root.style.display = show ? '' : 'none';
    if (!show) return;

    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    const labels = collectLabels(this.sim.state);
    const seen = new Set<string>();

    for (const l of labels) {
      seen.add(l.key);
      let el = this.pool.get(l.key);
      if (!el) {
        el = document.createElement('div');
        el.style.cssText = 'position:absolute;left:0;top:0;padding:1px 6px;border-radius:3px;'
          + "font:11px 'IBM Plex Mono', ui-monospace, monospace;white-space:nowrap;"
          + 'transform:translate(-50%,-100%);pointer-events:auto;cursor:pointer;'
          + KIND_CSS[l.kind];
        const { x, z } = l;
        el.addEventListener('click', () => this.onLocate?.(x, z));
        this.pool.set(l.key, el);
        this.root.appendChild(el);
      }
      if (el.textContent !== l.text) el.textContent = l.text;
      const p = projectToScreen(camera, l.x, l.y, l.z, w, h);
      if (!p.visible) {
        el.style.display = 'none';
      } else {
        el.style.display = '';
        el.style.transform = `translate(-50%,-100%) translate(${p.sx.toFixed(1)}px,${p.sy.toFixed(1)}px)`;
      }
    }

    // Entity gone (station deleted, sign removed) -> drop its div.
    for (const [key, el] of this.pool) {
      if (!seen.has(key)) {
        el.remove();
        this.pool.delete(key);
      }
    }
  }

  /**
   * Rising cost/income float at a world anchor (TextEffect MODE_RISING
   * behaviour): red for costs, green for income; rises ~28px and fades over 2s.
   */
  spawnFloat(camera: THREE.PerspectiveCamera, text: string, x: number, y: number, z: number, income = false): void {
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    const p = projectToScreen(camera, x, y, z, w, h);
    if (!p.visible) return;
    const el = document.createElement('div');
    el.textContent = text;
    el.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;'
      + "font:600 12px 'IBM Plex Mono', ui-monospace, monospace;"
      + `color:${income ? '#7dff9a' : '#ff8080'};text-shadow:0 1px 2px rgba(0,0,0,.9);`
      + 'transition:transform 2s ease-out, opacity 2s ease-out;opacity:1;'
      + `transform:translate(-50%,-100%) translate(${p.sx.toFixed(1)}px,${p.sy.toFixed(1)}px)`;
    this.root.appendChild(el);
    // Two rAFs so the initial transform commits before the transition target.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      el.style.transform = `translate(-50%,-100%) translate(${p.sx.toFixed(1)}px,${(p.sy - 28).toFixed(1)}px)`;
      el.style.opacity = '0';
    }));
    el.addEventListener('transitionend', () => el.remove(), { once: true });
    // Fallback removal in case transitionend never fires (tab hidden).
    setTimeout(() => el.remove(), 2600);
  }

  dispose(): void {
    this.root.remove();
    this.pool.clear();
  }
}
