/**
 * Pure NWidget layout algorithm (integer-only, no canvas/DOM).
 * Ports ref/openttd widget.cpp SetupSmallestSize (:1563-1630 / :1746-1813)
 * and AssignSizePosition (:1632-1739 / :1815-1911). Spec docs/spec/30-widgets.md §2-3.
 */

import {
  type NWidgetPart,
  type ResolvedWidget,
  padH,
  padV,
  padTop,
  padLeft,
} from './types';

/**
 * Smallest size of a widget subtree (widget.cpp SetupSmallestSize).
 * hcontainer: sum widths (+ padding + inter-gaps), max heights.
 * vcontainer: sum heights, max widths. Leaf: its declared minimums.
 */
export function computeSmallestSize(part: NWidgetPart): { w: number; h: number } {
  if (part.type === 'hcontainer' || part.type === 'vcontainer') {
    const kids = part.children ?? [];
    const sep = part.space ?? 0; // upstream PIP inter default = 0
    const gaps = Math.max(0, kids.length - 1);
    let w = 0;
    let h = 0;
    if (part.type === 'hcontainer') {
      for (const k of kids) {
        const ks = computeSmallestSize(k);
        w += ks.w + padH(k.pad);
        h = Math.max(h, ks.h + padV(k.pad));
      }
      w += gaps * sep;
    } else {
      for (const k of kids) {
        const ks = computeSmallestSize(k);
        h += ks.h + padV(k.pad);
        w = Math.max(w, ks.w + padH(k.pad));
      }
      h += gaps * sep;
    }
    return { w, h };
  }
  return { w: part.minWidth ?? 0, h: part.minHeight ?? 0 };
}

/**
 * Position a widget subtree into box (x,y,w,h), returning positioned leaves
 * (widget.cpp AssignSizePosition). Surplus along the main axis is split evenly
 * among fill children (step size 1), integer remainder to the trailing fill
 * child (equivalent to upstream's decrementing num_changing distribution).
 * Cross axis: fill children grow to the container's inner cross size, others
 * keep their smallest and sit at the leading edge (y+pad.top / x+pad.left).
 */
export function assignLayout(
  part: NWidgetPart,
  x: number,
  y: number,
  w: number,
  h: number,
): ResolvedWidget[] {
  if (part.type === 'hcontainer' || part.type === 'vcontainer') {
    const kids = part.children ?? [];
    const horizontal = part.type === 'hcontainer';
    const sep = part.space ?? 0;
    const gaps = Math.max(0, kids.length - 1);
    const smalls = kids.map(computeSmallestSize);

    // Surplus along the main axis after smallest sizes, padding and gaps.
    let used = gaps * sep;
    for (let i = 0; i < kids.length; i++) {
      used += horizontal
        ? smalls[i].w + padH(kids[i].pad)
        : smalls[i].h + padV(kids[i].pad);
    }
    let additional = Math.max(0, (horizontal ? w : h) - used);

    // Fill children along the main axis.
    const fillIdx: number[] = [];
    for (let i = 0; i < kids.length; i++) {
      const f = kids[i].fill?.[horizontal ? 'x' : 'y'] ?? 0;
      if (f === 1) fillIdx.push(i);
    }

    // Main-axis size per child (smallest + distributed surplus).
    const mainSize = smalls.map((s) => (horizontal ? s.w : s.h));
    if (fillIdx.length > 0 && additional > 0) {
      const inc = Math.floor(additional / fillIdx.length);
      const rem = additional - inc * fillIdx.length;
      for (let j = 0; j < fillIdx.length; j++) {
        mainSize[fillIdx[j]] += inc + (j === fillIdx.length - 1 ? rem : 0);
      }
    }

    // Cross-axis size per child.
    const crossFull = horizontal ? h : w;
    const crossSize = kids.map((k, i) => {
      const f = k.fill?.[horizontal ? 'y' : 'x'] ?? 0;
      const pad = horizontal ? padV(k.pad) : padH(k.pad);
      const smallest = horizontal ? smalls[i].h : smalls[i].w;
      return f === 1 ? crossFull - pad : smallest;
    });

    const out: ResolvedWidget[] = [];
    let cursor = horizontal ? x : y;
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      const cw = horizontal ? mainSize[i] : crossSize[i];
      const ch = horizontal ? crossSize[i] : mainSize[i];
      const cx = (horizontal ? cursor : x) + padLeft(k.pad);
      const cy = (horizontal ? y : cursor) + padTop(k.pad);
      out.push(...assignLayout(k, cx, cy, cw, ch));
      cursor += (horizontal ? padH(k.pad) : padV(k.pad)) + mainSize[i] + sep;
    }
    return out;
  }

  // Leaf.
  return [
    {
      id: part.id,
      type: part.type,
      x,
      y,
      w,
      h,
      text: part.text,
      colour: part.colour,
    },
  ];
}
