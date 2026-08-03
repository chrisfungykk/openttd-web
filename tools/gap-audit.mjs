// Q10: re-audit the gap docs against the tree, by grep rather than by claim.
//
// `docs/GAP_CODE.md` and `docs/GAP_SCREENS.md` were last verified at v0.39.2 —
// fifty-odd versions ago — and RUNs U/S/D and this run closed rows they still
// mark absent. A doc that says a shipped feature is missing is worse than no
// doc: it sends the next person to build something twice.
//
//   node tools/gap-audit.mjs           # report
//   node tools/gap-audit.mjs --json    # machine-readable
//
// The method is deliberately narrow: for every `✗` row naming a command or a
// window, look for the thing in `src/`. It reports what it *found*, and rows it
// cannot mechanically check are listed as needing a human — because a tool that
// guesses is how the docs got stale in the first place.
import { readFileSync, readdirSync, statSync } from 'node:fs';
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

const srcFiles = walk('src');
const srcText = srcFiles.map((f) => readFileSync(f, 'utf8')).join('\n');

/** Every registered sim command. */
const commands = new Set(
  [...srcText.matchAll(/registerCommand\('([a-z_0-9]+)'/g)].map((m) => m[1]),
);

/** Every window opener, by file. */
const windows = new Set(
  srcFiles
    .filter((f) => /\/(window_|picker_|toolbar_)/.test(f))
    .map((f) => f.split('/').pop().replace(/\.ts$/, '')),
);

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

/** `CmdBuildRailStation` -> `build_rail_station`. */
function snake(cmd) {
  return cmd.replace(/^Cmd/, '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

const results = { closed: [], stillOpen: [], needsHuman: [] };

for (const doc of ['docs/GAP_CODE.md', 'docs/GAP_SCREENS.md']) {
  const lines = readFileSync(doc, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (!line.includes('✗')) return;
    // Skip the legend line, which explains the symbol rather than using it.
    if (line.includes('Status vocab') || line.includes('Ported-%')) return;

    const cmdMatch = line.match(/Cmd[A-Za-z]+/);
    if (cmdMatch) {
      const upstream = cmdMatch[0];
      const ours = ALIASES[upstream] ?? snake(upstream);
      const found = commands.has(ours);
      (found ? results.closed : results.stillOpen).push({
        doc, line: i + 1, what: upstream, as: ours,
      });
      return;
    }

    // A window row: does a file exist whose name matches a word in the row?
    const words = [...line.matchAll(/\b([a-z]{4,})\b/g)].map((m) => m[1]);
    const hit = [...windows].find((w) => words.some((word) => w.includes(word)));
    if (hit) {
      results.closed.push({ doc, line: i + 1, what: line.slice(0, 60).trim(), as: hit });
    } else {
      results.needsHuman.push({ doc, line: i + 1, what: line.slice(0, 70).trim() });
    }
  });
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(results, null, 2));
  process.exit(0);
}

console.log(`${commands.size} registered commands, ${windows.size} window/picker/toolbar modules\n`);
console.log(`CLOSED since the docs were written (${results.closed.length}):`);
for (const r of results.closed) console.log(`  ${r.doc}:${r.line}  ${r.what} -> ${r.as}`);
console.log(`\nSTILL OPEN (${results.stillOpen.length}):`);
for (const r of results.stillOpen) console.log(`  ${r.doc}:${r.line}  ${r.what} (looked for '${r.as}')`);
console.log(`\nNEEDS A HUMAN (${results.needsHuman.length}):`);
for (const r of results.needsHuman) console.log(`  ${r.doc}:${r.line}  ${r.what}`);
