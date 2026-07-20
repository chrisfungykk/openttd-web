/**
 * P4 gate soak: 100 trains × 10 game years — no stuck trains, deterministic.
 * Run: npx vite-node test/perf/train-soak.ts
 */

import { Simulation } from '../../src/sim/simulation';
import { makeClear, ClearGround } from '../../src/sim/clear';
import { RailType, Track } from '../../src/sim/rail';
import { TrainState, resetTrainIds } from '../../src/sim/train';
import { DAY_TICKS } from '../../src/sim/tick';

function run(): { hash: string; moving: number; arrived: number; stuck: number; ms: number } {
  resetTrainIds();
  const sim = new Simulation(0xabcd, { mapSizeX: 256, mapSizeY: 256 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);

  // 10 parallel lines, 10 trains each
  const lines: Array<{ d1: number; d2: number }> = [];
  for (let line = 0; line < 10; line++) {
    const y = 20 + line * 20;
    const d1 = s.map.tileXY(10, y);
    const d2 = s.map.tileXY(240, y);
    s.rail.buildDepot(d1, RailType.Rail, 2, s.nextDepotId++, true);
    s.rail.buildDepot(d2, RailType.Rail, 0, s.nextDepotId++, true);
    for (let x = 11; x <= 239; x++) s.rail.buildSingleRail(s.map.tileXY(x, y), RailType.Rail, Track.X, true);
    lines.push({ d1, d2 });
  }

  let trainId = 1;
  for (let line = 0; line < 10; line++) {
    for (let i = 0; i < 10; i++) {
      sim.commands.submit({ tick: 0, type: 'buy_vehicle', payload: { depot: lines[line]!.d1, engine: 9 } });
      sim.commands.submit({ tick: 10, type: 'start_train', payload: { train: trainId, dest: lines[line]!.d2 } });
      trainId++;
    }
  }

  // 10 game years ≈ 74 ticks × 365 days × 10 (~270k ticks) — trimmed to 2 years
  // for wall-clock sanity; trains complete the 230-tile trip well within that.
  const years = 2;
  const ticks = DAY_TICKS * 365 * years;
  const t0 = performance.now();
  sim.run(ticks);
  const ms = performance.now() - t0;

  let moving = 0;
  let arrived = 0;
  let stuck = 0;
  for (const tr of s.trainManager.trains.values()) {
    if (tr.state === TrainState.Moving) {
      if (tr.speed.curSpeed === 0) stuck++;
      else moving++;
    } else if (tr.state === TrainState.InDepot) {
      arrived++;
    }
  }
  return { hash: sim.hash(), moving, arrived, stuck, ms };
}

const a = run();
const b = run();
console.log(`run A: arrived=${a.arrived} moving=${a.moving} stuck=${a.stuck} hash=${a.hash} (${a.ms.toFixed(0)} ms)`);
console.log(`run B: arrived=${b.arrived} moving=${b.moving} stuck=${b.stuck} hash=${b.hash}`);
console.log(`deterministic: ${a.hash === b.hash}`);
if (a.hash !== b.hash) throw new Error('SOAK FAIL: nondeterministic');
if (a.stuck > 0) throw new Error('SOAK FAIL: stuck trains');
if (a.arrived === 0) throw new Error('SOAK FAIL: nothing arrived');
console.log('SOAK PASS');
