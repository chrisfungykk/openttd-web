// D2 one-off QA driver (spec 66): the link refresher predicts a route's edges
// from a train's orders, so cargodist routes over a brand-new route before any
// delivery has been made — and the opt-in leaves an unconfigured game alone.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9239;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-d2-' + Date.now();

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

  send('Page.navigate', { url: `${BASE}?autostart=1&seed=1&size=256&landscape=temperate` });
  await sleep(1500);
  for (let i = 0; i < 80; i++) {
    if (await ev(`!!window.sim && !!window.pix ? 1 : 0`)) break;
    await sleep(500);
  }
  await sleep(1200);

  // ---- 1. Build three stations in the live game and put coal at each.
  const built = await ev(`(() => {
    const s = window.sim.state;
    const RailType = { Rail: 0 };
    // Real generated terrain is not flat at fixed coordinates, so scan for
    // buildable spots rather than assuming any — a station needs flat land.
    let placed = 0;
    for (let x = 8; x < 200 && placed < 3; x += 7) {
      for (let y = 8; y < 200 && placed < 3; y += 7) {
        if (s.stationManager.build(x, y, 0, 1, 1, RailType.Rail, true).ok) placed++;
      }
    }
    const ids = [...s.stationManager.stations.keys()];
    for (const id of ids) {
      const ge = s.stationManager.stations.get(id).goods.get('coal');
      if (ge) ge.waiting = 100;
    }
    window.__d2ids = ids;
    return JSON.stringify(ids);
  })()`);
  const ids = JSON.parse(built ?? 'null');
  check('three stations exist in the running game',
    Array.isArray(ids) && ids.length >= 3, built ?? '(none)');

  // ---- 2. With the refresher off, an order list predicts nothing — the
  //         pre-D2 behaviour, so an existing game is untouched.
  const off = await ev(`(() => {
    const lg = window.sim.state.linkGraph;
    lg.refreshEnabled = false;
    const ids = window.__d2ids;
    lg.refreshFleet([{
      orders: [{ kind: 'station', station: ids[0] }, { kind: 'station', station: ids[1] }],
      consist: { capacities: new Map([['coal', 40]]), maxSpeed: 100 },
    }]);
    return JSON.stringify({ edges: lg.edgesFor('coal').length });
  })()`);
  check('the refresher predicts nothing while it is off',
    JSON.parse(off ?? '{}').edges === 0, off ?? '(none)');

  // ---- 3. Turn it on: the same order list creates the edges.
  const on = await ev(`(() => {
    const lg = window.sim.state.linkGraph;
    lg.refreshEnabled = true;
    const ids = window.__d2ids;
    lg.refreshFleet([{
      orders: ids.slice(0, 3).map(station => ({ kind: 'station', station })),
      consist: { capacities: new Map([['coal', 40]]), maxSpeed: 100 },
    }]);
    return JSON.stringify(lg.edgesFor('coal').map(e => [e.from, e.to, e.capacity, e.usage]));
  })()`);
  const edges = JSON.parse(on ?? 'null');
  check('the order list predicts one edge per consecutive pair, round the loop',
    Array.isArray(edges) && edges.length === 3, on ?? '(none)');
  check('every predicted edge carries capacity but no usage',
    Array.isArray(edges) && edges.every((e) => e[2] === 40 && e[3] === 0), on ?? '(none)');

  // ---- 4. The predicted edges reach the solver: cargo routes over a route no
  //         vehicle has ever run. This is the acceptance criterion.
  const routed = await ev(`(async () => {
    const lg = window.sim.state.linkGraph;
    const m = await import('/src/sim/linkgraph.ts');
    lg.mode = m.DistributionMode.Asymmetric;
    lg.recalc();
    const ids = window.__d2ids;
    const shares = lg.flows.get('coal')?.get(ids[0]);
    return JSON.stringify({
      hasFlow: !!shares && shares.size > 0,
      dests: shares ? [...shares.keys()] : [],
    });
  })()`);
  const rt = JSON.parse(routed ?? 'null');
  check('cargodist routes cargo over a route no vehicle has run',
    !!rt && rt.hasFlow === true, routed ?? '(none)');

  // ---- 5. The travel time is the half-max-speed estimate, and it reaches the
  //         MCF rather than the distance fallback.
  const timed = await ev(`(async () => {
    const m = await import('/src/sim/linkgraph.ts');
    const lg = window.sim.state.linkGraph;
    const e = lg.edgesFor('coal')[0];
    if (!e) return JSON.stringify({ err: 'no edge' });
    return JSON.stringify({ sum: e.travelTimeSum, avg: m.edgeTravelTime(e),
      cap: e.capacity, unrestricted: e.unrestricted });
  })()`);
  const tm = JSON.parse(timed ?? 'null');
  check('a predicted edge carries a non-zero average travel time',
    !!tm && tm.avg > 0 && tm.sum === tm.avg * tm.cap, timed ?? '(none)');
  check('a predicted edge from a loadable source is unrestricted',
    !!tm && tm.unrestricted === true, timed ?? '(none)');

  // ---- 6. Idempotence: the refresher runs every recalc, so repeating it must
  //         not inflate anything.
  const idem = await ev(`(() => {
    const lg = window.sim.state.linkGraph;
    const ids = window.__d2ids;
    const before = JSON.stringify(lg.edgesFor('coal').map(e => [e.capacity, e.usage, e.travelTimeSum]));
    for (let i = 0; i < 5; i++) {
      lg.refreshFleet([{
        orders: ids.slice(0, 3).map(station => ({ kind: 'station', station })),
        consist: { capacities: new Map([['coal', 40]]), maxSpeed: 100 },
      }]);
    }
    const after = JSON.stringify(lg.edgesFor('coal').map(e => [e.capacity, e.usage, e.travelTimeSum]));
    return JSON.stringify({ same: before === after, after });
  })()`);
  const idm = JSON.parse(idem ?? 'null');
  check('repeating the refresh changes nothing', !!idm && idm.same === true, idem ?? '(none)');

  // ---- 7. A real delivery over the same edge adds usage and pulls the average.
  const delivered = await ev(`(async () => {
    const m = await import('/src/sim/linkgraph.ts');
    const lg = window.sim.state.linkGraph;
    const ids = window.__d2ids;
    const before = m.edgeTravelTime(lg.edgesFor('coal').find(e => e.from === ids[0] && e.to === ids[1]));
    lg.recordLink('coal', ids[0], ids[1], 40, 100);
    const e = lg.edgesFor('coal').find(x => x.from === ids[0] && x.to === ids[1]);
    return JSON.stringify({ before, after: m.edgeTravelTime(e), usage: e.usage, cap: e.capacity });
  })()`);
  const dl = JSON.parse(delivered ?? 'null');
  check('a delivery adds usage to the predicted edge rather than duplicating it',
    !!dl && dl.usage === 40 && dl.cap === 80, delivered ?? '(none)');
  check('a measured delivery pulls the average toward its own time',
    !!dl && dl.after < dl.before && dl.after > 100, delivered ?? '(none)');

  // ---- 8. A consist that cannot move creates no links.
  const still = await ev(`(() => {
    const lg = window.sim.state.linkGraph;
    const ids = window.__d2ids;
    const before = lg.edgesFor('mail').length;
    lg.refreshFleet([{
      orders: [{ kind: 'station', station: ids[0] }, { kind: 'station', station: ids[1] }],
      consist: { capacities: new Map([['mail', 20]]), maxSpeed: 0 },
    }]);
    return JSON.stringify({ before, after: lg.edgesFor('mail').length });
  })()`);
  const sl = JSON.parse(still ?? 'null');
  check('a consist that cannot move creates no links',
    !!sl && sl.after === sl.before, still ?? '(none)');

  await shot('d2-01-predicted-links');
  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
