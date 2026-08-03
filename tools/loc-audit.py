r"""List raw user-facing literals still in src/ui (Q7).

The same rule the structural test enforces, runnable from the shell so the
remainder can be read and fixed rather than only counted.
"""
import io
import os
import re

LABEL = re.compile(
    r"\b(?:label|inset)\(\s*'([^']{2,})'"
    r"|(?:textBtn|imgBtn|dropdown|setTooltip)\(\s*[A-Za-z0-9_.+ ]+,\s*'([^']{2,})'"
    r"|(?:title|text|tooltip|caption):\s*'([^']{2,})'"
)

ALLOWED = {
    'lang/strings.ts', 'lang/format.ts', 'lang/pack.ts', 'lang/plural.ts',
    'pix/window_spriteinspect.ts', 'perf_hud.ts', 'theme.ts',
    'pix/draw.ts', 'pix/canvas.ts', 'minimap_modes.ts',
}

n = 0
for root, _dirs, files in os.walk('src/ui'):
    for f in files:
        if not f.endswith('.ts'):
            continue
        p = os.path.join(root, f).replace(os.sep, '/')
        rel = p[len('src/ui/'):]
        if rel in ALLOWED:
            continue
        s = io.open(p, encoding='utf-8', errors='replace').read()
        for m in LABEL.finditer(s):
            t = m.group(1) or m.group(2) or m.group(3)
            if t:
                n += 1
                print('%s: %r' % (rel, t))
print('\n%d remaining' % n)
