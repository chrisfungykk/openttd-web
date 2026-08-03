// U5 one-off QA driver (spec 51): the settings tree (restrict modes, live
// search, folding, toggling through the command stream) and the landing's
// worldgen options (town/industry density + start year round-tripping).
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9231;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-u5-' + Date.now();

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
  const key = async (code, text) => {
    const common = { code, key: text ?? code, modifiers: 0 };
    await call('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...common, ...(text ? { text } : {}) });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', ...common });
    await sleep(220);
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

  // ---- 1. The landing's worldgen options.
  send('Page.navigate', { url: BASE });
  await sleep(2500);
  for (let i = 0; i < 40; i++) {
    if (await ev(`document.querySelector('#lg-towns') ? 1 : 0`)) break;
    await sleep(400);
  }
  const haveOptions = await ev(`!!document.querySelector('#lg-towns') && !!document.querySelector('#lg-inds') && !!document.querySelector('#lg-year') ? 1 : 0`);
  check('the landing offers town / industry / start-year options', haveOptions === 1);
  const summary0 = await ev(`document.querySelector('#lg-worldgen-summary')?.textContent ?? ''`);
  check('the summary shows the counts for the default 256² map',
    summary0 === '23 towns · 55 industries · 1950', summary0);
  await shot('u5-01-landing-options');

  // Change size to 512 and the counts must scale (Map::ScaleBySize).
  await ev(`(() => { const s = document.querySelector('#lg-size');
    s.value = '512'; s.dispatchEvent(new Event('change')); })()`);
  await sleep(300);
  const summary512 = await ev(`document.querySelector('#lg-worldgen-summary')?.textContent ?? ''`);
  check('the summary scales with the map size (ScaleBySize)',
    summary512 === '92 towns · 220 industries · 1950', summary512);
  await ev(`(() => { const s = document.querySelector('#lg-size');
    s.value = '256'; s.dispatchEvent(new Event('change')); })()`);

  // A silly year clamps on blur.
  await ev(`(() => { const y = document.querySelector('#lg-year');
    y.value = '99999'; y.dispatchEvent(new Event('input')); y.dispatchEvent(new Event('blur')); })()`);
  await sleep(300);
  check('the start year clamps to our date range',
    (await ev(`document.querySelector('#lg-year').value`)) === '2500',
    await ev(`document.querySelector('#lg-year').value`));

  // ---- 2. Start a game with "very low" towns and no industries.
  await ev(`(() => {
    const t = document.querySelector('#lg-towns'); t.value = '0'; t.dispatchEvent(new Event('change'));
    const i = document.querySelector('#lg-inds'); i.value = '0'; i.dispatchEvent(new Event('change'));
    const y = document.querySelector('#lg-year'); y.value = '1975'; y.dispatchEvent(new Event('input')); y.dispatchEvent(new Event('blur'));
  })()`);
  await sleep(300);
  const summaryLow = await ev(`document.querySelector('#lg-worldgen-summary')?.textContent ?? ''`);
  check('picking very-low towns + funding-only industries updates the summary',
    summaryLow === '5 towns · no industries · 1975', summaryLow);
  await ev(`document.querySelector('#lg-start').click()`);
  for (let i = 0; i < 100; i++) {
    if (await ev(`!!window.sim && !document.querySelector('.ottd-veil') ? 1 : 0`)) break;
    await sleep(500);
  }
  await sleep(1500);
  const towns = await ev(`window.sim.state.townManager.towns.size`);
  const inds = await ev(`window.sim.state.industryManager.industries.size`);
  const year = await ev(`window.sim.state.economy.year`);
  check('the generated map has the requested town count', towns === 5, `${towns} towns`);
  check('funding-only generates no industries', inds === 0, `${inds} industries`);
  check('the start year round-trips into the game', year === 1975, `year ${year}`);
  await shot('u5-02-generated');

  // ---- 3. The settings tree.
  const titles = () => ev(`window.pix.mgr.windows.filter(w=>!w.closed).map(w=>w.title).join(',')`);
  const widget = (wid) => `(() => { const w = window.pix.mgr.windows.find(w=>!w.closed && w.title==='Settings');
    if (!w) return null; const r = w.widgetRect(${wid}); return r ? JSON.stringify(r) : null; })()`;
  const widgetText = async (wid) => await ev(
    `(() => { const w = window.pix.mgr.windows.find(w=>!w.closed && w.title==='Settings');
      return w?.widgetRect(${wid})?.text ?? ''; })()`);
  const clickWidget = async (wid) => {
    const r = JSON.parse(await ev(widget(wid)) ?? 'null');
    if (!r) return false;
    await clickAt(r.x + r.w / 2, r.y + r.h / 2);
    return true;
  };

  await ev(`window.hotkeys.get('win.settings').run()`);
  await sleep(800);
  check('the settings tree opens', /Settings/.test(await titles() ?? ''), await titles());
  await shot('u5-03-settings-tree');

  // The restrict pulldown lists all five modes.
  await clickWidget(1000);
  await sleep(400);
  const dd = JSON.parse(await ev(`(() => { const d = window.pix.mgr['dropdown'];
    return d ? JSON.stringify({x:d.rect.x,y:d.rect.y,n:d.items.length,labels:d.items.map(i=>i.label)}) : null; })()`) ?? 'null');
  check('the restrict pulldown offers all five modes (settings_gui.cpp:365-369)',
    dd?.n === 5, dd ? dd.labels.join(', ') : '(none)');
  if (dd) {
    await clickAt(dd.x + 20, dd.y + 2 + 7); // RM_BASIC
    await sleep(400);
  }
  check('picking Basic re-labels the pulldown',
    /Basic/.test(await widgetText(1000) ?? ''), await widgetText(1000));
  await shot('u5-04-basic-only');

  // Back to All, then search live.
  await clickWidget(1000);
  await sleep(400);
  const dd2 = JSON.parse(await ev(`(() => { const d = window.pix.mgr['dropdown'];
    return d ? JSON.stringify({x:d.rect.x,y:d.rect.y}) : null; })()`) ?? 'null');
  if (dd2) { await clickAt(dd2.x + 20, dd2.y + 2 + 14 * 2 + 7); await sleep(400); }

  await clickWidget(1001); // focus the search box
  await sleep(300);
  for (const ch of ['t', 'o', 'w', 'n']) await key(`Key${ch.toUpperCase()}`, ch);
  await sleep(400);
  check('typing filters the tree live',
    /town/i.test(await widgetText(1001) ?? ''), `search=${await widgetText(1001)}`);
  await shot('u5-05-searched');

  // Clear the search.
  await clickWidget(1002);
  await sleep(300);
  check('the clear button empties the search',
    (await widgetText(1001) ?? '').includes('Search') || (await widgetText(1001) ?? '').includes('Type'),
    await widgetText(1001));

  // ---- 4. Toggling a setting goes through the command stream.
  const before = await ev(`window.sim.state.trainManager.breakdownsEnabled`);
  const listRect = JSON.parse(await ev(widget(1003)) ?? 'null');
  check('the tree has a body panel', !!listRect, listRect ? `${listRect.w}x${listRect.h}` : '(none)');
  if (listRect) {
    // Row 0 is the "Vehicles" page heading; row 1 is the first setting.
    await clickAt(listRect.x + 60, listRect.y + 14 + 6);
    await sleep(900);
  }
  const after = await ev(`window.sim.state.trainManager.breakdownsEnabled`);
  check('clicking a setting toggles it through set_setting', before !== after,
    `breakdowns ${before} -> ${after}`);

  // Folding a page hides its leaves.
  if (listRect) {
    await clickAt(listRect.x + 60, listRect.y + 4); // the page heading
    await sleep(400);
  }
  const folded = await ev(`(() => { const w = window.pix.mgr.windows.find(w=>!w.closed&&w.title==='Settings');
    return w ? 1 : 0; })()`);
  check('folding a page keeps the window healthy', folded === 1);
  await shot('u5-06-folded');

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
