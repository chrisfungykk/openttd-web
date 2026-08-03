// Q10/R1: re-audit the gap docs against the tree, by grep rather than by claim.
//
// `docs/GAP_CODE.md` and `docs/GAP_SCREENS.md` were last verified at v0.39.2 —
// fifty-odd versions ago — and RUNs U/S/D and Q closed rows they still mark
// absent. A doc that says a shipped feature is missing is worse than no doc:
// it sends the next person to build something twice.
//
//   node tools/gap-audit.mjs           # report
//   node tools/gap-audit.mjs --json    # machine-readable
//
// R1 rewrite. The Q10 version matched window rows by substring: any `✗` row
// containing a four-letter word that appeared *anywhere inside* a module
// filename was declared closed. `window_buildvehicle` contains "build", so the
// prose line "Command tally (v2, at the F run)" closed itself against it, and
// `picker_bridge` contains "id", "ridge", "bridge" — it swallowed six unrelated
// picker rows. Substring matching cannot distinguish a window from a sentence.
//
// The method now:
//
//   * command rows       — unchanged: extract `CmdX`, map through ALIASES,
//                          check `registerCommand('x')` in `src/`.
//   * window rows        — an explicit WC_ -> module map (WINDOWS below). A
//                          window is closed iff its module file exists on disk.
//                          Nothing is inferred from words in the row.
//   * feature rows       — `| feature | WID_* | ours | ✗ |` inside a window
//                          section. A tool cannot decide these; they are
//                          reported grouped under their window with the
//                          section's own status, which is what a human needs
//                          in order to check them.
//   * prose              — skipped outright, rather than guessed at.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

function walk(dir) {
  const out = [];
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (p.endsWith('.ts')) out.push(p.split('\\').join('/'));
  }
  return out;
}

/**
 * Upstream `CmdX` → our command id, where the names differ.
 *
 * Every entry is a rename we made deliberately and can point at; a name we
 * cannot map is reported as unmapped rather than guessed, which is the whole
 * point of keeping this list explicit.
 */
const ALIASES = {
  CmdRemoveSignalTrack: 'remove_signal_line',
  CmdReverseTrainDirection: 'train_reverse',
  CmdDepotSellAllVehicles: 'depot_sell_all',
  CmdMassStartStopVehicle: 'vehicle_mass_start_stop',
  CmdChangeServiceInt: 'vehicle_service_int',
  CmdRefitVehicle: 'vehicle_refit',
  CmdStartStopVehicle: 'vehicle_start_stop',
  CmdCloneVehicle: 'vehicle_clone',
  CmdSendVehicleToDepot: 'vehicle_send_to_depot',
  CmdSetCompanyManagerFace: 'set_company_face',
  CmdCreateGroup: 'group_create',
  CmdDeleteGroup: 'group_delete',
  CmdAlterGroup: 'group_alter',
  CmdAddVehicleGroup: 'group_add_vehicle',
  CmdAddSharedVehicleGroup: 'group_add_shared',
  CmdRemoveAllVehiclesGroup: 'group_remove_all',
  CmdSetGroupFlag: 'group_set_flag',
  CmdSetGroupLivery: 'group_set_livery',
  CmdCloneOrder: 'order_clone',
  CmdRemoveGoal: 'gs_remove_goal',
  CmdCreateGoal: 'gs_create_goal',
  CmdCreateLeagueTable: 'gs_create_table',
  CmdSetAutoReplace: 'autoreplace_set',
  CmdDepotMassAutoReplace: 'autoreplace_vehicle',
  CmdMoveVehicle: 'group_add_vehicle',
  CmdTurnRoadVeh: 'rv_turn',
};

/**
 * Upstream window class → the module that implements it here, or `null` for a
 * window we have deliberately not built (the reason is the second field).
 *
 * This is the id-map that replaces substring matching. A row is closed when the
 * named file exists; an entry naming a file that has been deleted or renamed
 * fails loudly as `MAP STALE`, which is the failure mode we want — the map
 * going stale is visible, whereas a substring match going stale is silent.
 */
export const WINDOWS = {
  WC_MAIN_TOOLBAR: 'src/ui/toolbar_main.ts', // R2: the icon strip replaced menubar.ts
  WC_STATUS_BAR: 'src/ui/toolbar.ts',
  WC_SMALLMAP: 'src/ui/pix/window_smallmap.ts',
  WC_ERRMSG: 'src/ui/pix/dialog.ts',
  WC_DROPDOWN_MENU: 'src/ui/pix/dropdown.ts',
  WC_EXTRA_VIEWPORT: 'src/ui/pix/window_extraviewport.ts',
  WC_TOOLTIPS: 'src/ui/pix/tooltip.ts',
  WC_QUERY_STRING: 'src/ui/pix/window_query.ts',
  WC_BUILD_TOOLBAR: 'src/ui/pix/toolbar_rail.ts',
  WC_BUILD_STATION: 'src/ui/pix/picker_station.ts',
  WC_BUILD_RAIL_STATION: 'src/ui/pix/picker_station.ts',
  WC_BUILD_SIGNAL: 'src/ui/pix/picker_signal.ts',
  WC_BUILD_BRIDGE: 'src/ui/pix/picker_bridge.ts',
  WC_BUILD_DEPOT: 'src/ui/pix/picker_depot.ts',
  WC_BUILD_VEHICLE: 'src/ui/pix/window_buildvehicle.ts',
  WC_BUILD_TREES: 'src/ui/pix/picker_tree.ts',
  WC_BUILD_INDUSTRY: 'src/ui/pix/picker_fund.ts',
  WC_GENERATE_LANDSCAPE: 'src/ui/landing.ts',
  WC_FINANCES: 'src/ui/company_windows.ts',
  WC_COMPANY: 'src/ui/company_windows.ts',
  WC_GRAPH_LEGEND: 'src/ui/pix/window_graph.ts',
  WC_PAYMENT_RATES: 'src/ui/payment_rates.ts',
  WC_PERFORMANCE_DETAIL: 'src/ui/pix/window_companystats.ts',
  WC_COMPANY_LEAGUE: 'src/ui/pix/window_league.ts',
  WC_BUY_COMPANY: 'src/ui/pix/window_buycompany.ts',
  WC_COMPANY_COLOUR: 'src/ui/pix/window_companycolour.ts',
  WC_COMPANY_MANAGER_FACE: 'src/ui/pix/window_companyface.ts',
  WC_VEHICLE_LIST: 'src/ui/pix/window_list.ts',
  WC_VEHICLE_DETAILS: 'src/ui/pix/window_vehicledetails.ts',
  WC_VEHICLE_ORDERS: 'src/ui/pix/window_orders.ts',
  WC_VEHICLE_TIMETABLE: 'src/ui/pix/window_timetable.ts',
  WC_VEHICLE_DEPOT: 'src/ui/pix/window_depot.ts',
  WC_VEHICLE_VIEW: 'src/ui/pix/window_vehicleview.ts',
  WC_VEHICLE_REFIT: 'src/ui/refit_pane.ts',
  WC_REPLACE_VEHICLE: 'src/ui/autoreplace_pane.ts',
  WC_TOWN_VIEW: 'src/app/windows/game_windows.ts',
  WC_TOWN_AUTHORITY: 'src/ui/pix/window_townauthority.ts',
  WC_TOWN_DIRECTORY: 'src/app/windows/game_windows.ts',
  WC_STATION_VIEW: 'src/ui/pix/window_stationview.ts',
  WC_STATION_LIST: 'src/ui/pix/window_list.ts',
  WC_INDUSTRY_VIEW: 'src/ui/pix/window_industryview.ts',
  WC_INDUSTRY_CARGOES: 'src/ui/cargo_chain.ts',
  WC_LAND_INFO: 'src/ui/pix/window_landinfo.ts',
  WC_SIGN_LIST: 'src/ui/pix/window_signs.ts',
  WC_NEWS_WINDOW: 'src/ui/pix/window_newspaper.ts',
  WC_MESSAGE_HISTORY: 'src/ui/news_history.ts',
  WC_GAME_OPTIONS: 'src/ui/pix/window_settings_tree.ts',
  WC_CONSOLE: 'src/ui/pix/window_console.ts',
  WC_SELECT_GAME: 'src/ui/landing.ts',
  WC_FRAMERATE_DISPLAY: 'src/ui/perf_hud.ts',
  WC_GOALS_LIST: 'src/ui/pix/window_goals.ts',
  WC_STORY_BOOK: 'src/ui/pix/window_storybook.ts',
  WC_NEWGRF_SETTINGS: 'src/ui/pix/window_newgrf.ts',
  WC_TRANSPARENCY_TOOLBAR: 'src/ui/pix/toolbar_transparency.ts',
  WC_MUSIC_WINDOW: 'src/ui/pix/window_music.ts',
  WC_SPRITE_ALIGNER: 'src/ui/pix/window_spriteinspect.ts',
  WC_CONTENT_LIST: 'src/ui/pix/window_store.ts',
  WC_HOTKEYS: 'src/ui/pix/window_hotkeys.ts',
  WC_SCEN_LAND_GEN: 'src/ui/pix/toolbar_editor.ts',
  WC_LINKGRAPH_LEGEND: 'src/ui/linkgraph_overlay.ts',
  WC_AIRCRAFT_HANGAR: 'src/ui/pix/window_hangar.ts',
  // R6 (spec 104): the three multiplayer windows.
  WC_NETWORK_LOBBY: 'src/ui/pix/window_multiplayer.ts',
  WC_NETWORK_CHAT: 'src/ui/pix/window_multiplayer.ts',
  WC_CLIENT_LIST: 'src/ui/pix/window_multiplayer.ts',
  // R7 (spec 106): the three gameplay windows. The two graphs share the generic
  // graph window — upstream's do too (both derive from BaseGraphWindow).
  WC_WAYPOINT_VIEW: 'src/ui/pix/window_waypointview.ts',
  WC_TOWN_CARGO_GRAPH: 'src/ui/pix/window_graph.ts',
  WC_INDUSTRY_PRODUCTION: 'src/ui/pix/window_graph.ts',

  // Deliberately absent. The value is the reason, not a path.
  WC_OSK: null,
  WC_SCREENSHOT: null,
  WC_BOOTSTRAP: null,
  WC_MUSIC_TRACK_SELECTION: null,
};

/** Windows we have not built, whose absence R2..R8 close. Value = phase. */
export const OPEN_WINDOWS = {
  WC_SAVELOAD: 'R8',
  WC_HIGHSCORE: 'R8',
  WC_ENDSCREEN: 'R8',
  WC_CUSTOM_CURRENCY: 'R8',
  WC_TEXTFILE: 'R8',
  WC_AI_LIST: 'R8',
  WC_AI_SETTINGS: 'R8',
  WC_GAME_OPTIONS_GS: 'R8',
  WC_SAVE_PRESET: 'R8',
  WC_BUILD_OBJECT: 'R8',
  WC_BUILD_HOUSE: 'R8',
  WC_SET_DATE: 'R8',
  WC_ENGINE_PREVIEW: 'R8',
};

/** `CmdBuildRailStation` -> `build_rail_station`. */
function snake(cmd) {
  return cmd.replace(/^Cmd/, '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

/** A markdown table row is `| a | b | c | d |`; prose is not. */
function isTableRow(line) {
  return line.trimStart().startsWith('|');
}

/**
 * Classify one `✗` row. Exported so the tool's own logic is testable without
 * a filesystem — the Q10 bug was in exactly this function and nothing could
 * reach it.
 *
 * @param line the raw markdown line
 * @param has  does our tree register this command id?
 * @returns `{kind, what, as}`, kind ∈ command-closed|command-open|feature|prose
 */
export function classifyRow(line, has) {
  if (line.includes('Status vocab') || line.includes('Ported-%')) {
    return { kind: 'prose', what: line.trim() };
  }
  const cmdMatch = line.match(/Cmd[A-Za-z]+/);
  if (cmdMatch) {
    const upstream = cmdMatch[0];
    const as = ALIASES[upstream] ?? snake(upstream);
    return { kind: has(as) ? 'command-closed' : 'command-open', what: upstream, as };
  }
  // Not a command. A feature row is a markdown table row naming a widget;
  // prose is a sentence. Substring-matching the two was the Q10 bug.
  if (isTableRow(line)) return { kind: 'feature', what: line.slice(0, 80).trim() };
  return { kind: 'prose', what: line.slice(0, 70).trim() };
}

/** Resolve the `WC_* → module` map against the filesystem. */
export function auditWindows(exists = existsSync) {
  const closed = [];
  const stale = [];
  for (const [wc, path] of Object.entries(WINDOWS)) {
    if (path === null) {
      closed.push({ what: wc, as: '(out of scope by decision)' });
      continue;
    }
    if (exists(path)) closed.push({ what: wc, as: path });
    else stale.push({ what: wc, as: path });
  }
  const open = Object.entries(OPEN_WINDOWS).map(([wc, phase]) => ({
    what: wc, as: `open — ${phase}`,
  }));
  return { closed, open, stale };
}

/** The whole audit. Reads `src/` and the two gap docs. */
export function runAudit() {
  const srcFiles = walk('src');
  const srcText = srcFiles.map((f) => readFileSync(f, 'utf8')).join('\n');
  const commands = new Set(
    [...srcText.matchAll(/registerCommand\('([a-z_0-9]+)'/g)].map((m) => m[1]),
  );
  const has = (id) => commands.has(id);

  const results = {
    commandCount: commands.size,
    moduleCount: srcFiles.filter((f) => /\/(window_|picker_|toolbar_)/.test(f)).length,
    commandsClosed: [],
    commandsOpen: [],
    windowsClosed: [],
    windowsOpen: [],
    mapStale: [],
    featureRows: [],
    skippedProse: [],
  };

  const bucket = {
    'command-closed': results.commandsClosed,
    'command-open': results.commandsOpen,
    feature: results.featureRows,
    prose: results.skippedProse,
  };

  for (const doc of ['docs/GAP_CODE.md', 'docs/GAP_SCREENS.md']) {
    const lines = readFileSync(doc, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!line.includes('✗')) return;
      const row = classifyRow(line, has);
      bucket[row.kind].push({ doc, line: i + 1, what: row.what, ...(row.as ? { as: row.as } : {}) });
    });
  }

  const w = auditWindows();
  results.windowsClosed = w.closed;
  results.windowsOpen = w.open;
  results.mapStale = w.stale;
  return results;
}

/** CLI entry. Importing this module runs nothing — tests import the parts. */
function main() {
  const results = runAudit();

  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(results, null, 2));
    process.exit(results.mapStale.length ? 1 : 0);
  }

  console.log(`${results.commandCount} registered commands, ${results.moduleCount} window/picker/toolbar modules\n`);

  console.log(`COMMANDS closed since the docs were written (${results.commandsClosed.length}):`);
  for (const r of results.commandsClosed) console.log(`  ${r.doc}:${r.line}  ${r.what} -> ${r.as}`);

  console.log(`\nCOMMANDS still open (${results.commandsOpen.length}):`);
  for (const r of results.commandsOpen) console.log(`  ${r.doc}:${r.line}  ${r.what} (looked for '${r.as}')`);

  console.log(`\nWINDOWS shipped, by id-map (${results.windowsClosed.length}):`);
  for (const r of results.windowsClosed) console.log(`  ${r.what} -> ${r.as}`);

  console.log(`\nWINDOWS open (${results.windowsOpen.length}):`);
  for (const r of results.windowsOpen) console.log(`  ${r.what}  ${r.as}`);

  if (results.mapStale.length) {
    console.log(`\nMAP STALE — WINDOWS names a file that does not exist (${results.mapStale.length}):`);
    for (const r of results.mapStale) console.log(`  ${r.what} -> ${r.as}`);
  }

  console.log(`\nFEATURE ROWS a tool cannot decide (${results.featureRows.length}) — human check:`);
  for (const r of results.featureRows) console.log(`  ${r.doc}:${r.line}  ${r.what}`);

  console.log(`\n(skipped ${results.skippedProse.length} prose lines containing ✗)`);
  process.exit(results.mapStale.length ? 1 : 0);
}

if (process.argv[1]?.split('\\').join('/').endsWith('tools/gap-audit.mjs')) main();
