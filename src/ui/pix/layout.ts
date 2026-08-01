/**
 * Pure NWidget layout algorithm (integer-only, no canvas/DOM).
 * Ports ref/openttd widget.cpp SetupSmallestSize (:1563-1630 / :1746-1813)
 * and AssignSizePosition (:1632-1739 / :1815-1911). Spec docs/spec/30-widgets.md §2-3.
 */

import { textWidth } from './draw';
import {
  type NWidgetPart,
  type ResolvedWidget,
  padH,
  padV,
  padTop,
  padLeft,
} from './types';

/**
 * Effective fill flags of a subtree (widget.cpp SetupSmallestSize, which
 * aggregates `fill_x`/`fill_y` up from the children). A container fills along an
 * axis when it says so itself *or* when any descendant does — spec 30 §2's
 * documented 0/1 simplification of upstream's min/lcm rule. Without this a
 * `fill` leaf nested in a plain container never sees a window's surplus, which
 * only became observable once U1 made windows resizable.
 */
export function effectiveFill(part: NWidgetPart): { x: 0 | 1; y: 0 | 1 } {
  let x: 0 | 1 = part.fill?.x ?? 0;
  let y: 0 | 1 = part.fill?.y ?? 0;
  if (part.type === 'hcontainer' || part.type === 'vcontainer') {
    for (const k of part.children ?? []) {
      const f = effectiveFill(k);
      if (f.x) x = 1;
      if (f.y) y = 1;
    }
  }
  return { x, y };
}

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
  // U3: a text leaf is at least as wide as its own string. Upstream does this
  // in `UpdateWidgetSize` via `GetStringBoundingBox` (widget.cpp); without it a
  // label authored with `minWidth: 0` gets a zero-wide rect and its centred
  // text draws outside the window entirely.
  const textW = part.text ? textWidth(part.text) + TEXT_PAD : 0;
  return { w: Math.max(part.minWidth ?? 0, textW), h: part.minHeight ?? 0 };
}

/** Horizontal breathing room around a text leaf's own string (WD_FRAMERECT). */
const TEXT_PAD = 8;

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
    const horizontal = part.type === 'hcontainer';
    const sep = part.space ?? 0;
    // Zip each child with its smallest size + its aggregated fill flags.
    const items = (part.children ?? []).map((k) => {
      const f = effectiveFill(k);
      return {
        k,
        s: computeSmallestSize(k),
        fillMain: f[horizontal ? 'x' : 'y'] === 1,
        fillCross: f[horizontal ? 'y' : 'x'] === 1,
      };
    });
    const gaps = Math.max(0, items.length - 1);

    // Surplus along the main axis after smallest sizes, padding and gaps.
    let used = gaps * sep;
    for (const it of items) {
      used += horizontal ? it.s.w + padH(it.k.pad) : it.s.h + padV(it.k.pad);
    }
    const additional = Math.max(0, (horizontal ? w : h) - used);

    // Distribute surplus evenly among fill children (remainder to trailing one).
    const fillItems = items.filter((it) => it.fillMain);
    const mainSize = items.map((it) => (horizontal ? it.s.w : it.s.h));
    if (fillItems.length > 0 && additional > 0) {
      const inc = Math.floor(additional / fillItems.length);
      const rem = additional - inc * fillItems.length;
      let seen = 0;
      for (let i = 0; i < items.length; i++) {
        if (!items[i]!.fillMain) continue;
        seen++;
        mainSize[i] = mainSize[i]! + inc + (seen === fillItems.length ? rem : 0);
      }
    }

    const crossFull = horizontal ? h : w;
    const out: ResolvedWidget[] = [];
    let cursor = horizontal ? x : y;
    for (let i = 0; i < items.length; i++) {
      const { k, s, fillCross } = items[i]!;
      const crossPad = horizontal ? padV(k.pad) : padH(k.pad);
      const crossSmall = horizontal ? s.h : s.w;
      const cross = fillCross ? crossFull - crossPad : crossSmall;
      const main = mainSize[i]!;
      const cw = horizontal ? main : cross;
      const ch = horizontal ? cross : main;
      const cx = (horizontal ? cursor : x) + padLeft(k.pad);
      const cy = (horizontal ? y : cursor) + padTop(k.pad);
      out.push(...assignLayout(k, cx, cy, cw, ch));
      cursor += (horizontal ? padH(k.pad) : padV(k.pad)) + main + sep;
    }
    return out;
  }

  // Leaf — attach only defined optional keys (exactOptionalPropertyTypes).
  const leaf: ResolvedWidget = { type: part.type, x, y, w, h };
  if (part.id !== undefined) leaf.id = part.id;
  if (part.text !== undefined) leaf.text = part.text;
  if (part.colour !== undefined) leaf.colour = part.colour;
  return [leaf];
}
