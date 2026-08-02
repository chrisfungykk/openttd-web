// H2 (Roadmap v5): golden-image comparison for the screenshot QA gate.
//
// `qa-screenshots.mjs` proves a scene *rendered* — draw calls happened, no
// console errors, the PNG is not blank. It cannot tell you the scene rendered
// the same as last week: a regression that turns every roof black still draws
// the same triangles. This is that check: a per-scene baseline PNG, and a
// perceptual diff against it.
//
// Perceptual, not byte-exact, because SwiftShader is not bit-stable across runs
// (dithering, driver-version rounding, and our own day-night cycle move a few
// least-significant bits). A byte comparison would fail on every run and get
// switched off within a week, which is worse than no check. So: per-pixel
// distance in RGB, a pixel counts as different only past `PIXEL_THRESHOLD`, and
// the scene fails only if the *share* of differing pixels passes `MAX_DIFF`.
//
// Baselines live in tools/benchmark-scenes/golden/ and are committed. Blessing
// a new baseline is deliberate and explicit (`--bless`), because that is the
// step where a real regression gets frozen in if it is done carelessly.
//
// Usage:
//   node tools/golden.mjs                 compare out/*.png against golden/
//   node tools/golden.mjs --bless         copy out/*.png over golden/
//   node tools/golden.mjs --bless d4-*    bless only matching scenes
//   node tools/golden.mjs --out <dir> --golden <dir> --max-diff 0.02
//
// Exit codes: 0 every scene within tolerance (or blessed), 1 a scene differs,
// 2 harness failure (no baselines, unreadable PNG).
import {
  readdirSync, writeFileSync, mkdirSync, existsSync, copyFileSync,
} from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareImages } from './qa_parse.mjs';
import { readPng } from './png.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : null;
};
const has = (name) => argv.includes(`--${name}`);

const OUT = flag('out') ?? join(HERE, 'benchmark-scenes', 'out');
const GOLDEN = flag('golden') ?? join(HERE, 'benchmark-scenes', 'golden');
const REPORT = flag('report') ?? join(OUT, 'golden.json');

/**
 * How far apart two pixels must be (summed |ΔR|+|ΔG|+|ΔB|, 0-765) before they
 * count as different at all. 24 absorbs SwiftShader's dithering and our
 * sub-frame day-night drift without absorbing a colour change you could see.
 */
const PIXEL_THRESHOLD = Number(flag('pixel-threshold') ?? 24);

/**
 * The share of differing pixels a scene may have and still pass. 1% is roughly
 * "a few vehicles moved a tile"; a changed material, a missing layer or a
 * different camera all land far above it.
 */
const MAX_DIFF = Number(flag('max-diff') ?? 0.01);

// The PNG reader is tools/png.mjs; the comparison is `compareImages` in
// tools/qa_parse.mjs. Both are pure and covered by test/tools/qa_h2.test.ts.

// ---- main ----------------------------------------------------------------

const shots = existsSync(OUT)
  ? readdirSync(OUT).filter((f) => f.endsWith('.png')).sort()
  : [];
if (shots.length === 0) {
  console.error(`no PNGs in ${OUT} — run \`npm run qa:screenshots\` first`);
  process.exit(2);
}

if (has('bless')) {
  const pattern = argv[argv.indexOf('--bless') + 1];
  const glob = pattern && !pattern.startsWith('--') ? pattern : null;
  const match = (name) => {
    if (!glob) return true;
    const re = new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
    return re.test(name);
  };
  mkdirSync(GOLDEN, { recursive: true });
  let n = 0;
  for (const f of shots) {
    if (!match(basename(f, '.png'))) continue;
    copyFileSync(join(OUT, f), join(GOLDEN, f));
    console.log(`blessed ${f}`);
    n++;
  }
  console.log(`\n${n} baseline${n === 1 ? '' : 's'} written to ${GOLDEN}`);
  console.log('Commit them — a baseline is only meaningful if it is the one in git.');
  process.exit(0);
}

if (!existsSync(GOLDEN) || readdirSync(GOLDEN).filter((f) => f.endsWith('.png')).length === 0) {
  console.error(`no baselines in ${GOLDEN}`);
  console.error('Run `node tools/golden.mjs --bless` once the current output is known good.');
  process.exit(2);
}

const results = [];
let failed = 0;
let missing = 0;
for (const f of shots) {
  const name = basename(f, '.png');
  const goldenPath = join(GOLDEN, f);
  if (!existsSync(goldenPath)) {
    // A new scene is not a regression — it is a scene with no baseline yet.
    console.log(`SKIP  ${name}  — no baseline (bless it to start tracking)`);
    results.push({ scene: name, ok: true, baseline: false });
    missing++;
    continue;
  }
  let cmp;
  try {
    cmp = compareImages(readPng(join(OUT, f)), readPng(goldenPath), PIXEL_THRESHOLD);
  } catch (e) {
    console.log(`FAIL  ${name}  — ${e.message}`);
    results.push({ scene: name, ok: false, baseline: true, error: e.message });
    failed++;
    continue;
  }
  const ok = !cmp.sizeMismatch && cmp.ratio <= MAX_DIFF;
  if (!ok) failed++;
  const pct = (cmp.ratio * 100).toFixed(3);
  console.log(
    `${ok ? 'OK  ' : 'FAIL'}  ${name}  — ${pct}% differing`
    + (cmp.sizeMismatch ? ' (size mismatch)' : ` · max Δ ${cmp.maxDistance}/765`),
  );
  results.push({ scene: name, ok, baseline: true, ...cmp });
}

mkdirSync(dirname(REPORT), { recursive: true });
writeFileSync(REPORT, JSON.stringify({
  when: new Date().toISOString(),
  pixelThreshold: PIXEL_THRESHOLD,
  maxDiff: MAX_DIFF,
  compared: results.filter((r) => r.baseline).length,
  failed,
  results,
}, null, 2));

console.log(
  `\n${results.length - failed} / ${results.length} scenes within tolerance`
  + (missing ? ` (${missing} without a baseline)` : ''),
);
console.log(`report -> ${REPORT}`);
if (failed > 0) {
  console.log('\nA failing scene is either a regression or an intended change.');
  console.log('If intended: eyeball the PNG, then `node tools/golden.mjs --bless <scene>`.');
}
process.exit(failed > 0 ? 1 : 0);
