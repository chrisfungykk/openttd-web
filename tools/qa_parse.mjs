// H2: the pure parts of the QA runner and the golden differ, split out so the
// vitest suite can cover them. tools/qa-run.mjs and tools/golden.mjs are CDP
// and filesystem drivers around these; the parsing and the pixel maths are
// here, where they can be tested without a browser.

/** `PASS  the atlas packed …  — {"found":2}` → one check record. */
const CHECK_RE = /^(PASS|FAIL)\s{2}(.+?)(?:\s+—\s+(.*))?$/;
const TALLY_RE = /^(\d+)\/(\d+) checks passed$/;

/**
 * Parse a driver's stdout into its checks and its self-reported tally.
 *
 * The drivers all print the same two shapes (see tools/qa-d8.mjs). Anything
 * else on stdout — scene banners, sprite counts, stray logs — is ignored, which
 * is what lets the runner read drivers written before it existed.
 */
export function parseDriverOutput(stdout) {
  const checks = [];
  let tally = null;
  for (const raw of String(stdout).split(/\r?\n/)) {
    const line = raw.trim();
    const m = CHECK_RE.exec(line);
    if (m) {
      checks.push({ ok: m[1] === 'PASS', name: m[2].trim(), detail: m[3]?.trim() ?? '' });
      continue;
    }
    const t = TALLY_RE.exec(line);
    if (t) tally = { passed: Number(t[1]), total: Number(t[2]) };
  }
  return { checks, tally };
}

/**
 * Whether a finished driver run counts as a pass.
 *
 * A driver that printed no checks and exited non-zero is a *harness* failure
 * (no Chrome, no dev server), not a clean run of zero checks — that distinction
 * is why `ran` is separate from the check tally.
 */
export function driverVerdict({ exitCode, checks }) {
  const failed = checks.filter((c) => !c.ok).length;
  const ran = checks.length > 0;
  return {
    ok: exitCode === 0 && ran && failed === 0,
    ran,
    passed: checks.length - failed,
    total: checks.length,
  };
}

/**
 * Per-pixel RGB distance, summed over the three channels (0-765).
 * Alpha is ignored: a screenshot is opaque, and a differing alpha with
 * identical colour is not a visible change.
 */
export function pixelDistance(a, ai, b, bi) {
  return Math.abs(a[ai] - b[bi])
    + Math.abs(a[ai + 1] - b[bi + 1])
    + Math.abs(a[ai + 2] - b[bi + 2]);
}

/**
 * Compare two decoded images: the share of pixels differing by more than
 * `pixelThreshold`, and the worst single-pixel distance.
 *
 * Perceptual rather than byte-exact because SwiftShader is not bit-stable
 * across runs; see the header of tools/golden.mjs for why that tolerance is
 * the difference between a check that runs and one that gets switched off.
 */
export function compareImages(a, b, pixelThreshold = 24) {
  if (a.width !== b.width || a.height !== b.height) {
    return { sizeMismatch: true, ratio: 1, differing: -1, pixels: -1, maxDistance: 765 };
  }
  const pixels = a.width * a.height;
  let differing = 0;
  let maxDistance = 0;
  for (let i = 0; i < pixels; i++) {
    const d = pixelDistance(a.data, i * a.channels, b.data, i * b.channels);
    if (d > maxDistance) maxDistance = d;
    if (d > pixelThreshold) differing++;
  }
  return { sizeMismatch: false, ratio: differing / pixels, differing, pixels, maxDistance };
}
