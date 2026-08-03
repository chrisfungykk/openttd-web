/**
 * Settings command (UI-I5) — routes the opt-in-mechanic toggles through the
 * command stream instead of mutating GameState directly from the settings
 * window. Direct mutation (windows_w.ts) bypassed replay/lockstep and risked
 * multiplayer desync; a command is recorded + replayed like any other. The
 * corpus contains no `set_setting`, so determinism stays byte-identical.
 *
 * U5 (spec 51) widens the key set to the whole opt-in flag surface, so the
 * settings tree has real content. Each key resolves to exactly one flag, and
 * the flags whose owner seeds a dedicated RNG go through that owner's `enable*`
 * method rather than the raw field — turning a mechanic on mid-game has to seed
 * its randomizer the same way boot does.
 */

import { registerCommand } from '../command';

export function registerSettingsCommands(): void {
  // set_setting {key, value: 0|1}
  registerCommand('set_setting', (state, cmd) => {
    const key = String(cmd.payload['key']);
    const on = Number(cmd.payload['value']) === 1;
    switch (key) {
      // ---- vehicles ----
      case 'breakdowns':
        if (on) state.trainManager.enableBreakdowns(state.seed);
        else state.trainManager.breakdownsEnabled = false;
        break;
      case 'rvBreakdowns':
        if (on) state.roadVehicles.enableBreakdowns(state.seed);
        else state.roadVehicles.breakdownsEnabled = false;
        break;
      // Q6: the two opt-ins Q2 and Q3 added, which had no settings key.
      case 'tileAnimation':
        // One-way: the animated-tile set is map state, so turning it *off*
        // mid-game would leave tiles marked animated with nothing advancing
        // them. Off is the default; a game that wants it says so once.
        if (on) state.enableTileAnimation();
        break;
      case 'grfGameplay':
        if (on) state.enableGrfGameplay();
        break;
      // Q4 (spec 96 §5): ship/aircraft service intervals, which have been a
      // saved field since pV with nothing reading them.
      case 'serviceIntervals':
        if (on) state.waterAir.enableServiceIntervals();
        else state.waterAir.serviceIntervalsEnabled = false;
        break;
      // Q4 (spec 96 §4): K5 found the breakdown model already correct for all
      // four vehicle types, and `WaterAirManager.enableBreakdowns` has existed
      // since P4f — with no settings key reaching it, so the feature was
      // callable only from a test. This is that switch.
      case 'waBreakdowns':
        if (on) state.waterAir.enableBreakdowns(state.seed);
        else state.waterAir.breakdownsEnabled = false;
        break;
      case 'timetables':
        if (on) {
          state.trainManager.enableTimetables();
          state.roadVehicles.enableTimetables();
          state.waterAir.enableTimetables();
        } else {
          state.trainManager.timetablesEnabled = false;
          state.roadVehicles.timetablesEnabled = false;
          state.waterAir.timetablesEnabled = false;
        }
        break;
      case 'crashes':
        if (on) {
          state.trainManager.enableCrashes(state.seed);
          state.roadVehicles.enableCrashes(state.seed);
        } else {
          state.trainManager.crashesEnabled = false;
          state.roadVehicles.crashesEnabled = false;
        }
        break;
      case 'autorenew':
        if (on) state.trainManager.enableAutorenew();
        else state.trainManager.autorenewEnabled = false;
        break;
      // ---- aircraft ----
      case 'airportFsm':
        state.waterAir.airportFsmDepthEnabled = on;
        break;
      case 'airportFta':
        state.waterAir.airportFtaEnabled = on;
        break;
      // ---- towns ----
      case 'townBuilds':
        state.townManager.townBuildsEnabled = on;
        // Give towns a visible 2×2 grid layout when town-builds turn on
        // (matches the prior window behaviour, now inside the command).
        if (on) for (const t of state.townManager.towns.values()) t.layout = 2;
        break;
      case 'vanillaTowns':
        state.townManager.vanillaTownsEnabled = on;
        break;
      case 'newTowns':
        state.townManager.newTownsEnabled = on;
        break;
      // ---- economy ----
      case 'dynamicIndustries':
        if (on) state.industryManager.enableDynamicOpen(state.seed);
        else state.industryManager.dynamicOpenEnabled = false;
        break;
      case 'perTypeCatchment':
        state.stationManager.perTypeCatchmentEnabled = on;
        break;
      // ---- K1: farmland/rail fences ----
      case 'fences':
        state.fencesEnabled = on;
        break;
      default:
        break;
    }
  });
}
