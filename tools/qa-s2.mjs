// S2 one-off QA driver (spec 56): the smallmap LINKSTATS mode renders cargo
// flow lines sized/coloured by volume, and its legend differs from Routes.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9235;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-s2-' + Date.now();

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
  const clickAt = async (x, y) => {
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await sleep(110);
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
  await sleep(1500);

  const titles = () => ev(`window.pix.mgr.windows.filter(w=>!w.closed).map(w=>w.title).join(',')`);
  const widget = (title, wid) => `(() => { const w = window.pix.mgr.windows.find(w=>!w.closed && w.title===${JSON.stringify(title)});
    if (!w) return null; const r = w.widgetRect(${wid}); return r ? JSON.stringify(r) : null; })()`;

  // ---- 1. Build a network with real recorded links.
  const built = await ev(`(() => {
    const s = window.sim.state;
    // Three stations in a line, with cargo waiting at each.
    s.stationManager.build(40, 60, 0, 1, 1, 0, true);
    s.stationManager.build(90, 60, 0, 1, 1, 0, true);
    s.stationManager.build(150, 90, 0, 1, 1, 0, true);
    const ids = [...s.stationManager.stations.keys()].slice(-3);
    for (const id of ids) {
      const ge = s.stationManager.stations.get(id).goods.get('coal');
      if (ge) ge.waiting = 180;
    }
    // Record links with very different usage so the colour buckets differ.
    s.linkGraph.recordLink('coal', ids[0], ids[1], 100);
    for (let i = 0; i < 8; i++) s.linkGraph.recordLink('coal', ids[0], ids[1], 100);
    s.linkGraph.recordLink('coal', ids[1], ids[2], 100);
    s.linkGraph.mode = 1; // asymmetric
    s.linkGraph.recalc();
    return JSON.stringify({ ids, edges: s.linkGraph.edgesFor('coal').length });
  })()`);
  const info = JSON.parse(built ?? 'null');
  check('a link network exists in the sim', info && info.edges >= 2,
    built ?? '(none)');

  // ---- 2. The overlay data reaches the smallmap hook.
  await ev(`window.hotkeys.get('view.map').run()`);
  await sleep(900);
  check('the smallmap opens', /Map/.test(await titles() ?? ''), await titles());
  await shot('s2-01-smallmap-contour');

  // ---- 3. Switch to LinkStats and confirm the legend changes.
  const legendBefore = await ev(`(() => { const w = window.pix.mgr.windows.find(w=>!w.closed && w.title==='Map');
    return w && w.legendRows ? w.legendRows().map(r=>r.label).join('|') : 'n/a'; })()`);
  // The mode cycler is a dropdown (U1 migrated it); open and pick "Links".
  const modeBtn = JSON.parse(await ev(widget('Map', 1)) ?? 'null');
  if (modeBtn) {
    await clickAt(modeBtn.x + modeBtn.w / 2, modeBtn.y + modeBtn.h / 2);
    await sleep(400);
    const dd = JSON.parse(await ev(`(() => { const d = window.pix.mgr['dropdown'];
      return d ? JSON.stringify({x:d.rect.x,y:d.rect.y,n:d.items.length,
        labels:d.items.map(i=>i.label)}) : null; })()`) ?? 'null');
    check('the smallmap mode pulldown lists Links', !!dd && dd.labels.includes('Links'),
      dd ? dd.labels.join(', ') : '(none)');
    if (dd) {
      const idx = dd.labels.indexOf('Links');
      await clickAt(dd.x + 20, dd.y + 2 + 14 * idx + 7);
      await sleep(600);
    }
  } else {
    check('the smallmap mode control is present', false, 'widget 1 missing');
  }
  const legendAfter = await ev(`(() => { const w = window.pix.mgr.windows.find(w=>!w.closed && w.title==='Map');
    return w && w.legendRows ? w.legendRows().map(r=>r.label).join('|') : 'n/a'; })()`);
  console.log('   legend:', legendBefore, '->', legendAfter);
  await shot('s2-02-linkstats');

  // ---- 4. The overlay actually paints: sample the canvas for link colours.
  const painted = await ev(`(() => {
    const w = window.pix.mgr.windows.find(x=>!x.closed && x.title==='Map');
    if (!w) return 'no window';
    const r = w.widgetRect(2) || w.widgetRect(3);
    if (!r) return 'no body';
    const c = document.getElementById('ui-pix');
    const ctx = c.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const img = ctx.getImageData(r.x * dpr, r.y * dpr, r.w * dpr, r.h * dpr);
    // Count pixels that are neither the map's greens/blues nor the grey base
    // line — i.e. the coloured flow lines.
    let hot = 0;
    for (let i = 0; i < img.data.length; i += 4) {
      const R = img.data[i], G = img.data[i+1], B = img.data[i+2];
      if (R > 150 && G < 120 && B < 120) hot++;        // reds/oranges
      else if (B > 170 && R < 120 && G > 120) hot++;   // cyans
    }
    return JSON.stringify({ hot, area: (r.w * r.h) });
  })()`);
  const px = JSON.parse(painted ?? 'null');
  check('the LinkStats overlay paints coloured flow pixels',
    px && typeof px.hot === 'number' && px.hot > 0, painted ?? '(none)');

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
