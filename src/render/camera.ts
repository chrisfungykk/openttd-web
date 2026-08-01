/**
 * Orbit camera with an isometric-lock preset (C1).
 *
 * Free orbit: drag-rotate (middle mouse, right mouse, or Ctrl+left), pan
 * (plain left drag / WASD / arrows), wheel zoom. Iso lock: the classic OpenTTD
 * 45° reading — azimuth snapped to 45° + the fixed iso elevation; pan/zoom stay
 * live. `I` toggles iso lock; `Q`/`E` snap-rotate the view by 90° steps (eased);
 * zoom, pan and pitch are all bounded so the camera can never leave the map or
 * dip below the ground. See docs/DESIGN_SPEC.md (Camera).
 */

import * as THREE from 'three/webgpu';
import { GestureTracker } from '../ui/gestures';

const ISO_AZIMUTH = Math.PI / 4;
const ISO_POLAR = Math.atan(Math.SQRT2); // ~54.7° from vertical — classic iso
const SNAP_STEP = Math.PI / 2; // 90° rotation steps
const PITCH_MIN = 0.15;
const PITCH_MAX = Math.PI / 2 - 0.05; // never looks up from under the map

/**
 * Nearest azimuth on the iso 90° grid (`ISO_AZIMUTH + k·π/2`) strictly in the
 * given direction (`+1` CW / `-1` CCW). Pure — unit-tested independently of the
 * camera. Stable across the 2π wrap: always advances exactly one grid step from
 * an exact reading, and snaps a mid-drag angle to the next grid point.
 */
export function nearestSnapAzimuth(current: number, dir: 1 | -1): number {
  const rel = (current - ISO_AZIMUTH) / SNAP_STEP;
  const k = dir > 0 ? Math.floor(rel + 1e-9) + 1 : Math.ceil(rel - 1e-9) - 1;
  return ISO_AZIMUTH + k * SNAP_STEP;
}

/**
 * Zoom-to-cursor target glide (G-P5). Pure — moves the pan target from
 * (tx,tz) a fraction `amt` (0..1) toward the ground point (hx,hz) under the
 * cursor so that point stays fixed on screen while zooming in. `amt = 0` ⇒ no
 * move (zooming out); larger ⇒ closer to the cursor.
 */
export function computeZoomShift(tx: number, tz: number, hx: number, hz: number, amt: number): [number, number] {
  const a = Math.min(Math.max(amt, 0), 1);
  return [tx + (hx - tx) * a, tz + (hz - tz) * a];
}

export class OrbitIsoCamera {
  readonly camera: THREE.PerspectiveCamera;
  target = new THREE.Vector3();
  distance = 60;
  azimuth = ISO_AZIMUTH;
  /** Eased target for `azimuth` — snap-rotation glides toward it in `tick()`. */
  azimuthTarget = ISO_AZIMUTH;
  polar = ISO_POLAR;
  isoLocked = true;

  private minDistance = 10;
  private maxDistance = 3000;
  private maxX = Infinity;
  private maxZ = Infinity;
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private keys = new Set<string>();
  private dragging: 'rotate' | 'pan' | null = null;
  /** U8 (spec 54 §2): the pointer-contact state machine behind pan + pinch. */
  private gestures = new GestureTracker();
  /** Camera distance when the current pinch began (the scale's baseline). */
  private pinchStartDistance = 60;
  /** When false, plain left-drag does not pan (a build tool owns left-drag). */
  panEnabled = true;
  /**
   * U2: when false the camera ignores keyboard input entirely — set while the
   * command palette owns the keyboard (spec 48 §4), so typing "wasd" in the
   * search box does not also pan the map.
   */
  keyboardEnabled = true;
  private lastX = 0;
  private lastY = 0;

  constructor(aspect: number, private dom: HTMLElement) {
    this.camera = new THREE.PerspectiveCamera(45, aspect, 0.5, 6000);
    this.attach();
    this.update();
  }

  /**
   * Bound zoom distance to `[minD, maxD]` and pan target to `[0, maxX]×[0, maxZ]`
   * (map extent). Re-clamps the current pose so nothing starts out of bounds.
   */
  setLimits(minD: number, maxD: number, maxX: number, maxZ: number): void {
    this.minDistance = minD;
    this.maxDistance = maxD;
    this.maxX = maxX;
    this.maxZ = maxZ;
    this.distance = Math.min(Math.max(this.distance, minD), maxD);
    this.clampTarget();
    this.update();
  }

  centerOn(x: number, z: number, distance?: number): void {
    this.target.set(x, 0, z);
    if (distance !== undefined) {
      this.distance = Math.min(Math.max(distance, this.minDistance), this.maxDistance);
    }
    this.clampTarget();
    this.update();
  }

  /**
   * U2: one discrete zoom step — `-1` in, `+1` out (the sign matches a wheel
   * `deltaY`, and the factor is the wheel's own for a ~1.5× step). Upstream's
   * `zoomin`/`zoomout` hotkeys move one `ZoomLevel`; our camera is continuous,
   * so a step is a fixed distance ratio instead.
   */
  zoomStep(dir: 1 | -1): void {
    const factor = dir > 0 ? 1.5 : 1 / 1.5;
    this.distance = Math.min(
      Math.max(this.distance * factor, this.minDistance),
      this.maxDistance,
    );
    this.update();
  }

  /** Snap-rotate the view 90° (`+1` CW / `-1` CCW); eased toward the iso grid. */
  snapRotate(dir: 1 | -1): void {
    this.azimuthTarget = nearestSnapAzimuth(this.azimuth, dir);
  }

  toggleIso(): void {
    this.isoLocked = !this.isoLocked;
    if (this.isoLocked) {
      this.azimuth = ISO_AZIMUTH;
      this.azimuthTarget = ISO_AZIMUTH;
      this.polar = ISO_POLAR;
    }
    this.update();
  }

  private clampTarget(): void {
    this.target.x = Math.min(Math.max(this.target.x, 0), this.maxX);
    this.target.z = Math.min(Math.max(this.target.z, 0), this.maxZ);
  }

  private attach(): void {
    const el = this.dom;
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    // U8 (spec 54 §1): one Pointer Events path for mouse, touch and pen. It
    // *replaces* the old mouse listeners rather than running beside them —
    // browsers synthesise mouse events from touches, so keeping both would
    // handle every touch twice.
    el.addEventListener('pointerdown', (e) => {
      // Middle / right / Ctrl+left → orbit; plain left (or any touch) → pan.
      const rotate = e.button === 1 || e.button === 2 || (e.button === 0 && e.ctrlKey);
      if (e.button === 1) e.preventDefault(); // kill Windows middle-click autoscroll
      const phase = this.gestures.down({ id: e.pointerId, x: e.clientX, y: e.clientY },
        performance.now());
      if (phase === 'pinch') {
        // Two contacts: the pinch owns the camera until one lifts.
        this.dragging = null;
        this.pinchStartDistance = this.distance;
        return;
      }
      if (rotate) {
        this.dragging = 'rotate';
        this.isoLocked = false; // any manual orbit leaves iso lock
      } else if (this.panEnabled) {
        this.dragging = 'pan';
      }
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    });
    const endPointer = (e: PointerEvent): void => {
      const r = this.gestures.up(e.pointerId, performance.now());
      if (r.phase === 'drag') {
        // A pinch just became a one-finger drag; re-arm panning from the
        // surviving contact (the tracker has already re-based its origin).
        this.dragging = this.panEnabled ? 'pan' : null;
      } else if (r.phase === 'idle') {
        this.dragging = null;
      }
    };
    window.addEventListener('pointerup', endPointer);
    window.addEventListener('pointercancel', endPointer);
    window.addEventListener('pointermove', (e) => {
      if (this.gestures.count === 0) return;
      const g = this.gestures.move({ id: e.pointerId, x: e.clientX, y: e.clientY });

      if (g.phase === 'pinch') {
        // Fingers apart (scale > 1) zooms *in*, so the distance divides.
        if (g.scale !== 1) {
          this.distance = Math.min(
            Math.max(this.pinchStartDistance / g.scale, this.minDistance),
            this.maxDistance,
          );
        }
        // The midpoint drifting moves the view as it zooms.
        if (this.panEnabled) this.panScreen(-g.dx, -g.dy);
        this.update();
        return;
      }

      if (!this.dragging) return;
      const dx = g.dx;
      const dy = g.dy;
      this.lastX = e.clientX;
      this.lastY = e.clientY;

      if (this.dragging === 'rotate') {
        this.azimuth -= dx * 0.005;
        this.azimuthTarget = this.azimuth; // keep the eased target synced with the drag
        this.polar = Math.min(Math.max(this.polar - dy * 0.005, PITCH_MIN), PITCH_MAX);
      } else if (this.dragging === 'pan') {
        this.panScreen(-dx, -dy);
      }
      this.update();
    });
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const oldDist = this.distance;
        const factor = Math.pow(1.0015, e.deltaY);
        this.distance = Math.min(Math.max(this.distance * factor, this.minDistance), this.maxDistance);
        // G-P5 zoom-to-cursor: when zooming in, glide the target toward the
        // ground point under the cursor so it stays fixed on screen.
        if (e.deltaY < 0) {
          const rect = el.getBoundingClientRect();
          const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          const hit = this.groundHit(ndcX, ndcY);
          if (hit) {
            const amt = 1 - this.distance / oldDist; // >0 while zooming in
            const [nx, nz] = computeZoomShift(this.target.x, this.target.z, hit.x, hit.z, amt);
            this.target.x = Math.min(Math.max(nx, 0), this.maxX);
            this.target.z = Math.min(Math.max(nz, 0), this.maxZ);
          }
        }
        this.update();
      },
      { passive: false },
    );
    // U2: `I`/`Q`/`E` used to be handled here as well as by the app; they are
    // now registry commands (spec 48 §5) that call the methods above, so this
    // listener only tracks the held keys the WASD/arrow pan reads each frame.
    window.addEventListener('keydown', (e) => {
      if (!this.keyboardEnabled) return;
      this.keys.add(e.key.toLowerCase());
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
  }

  /** Ground-plane (y = target.y) intersection of the ray through an NDC point. */
  private groundHit(ndcX: number, ndcY: number): THREE.Vector3 | null {
    this.ndc.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const ray = this.raycaster.ray;
    if (Math.abs(ray.direction.y) < 1e-5) return null;
    const t = (this.target.y - ray.origin.y) / ray.direction.y;
    if (t <= 0) return null;
    return ray.origin.clone().addScaledVector(ray.direction, t);
  }

  /** Pan in screen space, scaled by zoom distance; clamped to the map extent. */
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
    this.clampTarget();
  }

  /** Per-frame: ease snap-rotation, keyboard pan, write camera transform. */
  tick(dt: number): void {
    // Ease azimuth toward the snap target — ~200 ms exponential, dt-based.
    const da = this.azimuthTarget - this.azimuth;
    if (Math.abs(da) > 1e-4) {
      this.azimuth += da * (1 - Math.exp(-dt / 0.2));
      this.update();
    } else if (this.azimuth !== this.azimuthTarget) {
      this.azimuth = this.azimuthTarget;
      this.update();
    }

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
    this.polar = Math.min(Math.max(this.polar, PITCH_MIN), PITCH_MAX); // enforced on all paths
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
