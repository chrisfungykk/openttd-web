/**
 * S2 oracles — the link-graph overlay (spec 56). Ports of
 * linkgraph_gui.cpp:33-80 (`LINK_COLOURS`), :297-301 (the bucket arithmetic),
 * :302-315 (the 90° offset) and :322-345 (the station-dot radius).
 */
import { describe, it, expect } from 'vitest';
import {
  linkColourIndex, linkColour, linkUsage, linkOffset, stationDotRadius,
  linkOverlayLines, linkOverlayDots,
  LINK_COLOUR_INDICES, NUM_LINK_BUCKETS, type OverlayLink,
} from '../../src/ui/linkgraph_overlay';
import { MinimapMode, legendFor } from '../../src/ui/minimap_modes';

describe('LINK_COLOURS (linkgraph_gui.cpp:33-80)', () => {
  it('has four palettes of twelve buckets each', () => {
    expect(LINK_COLOUR_INDICES).toHaveLength(4);
    for (const p of LINK_COLOUR_INDICES) expect(p).toHaveLength(NUM_LINK_BUCKETS);
  });

  it('ports the first palette verbatim', () => {
    expect(LINK_COLOUR_INDICES[0]).toEqual(
      [0x0f, 0xd1, 0xd0, 0x57, 0x55, 0x53, 0xbf, 0xbd, 0xba, 0xb9, 0xb7, 0xb5],
    );
  });

  it('every palette starts at the same "empty" colour', () => {
    for (const p of LINK_COLOUR_INDICES) expect(p[0]).toBe(0x0f);
  });
});

describe('bucket arithmetic (linkgraph_gui.cpp:299-300)', () => {
  it('an unused link is in the first bucket', () => {
    expect(linkColourIndex(100, 0)).toBe(0);
  });

  it('reaches the top bucket only at twice the capacity', () => {
    // usage_or_plan = min(cap*2+1, usage); index = that * 12 / (cap*2+2).
    expect(linkColourIndex(100, 100)).toBeLessThan(NUM_LINK_BUCKETS - 1);
    expect(linkColourIndex(100, 200)).toBe(NUM_LINK_BUCKETS - 1);
  });

  it('clamps usage far above capacity into the last bucket', () => {
    expect(linkColourIndex(10, 1_000_000)).toBe(NUM_LINK_BUCKETS - 1);
  });

  it('a zero-capacity link does not divide by zero', () => {
    // The `+2` in the denominator is what guarantees this. With capacity 0 the
    // usage clamps to `0*2+1 = 1`, so the index is `1*12/2 = 6` — the middle of
    // the scale, not the top: an unmeasured link reads as "some traffic".
    expect(linkColourIndex(0, 0)).toBe(0);
    expect(linkColourIndex(0, 5)).toBe(6);
  });

  it('is monotonic in usage', () => {
    let prev = -1;
    for (let u = 0; u <= 250; u += 10) {
      const idx = linkColourIndex(100, u);
      expect(idx).toBeGreaterThanOrEqual(prev);
      prev = idx;
    }
  });

  it('negative inputs are clamped rather than trusted', () => {
    expect(linkColourIndex(-5, -5)).toBe(0);
  });

  it('linkColour resolves through the chosen palette', () => {
    expect(linkColour(100, 0, 0)).toBe(0x0f);
    expect(linkColour(100, 200, 0)).toBe(0xb5);
    expect(linkColour(100, 200, 1)).toBe(0x91);
    // An unknown palette index falls back to the first.
    expect(linkColour(100, 200, 99)).toBe(0xb5);
  });
});

describe('Usage() (linkgraph_gui.h:27)', () => {
  it('is the max of usage and planned', () => {
    expect(linkUsage(10, 40)).toBe(40);
    expect(linkUsage(40, 10)).toBe(40);
    expect(linkUsage(10)).toBe(10); // planned defaults to 0 for us (spec 56 §5)
  });
});

describe('line offset (linkgraph_gui.cpp:305-313)', () => {
  it('offsets on x for a mostly-vertical link', () => {
    const o = linkOffset(10, 10, 12, 40, 2);
    expect(o.dy).toBe(0);
    expect(o.dx).not.toBe(0);
  });

  it('offsets on y for a mostly-horizontal link', () => {
    const o = linkOffset(10, 10, 40, 12, 2);
    expect(o.dx).toBe(0);
    expect(o.dy).not.toBe(0);
  });

  it('the two directions of a link offset oppositely — that is the point', () => {
    const ab = linkOffset(10, 10, 40, 12, 2);
    const ba = linkOffset(40, 12, 10, 10, 2);
    expect(ab.dy).toBe(-ba.dy);
  });

  it('scales with the line width', () => {
    expect(Math.abs(linkOffset(10, 10, 40, 10, 4).dy))
      .toBe(2 * Math.abs(linkOffset(10, 10, 40, 10, 2).dy));
  });
});

describe('station dots (linkgraph_gui.cpp:331)', () => {
  it('grows with supply and saturates at 200', () => {
    expect(stationDotRadius(2, 0)).toBe(4);
    expect(stationDotRadius(2, 100)).toBe(4 + 2);
    expect(stationDotRadius(2, 200)).toBe(8);
    expect(stationDotRadius(2, 10_000)).toBe(8); // saturated
  });

  it('scales with the line width', () => {
    expect(stationDotRadius(4, 200)).toBe(2 * stationDotRadius(2, 200));
  });

  it('a negative supply is treated as none', () => {
    expect(stationDotRadius(2, -50)).toBe(4);
  });
});

describe('overlay geometry', () => {
  const link = (over: Partial<OverlayLink> = {}): OverlayLink => ({
    fromX: 10, fromY: 10, toX: 40, toY: 10,
    capacity: 100, usage: 50, shared: false, ...over,
  });

  it('produces one line per link, in tile coordinates', () => {
    const lines = linkOverlayLines([link(), link({ fromX: 5, toX: 60 })]);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ ax: 10, ay: 10, bx: 40, by: 10 });
  });

  it('drops a link with neither capacity nor usage', () => {
    expect(linkOverlayLines([link({ capacity: 0, usage: 0 })])).toHaveLength(0);
    // But a used link with no recorded capacity is still drawn.
    expect(linkOverlayLines([link({ capacity: 0, usage: 5 })])).toHaveLength(1);
  });

  it('marks a shared link dashed (linkgraph_gui.cpp:303)', () => {
    expect(linkOverlayLines([link({ shared: true })])[0]!.dashed).toBe(true);
    expect(linkOverlayLines([link()])[0]!.dashed).toBe(false);
  });

  it('a busier link gets a hotter colour', () => {
    const quiet = linkOverlayLines([link({ usage: 5 })])[0]!;
    const busy = linkOverlayLines([link({ usage: 195 })])[0]!;
    expect(quiet.colour).not.toBe(busy.colour);
    expect(LINK_COLOUR_INDICES[0]!.indexOf(busy.colour))
      .toBeGreaterThan(LINK_COLOUR_INDICES[0]!.indexOf(quiet.colour));
  });

  it('produces a dot per supplying station', () => {
    const dots = linkOverlayDots([
      { x: 10, y: 10, supply: 100 },
      { x: 40, y: 20, supply: 200 },
    ], 2);
    expect(dots).toHaveLength(2);
    expect(dots[1]!.r).toBeGreaterThan(dots[0]!.r);
  });
});

describe('LinkStats legend (spec 56 §4)', () => {
  it('describes the flow lines, not the route tiles', () => {
    const links = legendFor(MinimapMode.LinkStats).map((r) => r.label);
    const routes = legendFor(MinimapMode.Routes).map((r) => r.label);
    expect(links).not.toEqual(routes);
    expect(links.some((l) => /flow/i.test(l))).toBe(true);
  });
});
