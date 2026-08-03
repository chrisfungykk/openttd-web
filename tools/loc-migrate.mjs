// Q7: the localization migration sweep.
//
// ~450 user-facing literals across ~114 files in src/ui. Hand-editing that is
// both slow and unreliable — the failure mode is a missed literal that nobody
// notices until a translator asks why one button is still English. So the
// sweep is mechanical and its *output* is reviewed, rather than each edit.
//
//   node tools/loc-migrate.mjs --report        list candidates, change nothing
//   node tools/loc-migrate.mjs --apply <file>  rewrite one file
//   node tools/loc-migrate.mjs --apply-all     rewrite every candidate file
//
// What counts as user-facing is deliberately narrow (see `isCandidate`): this
// tool proposes, and anything it is unsure about it leaves alone for a human.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = 'src/ui';
const STRINGS = 'src/ui/lang/strings.ts';

/** Files that legitimately hold raw text and must not be migrated. */
const SKIP_FILES = new Set([
  'src/ui/lang/strings.ts', // the table itself
  'src/ui/lang/format.ts', // format-code names
  'src/ui/lang/pack.ts', // pack-header keys
  'src/ui/lang/plural.ts', // plural-form tables
]);

/**
 * Files whose strings are *data*, not chrome — they name things the game
 * models rather than labelling the interface, and a translator would need the
 * underlying data localized instead. Left as literals on purpose, and the
 * structural test allowlists exactly this set.
 */
const ALLOWLIST = new Set([
  'src/ui/pix/window_spriteinspect.ts', // a developer tool
  'src/ui/perf_hud.ts', // a developer overlay
  'src/ui/theme.ts', // CSS property names
  'src/ui/pix/draw.ts', // canvas API strings
  'src/ui/pix/canvas.ts',
  'src/ui/minimap_modes.ts', // mode ids that double as labels
]);

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (p.endsWith('.ts')) out.push(p.split('\\').join('/'));
  }
  return out;
}

/**
 * Is this string literal user-facing text?
 *
 * The bar is deliberately high. A false positive turns a CSS class or an
 * object key into a broken lookup; a false negative just leaves a literal for
 * a human to catch. So: at least two characters, starts with a capital or is a
 * multi-word phrase, and contains no character that suggests it is code.
 */
function isCandidate(s) {
  // 2 is the floor, not 3: "OK" and "Go" are real buttons. A 1-character
  // string is never a label worth translating and is usually a separator.
  if (s.length < 2 || s.length > 90) return false;
  // Anything that looks like an identifier, path, selector, format or url.
  if (/[<>{}()[\]#$\\/_|=+*@]/.test(s)) return false;
  if (/^[a-z]+$/.test(s)) return false; // a bare lowercase word is an id
  if (/^[A-Z_]+$/.test(s)) return false; // a CONSTANT
  if (/^\d/.test(s)) return false;
  // Must contain a letter and read like a phrase: a capital start, or a space.
  if (!/[A-Za-z]/.test(s)) return false;
  return /^[A-Z]/.test(s) || s.includes(' ');
}

/** `Sell all` -> `STR_SELL_ALL`, disambiguated by the caller if it collides. */
function idFor(text) {
  const slug = text
    .replace(/[^A-Za-z0-9 ]/g, '')
    .trim()
    .split(/\s+/)
    .slice(0, 6)
    .join('_')
    .toUpperCase();
  return `STR_${slug || 'TEXT'}`;
}

/** Every single-quoted literal in a source file, with its offset. */
function literals(src) {
  const out = [];
  const re = /'((?:[^'\\\n]|\\.)*)'/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    out.push({ text: m[1], start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/**
 * Lines that must not be touched.
 *
 * The first version of this tool got a whole sweep wrong by missing the
 * comparison rules below: it rewrote `key === 'ArrowUp'` into
 * `key === str('STR_ARROWUP')` across the console and the text buffer, turning
 * keyboard *comparisons* into translated labels. A string being capitalised
 * says nothing about whether it is displayed — what matters is the syntactic
 * position it sits in.
 */
function isProtectedLine(line) {
  return /^\s*import\b/.test(line)
    || /^\s*\/\//.test(line)
    || /^\s*\*/.test(line)
    || line.includes('str(')
    || line.includes('lang/strings')
    // A comparison: the string is a value being matched, never a label.
    || /[=!]==?\s*'/.test(line)
    || /'\s*[=!]==?/.test(line)
    // A switch arm, a collection of ids, or a type annotation.
    || /^\s*case\s+'/.test(line)
    || /\.(has|get|set|includes|startsWith|endsWith|indexOf)\s*\(\s*'/.test(line)
    // A *type* annotation or a union of string-literal types. Narrow on
    // purpose: `title: 'Error',` is an object property, not a type, and an
    // earlier version of this rule swallowed every one of them.
    || /:\s*'[^']*'\s*\|/.test(line)
    || /^\s*(type|interface)/.test(line)
    || /readonly\s+[A-Za-z0-9_]+\s*:\s*'/.test(line);
}

/**
 * Positions where a literal *is* user-facing.
 *
 * The tool only rewrites a literal sitting in one of these, rather than
 * anything that looks like a phrase. Proposing less is the point: a missed
 * literal is a follow-up, a wrong one is a broken UI.
 */
const LABEL_CONTEXTS = [
  /\blabel\(\s*$/,
  /\btextBtn\(\s*[A-Za-z0-9_.+ ]+,\s*$/,
  /\bimgBtn\(\s*[A-Za-z0-9_.+ ]+,\s*$/,
  /\bdropdown\(\s*[A-Za-z0-9_.+ ]+,\s*$/,
  /\binset\(\s*$/,
  /\btitle:\s*$/,
  /\btext:\s*$/,
  /\btooltip:\s*$/,
  /\bcaption:\s*$/,
  /\bsetTooltip\(\s*[A-Za-z0-9_.+ ]+,\s*$/,
];

/** Is the literal at `start` in a position that renders it to the player? */
function inLabelContext(src, start) {
  const before = src.slice(Math.max(0, start - 80), start);
  return LABEL_CONTEXTS.some((re) => re.test(before));
}

function analyse(file) {
  const src = readFileSync(file, 'utf8');
  const lines = src.split('\n');
  const found = [];
  let offset = 0;
  for (const line of lines) {
    if (!isProtectedLine(line)) {
      for (const lit of literals(line)) {
        const at = offset + lit.start;
        if (isCandidate(lit.text) && inLabelContext(src, at)) {
          found.push({ text: lit.text, start: at, end: offset + lit.end });
        }
      }
    }
    offset += line.length + 1;
  }
  return { src, found };
}

const argv = process.argv.slice(2);
const files = walk(ROOT).filter((f) => !SKIP_FILES.has(f) && !ALLOWLIST.has(f));

if (argv.includes('--report')) {
  const byFile = [];
  const all = new Map();
  for (const f of files) {
    const { found } = analyse(f);
    if (found.length === 0) continue;
    byFile.push([f, found.length]);
    for (const c of found) all.set(c.text, (all.get(c.text) ?? 0) + 1);
  }
  byFile.sort((a, b) => b[1] - a[1]);
  for (const [f, n] of byFile) console.log(String(n).padStart(4), relative('.', f));
  console.log(`\n${byFile.reduce((n, [, c]) => n + c, 0)} candidates across ${byFile.length} files`);
  console.log(`${all.size} distinct strings`);
  process.exit(0);
}

const applyAll = argv.includes('--apply-all');
const one = argv[argv.indexOf('--apply') + 1];
const targets = applyAll ? files : one ? [one.split('\\').join('/')] : [];
if (targets.length === 0) {
  console.error('usage: --report | --apply <file> | --apply-all');
  process.exit(2);
}

// Existing ids, so a second run does not redefine what the first added.
const stringsSrc = readFileSync(STRINGS, 'utf8');
const existing = new Map();
for (const m of stringsSrc.matchAll(/^\s*(STR_[A-Z0-9_]+):\s*'((?:[^'\\]|\\.)*)'/gm)) {
  existing.set(m[2], m[1]);
}

const added = new Map();
let rewritten = 0;

for (const file of targets) {
  const { src, found } = analyse(file);
  if (found.length === 0) continue;

  let out = '';
  let last = 0;
  for (const c of found) {
    // Reuse an id whose text already matches — one string, one id.
    let id = existing.get(c.text) ?? added.get(c.text);
    if (!id) {
      id = idFor(c.text);
      // Collision with a *different* text: suffix until unique.
      let n = 2;
      const taken = new Set([...existing.values(), ...added.values()]);
      while (taken.has(id)) id = `${idFor(c.text)}_${n++}`;
      added.set(c.text, id);
    }
    out += src.slice(last, c.start) + `str('${id}')`;
    last = c.end;
  }
  out += src.slice(last);

  // The import, if the file does not already have one.
  if (!out.includes("from '../lang/strings'") && !out.includes("from './lang/strings'")
      && !out.includes("from '../../ui/lang/strings'")) {
    const depth = file.startsWith('src/ui/pix/') || file.startsWith('src/ui/pickers/') ? '../lang/strings' : './lang/strings';
    const firstImport = out.indexOf('import ');
    if (firstImport >= 0) {
      out = out.slice(0, firstImport) + `import { str } from '${depth}';\n` + out.slice(firstImport);
    }
  }

  writeFileSync(file, out);
  rewritten++;
  console.log(`rewrote ${relative('.', file)} (${found.length})`);
}

if (added.size > 0) {
  const block = [...added.entries()]
    .map(([text, id]) => `  ${id}: '${text.split("'").join("\\'")}',`)
    .join('\n');
  console.log(`\n// ${added.size} new ids — append to ${STRINGS}:\n${block}`);
}
console.log(`\n${rewritten} files rewritten, ${added.size} new ids`);
