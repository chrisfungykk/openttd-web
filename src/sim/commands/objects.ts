/**
 * S6 (spec 60) commands: generic objects, ship depots, convert rail, move sign.
 *
 * Four unrelated orphans small enough to share a phase — `CmdBuildObject`
 * (object_cmd.cpp:210), `CmdBuildShipDepot` (water_cmd.cpp:112),
 * `CmdConvertRail` (rail_cmd.cpp:1539) and `CmdMoveSign` (signs_cmd.cpp:106).
 */

import { registerCommand } from '../command';
import {
  ObjectType, canBuildObject, objectSpec, PR_BUILD_OBJECT_BASE,
} from '../objects';
import { convertRailArea, convertRoadArea, setRailType } from '../convert';
import { RailType } from '../rail';
import { RoadType } from '../road';
import type { GameState } from '../state';

export function registerObjectCommands(): void {
  /** Tile from either a raw `tile` or an `x`/`y` pair (the tool FSM sends x/y). */
  const tileOf = (state: GameState, p: Record<string, unknown>): number =>
    p['tile'] !== undefined
      ? Number(p['tile']) | 0
      : state.map.tileXY(Number(p['x']) | 0, Number(p['y']) | 0);

  // build_object {tile | x,y, type, view}
  registerCommand('build_object', (state, cmd) => {
    const tile = tileOf(state, cmd.payload);
    const type = Number(cmd.payload['type']) | 0;
    const view = Number(cmd.payload['view'] ?? 0) | 0;
    const r = canBuildObject({
      map: state.map,
      editor: state.editorMode,
      townCount: state.townManager.towns.size,
      basePrice: state.prices.computeBase(PR_BUILD_OBJECT_BASE),
    }, tile, type, view);
    if (!r.ok) return;
    if (!state.objects.place(state.map, type as ObjectType, tile, view)) return;
    state.spend(r.cost);
  });

  // remove_object {tile} — refused on a CannotRemove spec (object_cmd.cpp flags).
  registerCommand('remove_object', (state, cmd) => {
    const obj = state.objects.at(tileOf(state, cmd.payload));
    if (!obj) return;
    const spec = objectSpec(obj.type);
    // ObjectFlag.CannotRemove = 1 << 0.
    if (spec && (spec.flags & 1) !== 0) return;
    state.objects.remove(state.map, obj.id);
  });

  // build_ship_depot {tile, axis}
  registerCommand('build_ship_depot', (state, cmd) => {
    const tile = tileOf(state, cmd.payload);
    const axis = Number(cmd.payload['axis'] ?? 0) | 0;
    const id = state.nextDepotId;
    const r = state.water.buildShipDepot(tile, axis, id, false);
    if (!r.ok) return;
    state.water.buildShipDepot(tile, axis, id, true);
    state.nextDepotId++;
    state.spend(r.cost);
  });

  // convert_rail {from,to | x0,y0,x1,y1, type}
  registerCommand('convert_rail', (state, cmd) => {
    const p = cmd.payload;
    const from = p['from'] !== undefined
      ? Number(p['from']) | 0
      : state.map.tileXY(Number(p['x0']) | 0, Number(p['y0']) | 0);
    const to = p['to'] !== undefined
      ? Number(p['to']) | 0
      : state.map.tileXY(Number(p['x1']) | 0, Number(p['y1']) | 0);
    const toType = Number(cmd.payload['type']) | 0;
    if (toType < RailType.Rail || toType > RailType.Maglev) return;
    const r = convertRailArea({
      map: state.map,
      buildRailPrice: state.prices.get('buildRail'),
      clearRailPrice: state.prices.get('clearRail'),
      owner: 1,
      // A tile counts as occupied when a train sits on any of its tracks
      // (rail_cmd.cpp:1593 EnsureNoTrainOnTrackBits).
      occupied: (t) => {
        for (let track = 0; track < 6; track++) {
          if (state.trainManager.isOccupied(t, track)) return true;
        }
        return false;
      },
    }, from, to, toType as RailType);
    if (!r.ok) return;
    for (const t of r.tiles) setRailType(state.map, t, toType as RailType);
    state.spend(r.cost);
  });

  /**
   * K1: convert_road {from,to | x0,y0,x1,y1, rtt} — see convertRoadArea for
   * why this always validates but never actually changes a tile today (this
   * sim has no per-tile road-type field to convert, only the RTT itself).
   * Still a real command (not a stub): it walks the box, checks ownership and
   * road/tram presence, and will start converting for real once a second road
   * type exists.
   */
  registerCommand('convert_road', (state, cmd) => {
    const p = cmd.payload;
    const from = p['from'] !== undefined
      ? Number(p['from']) | 0
      : state.map.tileXY(Number(p['x0']) | 0, Number(p['y0']) | 0);
    const to = p['to'] !== undefined
      ? Number(p['to']) | 0
      : state.map.tileXY(Number(p['x1']) | 0, Number(p['y1']) | 0);
    const rtt = Number(cmd.payload['rtt'] ?? 0) === 1 ? RoadType.Tram : RoadType.Road;
    const r = convertRoadArea({
      map: state.map,
      buildRailPrice: 0, // unused by the road walk; ConvertContext is shared with convert_rail
      clearRailPrice: 0,
      owner: 1,
    }, from, to, rtt);
    if (!r.ok) return;
    state.spend(r.cost);
  });

  // move_sign {id, tile}
  registerCommand('move_sign', (state, cmd) => {
    const sign = state.signs.signs.get(Number(cmd.payload['id']) | 0);
    if (!sign) return;
    sign.tile = tileOf(state, cmd.payload);
    // Moving a sign claims it, unless we are the editor running as no company
    // (signs_cmd.cpp:120).
    if (!state.editorMode) sign.owner = 1;
  });
}
