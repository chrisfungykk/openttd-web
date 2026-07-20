/**
 * Orbit camera with isometric lock preset.
 *
 * Free mode: drag-rotate (right mouse), pan (left drag / WASD / arrows),
 * wheel zoom. Iso lock: classic OpenTTD 45° reading — azimuth snapped to
 * 45° + fixed elevation; pan/zoom stay live, rotation disabled.
 * Toggle with the I key.
 */

import * as THREE from 'three';

const ISO_AZIMUTH = Math.PI / 4;
const ISO_POLAR = Math.atan(Math.SQRT2); // ~54.7° from vertical — classic iso

export class OrbitIsoCamera {
  readonly camera: THREE.PerspectiveCamera;
  target = new THREE.Vector3();
  distance = 60;
  azimuth = ISO_AZIMUTH;
  polar = ISO_POLAR;
  isoLocked = true;

  private minDistance = 10;
  private maxDistance = 3000;
  private keys = new Set<string>();
  private dragging: 'rotate' | 'pan' | null = null;
  private lastX = 0;
  private lastY = 0;

  constructor(aspect: number, private dom: HTMLElement) {
    this.camera = new THREE.PerspectiveCamera(45, aspect, 0.5, 6000);
    this.attach();
    this.update();
  }

  centerOn(x: number, z: number, distance?: number): void {
    this.target.set(x, 0, z);
    if (distance !== undefined) this.distance = distance;
    this.update();
  }

  toggleIso(): void {
    this.isoLocked = !this.isoLocked;
    if (this.isoLocked) {
      this.azimuth = ISO_AZIMUTH;
      this.polar = ISO_POLAR;
    }
    this.update();
  }

  private attach(): void {
    const el = this.dom;
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('mousedown', (e) => {
      this.dragging = e.button === 2 ? 'rotate' : 'pan';
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    });
    window.addEventListener('mouseup', () => (this.dragging = null));
    window.addEventListener('mousemove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;

      if (this.dragging === 'rotate' && !this.isoLocked) {
        this.azimuth -= dx * 0.005;
        this.polar = Math.min(Math.max(this.polar - dy * 0.005, 0.15), Math.PI / 2 - 0.05);
      } else if (this.dragging === 'pan') {
        this.panScreen(-dx, -dy);
      }
      this.update();
    });
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = Math.pow(1.0015, e.deltaY);
        this.distance = Math.min(Math.max(this.distance * factor, this.minDistance), this.maxDistance);
        this.update();
      },
      { passive: false },
    );
    window.addEventListener('keydown', (e) => {
      if (e.key === 'i' || e.key === 'I') this.toggleIso();
      this.keys.add(e.key.toLowerCase());
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
  }

  /** Pan in screen space, scaled by zoom distance. */
  private panScreen(dx: number, dy: number): void {
    const scale = this.distance * 0.0015;
    const forward = new THREE.Vector3(
      -Math.sin(this.azimuth),
      0,
      -Math.cos(this.azimuth),
    );
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    this.target.addScaledVector(right, dx * scale);
    this.target.addScaledVector(forward, -dy * scale);
  }

  /** Per-frame: keyboard pan + write camera transform. */
  tick(dt: number): void {
    const speed = this.distance * 0.9 * dt;
    let mx = 0;
    let my = 0;
    if (this.keys.has('w') || this.keys.has('arrowup')) my -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) my += 1;
    if (this.keys.has('a') || this.keys.has('arrowleft')) mx -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) mx += 1;
    if (mx !== 0 || my !== 0) {
      this.panScreen((mx * speed) / (this.distance * 0.0015) * 0.016, (my * speed) / (this.distance * 0.0015) * 0.016);
      this.update();
    }
  }

  update(): void {
    const sinP = Math.sin(this.polar);
    this.camera.position.set(
      this.target.x + this.distance * sinP * Math.sin(this.azimuth),
      this.target.y + this.distance * Math.cos(this.polar),
      this.target.z + this.distance * sinP * Math.cos(this.azimuth),
    );
    this.camera.lookAt(this.target);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
