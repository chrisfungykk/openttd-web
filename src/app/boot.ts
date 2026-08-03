/**
 * H1 (Roadmap v5): the boot half of `main.ts` — how a `StartConfig` becomes a
 * `Simulation`, and how the autostart URL is parsed into one.
 *
 * Neither step touches the renderer or the DOM (`buildSimulation` is pure sim
 * construction; `autostartConfig` is pure string parsing), so both are testable
 * headlessly. `main.ts` keeps the veil and the hand-off to `startGame`.
 */

import { Simulation } from '../sim';
import { townsForDensity, industriesForDensity } from '../ui/worldgen_options';
import type { StartConfig, NewGameConfig } from '../ui/landing';

/** The landscapes the autostart URL accepts, in `LandscapeType` order. */
const LANDSCAPES = ['temperate', 'arctic', 'tropic', 'toyland'] as const;

/** The map sizes the autostart URL accepts (the landing screen's own list). */
const SIZES = [64, 128, 256, 512];

/**
 * V5 (spec 46 §9): `?autostart=1&seed=…&size=…&landscape=…&tier=…` skips the
 * landing screen and boots that world directly, so the screenshot QA harness can
 * reproduce a benchmark scene without driving the DOM. Absent/garbage values fall
 * back to the landing screen's own defaults.
 */
export function autostartConfig(search: string): NewGameConfig | null {
  const q = new URLSearchParams(search);
  if (q.get('autostart') !== '1') return null;
  const landscape = LANDSCAPES.find((l) => l === q.get('landscape')) ?? 'temperate';
  const size = SIZES.includes(Number(q.get('size'))) ? Number(q.get('size')) : 256;
  const seed = Number.isFinite(Number(q.get('seed'))) ? Number(q.get('seed')) >>> 0 : 1;
  const num = (key: string, def: number): number =>
    (Number.isFinite(Number(q.get(key))) && q.get(key) !== null ? Number(q.get(key)) : def);
  return {
    mode: 'new',
    seed,
    size,
    landscape,
    visualTier: q.get('tier') === 'modern' ? 'modern' : 'retro',
    terrainType: num('terrain', 1),
    seaLevel: num('sea', 0),
    smoothness: num('smoothness', 1),
    heightmap: undefined,
  };
}

/**
 * Build the world a `StartConfig` describes: either loaded from bytes (ours or
 * an upstream `.sav`), or generated — TGP or an imported PNG heightmap — and
 * then populated with towns and industries at the chosen densities.
 */
export async function buildSimulation(cfg: StartConfig): Promise<Simulation> {
  if (cfg.mode === 'load') {
    const bytes = new Uint8Array(await cfg.file.arrayBuffer());
    // Sniff an upstream OpenTTD savegame (magic OTTN/OTTZ/OTTX) vs our own format.
    const magic = String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0, bytes[2] ?? 0);
    if (magic === 'OTT') {
      const { importSav } = await import('../sim/sav_import');
      return importSav(bytes).sim; // E4 slice 1: map + towns
    }
    // Q8 (spec 99): a scenario is a designed *starting position*, so loading
    // one starts a fresh game from it rather than resuming the designer's
    // editing session — `playScenario` closes the editor, clears the scenario
    // flag (the result is a game, not a scenario) and restores the opening
    // finances. An ordinary save resumes exactly as before.
    const { loadGame, isScenarioSave, playScenario } = await import('../sim/save');
    return isScenarioSave(bytes) ? playScenario(bytes) : loadGame(bytes);
  }

  const sim = new Simulation(cfg.seed, {
    mapSizeX: cfg.size, mapSizeY: cfg.size, landscape: cfg.landscape,
  });
  if (cfg.heightmap) {
    // E2: build from the imported PNG heightmap instead of TGP noise.
    sim.generateFromHeightmap(cfg.heightmap.grey, cfg.heightmap.width, cfg.heightmap.height, {
      heightmapHeight: 30, // full-white → 30 levels (OTTD default map_height_limit-ish)
    });
  } else {
    // E2: drive TGP with the chosen terrain/sea/smoothness params.
    sim.generateWorld({
      terrainType: cfg.terrainType ?? 1,
      quantitySeaLakes: cfg.seaLevel ?? 0,
      smoothness: cfg.smoothness ?? 1,
    });
  }
  sim.state.enableVanillaTowns(); // T1: cities/growth-speed/modernization (before generateTowns)
  if (cfg.newTowns) sim.state.enableNewTowns(); // T2: experimental tier/service layer (opt-in)
  // U5 (spec 51 §4): the landing's density pickers, through upstream's own
  // tables + `Map::ScaleBySize`. Absent (quick-start / autostart URL) they fall
  // back to the pre-U5 heuristics.
  const towns = cfg.townDensity === undefined
    ? Math.max(2, cfg.size >> 6)
    : townsForDensity(cfg.townDensity, cfg.size, cfg.size);
  const inds = cfg.industryDensity === undefined
    ? Math.max(4, cfg.size >> 5)
    : industriesForDensity(cfg.industryDensity, cfg.size, cfg.size);
  if (cfg.startYear !== undefined) sim.state.economy.year = cfg.startYear;
  sim.state.townManager.generateTowns(towns);
  if (inds > 0) sim.state.industryManager.generate(inds);
  return sim;
}
