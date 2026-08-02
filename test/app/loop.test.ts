/**
 * H1 (Roadmap v5): the frame loop's timing core.
 *
 * These are the invariants that were buried in `main.ts`'s `loop()` and had no
 * test: the sim advances at a fixed rate regardless of frame rate, a long stall
 * cannot queue an unbounded tick burst, and a paused game discards its backlog
 * rather than banking it.
 */

import { describe, it, expect } from 'vitest';
import { FrameClock, SimStepper, MAX_CATCHUP_TICKS, FPS_WINDOW_MS } from '../../src/app/loop';
import { MILLISECONDS_PER_TICK } from '../../src/sim';

describe('SimStepper', () => {
  const run = (dts: number[], speed = 1): number => {
    const s = new SimStepper(MILLISECONDS_PER_TICK);
    let ticks = 0;
    for (const dt of dts) s.advance(dt, speed, () => { ticks++; });
    return ticks;
  };

  it('runs one tick per elapsed tick-period', () => {
    expect(run([MILLISECONDS_PER_TICK])).toBe(1);
    expect(run([MILLISECONDS_PER_TICK * 3])).toBe(3);
  });

  it('carries the sub-tick remainder to the next frame', () => {
    const s = new SimStepper(MILLISECONDS_PER_TICK);
    let ticks = 0;
    // Two half-periods make one tick, on the second call.
    s.advance(MILLISECONDS_PER_TICK / 2, 1, () => { ticks++; });
    expect(ticks).toBe(0);
    s.advance(MILLISECONDS_PER_TICK / 2, 1, () => { ticks++; });
    expect(ticks).toBe(1);
  });

  it('gives the same tick count whatever the frame rate', () => {
    const total = MILLISECONDS_PER_TICK * 40;
    const oneBigFrame = run([total]);
    const manySmallFrames = run(new Array(40).fill(MILLISECONDS_PER_TICK));
    const raggedFrames = run(new Array(160).fill(total / 160));
    expect(oneBigFrame).toBe(40);
    expect(manySmallFrames).toBe(40);
    expect(raggedFrames).toBe(40);
  });

  it('scales with the speed multiplier', () => {
    expect(run([MILLISECONDS_PER_TICK], 4)).toBe(4);
  });

  it('caps the catch-up burst after a long stall (R1.7)', () => {
    // A 60-second stall is ~2000 ticks of backlog; at most MAX_CATCHUP_TICKS run.
    expect(run([60_000])).toBe(MAX_CATCHUP_TICKS);
  });

  it('does not bank the backlog across a stall — the cap is the ceiling', () => {
    const s = new SimStepper(MILLISECONDS_PER_TICK);
    let ticks = 0;
    s.advance(60_000, 1, () => { ticks++; });
    expect(ticks).toBe(MAX_CATCHUP_TICKS);
    // The clamped remainder is now zero, so a quiet frame runs nothing.
    s.advance(0, 1, () => { ticks++; });
    expect(ticks).toBe(MAX_CATCHUP_TICKS);
  });

  it('discards the accumulator on reset (pause), so unpausing does not skip', () => {
    const s = new SimStepper(MILLISECONDS_PER_TICK);
    let ticks = 0;
    s.advance(MILLISECONDS_PER_TICK * 0.9, 1, () => { ticks++; });
    expect(s.pending).toBeCloseTo(MILLISECONDS_PER_TICK * 0.9);
    s.reset();
    expect(s.pending).toBe(0);
    s.advance(MILLISECONDS_PER_TICK * 0.9, 1, () => { ticks++; });
    expect(ticks).toBe(0); // 0.9 + 0.9 would have been a tick had it banked
  });
});

describe('FrameClock', () => {
  it('returns the delta since the previous frame', () => {
    const c = new FrameClock(1000);
    expect(c.tick(1016)).toBe(16);
    expect(c.tick(1032)).toBe(16);
  });

  it('averages fps over the window and then resets it', () => {
    const c = new FrameClock(0);
    expect(c.fps).toBe(0); // nothing reported before a full window
    let t = 0;
    // 16ms frames for one full window: ~62.5 fps.
    while (t < FPS_WINDOW_MS) { t += 16; c.tick(t); }
    expect(c.fps).toBeGreaterThan(55);
    expect(c.fps).toBeLessThan(70);
  });

  it('reports a lower average when frames are slower', () => {
    const c = new FrameClock(0);
    let t = 0;
    while (t < FPS_WINDOW_MS) { t += 100; c.tick(t); }
    expect(c.fps).toBe(10);
  });
});
