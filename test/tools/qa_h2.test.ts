/**
 * H2 (Roadmap v5): the QA runner's output parser and the golden differ's
 * comparison + PNG decode.
 *
 * These are the parts of the QA harness that can be wrong without anything
 * noticing: a parser that silently reads zero checks makes 21 broken drivers
 * look green, and a PNG decoder that mis-handles a row filter makes every
 * baseline comparison meaningless. Both are pure, so both get real coverage
 * here rather than being trusted because they "obviously work".
 */

import { describe, it, expect } from 'vitest';
// @ts-expect-error — plain-JS tooling module, no types by design
import { parseDriverOutput, driverVerdict, compareImages, pixelDistance } from '../../tools/qa_parse.mjs';
// @ts-expect-error — plain-JS tooling module, no types by design
import { decodePng, encodePng, unfilterRow } from '../../tools/png.mjs';

describe('parseDriverOutput', () => {
  it('reads the PASS/FAIL lines the drivers print', () => {
    const { checks } = parseDriverOutput([
      'PASS  the GRF loaded',
      'FAIL  the atlas packed the sprites  — {"found":1}',
      'PASS  zero JS errors',
    ].join('\n'));
    expect(checks).toEqual([
      { ok: true, name: 'the GRF loaded', detail: '' },
      { ok: false, name: 'the atlas packed the sprites', detail: '{"found":1}' },
      { ok: true, name: 'zero JS errors', detail: '' },
    ]);
  });

  it('ignores everything that is not a check line', () => {
    const { checks } = parseDriverOutput([
      '=== d8',
      '    retro sprites: 412',
      'PASS  a real check',
      'some stray log line',
      'draws 91 · tris 40122 · OK',
    ].join('\n'));
    expect(checks).toHaveLength(1);
    expect(checks[0].name).toBe('a real check');
  });

  it('reads the driver self-tally', () => {
    const { tally } = parseDriverOutput('PASS  x\n\n13/14 checks passed');
    expect(tally).toEqual({ passed: 13, total: 14 });
  });

  it('handles CRLF, which is what a Windows driver actually emits', () => {
    const { checks, tally } = parseDriverOutput('PASS  a\r\nFAIL  b\r\n1/2 checks passed\r\n');
    expect(checks.map((c: { ok: boolean }) => c.ok)).toEqual([true, false]);
    expect(tally).toEqual({ passed: 1, total: 2 });
  });

  it('returns nothing for output with no checks at all', () => {
    expect(parseDriverOutput('Error: no devtools page target')).toEqual({ checks: [], tally: null });
  });

  it('keeps an em-dash inside a check name from being read as the detail split', () => {
    // The separator is space-emdash-space; a name containing one still parses,
    // greedy-last, which is the same convention the drivers print with.
    const { checks } = parseDriverOutput('PASS  a check  — detail here');
    expect(checks[0]).toEqual({ ok: true, name: 'a check', detail: 'detail here' });
  });
});

describe('driverVerdict', () => {
  it('passes only when the driver exited clean with all checks green', () => {
    expect(driverVerdict({
      exitCode: 0, checks: [{ ok: true }, { ok: true }],
    })).toEqual({ ok: true, ran: true, passed: 2, total: 2 });
  });

  it('fails when any check failed', () => {
    const v = driverVerdict({ exitCode: 1, checks: [{ ok: true }, { ok: false }] });
    expect(v.ok).toBe(false);
    expect(v.passed).toBe(1);
  });

  it('fails a driver that printed no checks — that is a harness failure', () => {
    // Chrome missing, dev server down: every driver would otherwise report a
    // clean 0/0 and the whole run would look green.
    const v = driverVerdict({ exitCode: 1, checks: [] });
    expect(v.ok).toBe(false);
    expect(v.ran).toBe(false);
  });

  it('fails a driver that printed green checks but exited non-zero', () => {
    expect(driverVerdict({ exitCode: 1, checks: [{ ok: true }] }).ok).toBe(false);
  });
});

/** 0 when two byte arrays are identical, non-zero otherwise (Buffer.compare-ish). */
function cmpBytes(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length) return a.length - b.length;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

/** A solid-colour image, as the differ's `{width,height,channels,data}`. */
function image(w: number, h: number, rgb: [number, number, number], channels = 4): {
  width: number; height: number; channels: number; data: Uint8Array;
} {
  const data = new Uint8Array(w * h * channels);
  for (let i = 0; i < w * h; i++) {
    data[i * channels] = rgb[0];
    data[i * channels + 1] = rgb[1];
    data[i * channels + 2] = rgb[2];
    if (channels === 4) data[i * channels + 3] = 255;
  }
  return { width: w, height: h, channels, data };
}

describe('compareImages', () => {
  it('reports zero difference for identical images', () => {
    const a = image(8, 8, [10, 20, 30]);
    const cmp = compareImages(a, image(8, 8, [10, 20, 30]));
    expect(cmp.ratio).toBe(0);
    expect(cmp.maxDistance).toBe(0);
    expect(cmp.sizeMismatch).toBe(false);
  });

  it('absorbs sub-threshold noise — SwiftShader is not bit-stable', () => {
    // 5 per channel = distance 15, under the default threshold of 24.
    const cmp = compareImages(image(8, 8, [100, 100, 100]), image(8, 8, [105, 105, 105]));
    expect(cmp.ratio).toBe(0);
    expect(cmp.maxDistance).toBe(15); // it is seen, it just does not count
  });

  it('counts a visible colour change on every pixel', () => {
    const cmp = compareImages(image(8, 8, [0, 0, 0]), image(8, 8, [255, 255, 255]));
    expect(cmp.ratio).toBe(1);
    expect(cmp.maxDistance).toBe(765);
  });

  it('reports the share of differing pixels, not just whether any differ', () => {
    const a = image(10, 10, [0, 0, 0]);
    const b = image(10, 10, [0, 0, 0]);
    for (let i = 0; i < 25; i++) b.data[i * 4] = 255; // a quarter of the pixels
    const cmp = compareImages(a, b);
    expect(cmp.ratio).toBeCloseTo(0.25);
    expect(cmp.differing).toBe(25);
  });

  it('treats a size change as a total mismatch rather than comparing anyway', () => {
    const cmp = compareImages(image(8, 8, [0, 0, 0]), image(16, 8, [0, 0, 0]));
    expect(cmp.sizeMismatch).toBe(true);
    expect(cmp.ratio).toBe(1);
  });

  it('honours a custom threshold', () => {
    const a = image(4, 4, [100, 100, 100]);
    const b = image(4, 4, [105, 105, 105]); // distance 15
    expect(compareImages(a, b, 24).ratio).toBe(0);
    expect(compareImages(a, b, 10).ratio).toBe(1);
  });

  it('ignores alpha — an opaque screenshot with a differing alpha is unchanged', () => {
    const a = image(4, 4, [50, 60, 70]);
    const b = image(4, 4, [50, 60, 70]);
    for (let i = 0; i < 16; i++) b.data[i * 4 + 3] = 0;
    expect(compareImages(a, b).ratio).toBe(0);
  });

  it('compares RGB against RGBA by channel, not by byte offset', () => {
    const rgba = image(4, 4, [1, 2, 3], 4);
    const rgb = image(4, 4, [1, 2, 3], 3);
    expect(compareImages(rgba, rgb).ratio).toBe(0);
  });
});

describe('pixelDistance', () => {
  it('sums the absolute per-channel differences', () => {
    const a = Uint8Array.from([10, 20, 30, 255]);
    const b = Uint8Array.from([12, 17, 30, 0]);
    expect(pixelDistance(a, 0, b, 0)).toBe(2 + 3 + 0);
  });
});

describe('PNG decode', () => {
  /** A deterministic gradient — every row differs, so filters actually matter. */
  function gradient(w: number, h: number, channels = 4): {
    width: number; height: number; channels: number; data: Uint8Array;
  } {
    const data = new Uint8Array(w * h * channels);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * channels;
        data[i] = (x * 7 + y * 13) & 0xff;
        data[i + 1] = (x * 31) & 0xff;
        data[i + 2] = (y * 17 + 5) & 0xff;
        if (channels === 4) data[i + 3] = 255;
      }
    }
    return { width: w, height: h, channels, data };
  }

  it('round-trips an unfiltered RGBA image', () => {
    const src = gradient(16, 9);
    const out = decodePng(encodePng(src), 'fixture');
    expect(out.width).toBe(16);
    expect(out.height).toBe(9);
    expect(out.channels).toBe(4);
    expect(cmpBytes(out.data, src.data)).toBe(0);
  });

  it('round-trips RGB (no alpha channel)', () => {
    const src = gradient(12, 5, 3);
    const out = decodePng(encodePng(src), 'fixture');
    expect(out.channels).toBe(3);
    expect(cmpBytes(out.data, src.data)).toBe(0);
  });

  for (const [filter, label] of [[1, 'Sub'], [2, 'Up'], [3, 'Average'], [4, 'Paeth']] as const) {
    it(`reconstructs rows filtered with ${label} (type ${filter})`, () => {
      const src = gradient(16, 8);
      const filters = new Array(8).fill(filter);
      const out = decodePng(encodePng(src, filters), 'fixture');
      expect(cmpBytes(out.data, src.data)).toBe(0);
    });
  }

  it('reconstructs an image whose rows use different filters', () => {
    const src = gradient(16, 8);
    const out = decodePng(encodePng(src, [0, 1, 2, 3, 4, 2, 1, 0]), 'fixture');
    expect(cmpBytes(out.data, src.data)).toBe(0);
  });

  it('rejects a non-PNG rather than decoding garbage', () => {
    expect(() => decodePng(new Uint8Array(64), 'junk')).toThrow(/not a PNG/);
  });

  it('rejects an unknown row filter', () => {
    const cur = new Uint8Array(4);
    expect(() => unfilterRow(9, new Uint8Array(4), cur, null, 4, 4, 'fixture'))
      .toThrow(/unknown row filter/);
  });

  it('decodes a comparison end to end — same picture, then a changed one', () => {
    const a = decodePng(encodePng(gradient(16, 8), [4, 4, 4, 4, 4, 4, 4, 4]), 'a');
    const same = decodePng(encodePng(gradient(16, 8), [0, 1, 2, 3, 4, 0, 1, 2]), 'b');
    expect(compareImages(a, same).ratio).toBe(0);

    const changed = gradient(16, 8);
    for (let i = 0; i < 16 * 8; i++) changed.data[i * 4] = 255;
    expect(compareImages(a, decodePng(encodePng(changed), 'c')).ratio).toBeGreaterThan(0.5);
  });
});
