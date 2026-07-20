/**
 * Tick timing constants.
 *
 * Upstream: ref/openttd @ 15.3 (14ec60f2)
 *   src/timer/timer_game_tick.h:75 (DAY_TICKS = 74)
 *   src/gfx_type.h:370 (MILLISECONDS_PER_TICK = 27)
 */
export const DAY_TICKS = 74;
export const MILLISECONDS_PER_TICK = 27;
export const TICKS_PER_SECOND = Math.floor(1000 / MILLISECONDS_PER_TICK);
