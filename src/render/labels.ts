/**
 * V2 (spec 43): world→screen projection + label-source builders for the
 * in-world label overlay. Pure math + sim reads only — the DOM layer lives in
 * `src/ui/labels_overlay.ts`.
 *
 * Upstream behaviour reference: viewport.cpp ViewportAddTownNames/AddStation/
 * AddSigns/AddWaypoints (which entities get name plates, anchored where);
 * we render HTML overlay labels instead of blitter text (Roadmap v4 V2).
 */

import type * as THREE from 'three/webgpu';
import type { GameState } from '../sim/state';
import { HEIGHT_STEP } from './terrain';

export interface ScreenPoint {
  sx: number;
  sy: number;
  visible: boolean;
}

/**
 * World position → CSS pixel position. `visible` is false behind the camera
 * (NDC w<=0 → z>1) or far outside the viewport (margin lets a label whose
 * anchor is just off-screen still show its edge).
 */
export function projectToScreen(
  camera: THREE.PerspectiveCamera,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  margin = 80,
): ScreenPoint {
  // Inline vec4 transform (avoids allocating THREE.Vector3 per label per frame).
  const e = camera.matrixWorldInverse.elements;
  const p = camera.projectionMatrix.elements;
  // view = MVI * world
  const vx = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!;
  const vy = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
  const vz = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
  // clip = P * view
  const cx = p[0]! * vx + p[4]! * vy + p[8]! * vz + p[12]!;
  const cy = p[1]! * vx + p[5]! * vy + p[9]! * vz + p[13]!;
  const cw = p[3]! * vx + p[7]! * vy + p[11]! * vz + p[15]!;
  if (cw <= 0) return { sx: 0, sy: 0, visible: false };
  const ndcX = cx / cw;
  const ndcY = cy / cw;
  const sx = (ndcX + 1) / 2 * width;
  const sy = (1 - ndcY) / 2 * height;
  const visible = sx >= -margin && sx <= width + margin && sy >= -margin && sy <= height + margin;
  return { sx, sy, visible };
}

export type LabelKind = 'town' | 'station' | 'waypoint' | 'sign';

export interface WorldLabel {
  /** Stable identity for DOM pooling, e.g. `town:3`. */
  key: string;
  kind: LabelKind;
  text: string;
  x: number;
  y: number;
  z: number;
}

/**
 * All current name plates from sim state. Anchors follow upstream: town `xy`
 * tile (label "name (pop)"), station north-most platform tile (`signTile`),
 * waypoint/buoy tile, sign tile.
 */
export function collectLabels(state: GameState): WorldLabel[] {
  const map = state.map;
  const out: WorldLabel[] = [];
  const anchor = (tile: number): [number, number, number] => [
    map.tileX(tile) + 0.5,
    map.tileSlope(tile).minH * HEIGHT_STEP + 0.4,
    map.tileY(tile) + 0.5,
  ];
  for (const t of state.townManager.towns.values()) {
    const [x, y, z] = anchor(t.xy);
    out.push({ key: `town:${t.id}`, kind: 'town', text: `${t.name} (${t.population})`, x, y, z });
  }
  for (const st of state.stationManager.stations.values()) {
    const [x, y, z] = anchor(st.signTile);
    out.push({ key: `station:${st.id}`, kind: 'station', text: `Station #${st.id}`, x, y, z });
  }
  for (const wp of state.stationManager.waypoints.values()) {
    const [x, y, z] = anchor(wp.tile);
    const name = wp.kind === 'buoy' ? `Buoy #${wp.id}` : `Waypoint #${wp.id}`;
    out.push({ key: `wp:${wp.id}`, kind: 'waypoint', text: name, x, y, z });
  }
  for (const sg of state.signs.signs.values()) {
    const [x, y, z] = anchor(sg.tile);
    out.push({ key: `sign:${sg.id}`, kind: 'sign', text: sg.text, x, y, z });
  }
  return out;
}
