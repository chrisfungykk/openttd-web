/**
 * App entry — a landing/start screen, then a generated (or loaded) TGP world
 * rendered as chunked 3D terrain with an orbit/iso camera, tile picking, and the
 * transit-console UI. Sim ticks at the upstream fixed rate; the toolbar drives
 * pause / fast-forward. Determinism lives entirely in src/sim.
 */

import * as THREE from 'three/webgpu';
import { Simulation, DAY_TICKS, MILLISECONDS_PER_TICK } from '../sim';
import { TileType } from '../sim/map';
import { TerrainRenderer } from '../render/terrain';
import { TerrainDetailRenderer } from '../render/terrain_detail';
import { TreeRenderer } from '../render/trees';
import { RailRenderer } from '../render/rail';
import { TrainRenderer } from '../render/trains';
import { RoadRenderer } from '../render/road';
import { HouseRenderer } from '../render/houses';
import { IndustryRenderer } from '../render/industries';
import { StationStructureRenderer } from '../render/stations';
import { ShipRenderer } from '../render/watercraft';
import { AircraftRenderer } from '../render/aircraft';
import { ParticleRenderer } from '../render/particles';
import { RetroRenderer, type RetroVehicle } from '../render/retro';
import { loadGrfAssets, GrfAssets } from '../render/grf_assets';
import { GrfVehicleSprites } from '../render/grf_vehicles';
import { GrfStationSprites } from '../render/grf_stations';
import { landscapeSpriteSet } from '../render/data/landscape_sprites';
import { DayNightCycle } from '../render/sky';
import { WaterRenderer } from '../render/water';
import { Toolbar, MONTHS } from '../ui/toolbar';
import { OrbitIsoCamera } from '../render/camera';
import { TilePicker } from '../render/picking';
import { registerServiceWorker } from './pwa';
import { createRenderer } from '../render/backend';
import { PostFx } from '../render/postfx';
import { makeDockTile, makeAirportTile, Ship, Aircraft, VState } from '../sim/watervehicles';
import { makeRoadNormal, makeRoadCrossing, RoadBits, RoadVehicle, RvState } from '../sim/road';
import { ROAD_ENGINES } from '../sim/data/road_engines';
import { makeCanal, makeLockTile, LockPart } from '../sim/water';
import { SHIP_ENGINES, AIRCRAFT_ENGINES } from '../sim/data/water_air_engines';
import { installTheme } from '../ui/theme';
import { showLanding, type StartConfig, type VisualTier } from '../ui/landing';
import { PerfHud } from '../ui/perf_hud';
import { PixCanvas } from '../ui/pix/canvas';
import { PixWindowManager, type PixWindow } from '../ui/pix/window';
import { openDemoWindow } from '../ui/pix/demo';
import { openListWindow } from '../ui/pix/window_list'; // H3: the slot manager
import { openErrorWindow } from '../ui/pix/dialog';
// R2 (spec 101): the text menubar is replaced by upstream's icon strip.
import { MainToolbar, type ToolbarHooks } from '../ui/toolbar_main';
import { buildToolActions } from './tool_actions';
import { buildViewActions } from './view_actions';
import { openRailToolbar } from '../ui/pix/toolbar_rail';
import { openRoadToolbar } from '../ui/pix/toolbar_road';
import { openLandToolbar } from '../ui/pix/toolbar_land';
import { openEditorToolbar } from '../ui/pix/toolbar_editor';
// H1: the window-opener imports (list/depot/refit/group/autoreplace/order/…)
// moved with their openers into src/app/windows/game_windows.ts.
import { TrainState } from '../sim/train';
import { RailVehType } from '../sim/data/rail_engines';
import { CatchmentOverlay } from '../render/catchment';
import { catchmentTiles } from '../ui/catchment';
import { CA_TRAIN } from '../sim/station';
import { paymentRateSeries } from '../ui/payment_rates';
import { engineRunningCost } from '../sim/data/rail_engines';
import { openGraph } from '../ui/pix/window_graph';
import { objectAtTile } from './object_pick';
import { openWaterToolbar } from '../ui/pix/toolbar_water';
import { openAirToolbar } from '../ui/pix/toolbar_air';
import { openSignList } from '../ui/pix/window_signs';
import { openHangarList } from '../ui/pix/window_hangar';
import {
  openNews, openGraphs, openSubsidies, openCompany, openSettings, openHelp,
} from '../ui/pix/windows_w';
import { BuildGhost } from './tools/ghost';
import { ToolController } from './tools/tool';
import { LabelsOverlay } from '../ui/labels_overlay';
import { EffectsLayer } from '../render/effects_layer';
import { HEIGHT_STEP } from '../render/terrain';
import {
  TransparencyState, TransparencyOption, zoomLevelFor,
} from '../render/transparency';
import { applyLayerMode } from '../render/layer_mode';
import { lodPlanFor, needsTreeRebuild, type LodPlan } from '../render/lod';
import { visibilityFor, applyVisibility, type SceneLayers } from './scene_visibility';
import { openTransparencyToolbar } from '../ui/pix/toolbar_transparency';
import { openSmallmap } from '../ui/pix/window_smallmap';
import {
  cargoSelected, viewportLinkLines, linkOverlayDots,
  type OverlayLink, type OverlayStation,
} from '../ui/linkgraph_overlay';
// D4 (spec 68): the flow overlay on the main viewport, sharing the smallmap's painter.
import { paintLinkLines, paintLinkDots } from '../ui/linkgraph_paint';
import { projectToScreen } from '../render/labels';
// U2 (spec 48): hotkey registry + command palette.
import { HotkeyRegistry } from './hotkeys';
import { allCommandSpecs, buildCommands, type CommandActions } from './commands_table';
import { keycodeLabel } from './keycode';
import { CommandPalette } from '../ui/command_palette';
import type { PaletteEntry } from '../ui/palette_model';
import { openHotkeyWindow, type HotkeyRow } from '../ui/pix/window_hotkeys';
// U4 (spec 50): buy-vehicle window + vehicle view (follow-cam).
import { openBuildVehicle } from '../ui/pix/window_buildvehicle';
// U5 (spec 51): the settings tree.
import { openSettingsTree } from '../ui/pix/window_settings_tree';
import { openBuyCompany } from '../ui/pix/window_buycompany';
import { openTimetable } from '../ui/pix/window_timetable';
import { openNewGrfManager } from '../ui/pix/window_newgrf';
import { openSpriteInspector } from '../ui/pix/window_spriteinspect';
import { openGoals } from '../ui/pix/window_goals';
import { openStoryBook } from '../ui/pix/window_storybook';
import { openLeague } from '../ui/pix/window_league';
import {
  goalRows, goalsSummary, pendingQuestion, storyPages, storyElements,
  leagueRows, leagueTitles, GoalType,
} from '../ui/gs_windows';
import { scanAll, blockRows, inspectorSummary, resolveSprite } from '../ui/sprite_inspector';
import { mergeOverrides } from '../sim/newgrf_act5';
import { readRecords } from '../sim/newgrf';
import { grfRows, paramRows, grfButtons, grfSummary } from '../ui/newgrf_manager';
import {
  GrfConfigList, declaredParams, writeParam, rosterFromList, grfDisplayName,
} from '../sim/newgrf_manager';
import { NO_SPEED_LIMIT, type TtLeg } from '../ui/timetable_window';
import { openCompanyColour } from '../ui/pix/window_companycolour';
import { openCompanyFace } from '../ui/pix/window_companyface';
import { paintFace, blitFace } from '../render/face_paint';
import { buyCompanyView, type Company as SimCompany } from '../ui/company_windows';
// U6 (spec 52): the extra viewport + the industry cargo chain.
import { openExtraViewport } from '../ui/pix/window_extraviewport';
import { openCargoChain } from '../ui/pix/window_cargochain';
// U7 (spec 53): news presentation + onboarding.
import { openNewspaper, openNewsSettings } from '../ui/pix/window_newspaper';
import { NewsTicker, OnboardingOverlay } from '../ui/news_ticker';
import {
  newsAction, styleFor, loadNewsDisplay, saveNewsDisplay, cycleDisplay,
  NEWS_TYPE_NAMES, type NewsDisplaySettings,
} from '../ui/news_presentation';
import type { OnboardingSnapshot, OnboardingHint } from '../ui/onboarding';
import { TUTORIAL_STEPS, progressText } from '../sim/scripts/tutorial';
import { tutorialWorld } from '../sim/scripts/tutorial_world';
import { CARGO_SPECS, cargoesForClimate, resolveCargo } from '../sim/data/cargo';
import { minimapColor, MinimapMode } from '../ui/minimap_modes';
import { SC_BASIC, SC_ADVANCED, SC_EXPERT, type SettingEntry } from '../ui/settings_tree';
import { openVehicleView } from '../ui/pix/window_vehicleview';
import { VehType, type EngineRow } from '../ui/engine_list';
import { FollowCam, type VehicleViewState } from '../ui/vehicle_view';
import { engineBuyCost } from '../sim/data/rail_engines';
// U3 (spec 49): build pickers.
import { openStationPicker } from '../ui/pix/picker_station';
import { openSignalPicker } from '../ui/pix/picker_signal';
import { openBridgePicker } from '../ui/pix/picker_bridge';
import { openDepotPicker } from '../ui/pix/picker_depot';
import { openTreePicker } from '../ui/pix/picker_tree';
import { openFundIndustry, openFoundTown } from '../ui/pix/picker_fund';
import {
  plannedTiles, type StationPickerState,
} from '../ui/pickers/station_picker';
import { bridgeCandidates, SPEED_UNLIMITED, type BridgeSort } from '../ui/pickers/bridge_picker';
import { fundCandidates } from '../ui/pickers/fund_picker';
import { BRIDGE_SPECS, calcBridgeLenCostFactor } from '../sim/tunnelbridge';
import { INDUSTRY_SPECS, industriesForClimate } from '../sim/data/industries';
// H1 (Roadmap v5): boot, the loop's timing core and the window openers, lifted out.
import { autostartConfig, buildSimulation } from './boot';
import { FrameClock, SimStepper } from './loop';
import { SimEventBus, type SimEvent } from './events';
// H3 (spec 77): autosave cadence + the IndexedDB slot ring.
import {
  AutosaveTimer, NumberedSaveName, DEFAULT_MAX_AUTOSAVES, AUTOSAVE_INTERVALS,
  autosaveDropdownIndex, loadAutosaveMinutes, saveAutosaveMinutes,
} from './autosave';
// J1: the sim-event -> sound bus, and the effects-volume setting (storage
// pattern lifted straight from the autosave one above).
import { bootAudio } from './audio_boot';
import { TextFocus } from '../ui/pix/text_focus';
import { createTextWindows } from './text_windows';
import { installKeyboard } from './keyboard';
import { saveGameToFile, saveScenarioToFile } from './downloads';
import {
  MAX_EFFECTS_VOLUME, loadEffectsVolume, saveEffectsVolume, effectsVolumeGain,
} from '../audio/settings';
// J2: the jukebox — playlist model + inert player + its own persisted volume.
import { MAX_MUSIC_VOLUME, loadMusicVolume, saveMusicVolume } from '../audio/music_settings';
import { openMusicWindow } from '../ui/pix/window_music';
import {
  listSlots, putSlot, getSlot, deleteSlot, highestAutosaveNumber, describeSlot,
  requestSlotOnBoot, takeBootSlot, CRASH_SLOT, type SlotKind, type SlotInfo,
} from './slots';
import { createWindowRegistry } from './windows/game_windows';
import type { PendingInsert } from './windows/context';
// H4 (spec 78): the string table.
import { str } from '../ui/lang/strings';

/** H4: per-`VehType` name ids, in `VehType` order (train/road/ship/aircraft). */
const VEHICLE_NAME_IDS = [
  'STR_VEHICLE_NAME_TRAIN', 'STR_VEHICLE_NAME_ROAD',
  'STR_VEHICLE_NAME_SHIP', 'STR_VEHICLE_NAME_AIRCRAFT',
];

registerServiceWorker();
installTheme();

const container = document.getElementById('app');
if (!container) throw new Error('missing #app container');
document.getElementById('boot-status')?.remove();

// --- Start flow: landing → build/load world → run -------------------------
// H1: `autostartConfig` and the world-building body of `boot` are src/app/boot.ts.
// H3: a slot load reloads the page and is picked up here, ahead of both the
// autostart URL and the landing screen (spec 77 §4).
const bootSlot = takeBootSlot();
const auto = autostartConfig(location.search);
if (bootSlot !== null) {
  void bootFromSlot(bootSlot);
} else if (auto) {
  void boot(auto);
} else {
  showLanding(container, (cfg) => {
    void boot(cfg);
  });
}

/** H3: resume the game stored in a save slot. Falls back to the landing screen. */
async function bootFromSlot(id: string): Promise<void> {
  const veil = document.createElement('div');
  veil.className = 'ottd-veil';
  veil.innerHTML = `<div class="spin"></div><div class="lbl">loading ${id}…</div>`;
  container!.appendChild(veil);
  try {
    const slot = await getSlot(id);
    if (!slot) throw new Error(`save slot ${id} is gone`);
    const { loadGame } = await import('../sim/save');
    await startGame(loadGame(slot.bytes), veil);
  } catch (e) {
    console.warn('slot load failed', e);
    veil.remove();
    showLanding(container!, (cfg) => { void boot(cfg); });
  }
}

async function boot(cfg: StartConfig): Promise<void> {
  const veil = document.createElement('div');
  veil.className = 'ottd-veil';
  veil.innerHTML = '<div class="spin"></div><div class="lbl">generating world…</div>';
  container!.appendChild(veil);
  // Yield a frame so the veil paints before the (blocking) worldgen.
  await new Promise((r) => requestAnimationFrame(r));
  const sim = await buildSimulation(cfg);
  await startGame(sim, veil, cfg.visualTier);
}

async function startGame(sim: Simulation, veil: HTMLElement, visualTier: VisualTier = 'retro'): Promise<void> {
  (window as unknown as Record<string, unknown>)['sim'] = sim; // QA/debug access
  const map = sim.state.map;
  const mapSize = map.sizeX;

  const { renderer, backend } = await createRenderer();
  renderer.setSize(window.innerWidth, window.innerHeight);
  container!.appendChild(renderer.domElement);
  (window as unknown as Record<string, unknown>)['renderer'] = renderer; // QA/perf probe

  const scene = new THREE.Scene();
  // G-P5 day-night cycle drives the sky, sun, ambient/hemisphere + fog.
  const dayNight = new DayNightCycle();
  dayNight.update(0);
  scene.background = dayNight.buildSkyTexture();
  scene.fog = new THREE.Fog(0xbcd3e6, mapSize * 1.4, mapSize * 4.5);

  // V4: the 3D tier's fallback height bands take the sim's derived snow line
  // (real snow/desert comes from per-tile climate state, spec 45 §9).
  const terrain = new TerrainRenderer(map, sim.state.landscape, sim.state.snowLineHeight);
  scene.add(terrain.group);
  const terrainDetail = new TerrainDetailRenderer(map); // G6c rock/field/river detail
  scene.add(terrainDetail.group);
  const waterRenderer = new WaterRenderer(map); // G-P5 animated water (TSL)
  scene.add(waterRenderer.group);
  const treeRenderer = new TreeRenderer(map);
  scene.add(treeRenderer.group);
  // R1.1 render dirty-tracking: gate house/road rebuilds on the town buildVersion,
  // trees on a wall-clock throttle, window refresh on the day boundary.
  let seenBuildVersion = -1;
  let lastTreeRebuild = 0;
  // V4: only arctic/tropic repaint ground from the tile loop (spec 45 §5).
  const climateAnimates = sim.state.landscape === 'arctic' || sim.state.landscape === 'tropic';
  let lastClimateRebuild = 0;
  let lastDay = -1;
  const railRenderer = new RailRenderer(map);
  scene.add(railRenderer.group);
  const trainRenderer = new TrainRenderer(map, sim.state.trainManager);
  scene.add(trainRenderer.group);
  const roadRenderer = new RoadRenderer(map, sim.state.roadVehicles);
  scene.add(roadRenderer.group);
  const houseRenderer = new HouseRenderer(map);
  scene.add(houseRenderer.group);
  const industryRenderer = new IndustryRenderer(map, sim.state.industryManager);
  scene.add(industryRenderer.group);
  // pU (GAP_SCREENS row 1): station-catchment highlight overlay, toggled from
  // the station view (WID_SV_CATCHMENT). Render-only, reads no sim state.
  const catchmentOverlay = new CatchmentOverlay(map);
  scene.add(catchmentOverlay.group);
  // U3 QA probe: how many tiles the catchment overlay is currently painting.
  (window as unknown as Record<string, unknown>)['__coverageTiles'] = (): number =>
    catchmentOverlay.group.children.length;
  (window as unknown as Record<string, unknown>)['__coverageState'] = () =>
    JSON.stringify({ on: coverageOn, pick: stationPick });
  /** The station whose catchment is highlighted (_viewport_highlight_station). */
  let highlightStation: number | null = null;
  const particleRenderer = new ParticleRenderer(map, sim.state.industryManager);
  scene.add(particleRenderer.group);
  // V1a: retro sprite mode (atlas + instanced quads, spec 39) is the DEFAULT
  // presentation tier (Roadmap v4 decision #1) — load the freely-licensed
  // OpenGFX base set and build the billboard layer as soon as it's ready.
  // Async + best-effort — a failed fetch just leaves retro mode unavailable,
  // the 3D game is unaffected (falls back to the modern tier).
  let retro: RetroRenderer | null = null;
  void loadGrfAssets(`${import.meta.env.BASE_URL}assets/opengfx/ogfx1_base.grf`)
    .then(async (assets) => {
      // V4: non-temperate climates overlay a second GRF whose art replaces
      // specific base sprite ids (gfxinit.cpp:186-197). Without it every climate
      // draws temperate ground — desert tiles come out snow-white, since both
      // index the same `_clear_land_sprites_snow_desert` ids. Best-effort: a
      // missing climate file just leaves the base art in place.
      const climate = landscapeSpriteSet(sim.state.landscape);
      if (climate) {
        try {
          const overlay = await loadGrfAssets(`${import.meta.env.BASE_URL}assets/opengfx/${climate.file}`);
          assets.applyLandscapeOverlay(overlay, climate.ranges);
        } catch (e) {
          console.warn(`climate GRF ${climate.file} unavailable — using temperate art`, e);
        }
      }
      return assets;
    })
    .then((assets) => {
      retro = new RetroRenderer(map, assets, sim.state.industryManager);
      // V4: climate context for the snow/desert infrastructure art (spec 45 §9).
      retro.landscape = sim.state.landscape;
      retro.snowLine = sim.state.snowLineHeight;
      scene.add(retro.group);
      retro.setEnabled(retroOn); // apply the tier chosen at landing once assets are ready
      retro.setCameraAzimuth(cam.azimuth);
      retro.applyTransparency(transparency); // V5: apply the restored masks (spec 46)
      (window as unknown as Record<string, unknown>)['retro'] = retro;
      (window as unknown as Record<string, unknown>)['grfAssets'] = assets; // QA/debug: sprite-id probing
      baseAssets = assets;
      applyGrfSprites(); // P2: any GRF added before the assets landed
      (window as unknown as Record<string, unknown>)['effects'] = effectsLayer; // QA/debug: V3 effect spawning
    })
    .catch((e) => console.warn('OpenGFX assets unavailable — retro mode disabled', e));
  // G-P2 coverage: dock/airport/buoy/lock structures + ships + aircraft.
  const stationStructRenderer = new StationStructureRenderer(map);
  scene.add(stationStructRenderer.group);
  const shipRenderer = new ShipRenderer(map, sim.state.waterAir);
  scene.add(shipRenderer.group);
  const aircraftRenderer = new AircraftRenderer(map, sim.state.waterAir, sim.state.stationManager);
  scene.add(aircraftRenderer.group);
  houseRenderer.rebuild();
  roadRenderer.rebuild();

  const ambient = new THREE.AmbientLight(0xdfeaff, 0.35);
  scene.add(ambient);
  const hemi = new THREE.HemisphereLight(0xbcd3e6, 0x4a5a3a, 0.4); // sky/ground bounce
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff4e0, 1.7);
  // G-P1 shadows: the sun follows the camera target each frame so a single
  // 2048² map covers a crisp region near the view. G-P5: its direction + colour
  // now come from the day-night cycle so shadows swing through the day.
  const SUN_DIST = mapSize;
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = mapSize * 3;
  const SHADOW_EXTENT = 44;
  sun.shadow.camera.left = -SHADOW_EXTENT;
  sun.shadow.camera.right = SHADOW_EXTENT;
  sun.shadow.camera.top = SHADOW_EXTENT;
  sun.shadow.camera.bottom = -SHADOW_EXTENT;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  scene.add(sun.target);

  const cam = new OrbitIsoCamera(window.innerWidth / window.innerHeight, renderer.domElement);
  // Bound zoom to [8, 1.6× map] and pan to the map extent so the view can't leave the world.
  cam.setLimits(8, mapSize * 1.6, mapSize, mapSize);
  cam.centerOn(mapSize / 2, mapSize / 2, mapSize * 0.55);
  cam.target.y = map.tileHeight(map.tileXY(mapSize >> 1, mapSize >> 1)) * 0.5;
  cam.update();
  // QA/debug access, same convention as `sim`/`renderer`/`retro` above — lets a
  // headless `/browse` session frame a specific tile for screenshot comparison.
  (window as unknown as Record<string, unknown>)['cam'] = cam;

  // G-P1 post-processing (bloom); default off — press O to toggle. The base
  // renderer path always produces a correct image if the chain fails to compile.
  const postfx = new PostFx(renderer, scene, cam.camera);

  const picker = new TilePicker(map);
  scene.add(picker.highlight);
  const ghost = new BuildGhost(map);
  scene.add(ghost.mesh);
  let picked: { x: number; y: number } | null = null;
  // U3 QA probe: what the raycast last resolved under the cursor.
  (window as unknown as Record<string, unknown>)['__pickedProbe'] = () => picked;
  // R1.5: record the cursor and raycast at most once per frame in loop(), not on
  // every mousemove event (the CPU raycast was the mousemove hot path).
  let pendingPick: { x: number; y: number } | null = null;
  const lastMouse = { x: 0, y: 0 };
  // U8 (spec 54 §1): pointer events, so a touch drives picking + the tool FSM
  // exactly as the mouse does.
  renderer.domElement.addEventListener('pointermove', (e) => {
    pendingPick = { x: e.clientX, y: e.clientY };
    lastMouse.x = e.clientX;
    lastMouse.y = e.clientY;
  });

  const pendingRebuilds: Array<{ x: number; y: number }> = [];

  // ---- save helper (toolbar + Ctrl+S) ----
  // H3: downloading a save is unchanged — this is still how a save leaves the
  // browser. The slots below are storage *inside* it (spec 77 §4).
  const saveNow = (): Promise<void> => saveGameToFile(sim);

  // ---- H3 (spec 77): autosave into IndexedDB slots ----
  const autosaveTimer = new AutosaveTimer(loadAutosaveMinutes());
  const autosaveRing = new NumberedSaveName('autosave', DEFAULT_MAX_AUTOSAVES);
  // Resume the ring where the last session left it, so a reload does not
  // restart at slot 0 and overwrite the newest autosave (fios.cpp:722-731).
  void listSlots()
    .then((slots) => { autosaveRing.number = highestAutosaveNumber(slots); })
    .catch(() => { /* no IndexedDB: slots stay unavailable, the game is fine */ });

  /** Write the current game into `id`. Reports rather than throwing. */
  const writeSlot = async (id: string, kind: SlotKind): Promise<boolean> => {
    try {
      const { saveGame, SAVE_VERSION } = await import('../sim/save');
      const e = sim.state.economy;
      await putSlot({
        id,
        kind,
        bytes: saveGame(sim),
        savedAt: Date.now(),
        gameYear: e.year,
        gameMonth: e.month,
        tick: sim.state.tick,
        version: SAVE_VERSION,
      });
      return true;
    } catch (err) {
      // Quota exhaustion is the common one; the previous slot is untouched.
      console.warn(`save slot ${id} failed`, err);
      return false;
    }
  };

  const autosaveNow = (): Promise<boolean> => writeSlot(autosaveRing.filename(), 'autosave');

  // Spec 77 §3: a tab can close without any exit hook running, so the recovery
  // save rides `visibilitychange` — the last event a browser reliably delivers.
  // Its own reserved slot, so it cannot evict a periodic autosave.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void writeSlot(CRASH_SLOT, 'crash');
  });

  /**
   * Load a slot.
   *
   * A loaded game replaces every renderer, the scene graph, the window stack
   * and the GL context — `startGame` builds all of that once and has no teardown
   * counterpart, so calling it a second time would leave the first game's
   * renderer alive behind the new one. Reloading the page and picking the slot
   * up on the way through `boot` reuses the construction path that is already
   * correct, at the cost of a reload the player is expecting anyway.
   */
  const loadSlot = async (id: string): Promise<boolean> => {
    const slot = await getSlot(id);
    if (!slot) return false;
    requestSlotOnBoot(id);
    location.reload();
    return true;
  };

  /**
   * The slot-manager window (spec 77 §3): every stored slot, newest first, with
   * the game date and how long ago it was written — "autosave3" alone tells a
   * player nothing about which save it is. A row click loads it; the header
   * buttons save now and cycle the interval.
   */
  let slotRows: SlotInfo[] = [];
  const openSaveSlots = (): void => {
    const provider = (): string[] => {
      // The list is async and the provider is not, so a refresh shows what the
      // previous poll fetched and asks for the next — the window refreshes on
      // every day boundary anyway (UI-I1).
      void listSlots().then((s) => { slotRows = s; }).catch(() => { slotRows = []; });
      if (slotRows.length === 0) return [str('STR_SAVELOAD_NONE_YET')];
      return slotRows.map((s) => describeSlot(s));
    };
    openOnce('saveslots', () => openListWindow(pixMgr, provider, {
      title: str('STR_SAVELOAD_CAPTION'),
      width: 380,
      visibleRows: 10,
      persistKey: 'saveslots',
      controls: [
        {
          text: () => str('STR_SAVELOAD_SAVE_NOW'),
          onClick: (): void => {
            void writeSlot(`manual:${Date.now()}`, 'manual').then((ok) => {
              if (!ok) void openErrorWindow(pixMgr, str('STR_ERROR_SAVE_SLOT_FAILED'));
            });
          },
          tooltip: 'Write the current game to a new slot',
        },
        {
          // Cycles the offered intervals (settings_gui.cpp:1420-1424).
          text: () => (autosaveTimer.enabled
            ? str('STR_SAVELOAD_AUTOSAVE_EVERY', autosaveTimer.minutes)
            : str('STR_SAVELOAD_AUTOSAVE_OFF')),
          width: 130,
          onClick: (): void => {
            const i = autosaveDropdownIndex(autosaveTimer.minutes);
            const next = AUTOSAVE_INTERVALS[(i + 1) % AUTOSAVE_INTERVALS.length]!;
            autosaveTimer.setIntervalMinutes(next);
            saveAutosaveMinutes(next);
          },
          tooltip: 'How often the game autosaves (real time, even when paused)',
        },
        {
          // J1: cycles the effects volume in quarter steps of the upstream
          // 0-127 setting range (multimedia_settings.ini:121-129).
          text: () => `SFX ${Math.round((effectsVolume / MAX_EFFECTS_VOLUME) * 100)}%`,
          width: 90,
          onClick: (): void => {
            const step = Math.round(MAX_EFFECTS_VOLUME / 4);
            effectsVolume = (effectsVolume + step > MAX_EFFECTS_VOLUME) ? 0 : effectsVolume + step;
            saveEffectsVolume(effectsVolume);
          },
          tooltip: 'Sound effects volume',
        },
        {
          text: () => 'Delete',
          onClick: (): void => {
            const newest = slotRows[0];
            if (newest) void deleteSlot(newest.id);
          },
          tooltip: 'Delete the newest slot',
        },
      ],
      onRowClick: (i: number): void => {
        const s = slotRows[i];
        if (s) void loadSlot(s.id);
      },
    }));
  };

  (window as unknown as Record<string, unknown>)['__slots'] = {
    open: openSaveSlots,
    list: listSlots,
    autosaveNow,
    writeSlot,
    read: getSlot,
    load: loadSlot,
    remove: deleteSlot,
    timer: autosaveTimer,
    ring: autosaveRing,
    setMinutes: (m: number): void => {
      autosaveTimer.setIntervalMinutes(m);
      saveAutosaveMinutes(m);
    },
  };

  const perfHud = new PerfHud(container!);
  // U1: the Toolbar is now only the bottom status bar + pause/speed state; the
  // camera/save hooks it used to carry are on the menubar, and the minimap is a
  // pix window (openSmallmapWindow).
  const toolbar = new Toolbar(container!, sim);

  // ---- pixel widget engine (U2a): canvas overlay above three.js. It is now the
  // only window stack (U1 retired the HTML one). Redrawn each frame. ----
  const pix = new PixCanvas(container!);
  const pixMgr = new PixWindowManager(pix);
  // Q6: the single keyboard-focus owner for editable windows (spec 97 §2).
  const textFocus = new TextFocus();
  // QA hook: the window list, so a driver can assert what is open. Every other
  // subsystem already publishes one (`sim`, `pix`, `hotkeys`).
  (window as unknown as Record<string, unknown>)['__pixMgr'] = pixMgr;
  (window as unknown as Record<string, unknown>)['__textFocus'] = textFocus;
  // U1 (spec 47 §2): auto-placement and dropdown/tooltip clamping need the
  // usable band between the menubar and the status bar (GetMainViewTop /
  // GetMainViewBottom, window.cpp:2139/:2153). Heights match theme.ts.
  const MENUBAR_H = 40;
  const STATUSBAR_H = 34;
  pixMgr.setChromeBands(MENUBAR_H, STATUSBAR_H);
  window.addEventListener('resize', () => pixMgr.setChromeBands(MENUBAR_H, STATUSBAR_H));
  (window as unknown as Record<string, unknown>)['pix'] = {
    canvas: pix,
    mgr: pixMgr,
    __openDemo: () => openDemoWindow(pixMgr),
  };

  // ---- build tool-state machine (U2b): point/line/rect placement with a
  // green/red ghost, dry-run cost estimate, and error window on failure. ----
  const costLabel = document.createElement('div');
  costLabel.id = 'tool-cost';
  Object.assign(costLabel.style, {
    position: 'absolute',
    pointerEvents: 'none',
    zIndex: '23',
    font: "12px 'IBM Plex Mono', ui-monospace, monospace",
    color: '#e8eef5',
    background: 'rgba(11,15,20,.82)',
    border: '1px solid #2a3644',
    padding: '2px 6px',
    borderRadius: '4px',
    display: 'none',
  } as CSSStyleDeclaration);
  container!.appendChild(costLabel);
  // J3: the drag measurement (`ShowMeasurementTooltips`, viewport.cpp:2786),
  // same styling as the cost readout and sitting just below it.
  const measureLabel = costLabel.cloneNode(false) as HTMLDivElement;
  measureLabel.id = 'tool-measure';
  measureLabel.style.whiteSpace = 'pre'; // the height-difference line
  container!.appendChild(measureLabel);

  // V2 (spec 43): in-world name plates + floating cost text, HTML overlay.
  const labels = new LabelsOverlay(container!, sim, (x, z) => cam.centerOn(x, z));
  // V3 (spec 44): upstream effect-vehicle engine, retro-tier billboards.
  const effectsLayer = new EffectsLayer(sim.state);

  // V5 (spec 46): transparency / invisibility / lock masks + display options.
  // Restored from localStorage; every change re-applies the layer modes to both
  // tiers and re-persists. `MarkWholeScreenDirty` is our per-frame redraw.
  const transparency = new TransparencyState();
  transparency.load();
  const applyTransparencyToScene = (): void => {
    const m = (o: TransparencyOption): 'solid' | 'transparent' | 'invisible' => transparency.modeOf(o);
    // 3D tier. Each layer group is owned by exactly one option (spec 46 §5).
    applyLayerMode(treeRenderer.group, m(TransparencyOption.Trees));
    applyLayerMode(houseRenderer.group, m(TransparencyOption.Houses));
    applyLayerMode(roadRenderer.lightsGroup, m(TransparencyOption.Houses));
    applyLayerMode(industryRenderer.group, m(TransparencyOption.Industries));
    applyLayerMode(railRenderer.buildingsGroup, m(TransparencyOption.Buildings));
    applyLayerMode(roadRenderer.buildingsGroup, m(TransparencyOption.Buildings));
    applyLayerMode(stationStructRenderer.group, m(TransparencyOption.Buildings));
    applyLayerMode(railRenderer.bridgesGroup, m(TransparencyOption.Bridges));
    applyLayerMode(railRenderer.catenaryGroup, m(TransparencyOption.Catenary));
    // Retro tier drives its own option-partitioned meshes.
    retro?.applyTransparency(transparency);
    transparency.save();
  };
  transparency.onChange(applyTransparencyToScene);
  applyTransparencyToScene(); // apply the restored masks to the freshly-built scene
  // QA probe: report each option-owned 3D layer's live visibility + opacity, so
  // the screenshot harness can assert the modes rather than eyeball them.
  (window as unknown as Record<string, unknown>)['__layerModes'] = (): Record<string, unknown> => {
    const probe = (g: THREE.Object3D): { visible: boolean; opacity: number | null } => {
      let opacity: number | null = null;
      g.traverse((o) => {
        const m = (o as THREE.Mesh).material as (THREE.Material & { opacity?: number }) | undefined;
        if (opacity === null && m && !Array.isArray(m) && m.opacity !== undefined) opacity = m.opacity;
      });
      return { visible: g.visible, opacity };
    };
    return {
      trees: probe(treeRenderer.group),
      houses: probe(houseRenderer.group),
      industries: probe(industryRenderer.group),
      railBuildings: probe(railRenderer.buildingsGroup),
      roadBuildings: probe(roadRenderer.buildingsGroup),
      streetLights: probe(roadRenderer.lightsGroup),
      bridges: probe(railRenderer.bridgesGroup),
      catenary: probe(railRenderer.catenaryGroup),
      stationStructures: probe(stationStructRenderer.group),
    };
  };
  labels.transparency = transparency; // V5: label gating + TO_SIGNS dimming
  (window as unknown as Record<string, unknown>)['transparency'] = transparency; // QA/debug probe

  const toolController = new ToolController({
    sim,
    map,
    ghost,
    onCost: (text) => {
      if (text === null) {
        costLabel.style.display = 'none';
        return;
      }
      costLabel.textContent = text;
      costLabel.style.left = `${lastMouse.x + 14}px`;
      costLabel.style.top = `${lastMouse.y + 14}px`;
      costLabel.style.display = 'block';
    },
    onError: (msg) => void openErrorWindow(pixMgr, msg),
    afterCommit: (tiles) => {
      for (const t of tiles) pendingRebuilds.push({ x: t.x, y: t.y });
    },
    // V2: rising cost float at the committed tile (TextEffect behaviour).
    onCommitCost: (cost, anchor) => {
      const t = map.tileXY(anchor.x, anchor.y);
      const y = map.tileSlope(t).minH * HEIGHT_STEP + 0.5;
      labels.spawnFloat(cam.camera, `−£${cost.toLocaleString()}`, anchor.x + 0.5, y, anchor.y + 0.5, false, cam.distance);
    },
    onToolChanged: (kind) => {
      cam.panEnabled = kind === null; // a tool owns left-drag while active
    },
    // J3 (spec 90 §5): upstream's drag measurement, under the cost readout.
    // Kept as a second line on the same label rather than a second element —
    // upstream shows one tooltip at a time and so do we.
    onMeasure: (text) => {
      measureLabel.textContent = text ?? '';
      measureLabel.style.display = text === null ? 'none' : 'block';
      measureLabel.style.left = `${lastMouse.x + 14}px`;
      measureLabel.style.top = `${lastMouse.y + 32}px`;
    },
    // U3 (spec 49 §3): a bridge drag re-sizes the open bridge list.
    onPreview: (kind, tiles) => {
      if (kind !== 'bridge' && kind !== 'road_bridge') return;
      // Bridge length excludes both heads (tunnelbridge.ts:393).
      const span = Math.max(1, tiles.length - 2);
      if (span === bridgeSpan) return;
      bridgeSpan = span;
      subToolbars['bridgepicker']?.refresh?.();
    },
  });
  (window as unknown as Record<string, unknown>)['tools'] = toolController;

  // Build toolbar on the pixel engine. Sub-toolbars open on demand (deduped).
  const setTool = (k: string, o?: Record<string, number>): void =>
    toolController.setTool(k, o ?? {});
  const subToolbars: Record<string, PixWindow | null> = {};
  const openOnce = (key: string, make: () => PixWindow): void => {
    const cur = subToolbars[key];
    if (!cur || cur.closed) subToolbars[key] = make();
  };
  const openSigns = (): void => openOnce('signs', () => openSignList(pixMgr, sim));

  // ---- U3 (spec 49): build pickers ----
  // The station picker's selection drives both the tool opts and the coverage
  // preview, so it is held here rather than inside the window.
  let stationPick: StationPickerState | null = null;
  let coverageOn = false;
  // U3: the pickers re-apply their selection on every click, so they arm the
  // tool rather than toggling it (a coverage-toggle click must not deselect).
  const armTool = (k: string, o?: Record<string, number>): void =>
    toolController.armTool(k, o ?? {});
  const openStationPickerWindow = (): void =>
    openOnce('stationpicker', () => openStationPicker(pixMgr, {
      setTool: armTool,
      onCoverage: (on) => {
        coverageOn = on;
        if (!on) catchmentOverlay.clear();
      },
      onChange: (s) => { stationPick = s; },
    }));
  const openSignalPickerWindow = (): void =>
    openOnce('signalpicker', () => openSignalPicker(pixMgr, { setTool: armTool }));
  /**
   * The bridge list sizes its candidates against the span being dragged
   * (upstream opens that window *after* the drag). `onPreview` keeps this in
   * step with the live drag; before any drag it is 1, which lists the
   * short-span types only — exactly what a 1-tile gap can take.
   */
  let bridgeSpan = 1;
  const openBridgePickerWindow = (): void =>
    openOnce('bridgepicker', () => openBridgePicker(pixMgr, {
      candidates: (sort: BridgeSort, descending: boolean) => bridgeCandidates(
        BRIDGE_SPECS.map((s, i) => ({
          index: i, name: s.name, year: s.year,
          minLength: s.minLength, maxLength: s.maxLength,
          price: s.price, speed: s.speed === 0xffff ? SPEED_UNLIMITED : s.speed,
        })),
        bridgeSpan,
        sim.state.economy.year,
        // The builder's own cap is private; 64 is its default (tunnelbridge.ts:218).
        64,
        sim.state.prices.get('buildBridge'),
        calcBridgeLenCostFactor(bridgeSpan + 2),
        sort,
        descending,
      ),
      onSelect: (index) => armTool('bridge', { bridgeType: index }),
    }));
  const openRailDepotPicker = (): void =>
    openOnce('depotpicker:rail', () => openDepotPicker(pixMgr, {
      tool: 'rail_depot', title: 'Rail Depot Orientation', setTool: armTool,
    }));
  const openRoadDepotPicker = (): void =>
    openOnce('depotpicker:road', () => openDepotPicker(pixMgr, {
      tool: 'road_depot', title: 'Road Depot Orientation', setTool: armTool,
    }));
  const LANDSCAPE_INDEX: Record<string, 0 | 1 | 2 | 3> = {
    temperate: 0, arctic: 1, tropic: 2, toyland: 3,
  };
  const openTreePickerWindow = (): void =>
    openOnce('treepicker', () => openTreePicker(pixMgr, {
      landscape: () => LANDSCAPE_INDEX[sim.state.landscape] ?? 0,
      editor: () => sim.state.editorMode,
      setTool: armTool,
      onManyRandom: () => submitCmd('plant_many_random', {}),
    }));
  const money = (n: number): string => `£${n.toLocaleString()}`;
  const openFundIndustryWindow = (): void =>
    openOnce('fundindustry', () => openFundIndustry(pixMgr, {
      candidates: () => fundCandidates(
        INDUSTRY_SPECS,
        LANDSCAPE_INDEX[sim.state.landscape] ?? 0,
        sim.state.prices.get('buildIndustry'),
      ),
      specOf: (id) => INDUSTRY_SPECS.find((s) => s.id === id),
      onFund: (id) => armTool('fund_industry', {
        spec: INDUSTRY_SPECS.findIndex((s) => s.id === id),
      }),
      money,
      climate: () => sim.state.landscape, // N1: resolve role-named cargo
    }));
  const openFoundTownWindow = (): void =>
    openOnce('foundtown', () => openFoundTown(pixMgr, {
      editor: () => sim.state.editorMode,
      townPrice: () => sim.state.prices.get('buildTown'),
      setTool: armTool,
      money,
    }));

  // ---- U4 (spec 50): buy-vehicle window + vehicle view ----
  /**
   * The first rail depot on the map. The buy window is roster-first (upstream's
   * `WC_BUILD_VEHICLE` opened from the toolbar has no depot either — it buys
   * into the depot the player last used); the depot window remains the way to
   * target a specific one.
   */
  const firstRailDepot = (): number | null => {
    const s = sim.state;
    const held = [...s.trainManager.trains.values()]
      .find((t) => t.state === TrainState.InDepot)?.depotTile;
    if (held !== undefined) return held;
    for (let t = 0; t < map.size; t++) {
      if (map.getTileType(t) === TileType.Railway && (map.m5[t]! >> 6) === 3) return t;
    }
    return null;
  };
  const priceOf = (base: number): number => sim.state.prices.computeBase(base);
  const priceRunning = (base: number): number =>
    sim.state.prices.computeBase(base, 'running');
  /** Rail roster → the flat `EngineRow` the buy window works over. */
  const trainEngineRows = (): EngineRow[] =>
    sim.state.trainManager.roster.map((sp, i) => {
      const row: EngineRow = {
        id: i,
        name: sp.name,
        cost: engineBuyCost(sp, priceOf),
        speed: sp.maxSpeed,
        power: sp.power,
        weight: sp.weight,
        runningCost: engineRunningCost(sp, priceRunning),
        capacity: sp.capacity,
        cargo: sp.cargo,
        introDate: sp.introDate,
        // Our roster has no per-engine max reliability; RELIABILITY_START is
        // upstream's starting value for every engine (breakdown.ts:20).
        reliability: 0x7ae0,
        lifeYears: sp.lifeLength,
        railType: ['Rail', 'Electrified', 'Monorail', 'Maglev'][sp.railType] ?? 'Rail',
        isWagon: sp.vehType === RailVehType.Wagon,
      };
      return row;
    });
  const openBuildTrain = (): void =>
    openOnce('buildvehicle:train', () => openBuildVehicle(pixMgr, {
      type: VehType.Train,
      title: 'New Rail Vehicles',
      engines: trainEngineRows,
      onBuild: (id) => {
        // Buy into the first rail depot on the map — the depot window is where
        // a specific depot is chosen; this is the roster-first entry point.
        const depot = firstRailDepot();
        if (depot === null) {
          void openErrorWindow(pixMgr, str('STR_ERROR_BUILD_DEPOT_FIRST'));
          return;
        }
        submitCmd('buy_vehicle', { depot, engine: id });
      },
      money,
    }));

  // Follow-cam: the vehicle-view window's stand-in for upstream's viewport
  // widget (spec 50 §4). The render loop re-centres on the tracked vehicle.
  const followCam = new FollowCam();
  const vehiclePos = (type: VehType, id: number): { x: number; y: number } | null => {
    const s = sim.state;
    const tileOf = (t: number | undefined): { x: number; y: number } | null =>
      t === undefined ? null : { x: map.tileX(t), y: map.tileY(t) };
    if (type === VehType.Train) {
      const t = s.trainManager.trains.get(id);
      if (!t) return null;
      // A moving train's head is its current path piece; in a depot it is the
      // depot tile (the renderer reads the same two sources).
      return tileOf(t.path[t.headPiece]?.tile ?? t.depotTile);
    }
    if (type === VehType.Road) {
      const rv = s.roadVehicles.vehicles.get(id);
      return rv ? tileOf(rv.path[rv.pathIdx]) : null;
    }
    if (type === VehType.Ship) {
      const sh = s.waterAir.ships.get(id);
      return sh ? tileOf(sh.path[sh.pathIdx] ?? sh.path[0]) : null;
    }
    const ac = s.waterAir.aircraft.get(id);
    if (!ac) return null;
    const st = s.stationManager.stations.get(ac.destStation ?? -1);
    return tileOf(st?.platformTiles[0]);
  };
  const openVehicleViewWindow = (type: VehType, id: number): void => {
    followCam.follow(type, id);
    openOnce('vehicleview', () => openVehicleView(pixMgr, {
      type,
      state: (): VehicleViewState | null => {
        const p = vehiclePos(followCam.type, followCam.id ?? -1);
        if (!p) return null;
        const s = sim.state;
        const t = followCam.type === VehType.Train
          ? s.trainManager.trains.get(followCam.id ?? -1) : undefined;
        return {
          id: followCam.id ?? -1,
          type: followCam.type,
          // H4 (spec 78): the name and the status line come from the string
          // table, so a pack can reorder them ("#3 Zug" rather than "Train #3").
          name: str(VEHICLE_NAME_IDS[followCam.type] ?? 'STR_VEHICLE_NAME_TRAIN', followCam.id ?? -1),
          x: p.x,
          y: p.y,
          speed: t?.speed.curSpeed ?? 0,
          status: str(t
            ? (t.state === TrainState.InDepot ? 'STR_VEHICLE_STATUS_IN_DEPOT'
              : t.crashCtr > 0 ? 'STR_VEHICLE_STATUS_CRASHED'
              : t.breakdownFlag ? 'STR_VEHICLE_STATUS_BROKEN_DOWN' : 'STR_VEHICLE_STATUS_RUNNING')
            : 'STR_VEHICLE_STATUS_RUNNING'),
          profitThisYear: t?.profitThisYear ?? 0,
          reliability: t?.breakdown?.reliability ?? 0x7ae0,
        };
      },
      onAction: (action) => {
        const id2 = followCam.id ?? -1;
        const kind = ['train', 'road', 'ship', 'air'][followCam.type] ?? 'train';
        if (action === 'locate') {
          const p = vehiclePos(followCam.type, id2);
          if (p) cam.centerOn(p.x, p.y);
        } else if (action === 'startStop') {
          submitCmd('vehicle_start_stop', { kind, id: id2 });
        } else if (action === 'depot') {
          submitCmd('send_to_depot', { kind, id: id2 });
        } else if (action === 'turn') {
          submitCmd('rv_turn', { id: id2 });
        } else if (action === 'reverse') {
          submitCmd('train_reverse', { train: id2 });
        } else if (action === 'clone') {
          submitCmd('clone_vehicle', { kind, id: id2 });
        } else if (action === 'orders') {
          gwin['__openOrders']!(id2);
        } else if (action === 'details') {
          gwin['__openVehicleDetails']!(id2);
        }
      },
      onFollow: (on) => { if (on) followCam.follow(type, id); else followCam.stop(); },
      following: () => followCam.active,
      money,
    }));
  };

  // ---- U5 (spec 51): the settings tree ----
  /**
   * Our settings surface: the opt-in mechanics `set_setting` accepts. Category
   * bits follow upstream's convention (settings_internal.h:50-52) — the
   * everyday toggles are `SC_BASIC` (visible in every list), the model-shape
   * ones `SC_ADVANCED`, and the fidelity switches a normal player never touches
   * are `SC_EXPERT`. All default off, which is what makes the "Changed" filter
   * meaningful here.
   */
  const settingEntries = (): SettingEntry[] => {
    const s = sim.state;
    const e = (
      key: string, page: string, title: string, help: string,
      cat: number, value: boolean,
    ): SettingEntry => ({ key, page, title, help, cat, value, def: false });
    return [
      e('breakdowns', 'Vehicles', 'Train breakdowns',
        'Trains age, lose reliability and break down', SC_BASIC, s.trainManager.breakdownsEnabled),
      e('rvBreakdowns', 'Vehicles', 'Road vehicle breakdowns',
        'Road vehicles age and break down', SC_BASIC, s.roadVehicles.breakdownsEnabled),
      e('crashes', 'Vehicles', 'Vehicle crashes',
        'Trains crash at signals passed at danger; road vehicles at level crossings',
        SC_BASIC, s.trainManager.crashesEnabled),
      e('timetables', 'Vehicles', 'Timetables',
        'Per-order travel and wait times, with automatic separation',
        SC_ADVANCED, s.trainManager.timetablesEnabled),
      e('autorenew', 'Vehicles', 'Autorenew',
        'Replace vehicles automatically as they near the end of their life',
        SC_ADVANCED, s.trainManager.autorenewEnabled),
      e('airportFsm', 'Aircraft', 'Airport terminal queueing',
        'Aircraft queue for terminals instead of landing straight away',
        SC_ADVANCED, s.waterAir.airportFsmDepthEnabled),
      e('airportFta', 'Aircraft', 'Full airport movement graph',
        'Aircraft taxi through the airport state machine', SC_EXPERT, s.waterAir.airportFtaEnabled),
      e('townBuilds', 'Towns', 'Town road layouts',
        'Towns lay out roads on a grid and build bridges', SC_BASIC, s.townManager.townBuildsEnabled),
      e('vanillaTowns', 'Towns', 'Cities and growth speed',
        'Some towns are cities; growth follows the upstream rate', SC_ADVANCED,
        s.townManager.vanillaTownsEnabled),
      e('newTowns', 'Towns', 'New Towns (experimental)',
        'Fan-design tiers and cargo-driven growth', SC_EXPERT, s.townManager.newTownsEnabled),
      e('dynamicIndustries', 'Economy', 'Industries open and close',
        'New industries appear and unprofitable ones shut down', SC_BASIC,
        s.industryManager.dynamicOpenEnabled),
      e('perTypeCatchment', 'Economy', 'Per-type station catchment',
        'Each station type has its own catchment radius instead of a flat one',
        SC_ADVANCED, s.stationManager.perTypeCatchmentEnabled),
      // Q6 (spec 97 §6): rows for the settings keys later phases added with no
      // way to reach them from the tree.
      e('waBreakdowns', 'Vehicles', 'Ship and aircraft breakdowns',
        'Ships and aircraft age and break down, like trains and road vehicles',
        SC_BASIC, s.waterAir.breakdownsEnabled),
      e('serviceIntervals', 'Vehicles', 'Ship and aircraft servicing',
        'Ships and aircraft are serviced when their interval elapses at a stop',
        SC_ADVANCED, s.waterAir.serviceIntervalsEnabled),
      e('fences', 'Landscape', 'Field and track fences',
        'Farmland grows fences, and rail tiles fence against neighbouring fields',
        SC_ADVANCED, s.fencesEnabled),
      e('tileAnimation', 'Graphics', 'Animated tiles',
        'NewGRF houses, industries and stations animate', SC_ADVANCED,
        s.tileAnimation.enabled),
      e('grfGameplay', 'Graphics', 'NewGRF gameplay effects',
        'Loaded NewGRFs affect town growth and industry behaviour, not just graphics',
        SC_EXPERT, s.townManager.grfHousesEnabled),
    ];
  };
  /** The settings window while its search box has focus (spec 51 §3). */
  let settingsWin: PixWindow | null = null;
  const openSettingsTreeWindow = (): void =>
    openOnce('settingstree', () => {
      settingsWin = openSettingsTree(pixMgr, {
        entries: settingEntries,
        onActivate: (key) => {
          const cur = settingEntries().find((x) => x.key === key);
          submitCmd('set_setting', { key, value: cur?.value === true ? 0 : 1 });
        },
      });
      return settingsWin;
    });

  // ---- U6 (spec 52): the extra viewport + cargo chain ----
  const openExtraViewportWindow = (): void =>
    openOnce('extraviewport', () => openExtraViewport(pixMgr, {
      mapSize,
      colorAt: (x, y) => minimapColor(map, map.tileXY(x, y), MinimapMode.Contour),
      mainCentre: () => ({ x: Math.round(cam.target.x), y: Math.round(cam.target.z) }),
      scrollMainTo: (x, y) => cam.centerOn(x, y),
    }));
  // ---- U7 (spec 53): the ticker, the newspaper and the hint overlay ----
  let newsDisplay: NewsDisplaySettings = loadNewsDisplay();
  const ticker = new NewsTicker(container!);
  /** How many news items we have already presented (the rest are new). */
  let newsSeen = sim.state.news.items.length;
  const openNewsSettingsWindow = (): void =>
    openOnce('newssettings', () => openNewsSettings(pixMgr, {
      get: () => newsDisplay,
      cycle: (t) => {
        newsDisplay = cycleDisplay(newsDisplay, t);
        saveNewsDisplay(newsDisplay);
      },
    }));
  /**
   * Present every item raised since the last check, through upstream's
   * per-type dispatch (news_gui.cpp:768-780): Off → a status-bar reminder,
   * Summary → the ticker, Full → the newspaper window.
   */
  const presentNews = (): void => {
    const items = sim.state.news.items;
    if (items.length < newsSeen) newsSeen = 0; // the list wrapped (MAX_NEWS_ITEMS)
    for (let i = newsSeen; i < items.length; i++) {
      const it = items[i]!;
      const headline = it.text ?? `${NEWS_TYPE_NAMES[it.type] ?? 'News'}`;
      switch (newsAction(it.type, newsDisplay)) {
        case 'reminder':
          ticker.reminder();
          break;
        case 'ticker':
          ticker.push(headline);
          break;
        default: {
          const e = sim.state.economy;
          openNewspaper(pixMgr, {
            type: it.type,
            headline,
            body: [`Reported ${MONTHS[e.month] ?? ''} ${e.year}.`],
            date: `${MONTHS[e.month] ?? ''} ${e.year}`,
            onGoto: it.ref !== undefined && it.ref < map.size
              ? (): void => cam.centerOn(map.tileX(it.ref!), map.tileY(it.ref!))
              : undefined,
          });
          break;
        }
      }
    }
    newsSeen = items.length;
  };
  /**
   * P4: the tutorial's active step, as a hint card. Null when the tutorial is
   * off or finished, which is when the U7 ladder takes over again.
   */
  const tutorialHint = (state: typeof sim.state): OnboardingHint | null => {
    if (!state.tutorialEnabled) return null;
    const step = TUTORIAL_STEPS[state.tutorial.step];
    if (!step) return null;
    const world = tutorialWorld(state);
    return {
      id: `tutorial-${step.id}`,
      title: step.title,
      body: `Step ${state.tutorial.step + 1} of ${TUTORIAL_STEPS.length} — ${progressText(step, world)}`,
      ...(step.highlight ? { action: step.highlight, actionLabel: 'Show me', highlight: step.highlight } : {}),
    };
  };

  // The onboarding hint card (spec 53 §4).
  const onboarding = new OnboardingOverlay(container!, (commandId) => {
    hotkeys.get(commandId)?.run();
  });
  // P4 (spec 64 §5): a command id → the control to outline. The menubar tags
  // each row with its id; anything unresolvable degrades to the text alone.
  onboarding.resolveHighlight = (commandId) =>
    document.querySelector<HTMLElement>(`[data-cmd="${commandId}"]`);
  const onboardingSnapshot = (): OnboardingSnapshot => {
    const s = sim.state;
    let railTiles = 0;
    let depots = 0;
    for (let t = 0; t < map.size; t++) {
      if (map.getTileType(t) !== TileType.Railway) continue;
      railTiles++;
      if ((map.m5[t]! >> 6) === 3) depots++;
    }
    const trains = [...s.trainManager.trains.values()];
    return {
      railTiles,
      stations: s.stationManager.stations.size,
      depots,
      vehicles: trains.length + s.roadVehicles.vehicles.size
        + s.waterAir.ships.size + s.waterAir.aircraft.size,
      vehiclesWithOrders: trains.filter((t) => t.orders.length > 0).length,
      lastQuarterIncome: s.ledger.old[0]?.income ?? 0,
    };
  };
  (window as unknown as Record<string, unknown>)['__onboarding'] = onboarding;
  (window as unknown as Record<string, unknown>)['__presentNews'] = presentNews;
  (window as unknown as Record<string, unknown>)['__newsStyleFor'] = styleFor;

  const openCargoChainWindow = (): void =>
    openOnce('cargochain', () => openCargoChain(pixMgr, {
      // N1 (spec 79): the chain is this *map's* chain — only the industries
      // this climate places, with their role-named cargo resolved. A temperate
      // map sees exactly what it saw before N1.
      industries: () => {
        const climate = sim.state.landscape;
        const resolve = (ids: string[]): string[] =>
          ids.flatMap((id) => {
            const c = resolveCargo(id, climate);
            return c === null ? [] : [c];
          });
        return industriesForClimate(climate).map((sp) => ({
          id: sp.id,
          name: sp.name,
          accepts: resolve(sp.accepts),
          produces: resolve(sp.produces.map((p) => p.cargo)),
        }));
      },
      // `HousesCanSupply` / `HousesCanAccept` (industry_gui.cpp:2805-2806) —
      // our house specs accept passengers/mail/goods and generate the first two.
      houses: () => ({
        produces: ['passengers', 'mail'],
        accepts: ['passengers', 'mail', 'goods'],
      }),
      cargoes: () => cargoesForClimate(sim.state.landscape),
    }));

  const openLand = (): void =>
    openOnce('land', () => openLandToolbar(pixMgr, {
      setTool, openSigns,
      openTreePicker: openTreePickerWindow,
      openFundIndustry: openFundIndustryWindow,
      openFoundTown: openFoundTownWindow,
    }));
  const openRail = (): void =>
    openOnce('rail', () => openRailToolbar(pixMgr, {
      setTool,
      openStationPicker: openStationPickerWindow,
      openSignalPicker: openSignalPickerWindow,
      openBridgePicker: openBridgePickerWindow,
      openDepotPicker: openRailDepotPicker,
    }));
  const openRoad = (): void =>
    openOnce('road', () => openRoadToolbar(pixMgr, {
      setTool,
      openDepotPicker: openRoadDepotPicker,
      openBridgePicker: openBridgePickerWindow,
    }));
  // R2 (spec 101 §5.3): the river row only appears in the scenario editor, as
  // upstream's river tool does.
  const openWater = (): void => openOnce('water', () =>
    openWaterToolbar(pixMgr, { setTool, editorMode: () => sim.state.editorMode }));
  const openHangar = (): void => openOnce('hangar', () => openHangarList(pixMgr, sim));
  const openAir = (): void =>
    openOnce('air', () => openAirToolbar(pixMgr, { setTool, openHangar }));
  // V5 (spec 46 §3): the transparency toolbar (Ctrl+X / View menu).
  const openTransparency = (): void =>
    openOnce('transparency', () => openTransparencyToolbar(pixMgr, transparency));
  /**
   * S2 (spec 56) / D4 (spec 68): the link-graph overlay's input — every
   * recorded link across cargoes, plus each station's waiting supply for the
   * dot size. Shared between the smallmap and the viewport overlay, which is
   * what upstream's single `LinkGraphOverlay` amounts to.
   *
   * D4 adds the cargo filter and `planned`: a link's plan is the flow cargodist
   * assigned to it, so a route the solver has chosen reads as busy before any
   * vehicle has run it (spec 68 §3).
   */
  const linkCargoFilter = new Set<string>();
  /** D4: the viewport overlay is opt-in (View ▸ Cargo flow overlay). */
  let linkOverlayVisible = false;
  const buildLinkOverlay = (): { links: OverlayLink[]; stations: OverlayStation[] } => {
    const s = sim.state;
    const posOf = (id: number): { x: number; y: number } | null => {
      const st = s.stationManager.stations.get(id);
      return st ? { x: map.tileX(st.signTile), y: map.tileY(st.signTile) } : null;
    };
    /** The units cargodist plans to move `from → to`, from the ‰ share. */
    const plannedFor = (cargo: string, from: number, to: number): number => {
      const share = s.linkGraph.flows.get(cargo)?.get(from)?.get(to);
      if (share === undefined) return 0;
      const waiting = s.stationManager.stations.get(from)?.goods.get(cargo)?.waiting ?? 0;
      return Math.trunc((waiting * share) / 1000);
    };
    // A pair carrying several cargoes is drawn dashed (linkgraph_gui.cpp:303) —
    // but only when the filter actually leaves several on it.
    const pairs = new Map<string, { link: OverlayLink; cargoes: number }>();
    for (const cargo of Object.keys(CARGO_SPECS)) {
      if (!cargoSelected(cargo, linkCargoFilter)) continue;
      for (const e of s.linkGraph.edgesFor(cargo)) {
        const a = posOf(e.from);
        const b = posOf(e.to);
        if (!a || !b) continue;
        const key = `${e.from}:${e.to}`;
        const planned = plannedFor(cargo, e.from, e.to);
        const seen = pairs.get(key);
        if (seen) {
          seen.link.capacity += e.capacity;
          seen.link.usage += e.usage;
          seen.link.planned = (seen.link.planned ?? 0) + planned;
          seen.cargoes++;
          seen.link.shared = true;
        } else {
          pairs.set(key, {
            link: {
              fromX: a.x, fromY: a.y, toX: b.x, toY: b.y,
              capacity: e.capacity, usage: e.usage, planned, shared: false,
            },
            cargoes: 1,
          });
        }
      }
    }
    const stations: OverlayStation[] = [];
    for (const st of s.stationManager.stations.values()) {
      let supply = 0;
      for (const [cargo, ge] of st.goods) {
        if (cargoSelected(cargo, linkCargoFilter)) supply += ge.waiting;
      }
      if (supply <= 0) continue;
      stations.push({ x: map.tileX(st.signTile), y: map.tileY(st.signTile), supply });
    }
    return { links: [...pairs.values()].map((p) => p.link), stations };
  };

  /**
   * D4 (spec 68 §1-§2): the flow overlay over the main view. Drawn under the
   * windows, from the same links the smallmap uses, projected with V2's
   * `projectToScreen` at each station's terrain height so a line follows the
   * ground rather than floating at y=0.
   */
  pixMgr.underlay = (ctx): void => {
    if (!linkOverlayVisible) return;
    const data = buildLinkOverlay();
    if (data.links.length === 0 && data.stations.length === 0) return;
    const w = pix.canvas.clientWidth;
    const h = pix.canvas.clientHeight;
    const project = (tileX: number, tileY: number): {
      sx: number; sy: number; visible: boolean;
    } => {
      const t = map.tileXY(Math.round(tileX), Math.round(tileY));
      const y = map.tileSlope(t).minH * HEIGHT_STEP;
      return projectToScreen(cam.camera, tileX + 0.5, y, tileY + 0.5, w, h);
    };
    ctx.save();
    paintLinkLines(ctx, viewportLinkLines(data.links, project), 2);
    paintLinkDots(ctx, linkOverlayDots(data.stations, 2).flatMap((dot) => {
      const p = project(dot.x, dot.y);
      return p.visible ? [{ ...dot, x: p.sx, y: p.sy }] : [];
    }));
    ctx.restore();
  };

  // U1 (spec 47 §6): the smallmap, ported off the retired HTML window stack.
  const openSmallmapWindow = (): void =>
    openOnce('smallmap', () => openSmallmap(pixMgr, map, {
      // Tile == world unit, so a minimap tile maps 1:1 to a camera target.
      onScrollTo: (tx, ty) => cam.centerOn(tx, ty),
      getViewBox: () => ({
        cx: cam.target.x, cz: cam.target.z, spanX: cam.distance, spanZ: cam.distance,
      }),
      towns: () => [...sim.state.townManager.towns.values()].map((t) => ({
        name: t.name, x: map.tileX(t.xy), y: map.tileY(t.xy),
      })),
      seed: () => sim.state.seed,
      // S2 (spec 56): the link-graph overlay's input — every recorded link
      // across cargoes, plus each station's waiting supply for the dot size.
      links: buildLinkOverlay,
    }));
  const submitCmd = (type: string, payload: Record<string, number | string>): void =>
    sim.commands.submit({ tick: sim.state.tick, type, payload });
  const openEditor = (): void =>
    openOnce('editor', () => openEditorToolbar(pixMgr, {
      setTool, submit: submitCmd, isEditor: () => sim.state.editorMode,
      // Q8 (spec 99): the start year a scenario exists to set, and writing the
      // map out *as a scenario* rather than as a save in progress.
      stepStartYear: (delta) =>
        submitCmd('set_start_year', { year: sim.state.economy.year + delta }),
      saveScenario: () => void saveScenarioNow(),
    }));

  const saveScenarioNow = (): Promise<void> => saveScenarioToFile(sim);

  // ---- P3 (spec 63): the game-script host windows ----
  // The host is sim state, so these windows only read it; everything a player
  // does (answering a question, pressing a story button) goes back as a command.
  const gsHost = () => sim.state.gs;
  /** Company 0 is the player, whether or not the S4 registry is on. */
  const localCompanyId = (): number => 0;

  /** Scroll to a goal or league destination, where it resolves to a tile. */
  const goToDestination = (type: number, id: number): void => {
    if (type === GoalType.Tile) { cam.centerOn(map.tileX(id), map.tileY(id)); return; }
    if (type === GoalType.Town) {
      const t = sim.state.townManager.towns.get(id);
      if (t) cam.centerOn(map.tileX(t.xy), map.tileY(t.xy));
      return;
    }
    if (type === GoalType.Industry) {
      const i = sim.state.industryManager.industries.get(id);
      if (i) cam.centerOn(map.tileX(i.tile), map.tileY(i.tile));
    }
  };

  const openGoalsWindow = (): void =>
    openOnce('goals', () => openGoals(pixMgr, {
      rows: () => goalRows(gsHost(), localCompanyId()),
      summary: () => goalsSummary(gsHost(), localCompanyId()),
      goTo: goToDestination,
      question: () => pendingQuestion(gsHost(), localCompanyId()),
      answer: (uniqueId, button) => submitCmd('gs_goal_answer', { id: uniqueId, button }),
    }));

  // J2: the jukebox window. Volume cycles in quarter steps, mirroring J1's
  // SFX control (saveslots window, above).
  const openMusicPlayerWindow = (): void =>
    openOnce('music', () => openMusicWindow(pixMgr, {
      model: musicModel,
      player: musicPlayer,
      volumeText: () => `Vol ${Math.round((musicVolume / MAX_MUSIC_VOLUME) * 100)}%`,
      cycleVolume: (): void => {
        const step = Math.round(MAX_MUSIC_VOLUME / 4);
        musicVolume = (musicVolume + step > MAX_MUSIC_VOLUME) ? 0 : musicVolume + step;
        saveMusicVolume(musicVolume);
      },
    }));

  const openStoryBookWindow = (): void =>
    openOnce('storybook', () => openStoryBook(pixMgr, {
      pages: () => storyPages(gsHost(), localCompanyId()),
      elements: (page) => storyElements(gsHost(), page),
      goToTile: (tile) => cam.centerOn(map.tileX(tile), map.tileY(tile)),
      // A push button is the only kind we can fire today; the tile/vehicle
      // select modes are the documented deferral (spec 63 §6).
      press: (elementId) => submitCmd('gs_story_button', { element: elementId }),
    }));

  const openLeagueWindow = (): void =>
    openOnce('league', () => openLeague(pixMgr, {
      tables: () => leagueTitles(gsHost()),
      rows: (table) => leagueRows(gsHost(), table),
      chrome: (table) => {
        const t = gsHost().tables.get(table);
        return { header: t?.header ?? '', footer: t?.footer ?? '' };
      },
      follow: (table, rank) => {
        const row = gsHost().leagueRows(table)[rank - 1];
        if (row?.link) goToDestination(row.link.type, row.link.target);
      },
    }));

  /**
   * D8 (spec 72 §3): a station tile's position within its station.
   *
   * The map stores the station id per tile but not the tile's place in the
   * station, and a layout is selected by that place — so it is derived from the
   * station's own platform tiles: the extent along each axis gives the platform
   * count and length, and the tile's offset from the north-west corner gives
   * its indices.
   */
  const stationTilePos = (tile: number): {
    stationId: number; platforms: number; length: number;
    platform: number; tile: number; axis: number;
  } | null => {
    const st = sim.state.stationManager.stationAt(tile);
    if (!st || st.platformTiles.length === 0) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const t of st.platformTiles) {
      const tx = map.tileX(t);
      const ty = map.tileY(t);
      if (tx < minX) minX = tx;
      if (tx > maxX) maxX = tx;
      if (ty < minY) minY = ty;
      if (ty > maxY) maxY = ty;
    }
    const axis = map.m5[tile]! & 1;
    const spanX = maxX - minX + 1;
    const spanY = maxY - minY + 1;
    // Axis 0 runs along x, so length is the x extent and platforms the y one.
    const length = axis === 0 ? spanX : spanY;
    const platforms = axis === 0 ? spanY : spanX;
    const dx = map.tileX(tile) - minX;
    const dy = map.tileY(tile) - minY;
    return {
      stationId: st.id, platforms, length,
      platform: axis === 0 ? dy : dx,
      tile: axis === 0 ? dx : dy,
      axis,
    };
  };

  // ---- P2 (spec 62): NewGRF sprite overrides + the inspector ----
  // Every added GRF is scanned for Action 1/5 blocks; the Action 5 ones claim
  // built-in sprite ids, and those claims are folded in list order (later wins)
  // and handed to the renderer's asset source.
  /** A GRF we cannot frame contributes no sprite blocks, rather than throwing. */
  const safeRecords = (data: Uint8Array): { data: Uint8Array; isRealSprite: boolean }[] => {
    try {
      return readRecords(data).records;
    } catch {
      return [];
    }
  };
  let baseAssets: import('../render/grf_assets').GrfAssets | null = null;
  let grfScans: { name: string; scan: import('../ui/sprite_inspector').SpriteScan }[] = [];
  let grfOverrideMap = new Map<number, { grf: number; index: number; block: string }>();
  const grfSpriteAssets: import('../render/grf_assets').GrfAssets[] = [];

  const applyGrfSprites = (): void => {
    grfScans = scanAll(grfList.items.map((c) => ({
      name: grfDisplayName(c),
      records: safeRecords(c.data),
    })));
    grfOverrideMap = mergeOverrides(grfScans.map((s, grf) => ({ grf, scan: s.scan })));
    if (!baseAssets) return;
    // Each GRF needs its own asset reader so its real sprites can be decoded;
    // a file we cannot parse as a container simply contributes nothing.
    grfSpriteAssets.length = 0;
    for (const c of grfList.items) {
      try {
        grfSpriteAssets.push(new GrfAssets(c.data));
      } catch {
        grfSpriteAssets.push(null as unknown as import('../render/grf_assets').GrfAssets);
      }
    }
    const entries: { global: number; assets: import('../render/grf_assets').GrfAssets; index: number }[] = [];
    for (const [global, o] of grfOverrideMap) {
      const a = grfSpriteAssets[o.grf];
      if (a) entries.push({ global, assets: a, index: o.index });
    }
    baseAssets.setGrfOverrides(entries);
    // D1 (spec 65): the same records also carry Action 1/2/3, which is what
    // makes a GRF's *vehicles* draw. Set before the rebuild so the atlas packs
    // their sprites in the same pass.
    if (retro) {
      const sources = grfList.items.map((c, i) => ({
        records: safeRecords(c.data),
        assets: grfSpriteAssets[i] ?? null,
      }));
      retro.grfVehicles ??= new GrfVehicleSprites();
      retro.grfVehicles.setGrfs(sources);
      // D8 (spec 72): and Action 0 feature 04, which is what makes a GRF's
      // *stations* draw. Same records, same load order.
      retro.grfStations ??= new GrfStationSprites();
      retro.grfStations.setGrfs(sources);
      retro.stationTileAt ??= stationTilePos;
    }
    retro?.rebuild?.();
  };

  const openSpriteInspectorWindow = (): void =>
    openOnce('spriteinspect', () => openSpriteInspector(pixMgr, {
      blocks: () => blockRows(grfScans),
      summary: () => inspectorSummary(grfScans, grfOverrideMap.size),
      resolve: (global) => resolveSprite(
        global, grfOverrideMap, grfScans.map((s) => s.name),
        !!baseAssets?.getSprite(global)),
    }));

  // ---- P1 (spec 61): the NewGRF manager ----
  // The list is the source of truth; the roster is re-folded from it in order,
  // so a reorder or a parameter change takes effect on Apply.
  const grfList = new GrfConfigList();
  let grfSelected: number | null = null;
  const applyGrfList = (): void => {
    sim.state.trainManager.roster = rosterFromList(grfList);
    // Keep the save's GRF list in step, so a reload reproduces this roster.
    sim.state.loadedGrfs = grfList.buffers();
  };
  // Exposed for the P1 QA driver, which needs to drive the same list the
  // window reads rather than a copy of it.
  (window as unknown as Record<string, unknown>)['__grfList'] = grfList;
  (window as unknown as Record<string, unknown>)['__grfApply'] = applyGrfList;
  (window as unknown as Record<string, unknown>)['__grfSprites'] = applyGrfSprites;
  const addGrfFile = (): void => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.grf';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return;
      void file.arrayBuffer().then((buf) => {
        grfList.add(new Uint8Array(buf), file.name);
        applyGrfList();
        applyGrfSprites();
        pixMgr.windows.forEach((w) => { if (!w.closed) w.refresh?.(); });
      });
    });
    input.click();
  };
  const openNewGrfWindow = (): void =>
    openOnce('newgrf', () => openNewGrfManager(pixMgr, {
      rows: () => grfRows(grfList),
      params: () => (grfSelected !== null && grfList.items[grfSelected]
        ? paramRows(grfList.items[grfSelected]!)
        : []),
      buttons: () => grfButtons(grfList, grfSelected),
      summary: () => grfSummary(grfList),
      add: addGrfFile,
      move: (index, delta) => { grfList.move(index, delta); applyGrfList(); applyGrfSprites(); },
      remove: (index) => { grfList.remove(index); applyGrfList(); applyGrfSprites(); },
      setParam: (paramIndex, value) => {
        const cfg = grfSelected !== null ? grfList.items[grfSelected] : undefined;
        if (!cfg) return;
        const p = declaredParams(cfg)[paramIndex];
        if (!p) return;
        writeParam(cfg, p, value);
      },
      apply: () => { applyGrfList(); applyGrfSprites(); },
      select: (index) => { grfSelected = index; },
    }));

  // ---- S5 (spec 59): the vehicle timetable editor ----
  // Trains keep per-order times where presence means "timetabled"; the window
  // reads legs, and every button routes through the command stream.
  const openTimetableWindow = (): void => {
    const t0 = [...sim.state.trainManager.trains.values()][0];
    if (!t0) { void openErrorWindow(pixMgr, str('STR_ERROR_NO_VEHICLE_TO_TIMETABLE')); return; }
    // The editor is meaningless with timetables off, so opening it is the opt-in.
    if (!sim.state.trainManager.timetablesEnabled) submitCmd('set_setting', { key: 'timetables', value: 1 });
    const id = t0.id;
    const legsOf = (): TtLeg[] => {
      const t = sim.state.trainManager.trains.get(id);
      if (!t) return [];
      return t.orders.map((o) => ({
        travelTime: o.travelTime ?? 0,
        waitTime: o.waitTime ?? 0,
        travelTimetabled: o.travelTime !== undefined,
        waitTimetabled: o.waitTime !== undefined,
        maxSpeed: o.maxSpeed ?? NO_SPEED_LIMIT,
        conditional: o.type === 'conditional',
        noDestination: o.type === 'goto_depot',
      }));
    };
    openOnce('timetable', () => openTimetable(pixMgr, {
      data: () => {
        const t = sim.state.trainManager.trains.get(id);
        return {
          legs: legsOf(),
          currentOrder: t?.currentOrder ?? 0,
          travelling: true,
          stopNames: [],
          lateness: t?.latenessCounter ?? 0,
          autofill: t?.autofill ?? false,
          started: t?.timetableStarted ?? false,
          isAircraft: false,
        };
      },
      setTime: (order, wait, ticks) =>
        submitCmd('change_timetable', { kind: 'train', id, order, mtf: wait ? 0 : 1, data: ticks }),
      setSpeed: (order, kmh) =>
        submitCmd('change_timetable', { kind: 'train', id, order, mtf: 2, data: kmh }),
      resetLateness: () => submitCmd('set_vehicle_on_time', { kind: 'train', id, group: 0 }),
      toggleAutofill: (on) =>
        submitCmd('autofill_timetable', { kind: 'train', id, on: on ? 1 : 0, preserve: 0 }),
      setStart: () => submitCmd('set_timetable_start', { kind: 'train', id, tick: sim.state.tick, all: 0 }),
    }));
  };

  // ---- S4 (spec 58): company lifecycle windows ----
  // The registry is opt-in; opening one of these windows is the opt-in, so the
  // player who never touches them runs the single-company sim as before.
  const ensureCompanies = (): void => {
    if (!sim.state.companiesEnabled) sim.state.enableCompanies(3);
  };
  const localCompany = (): SimCompany => {
    ensureCompanies();
    return sim.state.companies.get(0)!;
  };
  const openCompanyColourWindow = (): void => {
    ensureCompanies();
    openOnce('companycolour', () => openCompanyColour(pixMgr, localCompany, {
      setColour: (scheme, primary, colour) =>
        submitCmd('set_company_colour', { scheme, primary: primary ? 1 : 0, colour }),
    }));
  };
  const openCompanyFaceWindow = (): void => {
    const c = localCompany();
    openOnce('companyface', () => openCompanyFace(pixMgr, { ...c.face }, {
      setFace: (style, bits) => submitCmd('set_company_face', { style, bits }),
      // The face roll is presentation-side, so it uses the UI's own randomness
      // rather than the sim RNG — a face never feeds the determinism hash.
      random: () => (Math.random() * 0x100000000) >>> 0,
      // D3 (spec 67): the real portrait, composited from the OpenGFX face
      // sprites. Returns false when the base set has no face art, which keeps
      // S4's placeholder rather than drawing an empty box.
      drawPortrait: (ctx, style, bits, x, y, w, h) => {
        if (!baseAssets) return false;
        const painted = paintFace(baseAssets, style, bits, c.colour ?? null);
        if (!painted) return false;
        // Face art is drawn at the base set's own scale; the portrait widget is
        // larger than one gradient sprite, so scale up by whole pixels to keep
        // the art crisp rather than resampled.
        const scale = Math.max(1, Math.floor(Math.min(w / painted.width, h / painted.height)));
        blitFace(ctx, painted, x, y, w, h, scale);
        return true;
      },
    }));
  };
  /**
   * The buy-company dialog. Opened for whichever rival has offered itself to
   * company 0; failing that, the first AI rival, as a hostile bid.
   */
  const openBuyCompanyWindow = (): void => {
    ensureCompanies();
    const s = sim.state;
    const rivals = s.companies.all().filter((c) => c.id !== 0);
    const offered = rivals.find((c) => (c.bankruptAsked & 1) !== 0);
    const target = offered ?? rivals.find((c) => c.isAi);
    if (!target) return;
    const hostile = offered === undefined;
    const price = hostile ? s.hostileTakeoverValueFor(target) : target.bankruptValue;
    openOnce('buycompany', () => openBuyCompany(
      pixMgr,
      buyCompanyView(target, price, hostile),
      { buy: (id, h) => submitCmd('buy_company', { target: id, hostile: h ? 1 : 0 }) },
    ));
  };
  // Phase C: unified top menu bar (Build / Windows / View / Game). Replaces the
  // two pix strips (toolbar_build + toolbar_windows). Hook fns fire on click,
  // after the `__open*` globals below are assigned, so referencing them lazily
  // is safe. The pause/speed direct controls delegate to the Toolbar instance.
  const gwin = window as unknown as Record<string, (a?: number) => void>;

  // H1 (Roadmap v5): the ~880 lines of `__open*` window openers that lived here
  // are now `src/app/windows/game_windows.ts` — one enumerable record built from
  // a `WindowContext`, behaviour unchanged. It is still installed on `window`
  // below (the CDP QA drivers address these openers by name), which is what
  // `gwin` above continues to read.

  // U2 (spec 48): one action map is the single source of truth for the menubar,
  // the hotkey registry and the command palette — a command cannot exist in one
  // and be missing from another (`buildCommands` throws either way round).
  const openHotkeys = (): void =>
    openOnce('hotkeys', () => openHotkeyWindow(pixMgr, hotkeyWindowHooks));
  const actions: CommandActions = {
    'build.land': openLand,
    'build.rail': openRail,
    'build.road': openRoad,
    'build.water': openWater,
    'build.air': openAir,
    'build.editor': openEditor,
    'win.news': () => gwin['__openNewsHistory']!(),
    'win.finances': () => openOnce('w-fin', () => openGraphs(pixMgr, sim)),
    'win.graphs': () => {
      gwin['__openProfitGraph']!(); gwin['__openIncomeGraph']!(); gwin['__openCargoGraph']!();
      gwin['__openValueGraph']!(); gwin['__openPerformanceGraph']!();
      // pD4: cargo payment-rates graph (legend click-to-exclude via pD1).
      openOnce('paymentrates', () => openGraph(pixMgr, 'Cargo Payment Rates', () => ({ series: paymentRateSeries() })));
    },
    'win.subsidies': () => openOnce('w-sub', () => openSubsidies(pixMgr, sim)),
    'win.company': () => openOnce('w-co', () => openCompany(pixMgr, sim, {
      setTool, rename: (k, n, p2) => textWindows.rename(k as never, n, p2),
    })),
    'win.costats': () => gwin['__openCompanyStats']!(),
    'win.infrastructure': () => gwin['__openInfrastructure']!(),
    'win.fleet': () => gwin['__openFleet']!(),
    'win.depots': () => gwin['__openDepots']!(),
    'win.groups': () => gwin['__openGroups']!(),
    'win.autoreplace': () => gwin['__openAutoreplace']!(),
    'win.towns': () => gwin['__openTownView']!(),
    'win.stations': () => gwin['__openStationList']!(),
    'win.industries': () => gwin['__openIndustryView']!(),
    // R2 (spec 101 §4): upstream's four per-type list windows, one opener with
    // a `VehicleType` filter. The dedupe key carries the type, so all four can
    // be open at once — which is what four upstream windows means.
    'win.trains': () => gwin['__openFleet']!(VehType.Train),
    'win.roadvehs': () => gwin['__openFleet']!(VehType.Road),
    'win.ships': () => gwin['__openFleet']!(VehType.Ship),
    'win.aircraft': () => gwin['__openFleet']!(VehType.Aircraft),
    // U5 (spec 51): the settings tree replaces the flat toggle list.
    'win.settings': openSettingsTreeWindow,
    'win.help': () => openOnce('w-help', () => openHelp(pixMgr)),
    'game.save': () => void saveNow(),
    'game.slots': openSaveSlots, // H3 (spec 77)
    'game.menu': () => location.reload(),
    // ---- U2 additions: hotkey-only / palette-only commands ----
    'game.pause': () => toolbar.togglePause(),
    'game.speed': () => toolbar.cycleSpeed(),
    'win.signs': openSigns,
    'win.hangar': openHangar,
    'win.extraviewport': openExtraViewportWindow,
    'win.cargochain': openCargoChainWindow,
    'win.newssettings': openNewsSettingsWindow,
    // S4 (spec 58): the company lifecycle windows. They need the registry, so
    // opening one turns it on — the flag is opt-in and this is the opt-in.
    'win.timetable': openTimetableWindow,
    'win.newgrf': openNewGrfWindow,
    'win.spriteinspect': openSpriteInspectorWindow,
    // P4: toggle the built-in tutorial, and show its goals while it runs.
    'game.tutorial': () => {
      const on = sim.state.tutorialEnabled;
      submitCmd('tutorial', { on: on ? 0 : 1 });
      if (!on) openGoalsWindow();
    },
    'win.goals': openGoalsWindow,
    'win.music': openMusicPlayerWindow,
    'win.storybook': openStoryBookWindow,
    'win.league': openLeagueWindow,
    'win.companycolour': openCompanyColourWindow,
    'win.companyface': openCompanyFaceWindow,
    'win.buycompany': openBuyCompanyWindow,
    'win.buildvehicle': openBuildTrain,
    'win.vehicleview': () => {
      // Follow whichever train exists; the fleet list is where a specific one
      // is chosen (upstream opens this window from a vehicle row too).
      const t0 = [...sim.state.trainManager.trains.values()][0];
      if (!t0) { void openErrorWindow(pixMgr, str('STR_ERROR_NO_VEHICLE_TO_VIEW')); return; }
      openVehicleViewWindow(VehType.Train, t0.id);
    },
    'win.landinfo': () => gwin['__openLandInfo']!(),
    'win.hotkeys': openHotkeys,
    'win.closeAll': () => pixMgr.closeAll(),
    // Tools route through the FSM (spec 48 §7) — no keyboard path submits a
    // command directly any more. The `tool.*` table lives in `tool_actions.ts`
    // (R2), merged in below.
    'win.paymentrates': () => openOnce('paymentrates', () =>
      openGraph(pixMgr, 'Cargo Payment Rates', () => ({ series: paymentRateSeries() }))),
    'win.console': () => textWindows.openConsole(),
    'ui.palette': () => palette.toggle(),
    'debug.demoLine': () => buildDemoLine(),
    'debug.coverage': () => coverageDemo(),
  };
  Object.assign(actions, buildToolActions({
    setTool,
    cancelTool: () => toolController.cancel(),
    openFundIndustry: openFundIndustryWindow,
    openRoadToolbar: openRoad,
  }), buildViewActions({
    transparency,
    snapRotate: (d) => cam.snapRotate(d),
    toggleIso: () => cam.toggleIso(),
    zoomStep: (d) => cam.zoomStep(d),
    toggleLabels: () => { labels.visible = !labels.visible; },
    toggleLinkOverlay: () => { linkOverlayVisible = !linkOverlayVisible; },
    togglePerfHud: () => perfHud.toggle(),
    toggleRetro: () => toggleRetro(),
    togglePostfx: () => postfx.toggle(),
    openSmallmap: openSmallmapWindow,
    openTransparencyToolbar: openTransparency,
  }));
  // R2 (spec 101 §3): the icon strip dispatches through this same map. It only
  // activates the ids in its own model, but it fails loud on a missing hook, so
  // hand it the whole thing.
  const toolbarHooks: ToolbarHooks = actions;
  const mainToolbar = new MainToolbar(container!, toolbarHooks, {
    togglePause: () => toolbar.togglePause(),
    cycleSpeed: () => toolbar.cycleSpeed(),
    get: () => ({ paused: toolbar.controls.paused, speed: toolbar.controls.speed }),
    onChange: (cb) => toolbar.onControlsChange(cb),
  });
  // U8 QA probe: the layout mode the bar is rendering. Kept under its old name
  // so the existing drivers keep working across the menubar → toolbar swap.
  (window as unknown as Record<string, unknown>)['__menubarMode'] = (): string => mainToolbar.mode;
  (window as unknown as Record<string, unknown>)['__toolbarButtons'] = (): string[] => mainToolbar.buttonIds;
  // R2: pause/speed live on the Toolbar's control state — the sim itself never
  // knows it is stopped, the frame loop just stops stepping it (loop.ts:61), so
  // there is no `sim.paused` for a driver to read. This is the handle instead.
  (window as unknown as Record<string, unknown>)['__toolbar'] = toolbar;

  // ---- U2 (spec 48): hotkey registry, rebinding window, command palette ----
  const hotkeys = new HotkeyRegistry();
  hotkeys.registerAll(buildCommands(allCommandSpecs(), actions));
  hotkeys.load(); // stored bindings replace the defaults (HotkeyList::Load)

  /** All bindings of a command as one label, e.g. 'F1, Pause, Space'. */
  const bindingLabel = (id: string): string => {
    const codes = hotkeys.keycodesOf(id);
    return codes.length === 0 ? '(unbound)' : codes.map(keycodeLabel).join(', ');
  };

  const palette = new CommandPalette(container!, {
    entries: (): PaletteEntry[] =>
      hotkeys.all().map((c) => {
        const e: PaletteEntry = { id: c.id, category: c.category, title: c.title };
        if (c.keywords !== undefined) e.keywords = c.keywords;
        const codes = hotkeys.keycodesOf(c.id);
        if (codes.length > 0) e.binding = keycodeLabel(codes[0]!);
        return e;
      }),
    run: (id) => hotkeys.get(id)?.run(),
    // The camera reads held keys each frame; park it while the palette types.
    onOpenChange: (open) => { cam.keyboardEnabled = !open; },
  });

  /** Command id awaiting a captured keypress from the rebinding window. */
  let capturingId: string | null = null;
  const hotkeyWindowHooks = {
    rows: (): HotkeyRow[] =>
      hotkeys.all().map((c) => {
        const codes = hotkeys.keycodesOf(c.id);
        // A binding is shadowed when an earlier command claims the same keycode
        // (CheckMatch is first-wins, hotkeys.cpp:301-311).
        const shadowed = codes.some((k) => hotkeys.conflicts(k)[0]?.id !== c.id);
        return { id: c.id, category: c.category, title: c.title, binding: bindingLabel(c.id), shadowed };
      }),
    capture: (id: string): void => { capturingId = id; },
    clear: (id: string): void => hotkeys.setKeycodes(id, []),
    reset: (): void => hotkeys.resetDefaults(),
    capturing: (): string | null => capturingId,
  };

  // Single global key handler (spec 48 §4). The palette owns the keyboard while
  // open (our `EditBoxInGlobalFocus`), then capture, then the registry.
  // Q6: the keyboard router lives in `keyboard.ts` — its ordering is the
  // whole content of that module, and main.ts is at its structure cap.
  installKeyboard({
    hotkeys,
    textFocus,
    palette,
    getSettingsWindow: () => settingsWin,
    getCapturingId: () => capturingId,
    setCapturingId: (id) => { capturingId = id; },
  });
  // The camera must not pan while the palette has the keyboard.
  hotkeys.onChange(() => pixMgr.refresh());
  (window as unknown as Record<string, unknown>)['hotkeys'] = hotkeys;
  (window as unknown as Record<string, unknown>)['palette'] = palette;
  (window as unknown as Record<string, unknown>)['__openHotkeys'] = openHotkeys;

  // Q6 (spec 97 §4-§5): the console and rename dialogs, wired in
  // `text_windows.ts` — main.ts is at its structure cap.
  const textWindows = createTextWindows({
    mgr: pixMgr, focus: textFocus, getState: () => sim.state, submit: submitCmd,
  });
  (window as unknown as Record<string, unknown>)['__openConsole'] = textWindows.openConsole;
  (window as unknown as Record<string, unknown>)['__rename'] = textWindows.rename;

  // QA hook: open every Track-W window (smoke — must not throw).
  (window as unknown as Record<string, unknown>)['__openAllW'] = (): void => {
    openNews(pixMgr, sim);
    openGraphs(pixMgr, sim);
    openSubsidies(pixMgr, sim);
    openCompany(pixMgr, sim, { setTool });
    openSettings(pixMgr, sim, { onSave: () => void saveNow(), submit: submitCmd });
    openHelp(pixMgr);
  };

  // UI-I4 cont: armed order insert-stop — the next viewport station-tile click
  // inserts a goto_station order for that station at the recorded position.
  let pendingInsert: PendingInsert | null = null;

  // H1: build the window registry and publish it. `gwin` reads it through the
  // proxy above, so the openers can call each other in either declaration
  // order — exactly the laziness the `window` globals used to provide.
  const windowRegistry = createWindowRegistry(
    {
      sim, map, mapSize, cam, pixMgr, catchmentOverlay, openOnce, submitCmd, money,
      highlightStation: () => highlightStation,
      setHighlightStation: (id) => { highlightStation = id; },
      setPendingInsert: (p) => { pendingInsert = p; },
      rename: (kind, currentName, payload) =>
        textWindows.rename(kind as Parameters<typeof textWindows.rename>[0], currentName, payload),
    },
    { openLand, openSmallmapWindow, openRail, openRoad, openWater, openAir, openEditor },
  );
  Object.assign(window as unknown as Record<string, unknown>, windowRegistry);

  // QA hook: drive a tool programmatically over a tile (bypasses raycast).
  (window as unknown as Record<string, unknown>)['__toolTest'] = (
    kind: string,
    x: number,
    y: number,
    opts?: Record<string, number>,
  ): number => {
    toolController.clearTool();
    toolController.setTool(kind, opts ?? {});
    toolController.onPointerDown({ x, y });
    toolController.onPointerUp({ x, y });
    return map.tileXY(x, y);
  };

  // QA hook: drive a DRAG (start→end) through the tool FSM (B1 line commands).
  (window as unknown as Record<string, unknown>)['__dragTest'] = (
    kind: string,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    opts?: Record<string, number>,
  ): void => {
    toolController.clearTool();
    toolController.setTool(kind, opts ?? {});
    toolController.onPointerDown({ x: x0, y: y0 });
    toolController.onPointerMove({ x: x1, y: y1 });
    toolController.onPointerUp({ x: x1, y: y1 });
  };

  renderer.domElement.addEventListener('pointerdown', (e) => {
    if (e.button === 0 && !e.ctrlKey && picked && toolController.activeKind) {
      toolController.onPointerDown(picked);
      return;
    }
    // UI-I2 click-object→window / UI-I4 insert-stop: with no tool active, a
    // left-click resolves the picked object.
    if (e.button === 0 && !e.ctrlKey && picked && !toolController.activeKind) {
      const obj = objectAtTile(map, map.tileXY(picked.x, picked.y));
      // Armed insert-stop: a station pick inserts a goto_station order.
      if (pendingInsert && obj?.kind === 'station') {
        submitCmd('order_insert', { train: pendingInsert.train, at: pendingInsert.at, otype: 's', tile: obj.id });
        pendingInsert = null;
        return;
      }
      if (obj?.kind === 'station') gwin['__openStationView']!(obj.id);
      else if (obj?.kind === 'town') gwin['__openTownView']!();
      else if (obj?.kind === 'industry') gwin['__openIndustryView']!(obj.id);
    }
  });
  window.addEventListener('pointerup', (e) => {
    if (e.button === 0 && picked && toolController.activeKind) {
      toolController.onPointerUp(picked);
    }
  });
  renderer.domElement.addEventListener('contextmenu', () => toolController.cancel());

  // U2 (spec 48 §4, §7): every keyboard path now goes through the hotkey
  // registry installed above — the old per-key listeners (transparency digits,
  // Space/Ctrl+S/P/O/R, the 5/6 debug scenes, Escape-cancels-tool) and the
  // direct-submit build keys (1-4/T/G/B/X) are gone. `view.retro` needs the
  // renderer's own toggle, so it lives here rather than inline in the map.
  function toggleRetro(): void {
    if (!retro) return;
    retroOn = !retroOn;
    retro.setEnabled(retroOn); // loop drives the 3D tree/house visibility
  }

  let demoBuilt = false;
  function buildDemoLine(): void {
    if (demoBuilt) return;
    outer: for (let y = 2; y < mapSize - 2; y++) {
      for (let x = 2; x < mapSize - 16; x++) {
        let ok = true;
        for (let i = -1; i <= 14; i++) {
          const t = map.tileXY(x + i, y);
          const { slope, minH } = map.tileSlope(t);
          if (slope !== 0 || minH === 0 || map.getTileType(t) > 4) { ok = false; break; }
        }
        if (!ok) continue;
        const d1 = map.tileXY(x, y);
        const d2 = map.tileXY(x + 13, y);
        sim.commands.submit({ tick: sim.state.tick, type: 'build_rail_depot', payload: { tile: d1, railtype: 0, dir: 2 } });
        sim.commands.submit({ tick: sim.state.tick, type: 'build_rail_depot', payload: { tile: d2, railtype: 0, dir: 0 } });
        for (let i = 1; i <= 12; i++) {
          sim.commands.submit({ tick: sim.state.tick, type: 'build_rail', payload: { tile: map.tileXY(x + i, y), railtype: 0, track: 0 } });
        }
        sim.commands.submit({ tick: sim.state.tick + 1, type: 'buy_vehicle', payload: { depot: d1, engine: 9 } });
        sim.commands.submit({ tick: sim.state.tick + 2, type: 'start_train', payload: { train: 1, dest: d2 } });
        demoBuilt = true;
        pendingRebuilds.push({ x: x + 6, y });
        break outer;
      }
    }
  }

  // QA coverage demo (key 6): plant one of every G-P2 entity class at map
  // centre — canal + dock + moving ship + lock, two airports with a parked and
  // a cruising aircraft, road + tram rails + a level crossing — then rebuild the
  // static layers. Debug-only (mutates map arrays directly outside the command
  // queue, so it never runs in determinism tests); a visual screenshot gate.
  let coverageBuilt = false;
  function coverageDemo(): void {
    if (coverageBuilt) return;
    coverageBuilt = true;
    const cx = mapSize >> 1;
    const cy = mapSize >> 1;
    const sm = sim.state.stationManager;
    const wa = sim.state.waterAir;

    // Canal channel + dock + lock + a ship cruising the channel.
    const canalTiles: number[] = [];
    for (let i = 0; i < 6; i++) { const t = map.tileXY(cx + i, cy); makeCanal(map, t); canalTiles.push(t); }
    const dockTile = map.tileXY(cx - 1, cy);
    const dockStation = sm.register([dockTile]);
    makeDockTile(map, dockTile, dockStation.id);
    makeLockTile(map, map.tileXY(cx + 6, cy), 0, LockPart.Middle);
    const ship = new Ship(SHIP_ENGINES[0]!, canalTiles[0]!);
    ship.path = canalTiles.slice();
    ship.state = VState.Moving;
    wa.ships.set(ship.id, ship);

    // Two airports: a parked plane on A, a plane cruising A→B.
    const buildAirport = (ax: number, ay: number): { id: number } => {
      const tiles: number[] = [];
      for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 4; dx++) tiles.push(map.tileXY(ax + dx, ay + dy));
      const stn = sm.register(tiles);
      tiles.forEach((t, i) => makeAirportTile(map, t, stn.id, i));
      return { id: stn.id };
    };
    const apA = buildAirport(cx - 5, cy + 3);
    const apB = buildAirport(cx + 4, cy + 3);
    const parked = new Aircraft(AIRCRAFT_ENGINES[0]!, apA.id);
    parked.state = VState.AtStop;
    wa.aircraft.set(parked.id, parked);
    const flying = new Aircraft(AIRCRAFT_ENGINES[0]!, apA.id);
    flying.destStation = apB.id;
    flying.state = VState.Cruising;
    flying.cruiseLength = 100;
    flying.cruiseProgress = 50;
    wa.aircraft.set(flying.id, flying);

    // Road with tram rails + a level crossing.
    for (let i = 0; i < 5; i++) {
      const t = map.tileXY(cx + i, cy - 3);
      makeRoadNormal(map, t, RoadBits.NE | RoadBits.SW);
      map.m3[t] = RoadBits.NE | RoadBits.SW; // tram bits (m3), independent of road
    }
    makeRoadCrossing(map, map.tileXY(cx + 2, cy - 4), 0);

    // A bus, a truck, and a tram running the road → bus/truck/tram silhouettes.
    const roadPath: number[] = [];
    for (let i = 0; i < 5; i++) roadPath.push(map.tileXY(cx + i, cy - 3));
    const rvm = sim.state.roadVehicles;
    const spawnRv = (spec: typeof ROAD_ENGINES[number], startIdx: number): void => {
      const rv = new RoadVehicle(spec, roadPath[0]!);
      rv.path = roadPath.slice();
      rv.pathIdx = startIdx;
      rv.progress = 1000;
      rv.state = RvState.Moving;
      rvm.vehicles.set(rv.id, rv);
    };
    const busSpec = ROAD_ENGINES[0]!; // passenger bus
    const truckSpec = ROAD_ENGINES.find((e) => e.cargo !== 'passengers') ?? busSpec;
    spawnRv(busSpec, 1);
    spawnRv(truckSpec, 3);
    spawnRv({ ...busSpec, tram: true }, 2); // faux tram (no default tram engines exist)

    // A row of industries north of the cluster (flatten+clear the footprint so
    // the Clear+Flat build check passes) → per-type models + smoke plumes.
    const level = map.height[map.tileXY(cx, cy)]!;
    const flattenClear = (x0: number, y0: number, w: number, hh: number): void => {
      for (let dy = 0; dy <= hh; dy++) for (let dx = 0; dx <= w; dx++) {
        const gx = x0 + dx, gy = y0 + dy;
        if (map.isValidXY(gx, gy)) map.height[map.tileXY(gx, gy)] = level;
      }
      for (let dy = 0; dy < hh; dy++) for (let dx = 0; dx < w; dx++) {
        const gx = x0 + dx, gy = y0 + dy;
        if (map.isValidXY(gx, gy)) map.setTileType(map.tileXY(gx, gy), TileType.Clear);
      }
    };
    const im = sim.state.industryManager;
    const placeIndustry = (specId: string, x0: number, y0: number, w: number, hh: number): void => {
      flattenClear(x0, y0, w, hh);
      im.build(specId, x0, y0);
    };
    placeIndustry('power_station', cx - 9, cy - 9, 4, 4);
    placeIndustry('factory', cx - 3, cy - 9, 4, 4);
    placeIndustry('farm', cx + 4, cy - 9, 3, 3);
    placeIndustry('oil_refinery', cx + 8, cy - 9, 4, 4);

    stationStructRenderer.rebuild();
    roadRenderer.rebuild();
    railRenderer.rebuild();
    industryRenderer.rebuild();
    particleRenderer.rebuild();
    houseRenderer.rebuild();
    for (let dy = -11; dy <= 8; dy++) for (let dx = -11; dx <= 14; dx++) {
      const gx = cx + dx;
      const gy = cy + dy;
      if (map.isValidXY(gx, gy)) terrain.rebuildChunkAt(gx, gy);
    }
    treeRenderer.rebuild();
    cam.centerOn(cx + 1, cy, 30); // zoom in on the coverage cluster
    cam.target.y = map.tileHeight(map.tileXY(cx, cy)) * 0.5;
  }
  (window as unknown as Record<string, unknown>)['coverageDemo'] = coverageDemo;

  // U2 (spec 48 §7): the keyboard build bypass that lived here — T/G/B/X and
  // 1-4 submitting `terraform`/`plant_tree`/`clear_land`/`build_rail*` straight
  // at the picked tile — is deleted. Those keys are now `tool.*` commands that
  // set a tool on the FSM, so they get the ghost, the cost estimate, drag and
  // the error window like every mouse-driven build.

  window.addEventListener('resize', () => {
    cam.setAspect(window.innerWidth / window.innerHeight);
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // ---- sim + render loop ----
  let lastSkyRefresh = 0;
  let lastMonth = -1;
  let lastLodPlan: LodPlan | null = null; // J4: last applied LOD plan
  const sceneLayers: SceneLayers = {
    trees: treeRenderer.group, houses: houseRenderer.group,
    rail: railRenderer.group, road: roadRenderer.group,
    trains: trainRenderer.group, ships: shipRenderer.group,
    aircraft: aircraftRenderer.group, industries: industryRenderer.group,
    water: waterRenderer.group, particles: particleRenderer.group,
  };
  let retroOn = visualTier === 'retro'; // V1a: retro is the default tier (Roadmap v4 decision #1)
  // V1c: reused scratch array — the vehicle renderers fill it each frame in retro
  // tier and `retro.updateVehicles` drains it, so no per-frame allocation.
  const retroVehicles: RetroVehicle[] = [];
  const seasonColor = new THREE.Color();
  const clock = new FrameClock(performance.now());
  const stepper = new SimStepper(MILLISECONDS_PER_TICK);
  let started = false;

  // H1: the sim-event bus. Primed with the world as generated/loaded, so a
  // loaded game does not raise an event per pre-existing station.
  const simEvents = new SimEventBus();
  simEvents.prime(sim.state);
  // QA probe: the last few events the bus fanned out.
  const eventLog: SimEvent[] = [];
  simEvents.on((e) => {
    eventLog.push(e);
    if (eventLog.length > 64) eventLog.shift();
  });
  (window as unknown as Record<string, unknown>)['__simEvents'] = (): SimEvent[] => eventLog;

  // J1: the sound bus H1 built `simEvents` for. `getListener`/`getAzimuth` read
  // the camera fresh per sound (it moves every frame); `tileToWorld` is the
  // same tile -> world mapping the renderers use (terrain.ts: 1 tile = 1 world
  // unit, height * HEIGHT_STEP). A missing/refused AudioContext or an unloaded
  // sample catalogue both make `audioBus` a no-op rather than a throw.
  let effectsVolume = loadEffectsVolume();
  // Q5: the whole audio boot lives in `audio_boot.ts` — adding the asset loads
  // pushed main.ts past its structure cap, which exists to force exactly this
  // extraction rather than to be raised.
  const audio = bootAudio({
    getListener: () => cam.camera.position,
    getAzimuth: () => cam.azimuth,
    getVolume: () => effectsVolumeGain(effectsVolume),
    tileToWorld: (t) => ({
      x: map.tileX(t) + 0.5,
      y: map.tileSlope(t).minH * HEIGHT_STEP,
      z: map.tileY(t) + 0.5,
    }),
    events: simEvents,
    gestureTarget: renderer.domElement,
  });
  const musicModel = audio.musicModel;
  const musicPlayer = audio.musicPlayer;
  let musicVolume = loadMusicVolume();

  function loop(now: number): void {
    // H1: the delta/fps average and the fixed-rate stepper (backlog cap and
    // catch-up guard included) are `src/app/loop.ts` now — same arithmetic,
    // testable without a DOM.
    const dt = clock.tick(now);
    const fps = clock.fps;

    // H3 (spec 77 §1): the autosave timer is real-time, not game time — it
    // fires every N wall-clock minutes whatever the speed, and a paused game
    // still autosaves, so it is ticked before the pause check rather than
    // inside it.
    if (autosaveTimer.tick(now)) void autosaveNow();

    let simMs = 0;
    if (!toolbar.controls.paused) {
      const t0 = performance.now();
      stepper.advance(dt, toolbar.controls.speed, () => sim.tick());
      simMs = performance.now() - t0;
    } else {
      stepper.reset();
    }

    if (pendingRebuilds.length > 0) {
      while (pendingRebuilds.length > 0) {
        const p = pendingRebuilds.pop()!;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const cx = p.x + dx * 8;
          const cy = p.y + dy * 8;
          if (map.isValidXY(cx, cy)) terrain.rebuildChunkAt(cx, cy);
        }
      }
      treeRenderer.rebuild();
      railRenderer.rebuild();
      roadRenderer.rebuild();
      stationStructRenderer.rebuild();
      industryRenderer.rebuild();
      particleRenderer.rebuild();
      waterRenderer.rebuild();
      // V1b: the retro tier draws the same infrastructure from its own atlas, so
      // it follows the 3D tier's dirty signal (no-op unless retro is built).
      retro?.rebuild();
    }

    // R1.1: houses/roads rebuild only when a town actually built something;
    // trees on a ≥1s wall-clock throttle (they change continuously via the tile
    // loop, so a version counter would fire every frame at fast-forward); open
    // windows refresh on the day boundary. Replaces the old per-day 3× full-map
    // rebuild that scanned every tile every game day (worse at fast-forward).
    const buildVersion = sim.state.townManager.buildVersion;
    if (buildVersion !== seenBuildVersion) {
      seenBuildVersion = buildVersion;
      houseRenderer.rebuild();
      roadRenderer.rebuild();
      terrainDetail.rebuild(); // G6c rock/field/river detail follows town/terrain edits
      retro?.rebuild(); // V1b: town-built roads/houses in the retro atlas too
    }
    if (!toolbar.controls.paused && now - lastTreeRebuild >= 1000) {
      lastTreeRebuild = now;
      treeRenderer.rebuild();
    }
    // V4: on arctic/tropic maps the tile loop keeps repainting ground (snow
    // density ramps, desert creeps to its fringe) with no build-version signal,
    // so the ground layers need their own slow refresh. Temperate/toyland have
    // no climate transitions, so they skip it entirely. 5s: a full tile-loop
    // pass is 256 ticks, far slower than the eye at normal speed.
    if (climateAnimates && !toolbar.controls.paused && now - lastClimateRebuild >= 5000) {
      lastClimateRebuild = now;
      terrain.buildAll();
      retro?.rebuild();
    }
    const curDay = Math.floor(sim.state.tick / DAY_TICKS);
    if (curDay !== lastDay) {
      lastDay = curDay;
      // H1: the sim-event bus diffs the sim once per day boundary and fans the
      // changes out. Nothing here consumes it yet beyond the QA probe — J1's
      // sound bus is its first real subscriber (Roadmap v5).
      simEvents.poll(sim.state);
      pixMgr.refresh(); // UI-I1: re-read sim state into open live windows.
      // U7 (spec 53): present anything raised since the last day boundary, and
      // re-evaluate the onboarding hint against the fresh state.
      presentNews();
      // P4: while the tutorial runs it drives the card; otherwise the U7
      // stateless ladder does, exactly as before.
      const step = tutorialHint(sim.state);
      if (step) onboarding.show(step);
      else onboarding.update(onboardingSnapshot());
    }

    // R1.5: at most one raycast per frame, from the latest cursor position.
    if (pendingPick) {
      picked = picker.pick(pendingPick.x, pendingPick.y, renderer.domElement, cam.camera, terrain.group);
      pendingPick = null;
      if (picked) {
        toolController.onPointerMove(picked);
        // J3 (spec 90 §4): the hover square turns red over a tile the active
        // tool cannot build on, from the same dry-run the drag preview uses.
        const valid = toolController.hoverValid(picked);
        picker.setTint(valid === false ? 'red' : 'normal');
        // U3 (spec 49 §1): with the station picker's coverage toggle on, the
        // catchment the station *would* have follows the cursor. It runs
        // through the same `plannedTiles` + `catchmentTiles` pair the built
        // overlay uses, so preview and reality cannot drift.
        if (coverageOn && stationPick && toolController.activeKind === 'station') {
          const tiles = plannedTiles(stationPick, picked.x, picked.y, (x, y) => map.tileXY(x, y));
          catchmentOverlay.show(catchmentTiles(
            { id: -1, tiles, radius: CA_TRAIN },
            map.sizeX, map.sizeY,
            (t) => map.tileX(t), (t) => map.tileY(t),
            (x, y) => map.tileXY(x, y),
          ));
        }
      }
    }

    // U4 (spec 50 §4): the vehicle-view window's follow-cam. Upstream's widget
    // is a real viewport; ours re-centres the main camera on the tracked
    // vehicle each frame, which conveys the same thing through the camera we
    // already have.
    if (followCam.active) {
      const p = vehiclePos(followCam.type, followCam.id ?? -1);
      if (p) cam.centerOn(p.x, p.y);
      else followCam.stop(); // the vehicle is gone
    }
    ticker.tick(dt / 1000); // U7: advance the status-bar news ticker
    cam.tick(dt / 1000);
    retro?.setCameraAzimuth(cam.azimuth); // V1a: keep billboards facing the current view
    // V1c: in retro tier the vehicle renderers double as collectors — they own
    // the position math, and the retro billboards ride along (spec 41 §7).
    retroVehicles.length = 0;
    const vehSink = retroOn && retro ? (v: RetroVehicle): void => { retroVehicles.push(v); } : undefined;
    trainRenderer.update(vehSink);
    roadRenderer.update(vehSink);
    shipRenderer.update(vehSink);
    aircraftRenderer.update(vehSink);
    if (retroOn && retro) retro.updateVehicles(retroVehicles);
    // V3: effect sprites (smoke/sparks/explosions) ride the retro dynamic layer.
    if (retroOn && retro) {
      const r = retro;
      effectsLayer.update(dt / 1000, (sid, ex, ey, ez) => r.pushEffect(sid, ex, ey, ez));
    }
    particleRenderer.update(dt / 1000);

    // J4 (spec 91): the LOD ladder. `lodPlanFor` owns every zoom→detail
    // decision; this block only applies one. A rebuild is a full map scan, so
    // it runs when the *plan* changes, not per frame.
    const zoom = zoomLevelFor(cam.distance);
    const plan = lodPlanFor(zoom, transparency);
    if (needsTreeRebuild(lastLodPlan, plan)) {
      if (treeRenderer.setLodBudget(plan.treesPerTile, plan.treeTrunks)) treeRenderer.rebuild();
    }
    lastLodPlan = plan;
    // J4: tier + transparency + LOD, resolved in one place (scene_visibility.ts).
    applyVisibility(sceneLayers, visibilityFor(retroOn, transparency, plan));

    // G-P5 day-night: sun direction/colour + ambient + sky + fog by time of day.
    const sky = dayNight.update(dt / 1000);
    sun.color.copy(sky.sunColor);
    sun.intensity = sky.sunIntensity;
    ambient.color.copy(sky.ambColor);
    ambient.intensity = sky.ambIntensity;
    hemi.color.copy(sky.skyHorizon);
    // G2: house window-lights + road streetlights glow as night falls.
    const night = dayNight.nightFactor;
    houseRenderer.setNight(night);
    roadRenderer.setNight(night);
    // Sun follows the camera target (crisp local shadows) along the sky direction.
    sun.position.copy(cam.target).addScaledVector(sky.sunDir, SUN_DIST);
    sun.target.position.copy(cam.target);
    sun.target.updateMatrixWorld();
    // Refresh the sky gradient + fog ≤4 Hz (cheap 2×256 canvas).
    if (now - lastSkyRefresh >= 250) {
      lastSkyRefresh = now;
      scene.background = dayNight.buildSkyTexture();
      (scene.fog as THREE.Fog).color.copy(sky.skyHorizon);
      // Seasonal tint follows the sim month.
      const month = sim.state.economy.month;
      if (month !== lastMonth) {
        lastMonth = month;
        terrain.setSeasonTint(DayNightCycle.seasonTint(month, 'terrain', seasonColor));
        treeRenderer.setSeasonTint(DayNightCycle.seasonTint(month, 'foliage', seasonColor));
      }
    }
    const r0 = performance.now();
    if (postfx.enabled) postfx.render();
    else renderer.render(scene, cam.camera);
    const renderMs = performance.now() - r0;
    pixMgr.draw();
    labels.update(cam.camera, cam.distance); // V2: name plates track the camera
    toolbar.updateStatus(fps);
    // U1: the smallmap's live view box is drawn by its own postDraw pass.

    if (perfHud.visible) {
      const info = renderer.info;
      const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      const st = sim.state;
      perfHud.update({
        fps, simMs, renderMs,
        drawCalls: info.render.drawCalls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        heapMB: heap ? Math.round(heap.usedJSHeapSize / 1048576) : null,
        instances: `${backend} · pfx ${postfx.enabled ? 'on' : 'off'} · veh ${st.trainManager.trains.size}/${st.roadVehicles.vehicles.size} · twn ${st.townManager.towns.size} · ind ${st.industryManager.industries.size}`,
      }, now);
    }

    if (!started) { started = true; veil.style.opacity = '0'; setTimeout(() => veil.remove(), 420); }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}
