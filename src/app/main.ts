/**
 * App entry — P1: generated TGP world rendered as chunked 3D terrain,
 * orbit/iso camera, tile picking. Sim ticks at upstream fixed rate.
 */

import * as THREE from 'three';
import { Simulation, DAY_TICKS, MILLISECONDS_PER_TICK, GameMap, TgpGenerator, DEFAULT_TGP } from '../sim';
import { Randomizer } from '../sim/random';
import { TerrainRenderer } from '../render/terrain';
import { OrbitIsoCamera } from '../render/camera';
import { TilePicker } from '../render/picking';

const container = document.getElementById('app');
if (!container) throw new Error('missing #app container');
const status = document.getElementById('boot-status');

// --- World generation -----------------------------------------------------
const params = new URLSearchParams(location.search);
const mapSize = Number(params.get('size') ?? 256);
const seed = Number(params.get('seed') ?? 0x1234567) >>> 0;

const map = new GameMap(mapSize, mapSize);
{
  const genRng = new Randomizer();
  genRng.setSeed(seed);
  const t0 = performance.now();
  new TgpGenerator(map, { ...DEFAULT_TGP, seed }, genRng).generate();
  console.log(`worldgen ${mapSize}² seed ${seed.toString(16)}: ${(performance.now() - t0).toFixed(0)} ms`);
}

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

scene.add(new THREE.AmbientLight(0xdfeaff, 0.55));
const sun = new THREE.DirectionalLight(0xfff4e0, 1.6);
sun.position.set(1, 1.6, 0.7).multiplyScalar(mapSize);
scene.add(sun);

const cam = new OrbitIsoCamera(window.innerWidth / window.innerHeight, renderer.domElement);
cam.centerOn(mapSize / 2, mapSize / 2, mapSize * 0.55);

const picker = new TilePicker(map);
scene.add(picker.highlight);
let picked: { x: number; y: number } | null = null;
renderer.domElement.addEventListener('mousemove', (e) => {
  picked = picker.pick(e.clientX, e.clientY, renderer.domElement, cam.camera, terrain.group);
});

window.addEventListener('resize', () => {
  cam.setAspect(window.innerWidth / window.innerHeight);
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Sim + render loop ----------------------------------------------------
const sim = new Simulation(seed);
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

  cam.tick(dt / 1000);
  renderer.render(scene, cam.camera);

  if (status) {
    const day = Math.floor(sim.state.tick / DAY_TICKS);
    const tileInfo = picked
      ? ` | tile ${picked.x},${picked.y} h${map.height[map.tileXY(picked.x, picked.y)]}`
      : '';
    status.textContent =
      `openttd-web p1 | ${mapSize}² seed ${seed.toString(16)} | day ${day} | ` +
      `${fps} fps | ${cam.isoLocked ? 'iso' : 'orbit'} (I toggles)${tileInfo}`;
  }

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
