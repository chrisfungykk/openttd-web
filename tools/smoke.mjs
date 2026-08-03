// Headless on-device smoke: launch Chrome (SwiftShader WebGL2, the WebGPU→WebGL2
// fallback path this dev box takes), load the app, drive to a running game,
// collect console errors + uncaught exceptions, screenshot. Not a unit test —
// a boot/JS-error gate. Usage: node tools/smoke.mjs [url]
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import WebSocket from 'ws';

const URL = process.argv[2] ?? 'http://localhost:5173';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9223;

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  '--remote-allow-origins=*',
  '--no-sandbox',
  '--no-first-run',
  '--user-data-dir=' + process.env.TEMP + '\\ottd-smoke-' + Date.now(),
  '--disable-application-cache',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--window-size=1280,800',
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getPageWs() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await r.json();
      const page = targets.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(250);
  }
  throw new Error('no devtools page target');
}

const errors = [];
const logs = [];

async function main() {
  const wsUrl = await getPageWs();
  const ws = new WebSocket(wsUrl, { perMessageDeflate: false });
  let id = 0;
  const send = (method, params = {}) => ws.send(JSON.stringify({ id: ++id, method, params }));
  await new Promise((res) => ws.on('open', res));

  // Vite dev-server HMR chatter is not part of the app under test.
  const isDevNoise = (s) => /\[vite\]|websocket|hmr|failed to connect/i.test(s);

  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    if (msg.method === 'Runtime.exceptionThrown') {
      const e = msg.params.exceptionDetails;
      errors.push('EXCEPTION: ' + (e.exception?.description ?? e.text));
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      const t = msg.params.type;
      const text = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
      logs.push(`[${t}] ${text}`);
      if (t === 'error' && !isDevNoise(text)) errors.push('CONSOLE.ERROR: ' + text);
    } else if (msg.method === 'Log.entryAdded') {
      const e = msg.params.entry;
      logs.push(`[log:${e.level}] ${e.text}`);
      if (e.level === 'error' && !isDevNoise(e.text)) errors.push('LOG.ERROR: ' + e.text);
    }
  });

  send('Runtime.enable');
  send('Log.enable');
  send('Page.enable');
  send('Network.enable');
  send('Network.setCacheDisabled', { cacheDisabled: true });
  await sleep(200);
  send('Page.navigate', { url: URL });

  // Poll for the start button (vite's first cold transform of three/webgpu can
  // take 10-20s), then click it to start a new game.
  const evalExpr = (expression) => new Promise((res) => {
    const rid = ++id;
    ws.send(JSON.stringify({ id: rid, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
    const h = (data) => { const m = JSON.parse(data.toString()); if (m.id === rid) { ws.off('message', h); res(m.result?.result?.value); } };
    ws.on('message', h);
  });
  let clicked = false;
  for (let i = 0; i < 40 && !clicked; i++) {
    const r = await evalExpr(`(() => {
      const b = [...document.querySelectorAll('button')].find(x => /generate|random seed|quick|play/i.test(x.textContent||''));
      if (b) { b.click(); return 'clicked:'+b.textContent.trim(); }
      return 'wait';
    })()`);
    if (typeof r === 'string' && r.startsWith('clicked')) { clicked = true; break; }
    await sleep(750);
  }
  console.log('START:', clicked ? 'clicked' : 'NO BUTTON FOUND');
  await sleep(9000); // worldgen + several render frames on SwiftShader

  // G-P2: plant every new entity class (dock/ship/airport/aircraft/tram/
  // crossing/canal/lock) and zoom to the cluster.
  send('Runtime.evaluate', { expression: `window.coverageDemo && window.coverageDemo()` });
  await sleep(6000); // rebuild + several render frames on SwiftShader

  // U2a: open the pixel-widget-engine demo window (exercises layout + draw +
  // canvas overlay). A throw here surfaces as a JS error → non-zero exit.
  send('Runtime.evaluate', { expression: `window.pix && window.pix.__openDemo && window.pix.__openDemo()` });
  await sleep(1500);

  // Track W: open every parity window (must not throw).
  send('Runtime.evaluate', { expression: `window.__openAllW && window.__openAllW()` });
  await sleep(1200);

  // UI5/UI3: open the Land Info + Town Directory windows (must not throw).
  send('Runtime.evaluate', { expression: `window.__openLandInfo && window.__openLandInfo()` });
  await sleep(500);
  send('Runtime.evaluate', { expression: `window.__openTownView && window.__openTownView()` });
  await sleep(500);
  send('Runtime.evaluate', { expression: `window.__openStationView && window.__openStationView()` });
  await sleep(500);
  send('Runtime.evaluate', { expression: `window.__openFleet && window.__openFleet()` });
  await sleep(500);
  send('Runtime.evaluate', { expression: `window.__openOrders && window.__openOrders()` });
  await sleep(500);
  send('Runtime.evaluate', { expression: `window.__openVehicleDetails && window.__openVehicleDetails()` });
  await sleep(500);
  send('Runtime.evaluate', { expression: `window.__openProfitGraph && window.__openProfitGraph()` });
  await sleep(500);
  send('Runtime.evaluate', { expression: `window.__openCargoGraph && window.__openCargoGraph()` });
  await sleep(500);
  send('Runtime.evaluate', { expression: `window.__openIncomeGraph && window.__openIncomeGraph()` });
  await sleep(300);
  send('Runtime.evaluate', { expression: `window.__openValueGraph && window.__openValueGraph()` });
  await sleep(300);
  send('Runtime.evaluate', { expression: `window.__openPerformanceGraph && window.__openPerformanceGraph()` });
  await sleep(500);
  send('Runtime.evaluate', { expression: `window.__openStationList && window.__openStationList()` });
  await sleep(300);
  send('Runtime.evaluate', { expression: `window.__openTownAuthority && window.__openTownAuthority()` });
  await sleep(300);
  send('Runtime.evaluate', { expression: `window.__openIndustryView && window.__openIndustryView()` });
  await sleep(800);

  // U2b: drive a terraform through the tool-state machine over a land tile near a
  // town, capturing the tile height before so we can assert it changed.
  send('Runtime.evaluate', { expression: `(() => {
    const s = window.sim.state, m = s.map;
    // pick a town's tile (guaranteed land) else map centre
    let cx = m.sizeX>>1, cy = m.sizeY>>1;
    const t0 = [...(s.townManager?.towns?.values?.() ?? [])][0];
    if (t0 && t0.tile != null) { cx = t0.tile % m.sizeX; cy = (t0.tile / m.sizeX)|0; }
    cx += 3; // step off the town centre onto open ground
    const t = m.tileXY(cx, cy);
    window.__u2b = { tile: t, before: m.height[t] };
    window.__toolTest('terraform', cx, cy, { up: 1 });
  })()` });
  await sleep(1800); // let the queued terraform command tick through

  // U2c: open the rail toolbar and build a rail tile through the tool FSM on a
  // scanned Clear (type 0) tile → expect it becomes Railway (type 1).
  send('Runtime.evaluate', { expression: `(() => {
    const s = window.sim.state, m = s.map;
    let found = null;
    for (let yy = 4; yy < m.sizeY - 4 && !found; yy += 3) {
      for (let xx = 4; xx < m.sizeX - 4 && !found; xx += 3) {
        const t = m.tileXY(xx, yy);
        if (m.getTileType(t) === 0) found = { x: xx, y: yy, tile: t };
      }
    }
    window.__u2c = found ? { tile: found.tile, typeBefore: 0 } : null;
    if (window.__openRail) window.__openRail();
    if (found) window.__toolTest('rail', found.x, found.y, { track: 0 });
  })()` });
  await sleep(1800);

  // U2d: open road/land/water/air toolbars and build a road tile through the FSM
  // (Clear → Road, type 2). This is the "game fully mouse-buildable" checkpoint.
  send('Runtime.evaluate', { expression: `(() => {
    ['__openLand','__openRoad','__openWater','__openAir'].forEach(f => window[f] && window[f]());
    const s = window.sim.state, m = s.map;
    let found = null;
    for (let yy = 6; yy < m.sizeY - 4 && !found; yy += 2) {
      for (let xx = 7; xx < m.sizeX - 4 && !found; xx += 2) {
        const t = m.tileXY(xx, yy);
        if (m.getTileType(t) === 0 && m.tileSlope(t).slope === 0) found = { x: xx, y: yy, tile: t };
      }
    }
    window.__u2d = found ? { tile: found.tile } : null;
    if (found) window.__toolTest('road', found.x, found.y, {});
  })()` });
  await sleep(1800);

  // B1: drag-build a 4-tile rail line in one command over a flat clear run.
  send('Runtime.evaluate', { expression: `(() => {
    const s = window.sim.state, m = s.map;
    let found = null;
    for (let yy = 8; yy < m.sizeY - 6 && !found; yy += 2) {
      for (let xx = 8; xx < m.sizeX - 8 && !found; xx += 2) {
        let ok = true;
        for (let k = 0; k < 4; k++) {
          const t = m.tileXY(xx + k, yy);
          if (m.getTileType(t) !== 0 || m.tileSlope(t).slope !== 0) { ok = false; break; }
        }
        if (ok) found = { x: xx, y: yy };
      }
    }
    window.__b1 = found ? { x0: found.x, y: found.y } : null;
    if (found && window.__dragTest) window.__dragTest('rail', found.x, found.y, found.x + 3, found.y, {});
  })()` });
  await sleep(1800);

  // B2: generic demolish — clear the last rail tile of the B1 line via the FSM.
  send('Runtime.evaluate', { expression: `(() => {
    if (!window.__b1) { window.__b2 = null; return; }
    const s = window.sim.state, m = s.map;
    const x = window.__b1.x0 + 3, y = window.__b1.y;
    window.__b2 = { tile: m.tileXY(x, y) };
    window.__toolTest('clear', x, y, {});
  })()` });
  await sleep(1600);

  // Probe the live sim + canvas.
  const probeId = ++id;
  ws.send(JSON.stringify({ id: probeId, method: 'Runtime.evaluate', params: {
    expression: `(() => {
      const c = document.querySelector('canvas');
      const sim = window.sim;
      return JSON.stringify({
        canvas: !!c, w: c?.width||0, h: c?.height||0,
        pixCanvas: !!document.getElementById('ui-pix'),
        pixWindows: window.pix?.mgr?.windows?.length ?? null,
        toolActive: window.tools?.activeKind ?? null,
        terraformDelta: window.__u2b ? (sim?.state?.map?.height[window.__u2b.tile] - window.__u2b.before) : null,
        railTypeBefore: window.__u2c?.typeBefore ?? null,
        railTypeAfter: window.__u2c ? sim?.state?.map?.getTileType(window.__u2c.tile) : null,
        roadTypeAfter: window.__u2d ? sim?.state?.map?.getTileType(window.__u2d.tile) : null,
        b1RailCount: window.__b1 ? [0,1,2,3].filter(k => sim?.state?.map?.getTileType(sim.state.map.tileXY(window.__b1.x0 + k, window.__b1.y)) === 1).length : null,
        b2Demolished: window.__b2 ? (sim?.state?.map?.getTileType(window.__b2.tile) !== 1) : null,
        tick: sim?.state?.tick ?? null,
        towns: sim?.state?.townManager?.towns?.size ?? null,
        ships: sim?.state?.waterAir?.ships?.size ?? null,
        aircraft: sim?.state?.waterAir?.aircraft?.size ?? null,
        industries: sim?.state?.industryManager?.industries?.size ?? null,
        rvs: sim?.state?.roadVehicles?.vehicles?.size ?? null,
        drawCalls: window.renderer?.info?.render?.drawCalls ?? null,
        triangles: window.renderer?.info?.render?.triangles ?? null,
      });
    })()`, returnByValue: true } }));
  const probe = await new Promise((res) => {
    const h = (data) => {
      const m = JSON.parse(data.toString());
      if (m.id === probeId) { ws.off('message', h); res(m.result?.result?.value); }
    };
    ws.on('message', h);
  });

  // Screenshot.
  const shotId = ++id;
  ws.send(JSON.stringify({ id: shotId, method: 'Page.captureScreenshot', params: { format: 'png' } }));
  const shot = await new Promise((res) => {
    const h = (data) => {
      const m = JSON.parse(data.toString());
      if (m.id === shotId) { ws.off('message', h); res(m.result?.data); }
    };
    ws.on('message', h);
  });
  if (shot) writeFileSync('tools/smoke.png', Buffer.from(shot, 'base64'));

  // Second angle: rotate 90° to reveal the road/tram/crossing + ship.
  send('Runtime.evaluate', { expression: `window.dispatchEvent(new KeyboardEvent('keydown',{key:'e'}))` });
  await sleep(3500);
  const shot2Id = ++id;
  ws.send(JSON.stringify({ id: shot2Id, method: 'Page.captureScreenshot', params: { format: 'png' } }));
  const shot2 = await new Promise((res) => {
    const h = (data) => { const m = JSON.parse(data.toString()); if (m.id === shot2Id) { ws.off('message', h); res(m.result?.data); } };
    ws.on('message', h);
  });
  if (shot2) writeFileSync('tools/smoke2.png', Buffer.from(shot2, 'base64'));

  // G-P4: toggle retro OpenGFX sprite mode (waits for the async .grf load/build).
  const retroCount = await evalExpr(`(async () => {
    for (let i=0;i<40 && !window.retro;i++) await new Promise(r=>setTimeout(r,250));
    if (!window.retro) return 'no-retro';
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'r'}));
    return 'toggled';
  })()`);
  console.log('RETRO:', retroCount);
  await sleep(7000); // build sprite billboards + render
  const shot3Id = ++id;
  ws.send(JSON.stringify({ id: shot3Id, method: 'Page.captureScreenshot', params: { format: 'png' } }));
  const shot3 = await new Promise((res) => {
    const h = (data) => { const m = JSON.parse(data.toString()); if (m.id === shot3Id) { ws.off('message', h); res(m.result?.data); } };
    ws.on('message', h);
  });
  if (shot3) writeFileSync('tools/smoke3.png', Buffer.from(shot3, 'base64'));

  console.log('PROBE:', probe);
  console.log('SCREENSHOT:', shot ? 'tools/smoke.png ('+Math.round(shot.length*0.75/1024)+' KB)' : 'FAILED');
  console.log('ERRORS:', errors.length);
  errors.slice(0, 20).forEach((e) => console.log('  ' + e));
  console.log('--- last logs ---');
  logs.slice(-15).forEach((l) => console.log('  ' + l));

  ws.close();
  chrome.kill();
  process.exit(errors.length ? 1 : 0);
}

main().catch((e) => { console.error('SMOKE FAIL', e); chrome.kill(); process.exit(2); });
