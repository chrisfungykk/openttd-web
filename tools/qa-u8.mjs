// U8 one-off QA driver (spec 54): touch input (one-finger pan, two-finger
// pinch-zoom, tap-to-click on a window) and the responsive breakpoints.
// Uses CDP touch emulation + Input.dispatchTouchEvent, so this exercises the
// real Pointer Events path rather than a synthetic mouse.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9234;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-u8-' + Date.now();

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
  /** Dispatch a real touch frame; `points` is [{x,y,id}]. */
  const touch = async (type, points) => {
    await call('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id ?? 0 })),
    });
    await sleep(90);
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
  // Touch emulation: the page must actually report a coarse pointer.
  await call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await call('Emulation.setEmitTouchEventsForMouse', { enabled: false });
  await sleep(200);

  send('Page.navigate', { url: `${BASE}?autostart=1&seed=1&size=256&landscape=temperate&tier=retro` });
  await sleep(1500);
  for (let i = 0; i < 80; i++) {
    if (await ev(`!!window.sim && !!window.pix && !!window.cam ? 1 : 0`)) break;
    await sleep(500);
  }
  await sleep(1500);

  check('the page reports touch support', (await ev(`navigator.maxTouchPoints > 0`)) === true,
    `maxTouchPoints=${await ev(`navigator.maxTouchPoints`)}`);

  // ---- 1. One-finger drag pans the camera.
  const camBefore = JSON.parse(await ev(
    `JSON.stringify({x: Math.round(window.cam.target.x), z: Math.round(window.cam.target.z)})`) ?? '{}');
  await touch('touchStart', [{ x: 640, y: 400, id: 1 }]);
  for (let i = 1; i <= 6; i++) await touch('touchMove', [{ x: 640 - i * 25, y: 400, id: 1 }]);
  await touch('touchEnd', []);
  const camAfter = JSON.parse(await ev(
    `JSON.stringify({x: Math.round(window.cam.target.x), z: Math.round(window.cam.target.z)})`) ?? '{}');
  check('a one-finger drag pans the camera',
    camAfter.x !== camBefore.x || camAfter.z !== camBefore.z,
    `${JSON.stringify(camBefore)} -> ${JSON.stringify(camAfter)}`);
  await shot('u8-01-touch-pan');

  // ---- 2. Two-finger pinch zooms.
  const distBefore = await ev(`Math.round(window.cam.distance)`);
  // Fingers together = zoom out; start wide and close them.
  await touch('touchStart', [{ x: 500, y: 400, id: 1 }, { x: 800, y: 400, id: 2 }]);
  for (const gap of [120, 90, 60, 40]) {
    await touch('touchMove', [
      { x: 650 - gap, y: 400, id: 1 },
      { x: 650 + gap, y: 400, id: 2 },
    ]);
  }
  await touch('touchEnd', []);
  const distAfter = await ev(`Math.round(window.cam.distance)`);
  check('a pinch changes the camera distance', distAfter !== distBefore,
    `distance ${distBefore} -> ${distAfter}`);
  check('fingers together zooms OUT (distance grows)', distAfter > distBefore,
    `${distBefore} -> ${distAfter}`);
  await shot('u8-02-pinch');

  // Spreading zooms back in.
  const d2 = await ev(`Math.round(window.cam.distance)`);
  await touch('touchStart', [{ x: 610, y: 400, id: 1 }, { x: 690, y: 400, id: 2 }]);
  for (const gap of [60, 100, 150, 200]) {
    await touch('touchMove', [
      { x: 650 - gap, y: 400, id: 1 },
      { x: 650 + gap, y: 400, id: 2 },
    ]);
  }
  await touch('touchEnd', []);
  check('fingers apart zooms IN (distance shrinks)',
    (await ev(`Math.round(window.cam.distance)`)) < d2,
    `${d2} -> ${await ev(`Math.round(window.cam.distance)`)}`);

  // ---- 3. Lifting one finger of two does not jump the view.
  await ev(`window.cam.centerOn(128, 128)`);
  await sleep(300);
  await touch('touchStart', [{ x: 500, y: 400, id: 1 }, { x: 800, y: 400, id: 2 }]);
  await touch('touchMove', [{ x: 500, y: 400, id: 1 }, { x: 800, y: 400, id: 2 }]);
  const beforeLift = JSON.parse(await ev(
    `JSON.stringify({x: Math.round(window.cam.target.x), z: Math.round(window.cam.target.z)})`) ?? '{}');
  await touch('touchEnd', [{ x: 500, y: 400, id: 1 }]); // finger 2 lifts
  await touch('touchMove', [{ x: 505, y: 400, id: 1 }]); // small move of the survivor
  const afterLift = JSON.parse(await ev(
    `JSON.stringify({x: Math.round(window.cam.target.x), z: Math.round(window.cam.target.z)})`) ?? '{}');
  await touch('touchEnd', []);
  const jump = Math.hypot(afterLift.x - beforeLift.x, afterLift.z - beforeLift.z);
  check('lifting one finger does not jump the view (re-based drag)',
    jump < 20, `moved ${jump.toFixed(1)} world units on a 5px drag`);

  // ---- 4. Touch reaches the window stack.
  //
  // Note on scope: a *tap* (down/up with no movement) cannot be driven through
  // this harness — CDP's emulated touch does not deliver a no-move sequence to
  // the page, and the synthetic-PointerEvent route does not reach a
  // capture-phase window listener either. The tap *classifier* is covered by
  // the vitest oracle (TAP_SLOP / TAP_MS); what is checked here is the part
  // that only the browser can answer: that a touch drag over a window is
  // routed to the pix layer rather than to the camera.
  await ev(`window.hotkeys.get('build.rail').run()`);
  await sleep(700);
  const win = JSON.parse(await ev(`(() => {
    const w = window.pix.mgr.windows.find(w=>!w.closed && w.title==='Rail Construction');
    return w ? JSON.stringify({x:w.x, y:w.y, w:w.w, h:w.h}) : null; })()`) ?? 'null');
  check('the rail toolbar is on screen for the touch test', !!win,
    win ? `${win.w}x${win.h} @ ${win.x},${win.y}` : '(none)');
  if (win) {
    // Close the onboarding card first — it sits where the drag would land.
    await ev(`(() => { const el = document.querySelector('.ottd-hint');
      if (el) el.style.display = 'none'; })()`);
    const camBeforeDrag = JSON.parse(await ev(
      `JSON.stringify({x: Math.round(window.cam.target.x), z: Math.round(window.cam.target.z)})`) ?? '{}');
    // Drag the window by its title bar with one finger.
    const tx = Math.round(win.x + win.w / 2);
    const ty = Math.round(win.y + 8);
    await touch('touchStart', [{ x: tx, y: ty, id: 9 }]);
    for (let i = 1; i <= 4; i++) await touch('touchMove', [{ x: tx + i * 20, y: ty + i * 10, id: 9 }]);
    await touch('touchEnd', []);
    await sleep(300);
    const moved = JSON.parse(await ev(`(() => {
      const w = window.pix.mgr.windows.find(w=>!w.closed && w.title==='Rail Construction');
      return w ? JSON.stringify({x:w.x, y:w.y}) : null; })()`) ?? 'null');
    check('a touch drag on a window title bar moves the window',
      moved && (moved.x !== win.x || moved.y !== win.y),
      `${win.x},${win.y} -> ${moved?.x},${moved?.y}`);
    const camAfterDrag = JSON.parse(await ev(
      `JSON.stringify({x: Math.round(window.cam.target.x), z: Math.round(window.cam.target.z)})`) ?? '{}');
    check('the camera did NOT also pan (the window consumed the touch)',
      camAfterDrag.x === camBeforeDrag.x && camAfterDrag.z === camBeforeDrag.z,
      `${JSON.stringify(camBeforeDrag)} -> ${JSON.stringify(camAfterDrag)}`);
  }
  await shot('u8-03-touch-window');

  // ---- 5. Responsive breakpoints.
  const modeAt = async (w) => {
    await call('Emulation.setDeviceMetricsOverride', {
      width: w, height: 800, deviceScaleFactor: 1, mobile: w < 700,
    });
    await sleep(900);
    // R2 (spec 101) replaced the text menubar with upstream's icon strip, so
    // the responsive state moved with it: `.ottd-menubar` / `.mb-collapsed` /
    // `.ottd-mb-burger` no longer exist, and the strip carries `tb-tablet` /
    // `tb-narrow` instead. These four checks kept probing the deleted nodes and
    // so compared `undefined` — failing for a reason that had nothing to do
    // with touch or with breakpoints. Retargeted in R7.
    return {
      innerWidth: await ev(`window.innerWidth`),
      tablet: await ev(`!!document.querySelector('.ottd-toolbar')?.classList.contains('tb-tablet')`),
      narrow: await ev(`!!document.querySelector('.ottd-toolbar')?.classList.contains('tb-narrow')`),
      buttons: await ev(`document.querySelectorAll('.ottd-tb-btn').length`),
    };
  };
  const wide = await modeAt(1280);
  check('wide keeps the strip in its full layout',
    wide.tablet === false && wide.narrow === false && wide.buttons === 30,
    `tablet=${wide.tablet} narrow=${wide.narrow} buttons=${wide.buttons}`);
  const tablet = await modeAt(900);
  check('tablet tightens the strip without dropping buttons',
    tablet.tablet === true && tablet.buttons === 30,
    `tablet=${tablet.tablet} buttons=${tablet.buttons}`);
  await shot('u8-04-tablet');
  const narrow = await modeAt(600);
  // Every button stays reachable at every width — the strip scrolls rather than
  // hiding entries, which is the whole reason R2's dropdowns hoist out of it.
  check('narrow switches the strip to its compact layout', narrow.narrow === true,
    `narrow=${narrow.narrow} innerWidth=${narrow.innerWidth}`);
  check('no button is lost at the narrow breakpoint', narrow.buttons === 30,
    `${narrow.buttons} buttons`);
  await shot('u8-05-narrow');
  await call('Emulation.clearDeviceMetricsOverride');

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
