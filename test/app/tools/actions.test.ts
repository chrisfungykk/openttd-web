/**
 * Tool action registry — command-payload oracles (pure; no sim needed).
 * Guards the exact commands the FSM submits for each build tool.
 * Spec docs/spec/31-build-tools.md §3.
 */
import { describe, it, expect } from 'vitest';
import { TOOL_ACTIONS } from '../../../src/app/tools/actions';

describe('TOOL_ACTIONS command payloads', () => {
  it('rail piece → build_rail with track + railtype', () => {
    expect(TOOL_ACTIONS.rail!.command!(42, { track: 3 })).toEqual({
      type: 'build_rail',
      payload: { tile: 42, railtype: 0, track: 3 },
    });
  });

  it('rail_remove → remove_rail', () => {
    expect(TOOL_ACTIONS.rail_remove!.command!(9, { track: 1 })).toEqual({
      type: 'remove_rail',
      payload: { tile: 9, track: 1 },
    });
  });

  it('rail_depot → build_rail_depot with dir', () => {
    expect(TOOL_ACTIONS.rail_depot!.command!(7, { dir: 2 })).toEqual({
      type: 'build_rail_depot',
      payload: { tile: 7, railtype: 0, dir: 2 },
    });
  });

  it('signal → build_signal with sigtype + oneway + track', () => {
    expect(TOOL_ACTIONS.signal!.command!(11, { sigtype: 1, oneway: 1, track: 2 })).toEqual({
      type: 'build_signal',
      payload: { tile: 11, track: 2, sigtype: 1, oneway: 1 },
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

  it('road → build_road with default full bits', () => {
    expect(TOOL_ACTIONS.road!.command!(12, {})).toEqual({
      type: 'build_road',
      payload: { tile: 12, bits: 15 },
    });
  });

  it('tram → build_tram', () => {
    expect(TOOL_ACTIONS.tram!.command!(4, { bits: 5 })).toEqual({
      type: 'build_tram',
      payload: { tile: 4, bits: 5 },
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

  it('airport rectCommand → build_airport at origin grid coords', () => {
    expect(TOOL_ACTIONS.airport!.rectCommand!(8, 5, 8, 5, {}, () => 0)).toEqual({
      type: 'build_airport',
      payload: { x: 8, y: 5 },
    });
  });

  it('tree → plant_tree per tile', () => {
    expect(TOOL_ACTIONS.tree!.command!(3, {})).toEqual({ type: 'plant_tree', payload: { tile: 3 } });
  });
});
