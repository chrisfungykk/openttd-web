/**
 * H1 (Roadmap v5): the frame loop's timing core, lifted out of `main.ts`.
 *
 * The render half of `loop()` is scene work — it touches a dozen renderers and
 * cannot be meaningfully separated from them. The *timing* half can: how a
 * wall-clock delta becomes a whole number of fixed-rate sim ticks, and how the
 * fps readout is averaged. Those carry the invariants worth testing (the
 * backlog cap, the catch-up guard, tick-rate independence from frame rate), so
 * they live here as two small classes with no DOM and no three.js.
 *
 * Upstream: the fixed-rate loop is `openttd.cpp:GameLoop` + `_realtime_tick`
 * (ref/openttd @ 15.3, src/openttd.cpp:1288-1320). Our ms-per-tick constant is
 * `MILLISECONDS_PER_TICK` in src/sim.
 */

/**
 * The most ticks one frame may catch up (R1.7). A GC pause or a backgrounded
 * tab would otherwise queue an unbounded burst and stall on resume.
 */
export const MAX_CATCHUP_TICKS = 256;

/** How often the fps average is recomputed, in ms. */
export const FPS_WINDOW_MS = 500;

/**
 * Frame delta + a windowed fps average. `tick(now)` returns the delta since the
 * previous frame; `fps` is the last completed window's average.
 */
export class FrameClock {
  private last: number;
  private frames = 0;
  private windowMs = 0;
  /** Frames per second, averaged over the last full {@link FPS_WINDOW_MS}. */
  fps = 0;

  constructor(now: number) {
    this.last = now;
  }

  /** Advance to `now` and return the delta in ms. */
  tick(now: number): number {
    const dt = now - this.last;
    this.last = now;
    this.frames++;
    this.windowMs += dt;
    if (this.windowMs >= FPS_WINDOW_MS) {
      this.fps = Math.round((this.frames * 1000) / this.windowMs);
      this.frames = 0;
      this.windowMs = 0;
    }
    return dt;
  }
}

/**
 * Turns a wall-clock delta into whole fixed-rate sim ticks.
 *
 * The sim advances at exactly `msPerTick` of game time per tick whatever the
 * frame rate, which is what keeps a replay identical across machines: the
 * frame rate changes how many ticks a frame carries, never what a tick does.
 * A paused stepper drops its accumulator rather than banking it, so unpausing
 * does not fast-forward through the pause.
 */
export class SimStepper {
  private accumulator = 0;

  constructor(private readonly msPerTick: number) {}

  /** The unconsumed remainder, in ms. Exposed for tests. */
  get pending(): number {
    return this.accumulator;
  }

  /**
   * Advance by `dt` ms at `speed`× and run `step` once per elapsed tick.
   * Returns the number of ticks actually run.
   */
  advance(dt: number, speed: number, step: () => void): number {
    this.accumulator += dt * speed;
    const maxBacklog = this.msPerTick * MAX_CATCHUP_TICKS;
    if (this.accumulator > maxBacklog) this.accumulator = maxBacklog;
    let ran = 0;
    while (this.accumulator >= this.msPerTick && ran < MAX_CATCHUP_TICKS) {
      step();
      this.accumulator -= this.msPerTick;
      ran++;
    }
    return ran;
  }

  /** Paused: the backlog is discarded, not banked (main.ts's old behaviour). */
  reset(): void {
    this.accumulator = 0;
  }
}
