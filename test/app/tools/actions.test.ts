/**
 * Tool action registry — command-payload oracles (pure; no sim needed).
 * Guards the exact commands the FSM submits for each build tool.
 * Spec docs/spec/31-build-tools.md §3.
 */
import { describe, it, expect } from 'vitest';
import { TOOL_ACTIONS } from '../../../src/app/tools/actions';

const toTile = (x: number, y: number): number => y * 100 + x;

describe('TOOL_ACTIONS command payloads', () => {
  it('rail drag → build_rail_line (start/end via toTile)', () => {
    expect(TOOL_ACTIONS.rail!.rectCommand!(3, 5, 7, 5, { track: 2 }, toTile)).toEqual({
      type: 'build_rail_line',
      // R2 (spec 101 §5.1): `auto` carries the autorail flag. Off here, so the
      // selected track piece stands — which is the behaviour that shipped.
      payload: { start: 503, end: 507, track: 2, auto: 0 },
    });
  });

  it('autorail drag sets the flag the line command reads', () => {
    expect(TOOL_ACTIONS.rail!.rectCommand!(3, 5, 7, 5, { track: 2, auto: 1 }, toTile)).toEqual({
      type: 'build_rail_line',
      payload: { start: 503, end: 507, track: 2, auto: 1 },
    });
  });

  it('convert_road drag → convert_road over the box (R2, spec 101 §5.2)', () => {
    expect(TOOL_ACTIONS.convert_road!.rectCommand!(3, 5, 7, 9, { rtt: 1 }, toTile)).toEqual({
      type: 'convert_road',
      payload: { x0: 3, y0: 5, x1: 7, y1: 9, rtt: 1 },
    });
  });

  it('aqueduct drag → build_aqueduct between the ramps (R2, spec 101 §5.3)', () => {
    expect(TOOL_ACTIONS.aqueduct!.rectCommand!(3, 5, 7, 5, {}, toTile)).toEqual({
      type: 'build_aqueduct',
      payload: { start: 503, end: 507 },
    });
  });

  it('rail_remove drag → remove_rail_line', () => {
    expect(TOOL_ACTIONS.rail_remove!.rectCommand!(3, 5, 7, 5, {}, toTile)).toEqual({
      type: 'remove_rail_line',
      payload: { start: 503, end: 507 },
    });
  });

  it('rail_depot → build_rail_depot with dir', () => {
    expect(TOOL_ACTIONS.rail_depot!.command!(7, { dir: 2 })).toEqual({
      type: 'build_rail_depot',
      payload: { tile: 7, railtype: 0, dir: 2 },
    });
  });

  it('signal drag → build_signal_line with sigtype + oneway + spacing', () => {
    expect(
      TOOL_ACTIONS.signal!.rectCommand!(3, 5, 7, 5, { sigtype: 1, oneway: 1, spacing: 2 }, toTile),
    ).toEqual({
      type: 'build_signal_line',
      payload: { start: 503, end: 507, sigtype: 1, oneway: 1, spacing: 2 },
    });
  });

  it('station rectCommand → build_station at the origin grid coords', () => {
    expect(
      TOOL_ACTIONS.station!.rectCommand!(5, 7, 5, 7, { axis: 1, platforms: 2, length: 4 }, () => 0),
    ).toEqual({
      type: 'build_station',
      payload: { x: 5, y: 7, axis: 1, platforms: 2, length: 4, railtype: 0 },
    });
  });

  it('bridge rectCommand converts endpoints via toTile', () => {
    const toTile = (x: number, y: number): number => y * 100 + x;
    expect(TOOL_ACTIONS.bridge!.rectCommand!(1, 1, 4, 1, {}, toTile)).toEqual({
      type: 'build_bridge',
      payload: { start: 101, end: 104, bridgeType: 0, railtype: 0 },
    });
  });

  it('tunnel → build_tunnel single tile', () => {
    expect(TOOL_ACTIONS.tunnel!.command!(88, {})).toEqual({
      type: 'build_tunnel',
      payload: { tile: 88, railtype: 0 },
    });
  });

  it('terraform up flag defaults to raise', () => {
    expect(TOOL_ACTIONS.terraform!.command!(3, { up: 0 })).toMatchObject({
      type: 'terraform',
      payload: { tile: 3, up: 0 },
    });
  });

  it('road drag → build_long_road', () => {
    expect(TOOL_ACTIONS.road!.rectCommand!(2, 4, 6, 4, {}, toTile)).toEqual({
      type: 'build_long_road',
      payload: { start: 402, end: 406 },
    });
  });

  it('tram drag → build_long_road with tram flag', () => {
    expect(TOOL_ACTIONS.tram!.rectCommand!(2, 4, 6, 4, {}, toTile)).toEqual({
      type: 'build_long_road',
      payload: { start: 402, end: 406, tram: 1 },
    });
  });

  it('road_depot → build_road_depot with dir', () => {
    expect(TOOL_ACTIONS.road_depot!.command!(6, { dir: 3 })).toEqual({
      type: 'build_road_depot',
      payload: { tile: 6, dir: 3 },
    });
  });

  it('bay_stop → build_bay_stop with truck + dir', () => {
    expect(TOOL_ACTIONS.bay_stop!.command!(2, { truck: 1, dir: 2 })).toEqual({
      type: 'build_bay_stop',
      payload: { tile: 2, truck: 1, dir: 2 },
    });
  });

  it('canal / lock / dock payloads', () => {
    expect(TOOL_ACTIONS.canal!.command!(1, {})).toEqual({ type: 'build_canal', payload: { tile: 1 } });
    expect(TOOL_ACTIONS.lock!.command!(1, { dir: 2 })).toEqual({
      type: 'build_lock',
      payload: { tile: 1, dir: 2 },
    });
    expect(TOOL_ACTIONS.dock!.command!(9, {})).toEqual({ type: 'build_dock', payload: { tile: 9 } });
  });

  it('airport rectCommand → build_airport at origin grid coords with type', () => {
    expect(TOOL_ACTIONS.airport!.rectCommand!(8, 5, 8, 5, { type: 3 }, () => 0)).toEqual({
      type: 'build_airport',
      payload: { x: 8, y: 5, type: 3 },
    });
  });

  it('tree → plant_tree per tile', () => {
    expect(TOOL_ACTIONS.tree!.command!(3, {})).toEqual({ type: 'plant_tree', payload: { tile: 3 } });
  });
});
