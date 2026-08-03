// S5 one-off QA driver (spec 59): the vehicle timetable window opens, its rows
// pair travel/wait per order, the change/clear/autofill buttons reach the
// command stream, and the sim applies them.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9235;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-s5-' + Date.now();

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

  // ---- 1. Build a train with orders so there is a timetable to edit.
  const built = await ev(`(() => {
    const s = window.sim.state;
    // Nothing is built at boot, and buyVehicle needs a real depot tile, so lay
    // one and buy into it — the window only needs a train with orders.
    if (s.trainManager.trains.size === 0) {
      const tile = s.map.tileXY(20, 20);
      s.rail.buildDepot(tile, 0, 0, s.nextDepotId++, true);
      s.trainManager.buyVehicle(tile, 0);
    }
    const t = [...s.trainManager.trains.values()][0];
    if (!t) return JSON.stringify({ id: -1, orders: 0 });
    t.orders = [
      { type: 'goto_station', station: 1, tile: 100 },
      { type: 'goto_station', station: 2, tile: 200 },
    ];
    t.currentOrder = 0;
    return JSON.stringify({ id: t.id, orders: t.orders.length });
  })()`);
  const info = JSON.parse(built ?? 'null');
  check('a train with orders exists', !!info && info.orders === 2, built ?? '(none)');

  // ---- 2. The window opens and turns timetables on.
  await ev(`window.hotkeys.get('win.timetable').run()`);
  await sleep(900);
  const t1 = await titles();
  check('the timetable window opens', /Timetable/.test(t1 ?? ''), t1);
  const on = await ev(`window.sim.state.trainManager.timetablesEnabled ? 1 : 0`);
  check('opening it enabled timetables', on === 1, `timetablesEnabled=${on}`);
  await shot('s5-01-timetable');

  // ---- 3. Two orders produce four rows: travel/wait, travel/wait.
  const rows = await ev(`(() => {
    const w = window.pix.mgr.windows.find(x => !x.closed && x.title === 'Timetable');
    if (!w) return null;
    let n = 0;
    for (let i = 0; i < 8; i++) if (w.widgetRect(100 + i)) n++;
    return n;
  })()`);
  check('the list pairs a travel and a wait row per order', rows === 4, `rows=${rows}`);

  // ---- 4. Select a row, then Change time — the command must reach the sim.
  const row0 = JSON.parse(await ev(widget('Timetable', 100)) ?? 'null');
  if (row0) {
    await clickAt(row0.x + row0.w / 2, row0.y + row0.h / 2);
    await sleep(350);
    const change = JSON.parse(await ev(widget('Timetable', 10)) ?? 'null');
    if (change) {
      await clickAt(change.x + change.w / 2, change.y + change.h / 2);
      await sleep(600);
    }
    const cmd = await ev(`(() => {
      const c = [...window.sim.commands.log].reverse().find(c => c.type === 'change_timetable');
      return c ? JSON.stringify(c.payload) : null; })()`);
    check('Change time issues change_timetable', !!cmd, cmd ?? '(no command)');
    const applied = await ev(`(() => {
      const t = [...window.sim.state.trainManager.trains.values()][0];
      return t && t.orders[0] ? String(t.orders[0].travelTime ?? 'unset') : 'no order'; })()`);
    check('the sim stored the new travel time', applied === '37', `travelTime=${applied}`);
  } else {
    check('the timetable rows are laid out', false, 'widget 100 missing');
  }
  await shot('s5-02-time-set');

  // ---- 5. Autofill toggles the flag through the command stream.
  const auto = JSON.parse(await ev(widget('Timetable', 15)) ?? 'null');
  if (auto) {
    await clickAt(auto.x + auto.w / 2, auto.y + auto.h / 2);
    await sleep(600);
    const flag = await ev(`(() => {
      const t = [...window.sim.state.trainManager.trains.values()][0];
      return t && t.autofill ? 1 : 0; })()`);
    check('Autofill sets the vehicle flag', flag === 1, `autofill=${flag}`);
  } else {
    check('the autofill button is present', false, 'widget 15 missing');
  }

  // ---- 6. Clear time removes the value again.
  const clear = JSON.parse(await ev(widget('Timetable', 11)) ?? 'null');
  if (clear) {
    await clickAt(clear.x + clear.w / 2, clear.y + clear.h / 2);
    await sleep(600);
    const cleared = await ev(`(() => {
      const t = [...window.sim.state.trainManager.trains.values()][0];
      return t && t.orders[0] && t.orders[0].travelTime === undefined ? 1 : 0; })()`);
    check('Clear time unsets the leg', cleared === 1, `cleared=${cleared}`);
  } else {
    check('the clear button is present', false, 'widget 11 missing');
  }
  await shot('s5-03-time-cleared');

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
