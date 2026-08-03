// U4 one-off QA driver (spec 50): the buy-vehicle window (sort / cargo filter /
// hidden engines / spec panel / build) and the vehicle-view follow-cam.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9230;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-u4-' + Date.now();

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
  const move = async (x, y) => { await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await sleep(110); };
  const clickAt = async (x, y) => {
    await move(x, y);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    }
    await sleep(320);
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
  send('Input.setIgnoreInputEvents', { ignore: false });
  await sleep(200);

  send('Page.navigate', { url: `${BASE}?autostart=1&seed=1&size=256&landscape=temperate&tier=retro` });
  await sleep(1500);
  for (let i = 0; i < 80; i++) {
    if (await ev(`!!window.sim && !!window.pix && !!window.hotkeys ? 1 : 0`)) break;
    await sleep(500);
  }
  await sleep(1200);

  const W = 'New Rail Vehicles';
  const titles = () => ev(`window.pix.mgr.windows.filter(w=>!w.closed).map(w=>w.title).join(',')`);
  const widget = (title, wid) => `(() => { const w = window.pix.mgr.windows.find(w=>!w.closed && w.title===${JSON.stringify(title)});
    if (!w) return null; const r = w.widgetRect(${wid}); return r ? JSON.stringify(r) : null; })()`;
  const widgetText = async (title, wid) => await ev(
    `(() => { const w = window.pix.mgr.windows.find(w=>!w.closed && w.title===${JSON.stringify(title)});
      return w?.widgetRect(${wid})?.text ?? ''; })()`);
  const clickWidget = async (title, wid) => {
    const r = JSON.parse(await ev(widget(title, wid)) ?? 'null');
    if (!r) return false;
    await clickAt(r.x + r.w / 2, r.y + r.h / 2);
    return true;
  };
  const dropdownRect = async () => JSON.parse(await ev(
    `(() => { const d = window.pix.mgr['dropdown'];
      return d ? JSON.stringify({x:d.rect.x, y:d.rect.y, w:d.rect.w, h:d.rect.h, n:d.items.length,
        labels: d.items.slice(0, 4).map(i => i.label)}) : null; })()`) ?? 'null');

  // ---- 1. The buy-vehicle window opens.
  await ev(`window.hotkeys.get('win.buildvehicle').run()`);
  await sleep(800);
  check('buy-vehicle window opens', /New Rail Vehicles/.test(await titles() ?? ''), await titles());
  await shot('u4-01-buildvehicle');

  // ---- 2. List + spec panel are laid out.
  const listRect = JSON.parse(await ev(widget(W, 904)) ?? 'null');
  check('the engine list has a body panel', !!listRect,
    listRect ? `${listRect.w}x${listRect.h}` : '(none)');
  const panelRect = JSON.parse(await ev(widget(W, 906)) ?? 'null');
  check('the purchase-info panel is laid out', !!panelRect,
    panelRect ? `${panelRect.w}x${panelRect.h}` : '(none)');
  if (listRect) await clickAt(listRect.x + 40, listRect.y + 6);

  // ---- 3. Sort pulldown.
  const sortBefore = await widgetText(W, 901);
  await clickWidget(W, 901);
  await sleep(400);
  const dd = await dropdownRect();
  check('the sort pulldown opens a popup', !!dd);
  check('it lists all eleven train criteria (build_vehicle_gui.cpp:491-503)',
    dd?.n === 11, `${dd?.n} items`);
  if (dd) {
    await clickAt(dd.x + 20, dd.y + 2 + 14 * 1 + 7); // "Cost"
    await sleep(400);
  }
  const sortAfter = await widgetText(W, 901);
  check('picking a criterion re-labels the button',
    sortAfter !== sortBefore && /Cost/.test(sortAfter ?? ''), `${sortBefore} -> ${sortAfter}`);
  await shot('u4-02-sorted-by-cost');

  // ---- 4. Ascending toggle.
  await clickWidget(W, 900);
  await sleep(300);
  check('the ascending toggle flips its glyph',
    (await widgetText(W, 900)) === '▼', `glyph=${await widgetText(W, 900)}`);
  await clickWidget(W, 900);

  // ---- 5. Cargo filter.
  await clickWidget(W, 902);
  await sleep(400);
  const cargoDd = await dropdownRect();
  check('the cargo filter lists ANY + NONE + roster cargoes',
    cargoDd && cargoDd.n >= 3 && cargoDd.labels[0] === 'All cargo types',
    cargoDd ? `${cargoDd.n}: ${cargoDd.labels.join(', ')}` : '(none)');
  if (cargoDd) {
    await clickAt(cargoDd.x + 20, cargoDd.y + 2 + 14 * 2 + 7); // first real cargo
    await sleep(400);
  }
  check('picking a cargo re-labels the filter button',
    (await widgetText(W, 902)) !== 'All cargo', `label=${await widgetText(W, 902)}`);
  await shot('u4-03-cargo-filtered');
  await clickWidget(W, 902);
  await sleep(400);
  const anyDd = await dropdownRect();
  if (anyDd) { await clickAt(anyDd.x + 20, anyDd.y + 9); await sleep(400); }

  // ---- 6. Hide / show hidden.
  if (listRect) await clickAt(listRect.x + 40, listRect.y + 6);
  await clickWidget(W, 908);
  await sleep(400);
  const hiddenStore = await ev(`localStorage.getItem('ottd.hiddenEngines')`);
  check('hiding an engine persists it to the hidden store',
    !!hiddenStore && JSON.parse(hiddenStore).length === 1, `hidden = ${hiddenStore}`);
  await clickWidget(W, 903);
  await sleep(300);
  check('the show-hidden toggle lowers',
    /▣/.test(await widgetText(W, 903) ?? ''), await widgetText(W, 903));
  await shot('u4-04-hidden');
  if (listRect) await clickAt(listRect.x + 40, listRect.y + 6);
  await clickWidget(W, 908); // unhide

  // ---- 7. Build.
  await ev(`window.sim.state.money = 50000000`);
  const trainsBefore = await ev(`window.sim.state.trainManager.trains.size`);
  await clickWidget(W, 907);
  await sleep(900);
  const trainsAfter = await ev(`window.sim.state.trainManager.trains.size`);
  check('Build either buys a vehicle or reports there is no depot',
    trainsAfter > trainsBefore || /Error/i.test(await titles() ?? ''),
    `trains ${trainsBefore}->${trainsAfter}, windows: ${await titles()}`);

  // ---- 8. Vehicle view + follow-cam. The demo line builds a depot and a train.
  await ev(`window.hotkeys.get('debug.demoLine').run()`);
  await sleep(3000);
  const haveTrain = await ev(`window.sim.state.trainManager.trains.size`);
  check('a train exists to follow', haveTrain > 0, `${haveTrain} trains`);
  await ev(`window.pix.mgr.closeAll()`);
  await ev(`window.hotkeys.get('win.vehicleview').run()`);
  await sleep(800);
  check('vehicle-view window opens', /Train #/.test(await titles() ?? ''), await titles());
  await shot('u4-05-vehicleview');

  const camA = await ev(`JSON.stringify({x: Math.round(window.cam.target.x), z: Math.round(window.cam.target.z)})`);
  const vehA = await ev(`(() => { const t = [...window.sim.state.trainManager.trains.values()][0];
    if (!t) return null; const tile = t.path[t.headPiece]?.tile ?? t.depotTile;
    return JSON.stringify({x: window.sim.state.map.tileX(tile), y: window.sim.state.map.tileY(tile)}); })()`);
  const a = JSON.parse(camA ?? '{}');
  const v = JSON.parse(vehA ?? '{}');
  check('the follow-cam centres the camera on the vehicle',
    Math.abs(a.x - v.x) <= 2 && Math.abs(a.z - v.y) <= 2, `cam ${camA} vs vehicle ${vehA}`);

  // Toggling follow off must leave the camera where it is.
  await clickWidget(await ev(`window.pix.mgr.windows.filter(w=>!w.closed).map(w=>w.title).find(t=>/Train #/.test(t))`), 951);
  await sleep(400);
  const stopped = await ev(`(() => { const w = window.pix.mgr.windows.find(w=>!w.closed && /Train #/.test(w.title));
    return w?.widgetRect(951)?.text ?? ''; })()`);
  check('the follow toggle turns off', !/▣/.test(stopped ?? ''), `label=${stopped}`);

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
