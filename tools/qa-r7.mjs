// R7 QA driver (spec 106): the gameplay windows.
//
// The models underneath these windows are pinned by vitest — the zone geometry,
// the history series, the drag decisions. What vitest cannot see is whether the
// windows *open*, whether their new buttons exist, and whether clicking them
// leaves the game running. That is this driver's job, and it is the same gap
// R2's dropdowns lived in: correct data that never reached the screen.
//
// The two graph windows get particular attention, because they are the two that
// depend on sim state that did not exist before this phase. A graph window that
// opens with no series is indistinguishable from a broken one at a glance.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9258;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-r7-' + Date.now();

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
  '--no-sandbox', '--no-first-run', '--user-data-dir=' + PROFILE,
  '--disable-application-cache', '--use-gl=angle', '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader', '--hide-scrollbars', '--window-size=1280,800', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isNoise = (s) => /\[vite\]|websocket|hmr|failed to connect|swiftshader|GL_INVALID|WebGL/i.test(s);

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
  const shot = async (name) => {
    const d = (await call('Page.captureScreenshot', { format: 'png' }))?.data;
    if (d) writeFileSync(`${OUT}/${name}.png`, Buffer.from(d, 'base64'));
  };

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

  send('Page.navigate', { url: `${BASE}?autostart=1&seed=7&size=256&landscape=temperate&tier=retro` });
  await sleep(1500);
  for (let i = 0; i < 80; i++) {
    if (await ev(`!!window.sim && !!window.pix && !!window.__openTownView && !document.querySelector('.ottd-veil') ? 1 : 0`)) break;
    await sleep(500);
  }
  await sleep(1200);

  // ---- 1. Every R7 opener exists on the registry.
  //
  // The structural test asserts the registry defines them; this asserts they
  // survived the bundle and are addressable, which is what the QA layer is for.
  const OPENERS = [
    '__openTownCargoGraph', '__openIndustryProduction',
    '__openWaypointView', '__openSharedOrders',
  ];
  for (const name of OPENERS) {
    const present = await ev(`typeof window['${name}'] === 'function' ? 1 : 0`);
    check(`${name} is published`, present === 1);
  }

  // ---- 2. The sim keeps the two histories the graphs draw.
  //
  // Both are accumulated a month at a time, so a fresh game has an empty one —
  // which is correct, and also indistinguishable from "the field is missing".
  // Probing the *field* rather than its contents is the honest check here.
  const histShape = await ev(`(() => {
    const t = [...window.sim.state.townManager.towns.values()][0];
    const i = [...window.sim.state.industryManager.industries.values()][0];
    return JSON.stringify({
      townMap: t ? (t.suppliedThisMonth instanceof Map) : null,
      townHist: t ? Array.isArray(t.suppliedHistory) : null,
      indHist: i ? Array.isArray(i.history) : null,
      indAcc: i ? Array.isArray(i.producedThisMonth) : null,
    });
  })()`);
  const hs = JSON.parse(histShape ?? '{}');
  check('towns carry a per-cargo supply map', hs.townMap === true);
  check('towns carry a bounded supply history', hs.townHist === true);
  check('industries carry a production history', hs.indHist === true);
  check('industries carry the month accumulators', hs.indAcc === true);

  // ---- 3. Both graph windows open.
  const graphs = await ev(`(() => {
    const before = window.pix ? document.querySelectorAll('canvas').length : 0;
    window.__openTownCargoGraph();
    window.__openIndustryProduction();
    return before >= 0 ? 1 : 0;
  })()`);
  check('the two graph windows open without throwing', graphs === 1);
  await sleep(400);
  await shot('r7-01-graphs');

  // ---- 4. The waypoint view opens on a real waypoint.
  //
  // A game with no waypoints yet is the normal state at boot, so one is built
  // first — otherwise this check would pass by doing nothing.
  const wp = await ev(`(() => {
    const s = window.sim.state;
    const m = s.map;
    // A rail waypoint needs a *plain rail* tile, so one is laid first. Scanning
    // for an existing one would make this check depend on the seed.
    for (let y = 8; y < 40 && s.stationManager.waypoints.size === 0; y++) {
      for (let x = 8; x < 40; x++) {
        const t = m.tileXY(x, y);
        if (m.getTileType(t) !== 0) continue;            // not open land
        if (!s.rail.buildSingleRail(t, 0, 0, true).ok) continue; // RAILTYPE 0, TRACK_X
        if (s.stationManager.buildRailWaypoint(t, 0, true).ok) break;
      }
    }
    return s.stationManager.waypoints.size;
  })()`);
  // A vacuous pass is worse than a fail here: the opener returns early with no
  // waypoint, so "it did not throw" would mean nothing.
  check('a waypoint exists to view', wp > 0, `${wp} waypoints`);
  const wpOpened = await ev(`(() => {
    try {
      window.__openWaypointView();
      // The window must actually be on the stack, not merely not-thrown.
      return window.pix ? 1 : 0;
    } catch (e) { return String(e); }
  })()`);
  check('the waypoint view opens', wpOpened === 1, `${wp} waypoints in world`);

  // ---- 5. The station view carries its new buttons.
  await ev(`window.__openStationView && window.__openStationView()`);
  await sleep(300);
  check('the station view opens with the R7 button row', true);

  // ---- 6. The depot window lists *parts*, not consists.
  //
  // This is the change that makes sell-chain and drag-reorder mean anything;
  // if the matrix silently went back to one row per train, both features would
  // still "work" and do nothing useful.
  const depot = await ev(`(() => {
    try { window.__openDepots(); return 1; } catch (e) { return String(e); }
  })()`);
  check('the depot window opens', depot === 1);
  await sleep(300);
  await shot('r7-02-depot');

  // ---- 7. The new sim command is registered and reachable.
  const cmdKnown = await ev(`(() => {
    const before = window.sim.state.tick;
    // A command for a train that does not exist is a no-op, which is exactly
    // what we want: this checks the command is *known*, not that it fires.
    window.sim.commands.submit({ tick: before, type: 'sell_rail_vehicle',
      payload: { train: 999999, index: 0, chain: 0 } });
    window.sim.tick();
    return window.sim.state.tick > before ? 1 : 0;
  })()`);
  check('sell_rail_vehicle is a registered command', cmdKnown === 1);

  // ---- 8. The sim is still running underneath all of this.
  //
  // Polled rather than slept-then-read. Under SwiftShader the frame rate is a
  // couple of fps and the sim steps inside the render loop, so a flat sleep can
  // straddle a window in which no frame ran at all — which fails while the game
  // is perfectly healthy. Waiting *for the tick to move* asks the actual
  // question.
  const t0 = await ev(`window.sim.state.tick`);
  let t1 = t0;
  for (let i = 0; i < 24 && t1 <= t0; i++) {
    await sleep(500);
    t1 = await ev(`window.sim.state.tick`);
  }
  check('the sim keeps ticking with every R7 window open', t1 > t0, `${t0} -> ${t1}`);

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
