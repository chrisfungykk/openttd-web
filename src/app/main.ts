/**
 * App entry — P1: generated TGP world rendered as chunked 3D terrain,
 * orbit/iso camera, tile picking. Sim ticks at upstream fixed rate.
 */

import * as THREE from 'three';
import { Simulation, DAY_TICKS, MILLISECONDS_PER_TICK } from '../sim';
import { TerrainRenderer } from '../render/terrain';
import { TreeRenderer } from '../render/trees';
import { RailRenderer } from '../render/rail';
import { TrainRenderer } from '../render/trains';
import { RoadRenderer } from '../render/road';
import { HouseRenderer } from '../render/houses';
import { Toolbar } from '../ui/toolbar';
import { OrbitIsoCamera } from '../render/camera';
import { TilePicker } from '../render/picking';
import { registerServiceWorker } from './pwa';

registerServiceWorker();

const container = document.getElementById('app');
if (!container) throw new Error('missing #app container');
const status = document.getElementById('boot-status');

// --- World generation -----------------------------------------------------
const params = new URLSearchParams(location.search);
const mapSize = Number(params.get('size') ?? 256);
const seed = Number(params.get('seed') ?? 0x1234567) >>> 0;

const sim = new Simulation(seed, { mapSizeX: mapSize, mapSizeY: mapSize });
// Debug/QA access
(window as unknown as Record<string, unknown>)['sim'] = sim;
{
  const t0 = performance.now();
  sim.generateWorld();
  console.log(`worldgen ${mapSize}² seed ${seed.toString(16)}: ${(performance.now() - t0).toFixed(0)} ms`);
}
const map = sim.state.map;

// --- Renderer -------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87a7c4);
scene.fog = new THREE.Fog(0x87a7c4, mapSize * 1.2, mapSize * 4);

const terrain = new TerrainRenderer(map);
scene.add(terrain.group);

const treeRenderer = new TreeRenderer(map);
scene.add(treeRenderer.group);
// Trees change from growth/spread — refresh instances once per game day
let lastTreeRefreshDay = 0;

const railRenderer = new RailRenderer(map);
scene.add(railRenderer.group);

const trainRenderer = new TrainRenderer(map, sim.state.trainManager);
scene.add(trainRenderer.group);

const roadRenderer = new RoadRenderer(map, sim.state.roadVehicles);
scene.add(roadRenderer.group);

const houseRenderer = new HouseRenderer(map);
scene.add(houseRenderer.group);
// Towns generated post-terrain: found a few + render
{
  const founded = sim.state.townManager.generateTowns(Math.max(2, mapSize >> 6));
  const inds = sim.state.industryManager.generate(Math.max(4, mapSize >> 5));
  console.log(`towns founded: ${founded}, industries: ${inds}`);
  houseRenderer.rebuild();
  roadRenderer.rebuild();
}

const toolbar = new Toolbar(container, sim);

// Save/load hotkeys: Ctrl+S download save, file drop to load
import('../sim/save').then(({ saveGame }) => {
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.key === 's') {
      e.preventDefault();
      const bytes = saveGame(sim);
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/octet-stream' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `openttd-web-${Date.now()}.sav.gz`;
      a.click();
      URL.revokeObjectURL(a.href);
    }
  });
});

// Demo line: press 5 to build depots+track and run a train (first flat row found)
let demoDepots: { d1: number; d2: number } | null = null;
window.addEventListener('keydown', (e) => {
  if (e.key !== '5') return;
  if (!demoDepots) {
    // find a flat 14-tile row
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
        demoDepots = { d1, d2 };
        pendingRebuilds.push({ x: x + 6, y });
        break outer;
      }
    }
  }
});

scene.add(new THREE.AmbientLight(0xdfeaff, 0.55));
const sun = new THREE.DirectionalLight(0xfff4e0, 1.6);
sun.position.set(1, 1.6, 0.7).multiplyScalar(mapSize);
scene.add(sun);

const cam = new OrbitIsoCamera(window.innerWidth / window.innerHeight, renderer.domElement);
cam.centerOn(mapSize / 2, mapSize / 2, mapSize * 0.55);
// Aim at terrain surface, not sea level, so close zoom stays above ground
cam.target.y = map.tileHeight(map.tileXY(mapSize >> 1, mapSize >> 1)) * 0.5;
cam.update();

const picker = new TilePicker(map);
scene.add(picker.highlight);
let picked: { x: number; y: number } | null = null;
renderer.domElement.addEventListener('mousemove', (e) => {
  picked = picker.pick(e.clientX, e.clientY, renderer.domElement, cam.camera, terrain.group);
});

// --- Terraform tools: T raise, G lower, B plant tree, X clear ------------
// Rebuilds are queued and flushed after sim ticks run (commands execute
// on tick, not on submit).
const pendingRebuilds: Array<{ x: number; y: number }> = [];
import('../sim/map').then(({ Slope }) => {
  window.addEventListener('keydown', (e) => {
    if (!picked) return;
    const tile = map.tileXY(picked.x, picked.y);
    const k = e.key.toLowerCase();
    if (k === 't' || k === 'g') {
      sim.commands.submit({
        tick: sim.state.tick,
        type: 'terraform',
        payload: { tile, slope: Slope.N | Slope.W | Slope.E | Slope.S, up: k === 't' ? 1 : 0 },
      });
    } else if (k === 'b') {
      sim.commands.submit({ tick: sim.state.tick, type: 'plant_tree', payload: { tile } });
    } else if (k === 'x') {
      sim.commands.submit({ tick: sim.state.tick, type: 'clear_land', payload: { tile } });
    } else if (k === '1') {
      sim.commands.submit({ tick: sim.state.tick, type: 'build_rail', payload: { tile, railtype: 0, track: 0 } });
    } else if (k === '2') {
      sim.commands.submit({ tick: sim.state.tick, type: 'build_rail', payload: { tile, railtype: 0, track: 1 } });
    } else if (k === '3') {
      sim.commands.submit({ tick: sim.state.tick, type: 'build_rail_depot', payload: { tile, railtype: 0, dir: 2 } });
    } else if (k === '4') {
      sim.commands.submit({ tick: sim.state.tick, type: 'remove_rail', payload: { tile, track: 0 } });
    } else {
      return;
    }
    pendingRebuilds.push({ ...picked });
  });
});

window.addEventListener('resize', () => {
  cam.setAspect(window.innerWidth / window.innerHeight);
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Sim + render loop ----------------------------------------------------
let accumulator = 0;
let last = performance.now();
let frames = 0;
let fpsTime = 0;
let fps = 0;

function frame(now: number): void {
  const dt = now - last;
  accumulator += dt;
  last = now;

  frames++;
  fpsTime += dt;
  if (fpsTime >= 1000) {
    fps = Math.round((frames * 1000) / fpsTime);
    frames = 0;
    fpsTime = 0;
  }

  while (accumulator >= MILLISECONDS_PER_TICK) {
    sim.tick();
    accumulator -= MILLISECONDS_PER_TICK;
  }

  // Flush terrain rebuilds for tiles changed by executed commands
  if (pendingRebuilds.length > 0) {
    while (pendingRebuilds.length > 0) {
      const p = pendingRebuilds.pop()!;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const cx = p.x + dx * 8;
          const cy = p.y + dy * 8;
          if (map.isValidXY(cx, cy)) terrain.rebuildChunkAt(cx, cy);
        }
      }
    }
    treeRenderer.rebuild();
    railRenderer.rebuild();
    roadRenderer.rebuild();
  }

  // Periodic tree/town refresh (growth/spread)
  const curDay = Math.floor(sim.state.tick / DAY_TICKS);
  if (curDay !== lastTreeRefreshDay) {
    lastTreeRefreshDay = curDay;
    treeRenderer.rebuild();
    houseRenderer.rebuild();
    roadRenderer.rebuild();
    toolbar.refresh();
  }

  cam.tick(dt / 1000);
  trainRenderer.update();
  roadRenderer.update();
  renderer.render(scene, cam.camera);

  if (status) {
    const day = Math.floor(sim.state.tick / DAY_TICKS);
    const tileInfo = picked
      ? ` | tile ${picked.x},${picked.y} h${map.height[map.tileXY(picked.x, picked.y)]}`
      : '';
    status.textContent =
      `openttd-web p2 | ${mapSize}² seed ${seed.toString(16)} | day ${day} | £${sim.state.money} | ` +
      `${fps} fps | ${cam.isoLocked ? 'iso' : 'orbit'} (I toggles)${tileInfo}`;
  }

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
