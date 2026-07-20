/**
 * App entry — boots a Three.js canvas and a demo sim instance.
 * P0: proves the render + sim layers coexist; real terrain arrives in P1.
 */

import * as THREE from 'three';
import { Simulation, DAY_TICKS, MILLISECONDS_PER_TICK } from '../sim';

const container = document.getElementById('app');
if (!container) throw new Error('missing #app container');
const status = document.getElementById('boot-status');

// --- Renderer -------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x101418);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(6, 6, 6);
camera.lookAt(0, 0, 0);

// Placeholder ground plane + marker cube until P1 terrain lands.
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(20, 20),
  new THREE.MeshStandardMaterial({ color: 0x2d4a2b, roughness: 0.9 }),
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

const cube = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.5, metalness: 0.1 }),
);
cube.position.y = 0.5;
scene.add(cube);

scene.add(new THREE.AmbientLight(0xffffff, 0.4));
const sun = new THREE.DirectionalLight(0xffffff, 1.2);
sun.position.set(5, 10, 3);
scene.add(sun);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Sim loop -------------------------------------------------------------
// Fixed-timestep sim (27 ms/tick, upstream rate) decoupled from render rate.
const sim = new Simulation(0xdeadbeef);
let accumulator = 0;
let last = performance.now();

function frame(now: number): void {
  accumulator += now - last;
  last = now;

  while (accumulator >= MILLISECONDS_PER_TICK) {
    sim.tick();
    accumulator -= MILLISECONDS_PER_TICK;
  }

  cube.rotation.y += 0.005;
  renderer.render(scene, camera);

  if (status) {
    const day = Math.floor(sim.state.tick / DAY_TICKS);
    status.textContent = `openttd-web p0 | tick ${sim.state.tick} (day ${day}) | hash ${sim.hash()}`;
  }

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
