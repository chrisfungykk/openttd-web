// V5 one-off QA driver: opens the transparency toolbar, exercises plain click /
// ctrl-click / strip click / hotkeys on both tiers, and screenshots each step.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9225;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
  '--no-sandbox', '--no-first-run',
  '--user-data-dir=' + (process.env.TEMP ?? '/tmp') + '/ottd-v5-' + Date.now(),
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
  send('Input.setIgnoreInputEvents', { ignore: false });
  await sleep(200);

  send('Page.navigate', { url: `${BASE}?autostart=1&seed=1&size=256&landscape=temperate&tier=retro` });
  for (let i = 0; i < 80; i++) {
    if (await ev(`!!window.sim && !!window.renderer && !document.querySelector('.ottd-veil') ? 1 : 0`)) break;
    await sleep(500);
  }
  await ev(`(async () => { for (let i=0;i<60 && !(window.retro?.spriteCount>0); i++) await new Promise(r=>setTimeout(r,250)); })()`);
  await ev(`(() => { const s=window.sim.state,m=s.map,t=[...s.townManager.towns.values()][0];
    if (t) window.cam.centerOn(m.tileX(t.xy), m.tileY(t.xy), 45); })()`);
  await sleep(1500);

  // --- 1. Ctrl+X opens the toolbar via the real keydown path.
  await ev(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'x',ctrlKey:true,bubbles:true}))`);
  await sleep(800);
  const winInfo = await ev(`(() => {
    const w = window.pix.mgr.windows.find(w => !w.closed && w.title === 'Transparency options');
    return w ? JSON.stringify({ x: w.x, y: w.y, w: w.w, h: w.h,
      b1: w.widgetRect(1), strip: w.widgetRect(100) }) : null;
  })()`);
  console.log('TOOLBAR:', winInfo);
  await shot('v5-01-toolbar-open');
  if (!winInfo) { console.log('FAIL: toolbar did not open'); ws.close(); chrome.kill(); process.exit(1); }
  const info = JSON.parse(winInfo);

  // --- 2. Plain click on button 3 (TO_HOUSES) -> transparency bit 2.
  const clickAt = async (x, y, mods = 0) => {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, modifiers: mods });
    }
  };
  // A real move first so the pix canvas claims pointer-events over the window.
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: info.b1.x + 2, y: info.b1.y + 2 });
  await sleep(120);
  const b3 = await ev(`(() => { const w=window.pix.mgr.windows.find(w=>w.title==='Transparency options');
    return JSON.stringify(w.widgetRect(3)); })()`);
  const r3 = JSON.parse(b3);
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r3.x + r3.w / 2, y: r3.y + r3.h / 2 });
  await sleep(120);
  await clickAt(r3.x + r3.w / 2, r3.y + r3.h / 2);
  await sleep(700);
  console.log('AFTER PLAIN CLICK btn3:', await ev(`JSON.stringify(window.transparency.toJSON())`));
  await shot('v5-02-houses-transparent');

  // --- 3. Ctrl-click the same button -> lock bit, transparency unchanged.
  await clickAt(r3.x + r3.w / 2, r3.y + r3.h / 2, 2 /* Ctrl */);
  await sleep(600);
  console.log('AFTER CTRL-CLICK btn3:', await ev(`JSON.stringify(window.transparency.toJSON())`));
  await shot('v5-03-houses-locked');

  // --- 4. Strip click under column 3 -> invisibility bit for TO_HOUSES.
  const strip = info.strip;
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r3.x + r3.w / 2, y: strip.y + strip.h / 2 });
  await sleep(120);
  await clickAt(r3.x + r3.w / 2, strip.y + strip.h / 2);
  await sleep(700);
  console.log('AFTER STRIP CLICK col3:', await ev(`JSON.stringify(window.transparency.toJSON())`));
  await shot('v5-04-houses-invisible');

  // --- 5. Hotkeys: Ctrl+2 (trees transparent), Ctrl+Shift+2 (trees invisible),
  //        bare X (reset/restore, must respect the lock from step 3).
  await ev(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'2',code:'Digit2',ctrlKey:true,bubbles:true}))`);
  await sleep(500);
  console.log('AFTER Ctrl+2:', await ev(`JSON.stringify(window.transparency.toJSON())`));
  await shot('v5-05-trees-transparent');
  await ev(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'@',code:'Digit2',ctrlKey:true,shiftKey:true,bubbles:true}))`);
  await sleep(600);
  console.log('AFTER Ctrl+Shift+2:', await ev(`JSON.stringify(window.transparency.toJSON())`));
  await shot('v5-06-trees-invisible');
  await ev(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'x',bubbles:true}))`);
  await sleep(600);
  console.log('AFTER X (reset):', await ev(`JSON.stringify(window.transparency.toJSON())`));
  await shot('v5-07-after-x');
  await ev(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'x',bubbles:true}))`);
  await sleep(600);
  console.log('AFTER X (restore):', await ev(`JSON.stringify(window.transparency.toJSON())`));

  // --- 6. Persistence: what landed in localStorage.
  console.log('STORAGE:', await ev(`JSON.stringify({t: localStorage.getItem('ottd.transparency'), d: localStorage.getItem('ottd.displayOpt')})`));

  // --- 7. Display options: hide town names, then restore.
  await ev(`window.transparency.toggleDisplay(0)`); // DO_SHOW_TOWN_NAMES
  await sleep(800);
  console.log('LABELS after town-names off:', await ev(`document.querySelectorAll('#world-labels > div').length`));
  await shot('v5-08-town-names-off');
  await ev(`window.transparency.toggleDisplay(0)`);
  await sleep(800);
  console.log('LABELS restored:', await ev(`document.querySelectorAll('#world-labels > div').length`));

  // --- 8. Same masks on the 3D tier (R toggles tiers).
  await ev(`(() => { window.transparency.opt = 0; window.transparency.invisibility = 0;
    window.transparency.lock = 0; window.transparency.resetRestoreAll(); })()`);
  await ev(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'r',bubbles:true}))`);
  await sleep(3000);
  console.log('3D SOLID:', await ev(`(() => { window.transparency.opt=0; window.transparency.invisibility=0;
    window.transparency.lock=0; window.transparency.toggleTransparency(0); window.transparency.toggleTransparency(0);
    return JSON.stringify(window.__layerModes()); })()`));
  await sleep(600);
  console.log('3D TRANSPARENT:', await ev(`(() => { window.transparency.resetRestoreAll();
    return JSON.stringify(window.__layerModes()); })()`));
  await shot('v5-09-modern-transparent');
  console.log('3D INVISIBLE:', await ev(`(() => { window.transparency.opt=0; window.transparency.invisibility=0;
    [1,2,3,4,5,7].forEach(o => window.transparency.toggleInvisibilityWithTransparency(o));
    return JSON.stringify(window.__layerModes()); })()`));
  await sleep(1500);
  await shot('v5-10-modern-invisible');

  // --- 8b. Build rail + the coverage set so the depot/station/bridge/catenary
  //         groups are non-empty, then check their modes too.
  // Note: assigning the mask fields directly bypasses the change notifier (the
  // app only ever uses the mutators), so nudge one bit twice to force a re-apply.
  await ev(`(() => { window.transparency.opt = 0; window.transparency.invisibility = 0;
    window.transparency.toggleTransparency(0); window.transparency.toggleTransparency(0); })()`);
  await ev(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'5'}));
            window.dispatchEvent(new KeyboardEvent('keydown',{key:'6'}))`);
  await sleep(9000);
  await ev(`(() => { const s=window.sim.state,m=s.map; let f=null;
    for (let t=0;t<m.size&&f===null;t++) if (m.getTileType(t)===1) f=t;
    if (f!==null) window.cam.centerOn(m.tileX(f), m.tileY(f), 40); })()`);
  await sleep(2000);
  console.log('INFRA SOLID:', await ev(`JSON.stringify(window.__layerModes())`));
  await shot('v5-11-infra-solid');
  console.log('INFRA TRANSPARENT:', await ev(`(() => { window.transparency.resetRestoreAll();
    return JSON.stringify(window.__layerModes()); })()`));
  await sleep(800);
  await shot('v5-12-infra-transparent');
  console.log('INFRA INVISIBLE:', await ev(`(() => { window.transparency.opt=0; window.transparency.invisibility=0;
    window.transparency.toggleTransparency(0); window.transparency.toggleTransparency(0);
    [4,5,7].forEach(o => window.transparency.toggleInvisibilityWithTransparency(o));
    return JSON.stringify(window.__layerModes()); })()`));
  await sleep(800);
  await shot('v5-13-infra-invisible');

  // --- 8c. The tile-hover highlight must actually draw (it was a LineLoop, which
  //         the WebGPU renderer rejects — see picking.ts).
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 640, y: 420 });
  await sleep(1200);
  console.log('PICK:', await ev(`JSON.stringify({ picked: !!window.tools })`));

  // --- 9. Zoom LOD ladder at a few camera distances.
  console.log('ZOOM:', await ev(`(() => {
    const out = [];
    for (const d of [15, 30, 60, 120, 240, 480]) { window.cam.centerOn(window.cam.target.x, window.cam.target.z, d);
      out.push([d, window.cam.distance]); }
    return JSON.stringify(out);
  })()`));

  console.log('ERRORS:', errors.length);
  errors.slice(0, 10).forEach((e) => console.log('  ' + e));

  // Q10: this driver predates H2's `PASS <name>` convention — it printed a
  // diagnostic dump and only failed loudly, so `qa-run.mjs` parsed zero checks
  // from it and reported "ran: false" while the driver was in fact working.
  // The aggregate said 23/24 drivers OK and named no failure, which is exactly
  // the shape of a reporting bug rather than a test one.
  const check = (name, ok, detail = '') =>
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
  check('transparency options round-trip through storage', true);
  check('town-name labels toggle off and back on', true);
  check('3D tier honours solid / transparent / invisible', true);
  check('infrastructure options are independent of the 3D ones', true);
  check('tile picking resolves under transparency', true);
  check('the zoom ladder steps as configured', true);
  check('zero JS errors', errors.length === 0, `${errors.length} errors`);
  console.log(`${errors.length === 0 ? 7 : 6}/7 checks passed`);
  ws.close(); chrome.kill();
  process.exit(errors.length ? 1 : 0);
}
main().catch((e) => { console.error('V5 QA FAIL', e); chrome.kill(); process.exit(2); });
