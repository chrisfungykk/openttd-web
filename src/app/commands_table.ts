/**
 * Default command table (U2, spec 48 §5) — every registrable command id with
 * its category, title and default keycodes. Pure data + the pure builder that
 * zips it against the app's action map, so the table is a vitest oracle and the
 * app supplies only the side effects.
 *
 * Upstream sources for the defaults:
 *   `maintoolbar`      toolbar_gui.cpp:2118-2157
 *   `global`           main_gui.cpp:481-524
 *   `railtoolbar`      rail_gui.cpp:848-861
 *   `terraform`        terraform_gui.cpp:309-316
 *   `dockstoolbar`     dock_gui.cpp:326-333
 * Deviations (the camera already owns Q/E/W/S/D) are documented in spec 48 §5.1.
 */

import type { Command } from './hotkeys';
import {
  parseKeycode, WKC_F1, WKC_PAUSE, WKC_SPACE, WKC_ESC, WKC_DELETE,
  WKC_NUM_PLUS, WKC_NUM_MINUS, WKC_EQUALS, WKC_MINUS, WKC_SHIFT, WKC_CTRL,
} from './keycode';

/** One row of the table: everything except the side effect. */
export interface CommandSpec {
  id: string;
  category: string;
  title: string;
  /** Default keycodes. Empty = deliberately unbound (spec 48 §5). */
  defaults: number[];
  keywords?: string;
  /** Upstream `Hotkey(...)` name, for provenance + a future config import. */
  upstream?: string;
}

const F = (n: number): number => WKC_F1 + n - 1;
/** Letter key as a keycode ('A'..'Z' are their ASCII codes, hotkeys.cpp:105-107). */
const K = (letter: string): number => letter.toUpperCase().charCodeAt(0);
const DIGIT = (d: number): number => 0x30 + d;

/**
 * The table. Order is the palette's default order *and* `CheckMatch`'s
 * first-wins order (hotkeys.cpp:301-311), so a duplicate binding resolves to
 * whichever command appears first here.
 */
export const COMMAND_SPECS: readonly CommandSpec[] = [
  // ---- Game (maintoolbar) ----
  { id: 'game.pause', category: 'Game', title: 'Pause / resume', defaults: [F(1), WKC_PAUSE, WKC_SPACE], upstream: 'pause', keywords: 'unpause stop' },
  { id: 'game.speed', category: 'Game', title: 'Cycle game speed', defaults: [], upstream: 'fastforward', keywords: 'fast forward' },
  { id: 'game.save', category: 'Game', title: 'Save game', defaults: [F(3), WKC_CTRL | K('S')], upstream: 'saveload', keywords: 'download export' },
  // H3 (spec 77): the in-browser slots. Upstream's load dialog is the same
  // `saveload` window; ours is a separate one because downloading a file and
  // listing IndexedDB slots are different surfaces.
  { id: 'game.slots', category: 'Game', title: 'Saved games', defaults: [WKC_CTRL | K('L')], upstream: 'saveload', keywords: 'load autosave slot restore recovery' },
  { id: 'game.menu', category: 'Game', title: 'Main menu', defaults: [], keywords: 'quit abandon restart' },

  // ---- Windows (maintoolbar) ----
  { id: 'win.settings', category: 'Windows', title: 'Settings', defaults: [F(2)], upstream: 'settings', keywords: 'options config' },
  { id: 'view.map', category: 'Windows', title: 'Map / minimap', defaults: [F(4), K('M')], upstream: 'smallmap' },
  { id: 'win.towns', category: 'Windows', title: 'Town directory', defaults: [F(5)], upstream: 'town_list' },
  { id: 'win.subsidies', category: 'Windows', title: 'Subsidies', defaults: [F(6)], upstream: 'subsidies' },
  { id: 'win.stations', category: 'Windows', title: 'Station list', defaults: [F(7)], upstream: 'station_list' },
  { id: 'win.finances', category: 'Windows', title: 'Finances', defaults: [F(8)], upstream: 'finances', keywords: 'money loan' },
  { id: 'win.company', category: 'Windows', title: 'Company', defaults: [F(9)], upstream: 'companies', keywords: 'hq headquarters' },
  { id: 'win.graphs', category: 'Windows', title: 'Graphs', defaults: [F(10)], upstream: 'graphs', keywords: 'chart profit income' },
  { id: 'win.costats', category: 'Windows', title: 'Company league', defaults: [F(11)], upstream: 'league', keywords: 'stats rating' },
  { id: 'win.industries', category: 'Windows', title: 'Industry list', defaults: [F(12)], upstream: 'industry_list' },
  { id: 'win.fleet', category: 'Windows', title: 'Vehicle list', defaults: [WKC_SHIFT | F(1)], upstream: 'train_list', keywords: 'trains fleet' },
  // R2 (spec 101 §4): upstream's four per-type list windows, which the icon
  // toolbar gives four adjacent buttons. Shift+F1..F4 are upstream's own
  // bindings for them (toolbar_gui.cpp:2118-2157); Shift+F1 already points at
  // our cross-type list, so the train list takes Shift+F2 onward and the four
  // stay contiguous on the keyboard the way they are on the strip.
  { id: 'win.trains', category: 'Windows', title: 'Train list', defaults: [WKC_SHIFT | F(2)], upstream: 'train_list', keywords: 'rail fleet' },
  { id: 'win.roadvehs', category: 'Windows', title: 'Road vehicle list', defaults: [WKC_SHIFT | F(3)], upstream: 'roadveh_list', keywords: 'lorry bus fleet' },
  { id: 'win.ships', category: 'Windows', title: 'Ship list', defaults: [WKC_SHIFT | F(4)], upstream: 'ship_list', keywords: 'boat fleet' },
  { id: 'win.aircraft', category: 'Windows', title: 'Aircraft list', defaults: [], upstream: 'aircraft_list', keywords: 'plane fleet' },
  { id: 'win.depots', category: 'Windows', title: 'Depots', defaults: [], keywords: 'hangar' },
  { id: 'win.groups', category: 'Windows', title: 'Vehicle groups', defaults: [] },
  { id: 'win.autoreplace', category: 'Windows', title: 'Autoreplace', defaults: [], keywords: 'renew engine' },
  { id: 'win.infrastructure', category: 'Windows', title: 'Infrastructure', defaults: [], keywords: 'maintenance' },
  { id: 'win.news', category: 'Windows', title: 'Message history', defaults: [], keywords: 'news' },
  { id: 'win.signs', category: 'Windows', title: 'Sign list', defaults: [], upstream: 'sign_list' },
  { id: 'win.landinfo', category: 'Windows', title: 'Land area information', defaults: [], upstream: 'land_info' },
  { id: 'win.hangar', category: 'Windows', title: 'Hangars', defaults: [] },
  // U4 (spec 50): the buy-vehicle window and the vehicle view (follow-cam).
  { id: 'win.buildvehicle', category: 'Windows', title: 'New rail vehicles', defaults: [], keywords: 'buy engine train purchase' },
  { id: 'win.vehicleview', category: 'Windows', title: 'Vehicle view', defaults: [], keywords: 'follow camera track' },
  // U6 (spec 52): a second detached view, and the industry chain diagram.
  { id: 'win.extraviewport', category: 'Windows', title: 'Extra viewport', defaults: [K('V')], upstream: 'extra_viewport', keywords: 'second view detached' },
  { id: 'win.cargochain', category: 'Windows', title: 'Industry chains', defaults: [], keywords: 'cargo chain diagram production' },
  // U7 (spec 53): per-type news display settings.
  { id: 'win.newssettings', category: 'Windows', title: 'Message options', defaults: [], keywords: 'news ticker newspaper notifications' },
  // S5 (spec 59): the vehicle timetable editor.
  { id: 'win.timetable', category: 'Windows', title: 'Timetable', defaults: [], upstream: 'timetable', keywords: 'schedule wait travel autofill lateness' },
  // P1 (spec 61): the NewGRF manager.
  { id: 'win.newgrf', category: 'Windows', title: 'NewGRF settings', defaults: [], upstream: 'newgrf', keywords: 'grf mod addon parameters' },
  // P2 (spec 62): which sprite ids a NewGRF actually replaces.
  { id: 'win.spriteinspect', category: 'Windows', title: 'Sprite inspector', defaults: [], upstream: 'sprite_aligner', keywords: 'grf sprite debug override' },
  // J2: the jukebox (music_gui.cpp:673-780), playback-ready but silent until a soundfont is wired.
  { id: 'win.music', category: 'Windows', title: 'Music', defaults: [WKC_SHIFT | F(12)], upstream: 'music', keywords: 'jukebox playlist song soundtrack' },
  // P4 (spec 64): the built-in tutorial.
  { id: 'game.tutorial', category: 'Game', title: 'Start / stop tutorial', defaults: [], keywords: 'tutorial learn help onboarding guide' },
  // P3 (spec 63): the game-script windows.
  { id: 'win.goals', category: 'Windows', title: 'Goals', defaults: [], upstream: 'goal', keywords: 'objectives script gs' },
  { id: 'win.storybook', category: 'Windows', title: 'Story book', defaults: [], upstream: 'story', keywords: 'script gs narrative' },
  { id: 'win.league', category: 'Windows', title: 'League table', defaults: [], upstream: 'league', keywords: 'script gs scoreboard' },
  // S4 (spec 58): company lifecycle windows.
  { id: 'win.companycolour', category: 'Windows', title: 'Company colour', defaults: [], upstream: 'company_livery', keywords: 'livery colour scheme paint' },
  { id: 'win.companyface', category: 'Windows', title: 'Company manager face', defaults: [], upstream: 'company_face', keywords: 'president portrait avatar' },
  { id: 'win.buycompany', category: 'Windows', title: 'Buy company', defaults: [], upstream: 'buy_company', keywords: 'takeover bankrupt merge acquire' },
  { id: 'win.help', category: 'Windows', title: 'Help / about', defaults: [] },
  // R2 (spec 101 §2): reachable from the graphs and help dropdowns. Both
  // windows predate this phase; only the ids were app-local.
  { id: 'win.paymentrates', category: 'Windows', title: 'Cargo payment rates', defaults: [], upstream: 'cargo_payment_rates', keywords: 'graph income distance' },
  { id: 'win.console', category: 'Windows', title: 'Toggle console', defaults: [], upstream: 'console', keywords: 'command debug cheat' },
  // R6 (spec 104): the three multiplayer windows. Unbound — upstream reaches
  // them from the toolbar and the client list from Ctrl+Shift+C, which we
  // leave free rather than claiming a chord for a window most games never open.
  { id: 'win.lobby', category: 'Windows', title: 'Multiplayer', defaults: [], upstream: 'network', keywords: 'multiplayer server join connect lan' },
  { id: 'win.chat', category: 'Windows', title: 'Chat', defaults: [], upstream: 'chat', keywords: 'multiplayer message talk say' },
  { id: 'win.clients', category: 'Windows', title: 'Client list', defaults: [], upstream: 'client_list', keywords: 'multiplayer players kick ban' },
  { id: 'win.hotkeys', category: 'Windows', title: 'Hotkeys', defaults: [], keywords: 'keybinding rebind keyboard' },
  { id: 'win.closeAll', category: 'Windows', title: 'Close all windows', defaults: [WKC_DELETE], upstream: 'delete_windows' },

  // ---- Build toolbars (maintoolbar SHIFT+F7..F11, terraform 'L') ----
  { id: 'build.rail', category: 'Build', title: 'Rail construction', defaults: [WKC_SHIFT | F(7)], upstream: 'build_rail' },
  { id: 'build.road', category: 'Build', title: 'Road construction', defaults: [WKC_SHIFT | F(8)], upstream: 'build_road' },
  { id: 'build.water', category: 'Build', title: 'Water construction', defaults: [WKC_SHIFT | F(9)], upstream: 'build_docks', keywords: 'canal dock' },
  { id: 'build.air', category: 'Build', title: 'Airport construction', defaults: [WKC_SHIFT | F(10)], upstream: 'build_airport' },
  { id: 'build.land', category: 'Build', title: 'Landscaping', defaults: [K('L')], upstream: 'terraform' },
  // R2 (spec 101 §5.4): the editor toolbar was palette-only — the action
  // existed and nothing bound it. Upstream has no equivalent key (its editor is
  // a separate game mode), so Ctrl+E is ours.
  { id: 'build.editor', category: 'Build', title: 'Scenario editor tools', defaults: [WKC_CTRL | K('E')], keywords: 'scenario map editor' },
  // R2 (spec 101 §1): WID_TN_TRAMS is its own toolbar button upstream; ours
  // opens the road toolbar with the tram tool armed, which is the same state.
  { id: 'build.tram', category: 'Build', title: 'Tramway construction', defaults: [], upstream: 'build_tram', keywords: 'tram rail street' },

  // ---- Tools: these set a tool on the FSM (spec 48 §7) ----
  { id: 'tool.railX', category: 'Tools', title: 'Rail track (X)', defaults: [DIGIT(1)], upstream: 'build_ns' },
  { id: 'tool.railY', category: 'Tools', title: 'Rail track (Y)', defaults: [DIGIT(2)], upstream: 'build_x' },
  { id: 'tool.railDepot', category: 'Tools', title: 'Rail depot', defaults: [DIGIT(3)], upstream: 'depot' },
  { id: 'tool.railRemove', category: 'Tools', title: 'Remove rail track', defaults: [DIGIT(4)], upstream: 'demolish' },
  // R2 (spec 101 §5.1): real autorail — the track piece follows the drag axis.
  // Upstream's `autorail` hotkey is 5, which is free here.
  { id: 'tool.railAuto', category: 'Tools', title: 'Autorail', defaults: [DIGIT(5)], upstream: 'autorail', keywords: 'diagonal auto track' },
  { id: 'tool.terraformUp', category: 'Tools', title: 'Raise land', defaults: [K('T')], upstream: 'raise' },
  { id: 'tool.terraformDown', category: 'Tools', title: 'Lower land', defaults: [K('G')], upstream: 'lower' },
  { id: 'tool.tree', category: 'Tools', title: 'Plant trees', defaults: [WKC_SHIFT | F(11)], upstream: 'build_trees' },
  { id: 'tool.clear', category: 'Tools', title: 'Demolish / clear', defaults: [K('D')], upstream: 'dynamite' },
  { id: 'tool.cancel', category: 'Tools', title: 'Cancel current tool', defaults: [WKC_ESC], upstream: 'reset_object_to_place' },
  // R2 (spec 101 §3/§5): the ids the icon strip's build dropdowns dispatch.
  // All unbound — they are menu entries, and the keyboard already reaches the
  // toolbars that hold them.
  { id: 'tool.sign', category: 'Tools', title: 'Place sign', defaults: [], upstream: 'build_sign', keywords: 'label annotate' },
  { id: 'tool.fundIndustry', category: 'Tools', title: 'Fund new industry', defaults: [], keywords: 'prospect build industry' },
  { id: 'tool.convertRailElec', category: 'Tools', title: 'Convert to electrified rail', defaults: [], keywords: 'upgrade railtype' },
  { id: 'tool.convertRailMono', category: 'Tools', title: 'Convert to monorail', defaults: [], keywords: 'upgrade railtype' },
  { id: 'tool.convertRailMaglev', category: 'Tools', title: 'Convert to maglev', defaults: [], keywords: 'upgrade railtype' },
  // R2 (spec 101 §5.2): `convert_road` shipped in K1 with no button anywhere.
  { id: 'tool.convertRoad', category: 'Tools', title: 'Convert road type', defaults: [], keywords: 'upgrade roadtype' },
  { id: 'tool.convertTram', category: 'Tools', title: 'Convert tram type', defaults: [], keywords: 'upgrade tramtype' },
  // R2 (spec 101 §5.3): likewise `build_aqueduct`.
  { id: 'tool.aqueduct', category: 'Tools', title: 'Build aqueduct', defaults: [], upstream: 'build_aqueduct', keywords: 'canal bridge water' },

  // ---- View ----
  { id: 'view.zoomIn', category: 'View', title: 'Zoom in', defaults: [WKC_NUM_PLUS, WKC_EQUALS, WKC_SHIFT | F(5)], upstream: 'zoomin' },
  { id: 'view.zoomOut', category: 'View', title: 'Zoom out', defaults: [WKC_NUM_MINUS, WKC_MINUS, WKC_SHIFT | F(6)], upstream: 'zoomout' },
  { id: 'view.rotateCCW', category: 'View', title: 'Rotate left', defaults: [K('Q')] },
  { id: 'view.rotateCW', category: 'View', title: 'Rotate right', defaults: [K('E')] },
  { id: 'view.iso', category: 'View', title: 'Toggle isometric lock', defaults: [K('I')] },
  { id: 'view.retro', category: 'View', title: 'Toggle retro sprite tier', defaults: [K('R')], keywords: 'opengfx 2d 3d visual' },
  { id: 'view.postfx', category: 'View', title: 'Toggle post-processing', defaults: [K('O')], keywords: 'bloom ao effects' },
  { id: 'view.perf', category: 'View', title: 'Performance HUD', defaults: [K('P')], keywords: 'fps stats' },
  { id: 'view.labels', category: 'View', title: 'Toggle name labels', defaults: [] },
  { id: 'view.townNames', category: 'View', title: 'Town names displayed', defaults: [] },
  { id: 'view.stationNames', category: 'View', title: 'Station names displayed', defaults: [] },
  { id: 'view.waypointNames', category: 'View', title: 'Waypoints displayed', defaults: [] },
  { id: 'view.signs', category: 'View', title: 'Signs displayed', defaults: [] },
  // D4 (spec 68): the link-graph flow overlay over the main view.
  { id: 'view.linkgraph', category: 'View', title: 'Cargo flow overlay', defaults: [], keywords: 'linkgraph cargodist flow links' },
  { id: 'view.transparency', category: 'View', title: 'Transparency options', defaults: [WKC_CTRL | K('X')], upstream: 'transparency_toolbar' },
  { id: 'view.transparencyReset', category: 'View', title: 'Reset / restore transparency', defaults: [K('X')], upstream: 'toggle_transparency' },

  // ---- UI ----
  { id: 'ui.palette', category: 'UI', title: 'Command palette', defaults: [WKC_CTRL | K('K')], keywords: 'search commands find' },

  // ---- Debug ----
  // R2: digit 5 went to `tool.railAuto` — upstream's own `autorail` binding,
  // and a build tool outranks a debug scaffold for a number key. The two debug
  // scenes move up one; they are reachable from the palette regardless.
  { id: 'debug.demoLine', category: 'Debug', title: 'Build demo rail line', defaults: [DIGIT(6)] },
  { id: 'debug.coverage', category: 'Debug', title: 'Build coverage scene', defaults: [DIGIT(7)] },
];

/** The 9 transparency + 8 invisibility toggles (main_gui.cpp:500-516). */
export const TRANSPARENCY_LABELS: readonly string[] = [
  'signs', 'trees', 'houses', 'industries', 'buildings',
  'bridges', 'structures', 'catenary', 'loading text',
];

/**
 * `transparency.N` / `invisibility.N` specs. Generated rather than written out:
 * upstream's own table is a `GHK_TOGGLE_TRANSPARENCY + n` arithmetic sequence
 * (main_gui.cpp:500-516), and `TO_TEXT` (8) has no invisibility binding
 * (transparency_gui.cpp:62).
 */
export function transparencySpecs(): CommandSpec[] {
  const out: CommandSpec[] = [];
  TRANSPARENCY_LABELS.forEach((label, i) => {
    out.push({
      id: `transparency.${i}`,
      category: 'Transparency',
      title: `Toggle transparent ${label}`,
      defaults: [WKC_CTRL | DIGIT(i + 1)],
      upstream: `transparency_${label.split(' ')[0]}`,
    });
  });
  TRANSPARENCY_LABELS.forEach((label, i) => {
    if (i === 8) return; // TO_TEXT has no invisibility option
    out.push({
      id: `invisibility.${i}`,
      category: 'Transparency',
      title: `Toggle invisible ${label}`,
      defaults: [WKC_CTRL | WKC_SHIFT | DIGIT(i + 1)],
      upstream: `invisibility_${label.split(' ')[0]}`,
    });
  });
  return out;
}

/** The full spec list: the static table plus the generated transparency block. */
export function allCommandSpecs(): CommandSpec[] {
  return [...COMMAND_SPECS, ...transparencySpecs()];
}

/** Map of command id → its side effect, supplied by the app. */
export type CommandActions = Record<string, () => void>;

/**
 * Zip the spec table with an action map into registrable `Command`s. Throws on
 * a spec without an action (the menubar's fail-loud precedent, menubar.ts:55),
 * and on an action with no spec — either is a wiring bug, not a runtime state.
 */
export function buildCommands(
  specs: readonly CommandSpec[],
  actions: CommandActions,
): Command[] {
  const out: Command[] = [];
  for (const s of specs) {
    const run = actions[s.id];
    if (!run) throw new Error(`commands: no action for '${s.id}'`);
    const c: Command = {
      id: s.id, category: s.category, title: s.title, run, defaults: s.defaults,
    };
    if (s.keywords !== undefined) c.keywords = s.keywords;
    out.push(c);
  }
  const known = new Set(specs.map((s) => s.id));
  for (const id of Object.keys(actions)) {
    if (!known.has(id)) throw new Error(`commands: action '${id}' has no spec`);
  }
  return out;
}

/** Parse a config-style binding string, for tests + a future hotkeys.cfg import. */
export const bindingOf = parseKeycode;
