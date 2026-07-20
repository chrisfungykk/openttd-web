# Spec 20 — Cheats + game console

Upstream: ref/openttd @ 15.3 (`14ec60f2`).
- `src/cheat_type.h:26-37` — `Cheats` struct (9 cheats, each `{been_used, value}`)
- `src/cheat_gui.cpp:52` — `_money_cheat_amount = 10000000`
- `src/misc_cmd.cpp:220-223` — `CmdMoneyCheat(amount)` = `CommandCost(EXPENSES_OTHER, -amount)` → company balance += amount
- `src/console_cmds.cpp` — console command registry (concept)

## Cheats (`src/sim/cheats.ts`)

The nine upstream cheats: `magic_bulldozer`, `switch_company`, `money`, `crossing_tunnels`,
`no_jetcrash`, `change_date`, `setup_prod`, `edit_max_hl`, `station_rating`. Five are plain
boolean toggles gating behaviour (`magicBulldozer`, `crossingTunnels`, `noJetcrash`,
`setupProd`, `stationRating`); the rest are actions/targets. `Cheats` holds the boolean
flags and a `beenUsed` set (upstream tracks `been_used` per cheat, saved with the game).

`MONEY_CHEAT_AMOUNT = 10_000_000`. The money cheat adds `amount` to the balance — it flows
through the deterministic command system (`money_cheat` command) so replay + multiplayer
stay consistent.

## money_cheat command (`src/sim/commands/cheats.ts`)

`money_cheat { amount }` → `state.money += amount` (misc_cmd.cpp:222). Registered with the
other commands so it is captured in the log / lockstep stream.

## Console (`src/sim/console.ts`)

A text command interpreter: `register(name, handler)` and `exec(line, ctx)` →
`string[]` output. Parsing: whitespace-split; first token is the command, rest are args;
unknown command → `Unknown command: <name>`. Built-ins (`registerBuiltinConsole`):
- `help` — list registered commands
- `echo <text…>` — echo args
- `money [amount]` — no arg prints the balance; with an amount applies the money cheat
- `cheat <flag> [on|off]` — toggle/set a boolean cheat flag, reports the new state

Pure + deterministic (no DOM/random/wall-clock). Console applies the money cheat directly
to the context state for immediate feedback; in multiplayer it should submit the
`money_cheat` command instead (documented).

## Gate

`money_cheat` command raises the balance (via Simulation). Cheat flags toggle + record
`beenUsed`. Console executes builtins (help/echo/money/cheat) with expected output.

## Deferred (documented)

Wiring cheat flags into their gated behaviours (magic bulldozer clears industries;
no-jetcrash suppresses crashes; station-rating pins ratings) as those systems mature,
change-date / edit-max-hl / switch-company actions, cheats in save state, and the full
upstream console command set + variables + aliases + history.
