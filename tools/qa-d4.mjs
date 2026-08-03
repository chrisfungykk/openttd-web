// D4 one-off QA driver (spec 68): the cargo-flow overlay draws over the main
// viewport, the cargo filter narrows it, and planned flow colours a link the
// solver has chosen before any vehicle has run it.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9242;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-d4-' + Date.now();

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
    if (await ev(`!!window.sim && !!window.pix && !!window.hotkeys ? 1 : 0`)) break;
    await sleep(500);
  }
  await sleep(1200);

  // ---- 1. A small network near the camera, with links predicted by D2's
  //         refresher so cargodist has something to plan over.
  const built = await ev(`(async () => {
    const s = window.sim.state;
    const m = await import('/src/sim/linkgraph.ts');
    // Build stations close to the map centre, where the camera is looking.
    // Spread them out, so the flow lines are long enough to read on screen —
    // three stations five tiles apart draw a legible-but-tiny triangle.
    let placed = [];
    for (const [cx, cy] of [[100, 100], [140, 118], [112, 150]]) {
      let done = false;
      for (let dx = 0; dx < 14 && !done; dx++) {
        for (let dy = 0; dy < 14 && !done; dy++) {
          if (s.stationManager.build(cx + dx, cy + dy, 0, 1, 1, 0, true).ok) {
            placed.push([cx + dx, cy + dy]);
            done = true;
          }
        }
      }
    }
    const ids = [...s.stationManager.stations.keys()];
    for (const id of ids) {
      const ge = s.stationManager.stations.get(id).goods.get('coal');
      if (ge) ge.waiting = 200;
    }
    s.linkGraph.refreshEnabled = true;
    s.linkGraph.mode = m.DistributionMode.Asymmetric;
    s.linkGraph.refreshFleet([{
      orders: ids.slice(0, 3).map(station => ({ kind: 'station', station })),
      consist: { capacities: new Map([['coal', 60], ['mail', 20]]), maxSpeed: 100 },
    }]);
    s.linkGraph.recalc();
    window.__d4ids = ids;
    window.__d4pos = placed;
    return JSON.stringify({ ids, placed, edges: s.linkGraph.edgesFor('coal').length });
  })()`);
  const bt = JSON.parse(built ?? 'null');
  check('a three-station network with predicted links exists',
    !!bt && bt.ids.length >= 3 && bt.edges === 3, built ?? '(none)');

  // ---- 2. `planned` is a real number now, and it colours the link.
  const planned = await ev(`(async () => {
    const o = await import('/src/ui/linkgraph_overlay.ts');
    const s = window.sim.state;
    const ids = window.__d4ids;
    const share = s.linkGraph.flows.get('coal')?.get(ids[0])?.get(ids[1]);
    const l = { fromX: 0, fromY: 0, toX: 10, toY: 0, capacity: 100, usage: 0, shared: false };
    const unplanned = o.linkOverlayLines([l])[0].colour;
    const withPlan = o.linkOverlayLines([{ ...l, planned: 100 }])[0].colour;
    return JSON.stringify({ share: share ?? null, unplanned, withPlan,
      usage: o.linkUsage(0, 100) });
  })()`);
  const pl = JSON.parse(planned ?? 'null');
  check('cargodist has planned a flow over the predicted route',
    !!pl && pl.share !== null && pl.share > 0, planned ?? '(none)');
  check('planned usage colours a link the solver chose but nothing has run',
    !!pl && pl.usage === 100 && pl.withPlan !== pl.unplanned, planned ?? '(none)');

  // ---- 3. The cargo filter narrows what is drawn.
  const filtered = await ev(`(async () => {
    const o = await import('/src/ui/linkgraph_overlay.ts');
    const none = new Set();
    const only = new Set(['coal']);
    return JSON.stringify({
      allWithEmpty: o.cargoSelected('coal', none) && o.cargoSelected('mail', none),
      coalOnly: o.cargoSelected('coal', only) && !o.cargoSelected('mail', only),
    });
  })()`);
  const fl = JSON.parse(filtered ?? 'null');
  check('an empty filter selects every cargo', !!fl && fl.allWithEmpty === true, filtered ?? '(none)');
  check('a set filter selects only its cargoes', !!fl && fl.coalOnly === true, filtered ?? '(none)');

  // ---- 4. The overlay is off by default and the View menu turns it on.
  const before = await ev(`(() => {
    const cv = window.pix.canvas.canvas;
    const ctx = window.pix.canvas.ctx;
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    let painted = 0;
    for (let i = 3; i < img.data.length; i += 4 * 37) if (img.data[i] !== 0) painted++;
    return String(painted);
  })()`);
  await ev(`window.hotkeys.get('view.linkgraph')?.run?.()`);
  await sleep(600);
  const after = await ev(`(() => {
    const cv = window.pix.canvas.canvas;
    const ctx = window.pix.canvas.ctx;
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    let painted = 0;
    for (let i = 3; i < img.data.length; i += 4 * 37) if (img.data[i] !== 0) painted++;
    return String(painted);
  })()`);
  check('the overlay paints pixels once switched on',
    Number(after) > Number(before), `before=${before} after=${after}`);
  await shot('d4-01-viewport-flow-overlay');

  // ---- 5. The projected lines are real screen-space geometry.
  const lines = await ev(`(async () => {
    const o = await import('/src/ui/linkgraph_overlay.ts');
    const l = await import('/src/render/labels.ts');
    const s = window.sim.state;
    const map = s.map;
    const cam = window.cam;
    const cv = window.pix.canvas.canvas;
    const w = cv.clientWidth, h = cv.clientHeight;
    const project = (tx, ty) => {
      const t = map.tileXY(Math.round(tx), Math.round(ty));
      const y = map.tileSlope(t).minH * 0.5;
      return l.projectToScreen(cam.camera, tx + 0.5, y, ty + 0.5, w, h);
    };
    const pos = window.__d4pos;
    const links = [{
      fromX: pos[0][0], fromY: pos[0][1], toX: pos[1][0], toY: pos[1][1],
      capacity: 60, usage: 30, shared: false,
    }];
    const out = o.viewportLinkLines(links, project);
    return JSON.stringify({ count: out.length, line: out[0] ?? null, w, h });
  })()`);
  const ln = JSON.parse(lines ?? 'null');
  check('a link between two on-screen stations projects to a drawable line',
    !!ln && ln.count === 1 && ln.line &&
      ln.line.ax !== ln.line.bx && Number.isFinite(ln.line.ay), lines ?? '(none)');
  check('the projected endpoints land inside the viewport',
    !!ln && ln.line && ln.line.ax >= -200 && ln.line.ax <= ln.w + 200 &&
      ln.line.ay >= -200 && ln.line.ay <= ln.h + 200, lines ?? '(none)');

  // ---- 6. A link behind the camera is dropped rather than mirrored.
  const behind = await ev(`(async () => {
    const o = await import('/src/ui/linkgraph_overlay.ts');
    const hidden = (tx) => ({ sx: tx, sy: 0, visible: tx < 50 });
    const l = { fromX: 10, fromY: 0, toX: 900, toY: 0, capacity: 10, usage: 5, shared: false };
    return JSON.stringify({ dropped: o.viewportLinkLines([l], hidden).length });
  })()`);
  check('a link with an endpoint behind the camera is dropped',
    JSON.parse(behind ?? '{}').dropped === 0, behind ?? '(none)');

  // ---- 7. Turning it off stops the painting again.
  //
  // The canvas is repainted per frame, and at ~1 fps under SwiftShader a single
  // read can land on the frame *before* the toggle took effect — which reads as
  // "still painted" and is a sampling race, not a bug. Sample until the canvas
  // settles, with a bounded wait.
  await ev(`window.hotkeys.get('view.linkgraph')?.run?.()`);
  const sampleCanvas = () => ev(`(() => {
    const cv = window.pix.canvas.canvas;
    const ctx = window.pix.canvas.ctx;
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    let painted = 0;
    for (let i = 3; i < img.data.length; i += 4 * 37) if (img.data[i] !== 0) painted++;
    return String(painted);
  })()`);
  let off = '0';
  for (let i = 0; i < 12; i++) {
    await sleep(400);
    off = await sampleCanvas();
    if (Number(off) === 0) break;
  }
  check('turning the overlay off stops the painting',
    Number(off) < Number(after), `after=${after} off=${off}`);

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
