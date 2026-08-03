r"""Migrate the 20 literals the sweep's `isCandidate` filter rejected (Q7).

`loc-migrate.mjs` refuses any literal containing `/`, `(`, `)` and friends,
because those usually mean a path, a selector or a format string. That rule is
right for the sweep and wrong for exactly these: "Bridge / Tunnel" and
"(no signs placed)" are labels that happen to contain punctuation.

Listing them explicitly is the honest way to handle a filter's false
negatives — each one is a decision, and it is recorded here rather than by
loosening a rule that would then admit real code.
"""
import io
import re

# (file, literal, id)
ITEMS = [
    ('src/ui/pickers/signal_picker.ts', 'One-way path signal (no entry)', 'STR_ONEWAY_PATH_SIGNAL'),
    ('src/ui/pix/chrome.ts', 'Pin window (ctrl-click: remember)', 'STR_PIN_WINDOW'),
    ('src/ui/pix/demo.ts', 'OK', 'STR_BUTTON_OK'),
    ('src/ui/pix/dialog.ts', 'OK', 'STR_BUTTON_OK'),
    ('src/ui/pix/picker_bridge.ts', 'Sort ascending / descending', 'STR_SORT_ORDER_TOOLTIP'),
    ('src/ui/pix/toolbar_land.ts', 'Tree type grid + forest modes', 'STR_TREE_PICKER_TOOLTIP'),
    ('src/ui/pix/toolbar_rail.ts', 'Bridge / Tunnel', 'STR_BRIDGE_TUNNEL'),
    ('src/ui/pix/toolbar_rail.ts', 'Signal type + drag density picker', 'STR_SIGNAL_PICKER_TOOLTIP'),
    ('src/ui/pix/toolbar_rail.ts', 'Station platform / length / coverage picker', 'STR_STATION_PICKER_TOOLTIP'),
    ('src/ui/pix/toolbar_road.ts', 'Road / tram', 'STR_ROAD_TRAM'),
    ('src/ui/pix/toolbar_road.ts', 'Bridge / Tunnel', 'STR_BRIDGE_TUNNEL'),
    ('src/ui/pix/windows_w.ts', 'Income graph (recent quarters)', 'STR_INCOME_GRAPH'),
    ('src/ui/pix/window_buildvehicle.ts', 'Sort ascending / descending', 'STR_SORT_ORDER_TOOLTIP'),
    ('src/ui/pix/window_graph.ts', '(no data yet)', 'STR_NO_DATA_YET'),
    ('src/ui/pix/window_hangar.ts', '(no aircraft)', 'STR_NO_AIRCRAFT'),
    ('src/ui/pix/window_hangar.ts', 'Aircraft / hangars', 'STR_AIRCRAFT_HANGARS'),
    ('src/ui/pix/window_hotkeys.ts', 'Click a command, then press the key to bind it (Esc cancels)', 'STR_HOTKEY_BIND_HINT'),
    ('src/ui/pix/window_query.ts', 'OK', 'STR_BUTTON_OK'),
    ('src/ui/pix/window_signs.ts', '(no signs placed)', 'STR_NO_SIGNS_PLACED'),
]

# The build-vehicle tooltip names a limitation Q6 removed: the text field it
# says is missing now exists, so this is a text fix as well as a migration.
RETEXT = [
    ('src/ui/pix/window_buildvehicle.ts',
     re.compile(r"'Rename the selected engine \(needs a text field[^']*'"),
     "str('STR_RENAME_ENGINE_TOOLTIP')",
     'STR_RENAME_ENGINE_TOOLTIP', 'Rename the selected engine'),
]

new_ids = {}

for path, text, sid in ITEMS:
    s = io.open(path, encoding='utf-8').read()
    lit = "'" + text + "'"
    if lit not in s:
        print('  skip (not found):', path, text)
        continue
    s = s.replace(lit, "str('%s')" % sid)
    if "lang/strings'" not in s:
        rel = '../lang/strings' if '/pix/' in path or '/pickers/' in path else './lang/strings'
        end = s.index('*/') + 2
        s = s[:end] + "\n\nimport { str } from '%s';" % rel + s[end:]
    io.open(path, 'w', encoding='utf-8').write(s)
    new_ids[sid] = text

for path, pattern, repl, sid, text in RETEXT:
    s = io.open(path, encoding='utf-8').read()
    s2 = pattern.sub(repl, s)
    if s2 != s:
        io.open(path, 'w', encoding='utf-8').write(s2)
        new_ids[sid] = text

# Append whatever is genuinely new to the table.
P = 'src/ui/lang/strings.ts'
table = io.open(P, encoding='utf-8').read()
lines = []
for sid, text in new_ids.items():
    if re.search(r"^\s*%s:" % sid, table, re.M):
        continue
    lines.append("  %s: '%s'," % (sid, text.replace("'", "\\'")))
if lines:
    i = table.rindex('\n};', 0, table.index('export function currentPack'))
    block = ("\n\n  // ---- Q7: the literals the sweep's filter rejected for their\n"
             "  // punctuation — each one a decision, listed in tools/loc-finish.py. ----\n"
             + "\n".join(lines))
    table = table[:i] + block + table[i:]
    io.open(P, 'w', encoding='utf-8').write(table)

print('migrated %d literals, %d new ids' % (len(ITEMS) + len(RETEXT), len(lines)))
