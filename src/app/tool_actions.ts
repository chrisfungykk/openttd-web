/**
 * Tool-selection command actions (R2, spec 101 §3).
 *
 * These are the `tool.*` action ids: each one arms a build tool through the
 * tool FSM (spec 48 §7) rather than submitting a command directly, which is
 * what makes the keyboard, the palette and the icon toolbar all take the same
 * path to a build.
 *
 * They live outside `main.ts` because main.ts is at the structure cap H1 set
 * (`test/app/structure.test.ts`), and because a table of "id → arm this tool
 * with these options" reads better as a table than as twenty lines inside a
 * 200-line object literal. Adding a tool button means adding a row here.
 */

export interface ToolActionDeps {
  setTool: (kind: string, opts?: Record<string, number>) => void;
  cancelTool: () => void;
  openFundIndustry: () => void;
  openRoadToolbar: () => void;
}

/**
 * `tool.*` ids and what each arms.
 *
 * The convert-rail trio uses `RailType` (sim/rail.ts): Electric 1, Monorail 2,
 * Maglev 3. `convert_road`'s `rtt` is RoadType: Road 0, Tram 1.
 */
export function buildToolActions(d: ToolActionDeps): Record<string, () => void> {
  return {
    'tool.railX': () => d.setTool('rail', { track: 0 }),
    'tool.railY': () => d.setTool('rail', { track: 1 }),
    'tool.railDepot': () => d.setTool('rail_depot', { dir: 2 }),
    'tool.railRemove': () => d.setTool('rail_remove', { track: 0 }),
    'tool.terraformUp': () => d.setTool('terraform', { up: 1 }),
    'tool.terraformDown': () => d.setTool('terraform', { up: 0 }),
    'tool.tree': () => d.setTool('tree'),
    'tool.clear': () => d.setTool('clear'),
    'tool.cancel': () => d.cancelTool(),
    // R2: the icon strip's build dropdowns. Each is a thin wrapper over a tool
    // that already existed — the strip adds no second dispatch path, it reaches
    // what the menubar reached in fewer clicks.
    'tool.sign': () => d.setTool('sign'),
    'tool.fundIndustry': () => d.openFundIndustry(),
    'tool.convertRailElec': () => d.setTool('convert_rail', { type: 1 }),
    'tool.convertRailMono': () => d.setTool('convert_rail', { type: 2 }),
    'tool.convertRailMaglev': () => d.setTool('convert_rail', { type: 3 }),
    // R2 (spec 101 §5.2): registered since K1, buttonless until now.
    'tool.convertRoad': () => d.setTool('convert_road', { rtt: 0 }),
    'tool.convertTram': () => d.setTool('convert_road', { rtt: 1 }),
    // R2 (spec 101 §5.1): autorail takes the track piece from the drag axis.
    'tool.railAuto': () => d.setTool('rail', { track: 0, auto: 1 }),
    // R2 (spec 101 §5.3): `build_aqueduct` likewise had no button anywhere.
    'tool.aqueduct': () => d.setTool('aqueduct'),
    // Upstream's WID_TN_TRAMS is its own toolbar button; ours opens the road
    // toolbar with the tram tool already armed, which is the same two states.
    'build.tram': () => { d.openRoadToolbar(); d.setTool('tram'); },
  };
}
