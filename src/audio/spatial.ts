/**
 * J1: positional pan + distance attenuation for a sound relative to the camera.
 * Pure trig on plain numbers (no three.js import, no AudioContext) so it is
 * testable without either — test/app/audio_j1.test.ts exercises it directly.
 *
 * Upstream plays sound through whichever on-screen viewport contains the tile,
 * panning by the tile's horizontal position within it and scaling volume by
 * that viewport's zoom level (sound.cpp:194-223, `_vol_factor_by_zoom` at :124).
 * That model is a fixed top-down viewport with virtual (pixel) coordinates; our
 * camera is a free-orbiting 3D one (render/camera.ts `OrbitIsoCamera`), so there
 * is no "viewport rect" to test containment against or project into. This is our
 * own adaptation, not a port: rotate the world-space offset from listener to
 * source into camera space by the orbit azimuth to get a left/right component
 * for pan, and fall back to plain 3D distance (in tiles) for attenuation in
 * place of the zoom-level table.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface PositionalAudio {
  /** -1 (left) .. 1 (right), 0 = centered. */
  pan: number;
  /** 0 (inaudible) .. 1 (full volume before the effects-volume setting). */
  gain: number;
}

/** Tiles from the camera beyond which a sound is inaudible. */
export const MAX_AUDIBLE_DISTANCE = 48;

/** Tiles either side of dead-center that reach full left/right pan. */
export const PAN_SPREAD = 24;

/**
 * Pan + attenuation for a sound at `source`, heard from `listener` looking at
 * `azimuthRad` (`OrbitIsoCamera.azimuth`, radians, matching the position
 * formula at render/camera.ts:299-303: `x = target.x + distance*sin(az)`,
 * `z = target.z + distance*cos(az)`).
 */
export function computePositional(listener: Vec3, azimuthRad: number, source: Vec3): PositionalAudio {
  const dx = source.x - listener.x;
  const dy = source.y - listener.y;
  const dz = source.z - listener.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist >= MAX_AUDIBLE_DISTANCE) return { pan: 0, gain: 0 };

  // Camera-relative "right" axis, derived from the position formula above: at
  // azimuth 0 the camera sits on +Z looking toward -Z, where world +X is to its
  // right, i.e. right = (cos(az), -sin(az)) in the XZ plane.
  const sinA = Math.sin(azimuthRad);
  const cosA = Math.cos(azimuthRad);
  const right = dx * cosA - dz * sinA;
  const pan = Math.max(-1, Math.min(1, right / PAN_SPREAD));

  const gain = Math.max(0, 1 - dist / MAX_AUDIBLE_DISTANCE);
  return { pan, gain };
}
