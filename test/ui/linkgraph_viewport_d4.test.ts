/**
 * D4 (spec 68) — the viewport overlay's geometry, the cargo filter and
 * `planned` usage.
 *
 * Expected values are upstream's `DrawContent` (linkgraph_gui.cpp:297-316),
 * `Usage()` (linkgraph_gui.h:27) and `AddLinks`' cargo mask (:213-260).
 */

import { describe, expect, it } from 'vitest';
import {
  viewportLinkLines, cargoSelected, linkOverlayLines, linkColour, linkUsage,
  type OverlayLink, type ProjectedPoint,
} from '../../src/ui/linkgraph_overlay';

const link = (over: Partial<OverlayLink> = {}): OverlayLink => ({
  fromX: 10, fromY: 10, toX: 30, toY: 10,
  capacity: 100, usage: 50, shared: false, ...over,
});

/** A projector that maps tile → pixel 1:1 and marks nothing hidden. */
const flat = (tileX: number, tileY: number): ProjectedPoint =>
  ({ sx: tileX * 2, sy: tileY * 2, visible: true });

/** A projector that hides everything past x = 20 (i.e. "behind the camera"). */
const behind = (tileX: number, tileY: number): ProjectedPoint =>
  ({ sx: tileX * 2, sy: tileY * 2, visible: tileX <= 20 });

describe('D4 viewportLinkLines geometry', () => {
  it('projects both endpoints into screen space', () => {
    const [line] = viewportLinkLines([link()], flat);
    expect([line!.ax, line!.ay, line!.bx, line!.by]).toEqual([20, 20, 60, 20]);
  });

  it('drops a link whose far endpoint is behind the camera', () => {
    // A mirrored projection would draw a line across the screen the wrong way.
    expect(viewportLinkLines([link({ toX: 30 })], behind)).toEqual([]);
  });

  it('drops a link whose near endpoint is behind the camera', () => {
    expect(viewportLinkLines([link({ fromX: 30, toX: 10 })], behind)).toEqual([]);
  });

  it('keeps a link with both endpoints in front', () => {
    expect(viewportLinkLines([link({ fromX: 5, toX: 15 })], behind)).toHaveLength(1);
  });

  it('drops a link with neither capacity nor usage, as the smallmap does', () => {
    expect(viewportLinkLines([link({ capacity: 0, usage: 0 })], flat)).toEqual([]);
  });

  it('keeps a link with usage but no recorded capacity', () => {
    expect(viewportLinkLines([link({ capacity: 0, usage: 5 })], flat)).toHaveLength(1);
  });

  it('marks a shared link dashed, like the smallmap', () => {
    expect(viewportLinkLines([link({ shared: true })], flat)[0]!.dashed).toBe(true);
  });

  it('gives the same colour as the smallmap for the same link', () => {
    const l = link({ capacity: 80, usage: 40 });
    expect(viewportLinkLines([l], flat)[0]!.colour)
      .toBe(linkOverlayLines([l])[0]!.colour);
  });

  it('projects every link it is given', () => {
    const links = [link(), link({ fromY: 20 }), link({ fromY: 30 })];
    expect(viewportLinkLines(links, flat)).toHaveLength(3);
  });
});

describe('D4 planned usage (linkgraph_gui.h:27)', () => {
  it('takes the larger of usage and planned', () => {
    expect(linkUsage(10, 40)).toBe(40);
    expect(linkUsage(40, 10)).toBe(40);
  });

  it('makes a planned-but-unused link read as busy', () => {
    // The D2 case: cargodist has chosen the route, nothing has run it yet.
    const unused = viewportLinkLines([link({ capacity: 100, usage: 0 })], flat)[0]!;
    const planned = viewportLinkLines(
      [link({ capacity: 100, usage: 0, planned: 100 })], flat)[0]!;
    expect(planned.colour).not.toBe(unused.colour);
    // And it matches a link that really carried that much.
    expect(planned.colour)
      .toBe(viewportLinkLines([link({ capacity: 100, usage: 100 })], flat)[0]!.colour);
  });

  it('is ignored when actual usage already exceeds it', () => {
    const a = viewportLinkLines([link({ usage: 90, planned: 10 })], flat)[0]!;
    const b = viewportLinkLines([link({ usage: 90 })], flat)[0]!;
    expect(a.colour).toBe(b.colour);
  });

  it('defaults to zero, so a pre-D4 link is unchanged', () => {
    const l = link({ capacity: 100, usage: 30 });
    expect(viewportLinkLines([l], flat)[0]!.colour)
      .toBe(linkColour(100, linkUsage(30), 0));
  });

  it('feeds the smallmap path too — one overlay, two surfaces', () => {
    const a = linkOverlayLines([link({ capacity: 100, usage: 0, planned: 100 })])[0]!;
    const b = linkOverlayLines([link({ capacity: 100, usage: 0 })])[0]!;
    expect(a.colour).not.toBe(b.colour);
  });
});

describe('D4 cargo filter (AddLinks, linkgraph_gui.cpp:213-260)', () => {
  it('selects everything when the filter is empty', () => {
    const none = new Set<string>();
    expect(cargoSelected('coal', none)).toBe(true);
    expect(cargoSelected('mail', none)).toBe(true);
  });

  it('selects only the named cargoes once the filter is set', () => {
    const only = new Set(['coal']);
    expect(cargoSelected('coal', only)).toBe(true);
    expect(cargoSelected('mail', only)).toBe(false);
  });

  it('selects several when several are named', () => {
    const two = new Set(['coal', 'mail']);
    expect(['coal', 'mail'].every((c) => cargoSelected(c, two))).toBe(true);
    expect(cargoSelected('oil', two)).toBe(false);
  });
});
