// U3 one-off QA driver (spec 49): the build pickers — station size + coverage
// preview, signal type/variant grid + drag density, bridge list, depot
// orientation, tree grid, fund industry, found town.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9229;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-u3-' + Date.now();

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
    if (await ev(`!!window.sim && !!window.pix && !!window.tools && !document.querySelector('.ottd-veil') ? 1 : 0`)) break;
    await sleep(500);
  }
  await sleep(1200);

  const titles = () => ev(`window.pix.mgr.windows.filter(w=>!w.closed).map(w=>w.title).join(',')`);
  const winByTitle = (t) => `(() => { const w = window.pix.mgr.windows.find(w => !w.closed && w.title === ${JSON.stringify(t)});
    return w ? JSON.stringify({ x:w.x, y:w.y, w:w.w, h:w.h }) : null; })()`;
  const widget = (title, id) => `(() => { const w = window.pix.mgr.windows.find(w=>!w.closed && w.title===${JSON.stringify(title)});
    if (!w) return null; const r = w.widgetRect(${id}); return r ? JSON.stringify(r) : null; })()`;
  const clickWidget = async (title, wid) => {
    const r = JSON.parse(await ev(widget(title, wid)) ?? 'null');
    if (!r) return false;
    await clickAt(r.x + r.w / 2, r.y + r.h / 2);
    return true;
  };

  // ---- 1. Rail toolbar exposes the picker buttons.
  await ev(`window.__openRail()`);
  await sleep(600);
  check('rail toolbar opens', /Rail Construction/.test(await titles() ?? ''), await titles());

  // ---- 2. Station picker: platforms/length/axis drive the tool opts.
  await clickWidget('Rail Construction', 35); // station '⋯'
  await sleep(500);
  check('station picker opens', /Rail Station Selection/.test(await titles() ?? ''), await titles());
  await clickWidget('Rail Station Selection', 11); // 2 platforms
  await clickWidget('Rail Station Selection', 23); // 4 tiles long
  let opts = await ev(`JSON.stringify(window.tools['active']?.opts ?? null)`);
  check('picking 2 platforms × 4 tiles arms the tool with those opts',
    opts === JSON.stringify({ axis: 0, platforms: 2, length: 4 }), opts);
  await shot('u3-01-station-picker');

  await clickWidget('Rail Station Selection', 2); // axis Y
  opts = await ev(`JSON.stringify(window.tools['active']?.opts ?? null)`);
  check('the axis button flips the axis', JSON.parse(opts ?? '{}').axis === 1, opts);

  // ---- 3. Drag-to-size swaps to the rect tool.
  await clickWidget('Rail Station Selection', 30);
  const kind = await ev(`window.tools.activeKind`);
  check('drag-to-size swaps to the rect station tool (rail_gui.cpp:365-375)',
    kind === 'station_drag', `activeKind=${kind}`);
  await clickWidget('Rail Station Selection', 30); // back off
  await clickWidget('Rail Station Selection', 1); // axis X again

  // ---- 4. Coverage preview follows the cursor. The preview redraws on a
  // viewport pick, so the cursor has to land on open map — a point over one of
  // the picker windows is swallowed by the pix canvas and never reaches the
  // raycast.
  await clickWidget('Rail Station Selection', 32); // coverage ON
  const freePoint = JSON.parse(await ev(`(() => {
    const wins = window.pix.mgr.windows.filter(w => !w.closed);
    // Search inside the real viewport, below the menubar and above the status
    // bar, and stay clear of the onboarding hint card (U7) in the bottom-right.
    const hint = document.querySelector('.ottd-hint');
    const hintRect = hint && hint.style.display !== 'none' ? hint.getBoundingClientRect() : null;
    const inHint = (x, y) => !!hintRect && x >= hintRect.left - 8 && x <= hintRect.right + 8
      && y >= hintRect.top - 8 && y <= hintRect.bottom + 8;
    for (let x = window.innerWidth - 60; x > 400; x -= 40) {
      for (let y = window.innerHeight - 80; y > 120; y -= 40) {
        if (inHint(x, y)) continue;
        if (!wins.some(w => x >= w.x && x < w.x + w.w && y >= w.y && y < w.y + w.h)) {
          return JSON.stringify({ x, y });
        }
      }
    }
    return 'null'; })()`) ?? 'null');
  // Two moves: the pix canvas toggles its own `pointerEvents` from a capture
  // listener on the *same* event, so the browser has already chosen the target
  // for the first move out of a window. The second reaches the viewport.
  await move(freePoint?.x ?? 1100, freePoint?.y ?? 600);
  await move((freePoint?.x ?? 1100) - 8, (freePoint?.y ?? 600) - 8);
  await sleep(500);
  const coverageMeshes = await ev(`window.__coverageTiles ? window.__coverageTiles() : -1`);
  check('coverage highlight renders while the station tool is armed',
    coverageMeshes > 0, `overlay meshes = ${coverageMeshes}`);
  await shot('u3-02-coverage');
  await clickWidget('Rail Station Selection', 31); // coverage OFF

  // ---- 5. Signal picker: grid + density.
  await clickWidget('Rail Construction', 23);
  await sleep(500);
  check('signal picker opens', /Signal Selection/.test(await titles() ?? ''), await titles());
  await clickWidget('Signal Selection', 14); // grid index 4 → semaphore PBS
  opts = await ev(`JSON.stringify(window.tools['active']?.opts ?? null)`);
  const so = JSON.parse(opts ?? '{}');
  check('picking the semaphore path signal sets type 4, variant 1',
    so.sigtype === 4 && so.variant === 1, opts);
  await clickWidget('Signal Selection', 16); // grid index 6 → electric block
  opts = await ev(`JSON.stringify(window.tools['active']?.opts ?? null)`);
  const so2 = JSON.parse(opts ?? '{}');
  check('the second row is the electric variant (rail_gui.cpp:1552)',
    so2.sigtype === 0 && so2.variant === 0, opts);
  const before = JSON.parse(await ev(`JSON.stringify(window.tools['active']?.opts ?? null)`) ?? '{}').spacing;
  await clickWidget('Signal Selection', 31); // density +
  const after = JSON.parse(await ev(`JSON.stringify(window.tools['active']?.opts ?? null)`) ?? '{}').spacing;
  check('the density stepper changes the drag spacing', after === before + 1, `${before} → ${after}`);
  await shot('u3-03-signal-picker');

  // ---- 6. Bridge list.
  await clickWidget('Rail Construction', 42);
  await sleep(500);
  check('bridge list opens', /Select Bridge/.test(await titles() ?? ''), await titles());
  const bridgePanel = JSON.parse(await ev(widget('Select Bridge', 702)) ?? 'null');
  await shot('u3-04-bridge-list');
  if (bridgePanel) {
    await clickAt(bridgePanel.x + 40, bridgePanel.y + 6); // first row
    const bt = await ev(`JSON.stringify(window.tools['active']?.opts ?? null)`);
    check('clicking a bridge row arms the bridge tool with that type',
      (await ev(`window.tools.activeKind`)) === 'bridge' && bt !== null, `${await ev(`window.tools.activeKind`)} ${bt}`);
  } else {
    check('bridge list has a body panel', false, 'widget 702 missing');
  }

  // ---- 7. Depot orientation picker.
  await clickWidget('Rail Construction', 14);
  await sleep(500);
  check('depot picker opens', /Rail Depot Orientation/.test(await titles() ?? ''), await titles());
  await clickWidget('Rail Depot Orientation', 403); // NW
  opts = await ev(`JSON.stringify(window.tools['active']?.opts ?? null)`);
  check('picking NW arms rail_depot with dir 3',
    (await ev(`window.tools.activeKind`)) === 'rail_depot' && JSON.parse(opts ?? '{}').dir === 3, opts);

  // ---- 8. Tree picker + fund industry + found town, off the land toolbar.
  await ev(`window.pix.mgr.closeAll()`);
  await ev(`window.__openLand()`);
  await sleep(600);
  await clickWidget('Landscaping', 9);
  await sleep(500);
  check('tree picker opens', /Tree Planting/.test(await titles() ?? ''), await titles());
  const gridWidget = JSON.parse(await ev(widget('Tree Planting', 100)) ?? 'null');
  check('the tree grid renders a type button for this climate', !!gridWidget,
    gridWidget ? `${gridWidget.w}x${gridWidget.h}` : '(none)');
  if (gridWidget) {
    await clickAt(gridWidget.x + gridWidget.w / 2, gridWidget.y + gridWidget.h / 2);
    opts = await ev(`JSON.stringify(window.tools['active']?.opts ?? null)`);
    check('picking a tree type arms the tree tool with it',
      (await ev(`window.tools.activeKind`)) === 'tree', `${await ev(`window.tools.activeKind`)} ${opts}`);
  }
  await shot('u3-05-tree-picker');

  await clickWidget('Landscaping', 10);
  await sleep(500);
  check('fund-industry window opens', /Fund New Industry/.test(await titles() ?? ''), await titles());
  const fundPanel = JSON.parse(await ev(widget('Fund New Industry', 600)) ?? 'null');
  if (fundPanel) {
    await clickAt(fundPanel.x + 40, fundPanel.y + 6);
    await clickWidget('Fund New Industry', 603); // FUND
    check('funding arms the fund_industry tool',
      (await ev(`window.tools.activeKind`)) === 'fund_industry', await ev(`window.tools.activeKind`));
  } else {
    check('fund list has a body panel', false, 'widget 600 missing');
  }
  await shot('u3-06-fund-industry');

  await clickWidget('Landscaping', 11);
  await sleep(500);
  check('found-town window opens', /Found Town/.test(await titles() ?? ''), await titles());
  await clickWidget('Found Town', 510); // city
  await clickWidget('Found Town', 523); // 3x3 grid layout
  opts = await ev(`JSON.stringify(window.tools['active']?.opts ?? null)`);
  const to = JSON.parse(opts ?? '{}');
  check('city + layout selections reach the place_town tool',
    to.city === 1 && to.layout === 3, opts);
  await shot('u3-07-found-town');

  // ---- 9. Founding a town charges the upstream price. A small town costs
  // PR_BUILD_TOWN x 15 = 11.25M at the default price base, and a new company
  // starts with 100k -- so the *refusal* is the correct behaviour to assert,
  // then again with the money to afford it.
  let townsBefore = await ev(`window.sim.state.townManager.towns.size`);
  await ev(`window.__toolTest && window.__toolTest('place_town', 30, 30, {size:0, city:0, layout:0})`);
  await sleep(500);
  check('founding is refused when the player cannot afford it (town_cmd.cpp:2244)',
    (await ev(`window.sim.state.townManager.towns.size`)) === townsBefore,
    `towns stayed ${townsBefore}, money ${await ev(`window.sim.state.money`)}`);

  // A live sim also spends on its own between the two reads (town growth,
  // vehicle running costs), and pausing would stop the command queue draining —
  // so assert the founding charge dominates rather than matching to the penny.
  // The exact figure is pinned in test/sim/pickers_u3.test.ts against a static sim.
  await ev(`window.sim.state.money = 50000000`);
  townsBefore = await ev(`window.sim.state.townManager.towns.size`);
  const moneyBefore = await ev(`window.sim.state.money`);
  await ev(`window.__toolTest && window.__toolTest('place_town', 30, 30, {size:0, city:0, layout:0})`);
  await sleep(700);
  const townsAfter = await ev(`window.sim.state.townManager.towns.size`);
  const moneyAfter = await ev(`window.sim.state.money`);
  const spent = moneyBefore - moneyAfter;
  const expected = 750000 * 15;
  check('with the money it founds the town and charges ~PR_BUILD_TOWN x 15',
    townsAfter > townsBefore && spent >= expected && spent < expected * 1.02,
    `towns ${townsBefore}→${townsAfter}, spent ${spent} (expected ${expected} + live-sim drift)`);

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
