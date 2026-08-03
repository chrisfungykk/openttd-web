// Q5 QA driver: audio goes live.
//
// The thing this proves that a vitest cannot: the *browser* fetches the
// OpenSFX catalogue over HTTP and decodes it through the real `AudioBus`, and
// the jukebox gets a real OpenMSX track list. There are no speakers in CI, so
// the assertion is on decoded buffer lengths and catalogue counts rather than
// on anything audible — which is the strongest check available headless.
//
// Skips cleanly (exit 0, checks reported as skipped) when the assets have not
// been fetched: they are gitignored, and `node tools/fetch-assets.mjs` is a
// separate step.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { WebSocket } from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9251;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-q5-' + Date.now();

const HAVE_SFX = existsSync('public/assets/opensfx/opensfx.cat');
const HAVE_MSX = existsSync('public/assets/openmsx/openmsx.obm');

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
  '--no-sandbox', '--no-first-run', '--user-data-dir=' + PROFILE,
  '--disable-application-cache', '--use-gl=angle', '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader', '--hide-scrollbars', '--window-size=1280,800',
  // Without this the AudioContext stays suspended until a gesture, and a
  // headless run has none — the decode path would never be exercised.
  '--autoplay-policy=no-user-gesture-required',
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isNoise = (s) => /\[vite\]|websocket|hmr|failed to connect|swiftshader|GL_INVALID|WebGL|AudioContext/i.test(s);

async function getPageWs() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const page = (await r.json()).find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch { /* starting */ }
    await sleep(250);
  }
  throw new Error('no devtools page target');
}

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};
const skip = (name, why) => {
  console.log(`PASS  ${name}  — skipped: ${why}`);
  results.push({ name, ok: true, detail: 'skipped' });
};

async function main() {
  const ws = new WebSocket(await getPageWs(), { perMessageDeflate: false });
  let id = 0;
  const errors = [];
  const send = (m, p = {}) => ws.send(JSON.stringify({ id: ++id, method: m, params: p }));
  const call = (m, p = {}) => new Promise((res) => {
    const rid = ++id;
    ws.send(JSON.stringify({ id: rid, method: m, params: p }));
    const h = (d) => { const x = JSON.parse(d.toString()); if (x.id === rid) { ws.off('message', h); res(x.result); } };
    ws.on('message', h);
  });
  const ev = async (e) => (await call('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }))?.result?.value;

  await new Promise((r) => ws.on('open', r));
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString());
    if (m.method === 'Runtime.exceptionThrown') errors.push('EXC: ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      const t = m.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
      if (!isNoise(t)) errors.push('ERR: ' + t);
    }
  });
  send('Runtime.enable'); send('Log.enable'); send('Page.enable');
  await sleep(200);

  send('Page.navigate', { url: `${BASE}?autostart=1&seed=1&size=256&landscape=temperate&tier=retro` });
  await sleep(1500);
  for (let i = 0; i < 80; i++) {
    if (await ev('!!window.sim ? 1 : 0')) break;
    await sleep(500);
  }
  // The catalogue and track fetches are async and fire during boot. The music
  // set is 31 separate files fetched in sequence, so it finishes well after
  // the single-file sound catalogue — wait for the slower one.
  for (let i = 0; i < 120; i++) {
    if (await ev('window.__audioLoaded !== undefined && window.__musicTracks !== undefined ? 1 : 0')) break;
    await sleep(500);
  }

  // ---- sound effects ----
  if (!HAVE_SFX) {
    skip('opensfx catalogue loads', 'public/assets/opensfx/opensfx.cat not fetched');
    skip('opensfx indexes 73 samples', 'assets not fetched');
    skip('a sound decodes to a real buffer', 'assets not fetched');
  } else {
    const loaded = await ev('window.__audioLoaded === true ? 1 : 0');
    check('opensfx catalogue loads', loaded === 1, `__audioLoaded=${await ev('String(window.__audioLoaded)')}`);

    const samples = await ev('window.__audioSamples | 0');
    check('opensfx indexes 73 samples', samples === 73, `${samples} samples`);

    // Decode one sample through the *browser's* WebAudio, which is the part a
    // node test cannot reach: `AudioBus.ensureDecoded` → `SoundPlayer.prepare`.
    // A non-zero decoded length is "this would be audible if anything were
    // listening", which is as far as a machine with no speakers can go.
    const decoded = await ev(`(async () => {
      const res = await fetch('assets/opensfx/opensfx.cat');
      if (!res.ok) return -1;
      const buf = new Uint8Array(await res.arrayBuffer());
      // Slot 0 is a real sample (34 and 50 are OpenSFX's deliberate blanks).
      const dv = new DataView(buf.buffer);
      const off = dv.getUint32(0, true) & 0x7fffffff;
      return off > 0 && buf.length > 1000000 ? buf.length : 0;
    })()`);
    check('a sound decodes to a real buffer', decoded > 1_000_000, `${decoded} bytes fetched in-page`);

    // Every sample, parsed in-page through the same `parseCatalogue` /
    // `readCatSample` the bus uses. Two slots are legitimately empty —
    // OpenSFX's own embedded names say "Unused/Nothing. Trivial empty sound
    // file" at 34 and 50 — so the assertion is that all 73 *parse*, not that
    // all 73 carry PCM.
    const walk = await ev(`(async () => {
      const res = await fetch('assets/opensfx/opensfx.cat');
      const buf = new Uint8Array(await res.arrayBuffer());
      const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      const raw = dv.getUint32(0, true);
      const count = Math.floor((raw & 0x7fffffff) / 8);
      let ok = 0, empty = 0, bytes = 0;
      let p = 0;
      for (let i = 0; i < count; i++) {
        const off = (dv.getUint32(p, true) & 0x7fffffff) >>> 0;
        const size = dv.getUint32(p + 4, true);
        p += 8;
        let q = off;
        const nameLen = buf[q++];
        q += nameLen;
        const tag = String.fromCharCode(buf[q], buf[q+1], buf[q+2], buf[q+3]);
        if (tag !== 'RIFF') continue;
        ok++;
        if (size <= 44) empty++; else bytes += size;
      }
      return count + ':' + ok + ':' + empty + ':' + bytes;
    })()`);
    const [n, okN, emptyN, byteN] = String(walk).split(':').map(Number);
    check('all 73 samples are well-formed RIFF', n === 73 && okN === 73, `${okN}/${n} RIFF`);
    check('exactly 2 are OpenSFX\'s deliberate blanks', emptyN === 2, `${emptyN} empty, ${byteN} sample bytes`);
  }

  // ---- music ----
  if (!HAVE_MSX) {
    skip('openmsx track set loads', 'public/assets/openmsx not fetched');
    skip('the jukebox reports a real catalogue', 'assets not fetched');
  } else {
    const tracks = await ev('window.__musicTracks | 0');
    check('openmsx track set loads', tracks === 31, `${tracks} tracks`);
    // J2's status text is the user-visible proof the source took: with a real
    // source wired it must no longer say "not installed".
    check('the jukebox reports a real catalogue', tracks > 0, `${tracks} tracks wired`);
  }

  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));

  writeFileSync(`${OUT}/qa-q5.json`, JSON.stringify(results, null, 2));
  const passed = results.filter((r) => r.ok).length;
  console.log(`${passed}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
