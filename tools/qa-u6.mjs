// U6 one-off QA driver (spec 52): the extra viewport (independent scroll/zoom
// + the two transfer buttons) and the industry cargo-chain diagram.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9232;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-u6-' + Date.now();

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

  const titles = () => ev(`window.pix.mgr.windows.filter(w=>!w.closed).map(w=>w.title).join(',')`);
  const widget = (title, wid) => `(() => { const w = window.pix.mgr.windows.find(w=>!w.closed && w.title===${JSON.stringify(title)});
    if (!w) return null; const r = w.widgetRect(${wid}); return r ? JSON.stringify(r) : null; })()`;
  const clickWidget = async (title, wid) => {
    const r = JSON.parse(await ev(widget(title, wid)) ?? 'null');
    if (!r) return false;
    await clickAt(r.x + r.w / 2, r.y + r.h / 2);
    return true;
  };
  const viewState = async () => JSON.parse(await ev(
    `(() => { const w = window.pix.mgr.windows.find(w=>!w.closed && /Viewport/.test(w.title));
      return w && w.viewState ? JSON.stringify(w.viewState()) : null; })()`) ?? 'null');

  // ---- 1. Extra viewport opens on its own hotkey (upstream's 'V').
  await ev(`window.hotkeys.get('win.extraviewport').run()`);
  await sleep(800);
  const V = 'Viewport 1';
  check('extra viewport opens', /Viewport 1/.test(await titles() ?? ''), await titles());
  const v0 = await viewState();
  check('it starts centred on the map at full zoom',
    v0 && v0.cx === 128 && v0.cy === 128 && v0.zoom === 256, JSON.stringify(v0));
  check('upstream binds it to V (toolbar_gui.cpp:2154)',
    (await ev(`window.hotkeys.keycodesOf('win.extraviewport').join(',')`)) === String('V'.charCodeAt(0)),
    await ev(`window.hotkeys.keycodesOf('win.extraviewport').join(',')`));
  await shot('u6-01-extraviewport');

  // ---- 2. Zoom is independent of the main camera.
  const camBefore = await ev(`Math.round(window.cam.distance)`);
  await clickWidget(V, 1101); // zoom in
  await clickWidget(V, 1101);
  const v1 = await viewState();
  check('zooming the extra viewport halves its span each step',
    v1?.zoom === 64, `zoom=${v1?.zoom}`);
  check('the main camera is untouched by the extra viewport zoom',
    (await ev(`Math.round(window.cam.distance)`)) === camBefore,
    `cam distance ${camBefore} -> ${await ev(`Math.round(window.cam.distance)`)}`);
  await shot('u6-02-zoomed');

  // ---- 3. Clicking the body scrolls this view only.
  const body = JSON.parse(await ev(widget(V, 1100)) ?? 'null');
  check('the viewport has a body panel', !!body, body ? `${body.w}x${body.h}` : '(none)');
  if (body) {
    await clickAt(body.x + 20, body.y + 20); // near the top-left of the view
    const v2 = await viewState();
    check('clicking the body re-centres this view',
      v2 && (v2.cx !== v1.cx || v2.cy !== v1.cy), `${JSON.stringify(v1)} -> ${JSON.stringify(v2)}`);
  }

  // ---- 4. The two transfer buttons.
  const vBefore = await viewState();
  await clickWidget(V, 1103); // MAIN_TO_VIEW: move the main camera here
  await sleep(400);
  const camNow = JSON.parse(await ev(
    `JSON.stringify({x: Math.round(window.cam.target.x), z: Math.round(window.cam.target.z)})`) ?? '{}');
  check('“Main → here” moves the main camera to this view',
    Math.abs(camNow.x - vBefore.cx) <= 1 && Math.abs(camNow.z - vBefore.cy) <= 1,
    `cam ${JSON.stringify(camNow)} vs view ${JSON.stringify(vBefore)}`);

  await ev(`window.cam.centerOn(40, 60)`);
  await sleep(300);
  await clickWidget(V, 1104); // VIEW_TO_MAIN: move this view to the main camera
  const v3 = await viewState();
  check('“Here → main” moves this view to the main camera',
    v3 && Math.abs(v3.cx - 40) <= 1 && Math.abs(v3.cy - 60) <= 1, JSON.stringify(v3));

  // ---- 5. The cargo-chain diagram.
  await ev(`window.pix.mgr.closeAll()`);
  await ev(`window.hotkeys.get('win.cargochain').run()`);
  await sleep(800);
  const C = 'Industry Chains';
  check('the cargo-chain window opens', /Industry Chains/.test(await titles() ?? ''), await titles());
  const panel = JSON.parse(await ev(widget(C, 1202)) ?? 'null');
  check('it has a grid panel', !!panel, panel ? `${panel.w}x${panel.h}` : '(none)');
  await shot('u6-03-cargochain');

  // The industry pulldown lists our whole roster.
  await clickWidget(C, 1200);
  await sleep(400);
  const dd = JSON.parse(await ev(`(() => { const d = window.pix.mgr['dropdown'];
    return d ? JSON.stringify({x:d.rect.x,y:d.rect.y,n:d.items.length,labels:d.items.slice(0,3).map(i=>i.label)}) : null; })()`) ?? 'null');
  check('the industry pulldown lists the roster',
    dd?.n === 11, `${dd?.n} items: ${dd?.labels?.join(', ')}`);
  if (dd) {
    await clickAt(dd.x + 20, dd.y + 2 + 14 * 1 + 7); // pick the second industry
    await sleep(400);
  }
  const label = await ev(`(() => { const w = window.pix.mgr.windows.find(w=>!w.closed&&w.title==='Industry Chains');
    return w?.widgetRect(1200)?.text ?? ''; })()`);
  check('picking an industry re-centres the chain', label === 'Power Station', `label=${label}`);
  await shot('u6-04-chain-power-station');

  // The cargo pulldown switches to a cargo-centred chain.
  await clickWidget(C, 1201);
  await sleep(400);
  const cdd = JSON.parse(await ev(`(() => { const d = window.pix.mgr['dropdown'];
    return d ? JSON.stringify({x:d.rect.x,y:d.rect.y,n:d.items.length}) : null; })()`) ?? 'null');
  check('the cargo pulldown lists the cargo set', (cdd?.n ?? 0) > 5, `${cdd?.n} cargoes`);
  if (cdd) { await clickAt(cdd.x + 20, cdd.y + 9); await sleep(400); }
  const clabel = await ev(`(() => { const w = window.pix.mgr.windows.find(w=>!w.closed&&w.title==='Industry Chains');
    return w?.widgetRect(1201)?.text ?? ''; })()`);
  check('picking a cargo re-centres the chain on it',
    clabel !== 'Cargo…' && clabel.length > 0, `label=${clabel}`);
  await shot('u6-05-chain-cargo');

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
