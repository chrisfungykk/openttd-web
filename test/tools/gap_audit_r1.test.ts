/**
 * R1: the gap-audit tool's own correctness.
 *
 * The audit exists because the gap docs went 55 versions stale, and it is the
 * only thing standing between the next reader and a doc that says a shipped
 * feature is missing. That makes the tool itself load-bearing, and the Q10
 * version was wrong in a way nothing caught: it matched window rows by
 * substring, so a prose line closed itself against `window_buildvehicle` on the
 * word "build" and `picker_bridge` closed six unrelated rows on the letters
 * "ridge". A tool that over-reports "closed" recreates exactly the stale-doc
 * problem it was written to prevent, and does it silently.
 *
 * These tests pin the three properties that matter: prose is never counted as a
 * closed row, feature rows go to a human rather than to a verdict, and the
 * `WC_* → module` id-map points only at files that exist — so a rename fails the
 * run instead of passing quietly.
 *
 * `classifyRow` is pure and takes the "is this command registered" predicate as
 * an argument, so the classification half needs no filesystem at all; only
 * `auditWindows` touches disk, and it takes an `exists` injection too.
 */

import { describe, it, expect } from 'vitest';
// @ts-expect-error — plain-JS tooling module, no types by design
import { classifyRow, auditWindows, WINDOWS, OPEN_WINDOWS } from '../../tools/gap-audit.mjs';

/** Nothing is registered — every command row must read as open. */
const noCommands = () => false;
/** Everything is registered — every command row must read as closed. */
const allCommands = () => true;

interface Row { kind: string; what: string; as?: string }

describe('classifyRow — the Q10 regression', () => {
  it('does not count a prose line as a closed row', () => {
    // Verbatim from GAP_CODE.md:194. The old tool closed it against
    // `window_buildvehicle`, because that filename contains "build".
    const prose =
      '**Command tally (v2, at the F run)**: upstream ≈130 player commands; ~37 ✗.';
    const row = classifyRow(prose, allCommands) as Row;
    expect(row.kind).toBe('prose');
  });

  it('does not close a picker row on an incidental letter run', () => {
    // The old tool matched `picker_bridge` against the word "grid"/"ridge"
    // inside unrelated rows. A widget row is a human-check row, full stop.
    const row = classifyRow('| Coverage highlight | HIGHLIGHT_OFF/ON | — | ✗ |', allCommands) as Row;
    expect(row.kind).toBe('feature');
  });

  it('sends four-column widget rows to a human', () => {
    for (const line of [
      '| Catchment highlight | CATCHMENT | — | ✗ |',
      '| Manage dropdown | MANAGE_VEHICLES_DROPDOWN | — | ✗ |',
      '| Production graph | GRAPH | — | ✗ |',
    ]) {
      expect((classifyRow(line, allCommands) as Row).kind).toBe('feature');
    }
  });

  it('skips the legend line that explains the symbol rather than using it', () => {
    const legend = 'Status vocab: **done** … Feature status: ✓ present · ~ partial · ✗ absent.';
    expect((classifyRow(legend, allCommands) as Row).kind).toBe('prose');
  });
});

describe('classifyRow — command rows', () => {
  it('reads a command row as closed when the command is registered', () => {
    const row = classifyRow('| CmdBuildRailStation | — | ✗ |', allCommands) as Row;
    expect(row).toMatchObject({ kind: 'command-closed', what: 'CmdBuildRailStation', as: 'build_rail_station' });
  });

  it('reads the same row as open when it is not', () => {
    const row = classifyRow('| CmdBuildRailStation | — | ✗ |', noCommands) as Row;
    expect(row.kind).toBe('command-open');
  });

  it('maps renamed commands through the explicit alias table', () => {
    // A name we cannot map is reported unmapped rather than guessed at — that
    // is why the alias table is a literal and not a heuristic.
    expect((classifyRow('| CmdRemoveSignalTrack |', allCommands) as Row).as).toBe('remove_signal_line');
    expect((classifyRow('| CmdTurnRoadVeh |', allCommands) as Row).as).toBe('rv_turn');
    expect((classifyRow('| CmdDepotSellAllVehicles |', allCommands) as Row).as).toBe('depot_sell_all');
  });

  it('snake-cases an unaliased command name', () => {
    expect((classifyRow('| CmdOpenCloseAirport |', allCommands) as Row).as).toBe('open_close_airport');
  });
});

describe('auditWindows — the id-map', () => {
  it('names no file that has been renamed or deleted', () => {
    // The point of an explicit map over substring matching: when a module
    // moves, this fails loudly. A non-empty `stale` also exits the tool 1.
    expect(auditWindows().stale).toEqual([]);
  });

  it('reports a stale entry rather than silently passing', () => {
    const { stale, closed } = auditWindows((p: string) => !p.includes('window_smallmap'));
    expect(stale.map((r: Row) => r.what)).toContain('WC_SMALLMAP');
    expect(closed.map((r: Row) => r.what)).not.toContain('WC_SMALLMAP');
  });

  it('records out-of-scope windows as a decision, not as a missing file', () => {
    const closed = auditWindows().closed as Row[];
    const osk = closed.find((r) => r.what === 'WC_OSK');
    expect(osk?.as).toMatch(/out of scope/);
  });

  it('tags every open window with the RUN R phase that closes it', () => {
    const open = auditWindows().open as Row[];
    expect(open.length).toBeGreaterThan(0);
    for (const row of open) expect(row.as).toMatch(/^open — R\d+$/);
  });

  it('keeps the two maps disjoint', () => {
    // A window cannot be both shipped and open; overlap would mean the map
    // disagrees with itself and the report would double-count.
    const shipped = new Set(Object.keys(WINDOWS as Record<string, unknown>));
    for (const wc of Object.keys(OPEN_WINDOWS as Record<string, unknown>)) {
      expect(shipped.has(wc), wc).toBe(false);
    }
  });
});
