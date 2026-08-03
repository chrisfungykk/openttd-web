// U1 one-off QA driver: exercises the new window system — chrome boxes
// (close / shade / defsize / sticky / resize), auto-placement, geometry
// persistence across a reload, the dropdown popup and hover tooltips.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9227;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-u1-' + Date.now();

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
  const move = async (x, y) => { await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await sleep(120); };
  const clickAt = async (x, y, mods = 0) => {
    await move(x, y);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, modifiers: mods });
    }
    await sleep(350);
  };
  const drag = async (x0, y0, x1, y1) => {
    await move(x0, y0);
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', clickCount: 1 });
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1, y: y1, button: 'left' });
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: y1, button: 'left', clickCount: 1 });
    await sleep(350);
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

  const boot = async () => {
    send('Page.navigate', { url: `${BASE}?autostart=1&seed=1&size=256&landscape=temperate&tier=retro` });
    // The old document survives the navigate request for a moment; poll only
    // after it has actually gone, or the readiness check passes against it.
    await sleep(1500);
    for (let i = 0; i < 80; i++) {
      if (await ev(`!!window.sim && !!window.pix && typeof window.__openFleet === 'function' && !document.querySelector('.ottd-veil') ? 1 : 0`)) break;
      await sleep(500);
    }
    await sleep(1200);
  };
  await boot();

  const winByTitle = (t) => `(() => { const w = window.pix.mgr.windows.find(w => !w.closed && w.title === ${JSON.stringify(t)});
    return w ? JSON.stringify({ x:w.x, y:w.y, w:w.w, h:w.h, sticky:w.sticky, shaded:w.shaded,
      chrome: w.chrome().map(b => ({ id:b.id, x:b.x, y:b.y, w:b.w, h:b.h })) }) : null; })()`;

  // ---- 1. Dead HTML window stack is gone.
  const htmlWins = await ev(`document.querySelectorAll('.ui-window, #ui-windows').length`);
  check('HTML window stack removed', htmlWins === 0, `.ui-window count = ${htmlWins}`);

  // ---- 2. Open three windows; auto-placement must not stack them identically.
  await ev(`window.__openTownView(); window.__openFleet(); window.__openStationList();`);
  await sleep(900);
  const placed = await ev(`JSON.stringify(window.pix.mgr.windows.filter(w=>!w.closed).map(w=>({t:w.title,x:w.x,y:w.y,w:w.w,h:w.h})))`);
  const list = JSON.parse(placed ?? '[]');
  const posKeys = new Set(list.map((w) => `${w.x},${w.y}`));
  check('auto-placement gives every window a distinct origin', posKeys.size === list.length,
    list.map((w) => `${w.t}@${w.x},${w.y}`).join(' | '));
  const belowBar = list.every((w) => w.y >= 40);
  check('every window opens below the menubar (GetMainViewTop)', belowBar);
  await shot('u1-01-autoplace');

  // ---- 3. Chrome: shade, then unshade.
  let info = JSON.parse(await ev(winByTitle('Town Directory')) ?? 'null');
  if (!info) { check('Town Directory opened', false); }
  const box = (i, id) => i.chrome.find((b) => b.id === id);
  const shade = box(info, -2);
  await clickAt(shade.x + shade.w / 2, shade.y + shade.h / 2);
  let after = JSON.parse(await ev(winByTitle('Town Directory')) ?? 'null');
  check('shade box rolls the window up to the caption', after?.shaded === true && after.h === 16,
    `shaded=${after?.shaded} h=${after?.h}`);
  await shot('u1-02-shaded');
  await clickAt(shade.x + shade.w / 2, shade.y + shade.h / 2);
  after = JSON.parse(await ev(winByTitle('Town Directory')) ?? 'null');
  check('unshade restores the body', after?.shaded === false && after.h === info.h,
    `h=${after?.h} (was ${info.h})`);

  // ---- 4. Sticky pin.
  const sticky = box(info, -4);
  await clickAt(sticky.x + sticky.w / 2, sticky.y + sticky.h / 2);
  after = JSON.parse(await ev(winByTitle('Town Directory')) ?? 'null');
  check('sticky box pins the window', after?.sticky === true);
  const survived = await ev(`(() => { window.pix.mgr.closeAll();
    return window.pix.mgr.windows.filter(w=>!w.closed).map(w=>w.title).join(','); })()`);
  check('closeAll() keeps sticky windows (window.cpp:3045)', survived === 'Town Directory', survived);
  await shot('u1-03-sticky-survived-closeall');

  // ---- 5. Resize by dragging the grip, then default-size restore.
  info = JSON.parse(await ev(winByTitle('Town Directory')) ?? 'null');
  const grip = box(info, -5);
  if (grip) {
    await drag(grip.x + 4, grip.y + 4, grip.x + 84, grip.y + 44);
    after = JSON.parse(await ev(winByTitle('Town Directory')) ?? 'null');
    check('resize grip grows the window', after.w > info.w && after.h > info.h,
      `${info.w}x${info.h} -> ${after.w}x${after.h}`);
    await shot('u1-04-resized');
    const defsize = box(after, -3);
    await clickAt(defsize.x + defsize.w / 2, defsize.y + defsize.h / 2);
    const reset = JSON.parse(await ev(winByTitle('Town Directory')) ?? 'null');
    check('default-size box returns to the authored size',
      reset.w === info.w && reset.h === info.h, `${reset.w}x${reset.h}`);
  } else {
    check('resize grip present on a list window', false, 'no grip in chrome');
  }

  // ---- 6. Geometry persistence across a reload (uses the fleet window's key).
  await ev(`window.__openFleet()`);
  await sleep(500);
  let fleet = JSON.parse(await ev(winByTitle('Vehicle List')) ?? 'null');
  await drag(fleet.x + fleet.w / 2, fleet.y + 6, 520, 320);
  fleet = JSON.parse(await ev(winByTitle('Vehicle List')) ?? 'null');
  const stored = await ev(`localStorage.getItem('ottd.windows')`);
  check('drag persists geometry to localStorage', !!stored && stored.includes('"fleet"'), stored ?? '(none)');
  const movedTo = { x: fleet.x, y: fleet.y };
  await boot();
  console.log('   post-reload store:', await ev(`localStorage.getItem('ottd.windows')`));
  console.log('   post-reload hook:', await ev(`typeof window.__openFleet`));
  await ev(`window.__openFleet && window.__openFleet()`);
  await sleep(900);
  console.log('   post-reload windows:', await ev(`window.pix.mgr.windows.map(w=>w.title+(w.closed?'(x)':'')).join(',')`));
  const restored = JSON.parse(await ev(winByTitle('Vehicle List')) ?? 'null');
  check('window reopens at its persisted position after reload',
    restored && restored.x === movedTo.x && restored.y === movedTo.y,
    `${restored?.x},${restored?.y} vs ${movedTo.x},${movedTo.y}`);
  await shot('u1-05-persisted-position');

  // ---- 7. Dropdown popup on the fleet window's Sort pulldown.
  const ctl = JSON.parse(await ev(`(() => { const w=window.pix.mgr.windows.find(w=>!w.closed && w.title==='Vehicle List');
    const r = w.widgetRect(810); return r ? JSON.stringify(r) : null; })()`) ?? 'null');
  if (ctl) {
    await clickAt(ctl.x + ctl.w / 2, ctl.y + ctl.h / 2);
    const dd = await ev(`(() => { const d = window.pix.mgr['dropdown'];
      return d ? JSON.stringify({ x:d.rect.x, y:d.rect.y, w:d.rect.w, h:d.rect.h, n:d.items.length, sel:d.selected }) : null; })()`);
    check('clicking a pulldown opens the dropdown popup', !!dd, dd ?? '(none)');
    await shot('u1-06-dropdown-open');
    if (dd) {
      const d = JSON.parse(dd);
      check('popup opens below its button', d.y > ctl.y, `popup y=${d.y} button y=${ctl.y}`);
      // Select the third entry.
      await clickAt(d.x + 10, d.y + 2 + 14 * 2 + 7);
      const closed = await ev(`window.pix.mgr['dropdown'] === null ? 1 : 0`);
      const labelNow = await ev(`(() => { const w=window.pix.mgr.windows.find(w=>!w.closed&&w.title==='Vehicle List');
        return w.widgetRect(810)?.text ?? ''; })()`);
      check('selecting an item closes the popup and applies the choice',
        closed === 1 && /Sort:/.test(labelNow), `label="${labelNow}"`);
      await shot('u1-07-dropdown-applied');
    }
  } else {
    check('fleet sort pulldown present', false, 'widget 810 missing');
  }

  // ---- 8. Tooltip after the 250ms hover delay, over a chrome box.
  const tipWin = JSON.parse(await ev(winByTitle('Vehicle List')) ?? 'null');
  const closeBox = tipWin.chrome.find((b) => b.id === -1);
  await move(closeBox.x + 3, closeBox.y + 3);
  await sleep(700);
  await shot('u1-08-tooltip');
  const tipShown = await ev(`(() => { const m = window.pix.mgr;
    const k = m['hover'].poll(performance.now()); return k ? m['hoverText'].get(k) ?? '' : ''; })()`);
  check('hovering a chrome box raises its tooltip after the delay',
    typeof tipShown === 'string' && tipShown.length > 0, tipShown);

  // ---- 9. The smallmap, ported to the pix engine.
  await ev(`window.pix.mgr.closeAll(); document.querySelector('#ui-pix') && 1`);
  await ev(`(() => { const hooks = window.__menubarHooks; })()`);
  await ev(`window.__openSmallmap ? window.__openSmallmap() : null`);
  await sleep(900);
  const sm = JSON.parse(await ev(winByTitle('Map')) ?? 'null');
  check('smallmap opens as a pix window', !!sm, sm ? `${sm.w}x${sm.h}` : '(none)');
  await shot('u1-09-smallmap');

  // ---- 10. Close box actually closes.
  if (sm) {
    const cb = sm.chrome.find((b) => b.id === -1);
    await clickAt(cb.x + 3, cb.y + 3);
    const gone = await ev(`window.pix.mgr.windows.filter(w=>!w.closed && w.title==='Map').length`);
    check('close box closes the window', gone === 0);
  }

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
