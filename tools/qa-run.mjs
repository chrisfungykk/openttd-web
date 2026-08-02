// H2 (Roadmap v5): the QA runner.
//
// Twenty-one one-off CDP drivers accumulated in tools/ over RUN U/S/P/D, each
// written for its own phase gate and then never run again — they were outside
// package.json, so nothing but a hand-typed `node tools/qa-d8.mjs` ever
// executed them, and a later phase could break one silently. This runs them all
// against one dev server, aggregates the per-check results, and exits non-zero
// if any driver fails.
//
// Every driver already prints its checks in one shape:
//
//   PASS  <name>[  — detail]
//   FAIL  <name>[  — detail]
//   N/M checks passed
//
// so the runner parses stdout rather than requiring each to be rewritten. A
// driver that exits non-zero without printing any check still counts as failed.
//
// Usage:
//   node tools/qa-run.mjs [url] [--only d1,d8] [--skip p3] [--json <path>]
//                         [--jobs 1] [--list]
//
// Exit codes: 0 every driver passed, 1 at least one failed, 2 harness failure.
import { spawn } from 'node:child_process';
import { readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDriverOutput, driverVerdict } from './qa_parse.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : null;
};
const has = (name) => argv.includes(`--${name}`);

const BASE = argv.find((a) => !a.startsWith('--') && /^https?:/.test(a)) ?? 'http://localhost:5177';
const OUT = flag('json') ?? join(HERE, 'benchmark-scenes', 'out', 'qa-run.json');
// Drivers drive a shared browser profile and a fixed CDP port each, so they are
// serial by default. `--jobs` is offered for a box with spare cores and drivers
// whose ports do not collide; the default of 1 is the safe one.
const JOBS = Math.max(1, Number(flag('jobs') ?? 1) || 1);
const TIMEOUT_MS = Number(flag('timeout') ?? 240_000);

/**
 * Every `qa-<name>.mjs` in tools/, minus the two that are not check drivers:
 * `qa-screenshots` is the visual gate (its own npm script, different output),
 * and `qa-run` is this file.
 */
const NOT_DRIVERS = new Set(['screenshots', 'run']);
const drivers = readdirSync(HERE)
  .filter((f) => /^qa-.+\.mjs$/.test(f))
  .map((f) => ({ name: f.slice(3, -4), file: join(HERE, f) }))
  .filter((d) => !NOT_DRIVERS.has(d.name))
  .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));

const only = flag('only')?.split(',').map((s) => s.trim()).filter(Boolean);
const skip = flag('skip')?.split(',').map((s) => s.trim()).filter(Boolean) ?? [];
const selected = drivers
  .filter((d) => (only ? only.includes(d.name) : true))
  .filter((d) => !skip.includes(d.name));

if (has('list')) {
  for (const d of selected) console.log(d.name);
  process.exit(0);
}
if (selected.length === 0) {
  console.error(`no driver matches --only ${only?.join(',')}`);
  process.exit(2);
}

function runDriver(d) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [d.file, BASE], {
      cwd: join(HERE, '..'),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (b) => { stdout += b.toString(); });
    child.stderr.on('data', (b) => { stderr += b.toString(); });
    const timer = setTimeout(() => {
      child.kill();
      stderr += `\n[qa-run] killed after ${TIMEOUT_MS}ms`;
    }, TIMEOUT_MS);
    child.on('close', (code) => {
      clearTimeout(timer);
      const { checks, tally } = parseDriverOutput(stdout);
      resolve({
        name: d.name,
        ...driverVerdict({ exitCode: code, checks }),
        exitCode: code,
        ms: Date.now() - started,
        tally,
        checks,
        stderr: stderr.trim().slice(0, 2000),
      });
    });
  });
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

async function main() {
  console.log(`qa-run: ${selected.length} drivers against ${BASE}` + (JOBS > 1 ? ` (jobs ${JOBS})` : ''));
  const results = await pool(selected, JOBS, async (d) => {
    process.stdout.write(`\n=== ${d.name}\n`);
    const r = await runDriver(d);
    for (const c of r.checks) {
      process.stdout.write(`    ${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.detail ? `  — ${c.detail}` : ''}\n`);
    }
    if (!r.ran) process.stdout.write(`    (no checks printed; exit ${r.exitCode})\n`);
    if (r.stderr) process.stdout.write(`    stderr: ${r.stderr.split('\n')[0]}\n`);
    process.stdout.write(`    ${r.passed}/${r.total} · ${(r.ms / 1000).toFixed(1)}s · ${r.ok ? 'OK' : 'FAIL'}\n`);
    return r;
  });

  const failed = results.filter((r) => !r.ok);
  const checksTotal = results.reduce((a, r) => a + r.total, 0);
  const checksPassed = results.reduce((a, r) => a + r.passed, 0);

  console.log('\n---- summary ----');
  for (const r of results) {
    console.log(`${r.ok ? 'OK  ' : 'FAIL'}  ${r.name.padEnd(6)}  ${r.passed}/${r.total}`);
  }
  console.log(
    `\n${results.length - failed.length}/${results.length} drivers OK · `
    + `${checksPassed}/${checksTotal} checks passed`,
  );

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify({
    base: BASE,
    when: new Date().toISOString(),
    drivers: results.length,
    driversOk: results.length - failed.length,
    checks: checksTotal,
    checksPassed,
    results,
  }, null, 2));
  console.log(`report -> ${OUT}`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error('qa-run FAIL', e); process.exit(2); });
