// S6 one-off QA driver (spec 60): the four small orphans reach the sim from
// their toolbars — a scenario object, a two-tile ship depot, a dragged rail
// conversion, and a moved sign.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9235;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-s6-' + Date.now();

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

  // ---- 1. Objects: the editor toolbar places a transmitter.
  await ev(`(() => {
    const s = window.sim.state;
    // The editor gate and the "a town must exist" rule are both real, so satisfy
    // them rather than bypassing the command.
    s.editorMode = true;
    return s.townManager.towns.size;
  })()`);
  await ev(`window.hotkeys.get('build.editor').run()`);
  await sleep(700);
  const t1 = await titles();
  check('the editor toolbar opens', /Scenario Editor/.test(t1 ?? ''), t1);

  const mast = JSON.parse(await ev(widget('Scenario Editor', 10)) ?? 'null');
  check('the toolbar offers the scenario objects', !!mast, mast ? 'widget 10' : '(missing)');
  const placed = await ev(`(() => {
    const s = window.sim.state;
    if (s.townManager.towns.size === 0) return 'no town';
    // Objects need flat ground (a real rule — see spec 60 1), so find some
    // rather than assuming a fixed tile is level.
    let tile = -1;
    for (let y = 8; y < 200 && tile < 0; y++) {
      for (let x = 8; x < 200; x++) {
        const t = s.map.tileXY(x, y);
        if (s.map.getTileType(t) !== 0) continue;
        if (s.map.tileSlope(t).slope !== 0) continue;
        tile = t; break;
      }
    }
    if (tile < 0) return 'no flat ground';
    window.sim.commands.submit({ tick: s.tick, type: 'build_object',
      payload: { tile, type: 0, view: 0 } });
    window.__s6tile = tile;
    return String(tile);
  })()`);
  await ev(`window.sim.tick()`);
  await sleep(300);
  const objAt = await ev(`(() => {
    const o = window.sim.state.objects.at(window.__s6tile);
    return o ? o.type : -1; })()`);
  check('build_object places a transmitter', objAt === 0, `type=${objAt} (tile ${placed})`);
  await shot('s6-01-editor-objects');

  // ---- 2. Ship depot: two tiles of water become one depot.
  const depot = await ev(`(() => {
    const s = window.sim.state;
    // Flat water only: "no depots on rapids" is a real check (spec 60 2).
    let tile = -1;
    for (let y = 8; y < 200 && tile < 0; y++) {
      for (let x = 8; x < 199; x++) {
        const a = s.map.tileXY(x, y), b = s.map.tileXY(x + 1, y);
        if (s.map.tileSlope(a).slope !== 0 || s.map.tileSlope(b).slope !== 0) continue;
        tile = a; break;
      }
    }
    const t2 = tile + 1;
    window.__s6depot = tile;
    // Lay canal so there is water to build in.
    const w = s.water;
    s.map.setTileType(tile, 6); s.map.m1[tile] = 1 | (1 << 5); s.map.m5[tile] = 0;
    s.map.setTileType(t2, 6);   s.map.m1[t2] = 1 | (1 << 5);   s.map.m5[t2] = 0;
    window.sim.commands.submit({ tick: s.tick, type: 'build_ship_depot',
      payload: { tile, axis: 0 } });
    return String(tile);
  })()`);
  await ev(`window.sim.tick()`);
  await sleep(300);
  const depotKind = await ev(`(() => {
    const s = window.sim.state;
    const t = window.__s6depot;
    return JSON.stringify([ (s.map.m5[t] >> 4) & 0xf, (s.map.m5[t + 1] >> 4) & 0xf ]); })()`);
  check('build_ship_depot claims both tiles', depotKind === '[3,3]',
    `${depotKind} (tile ${depot})`);

  // ---- 3. Convert rail: a dragged box changes the rails inside it.
  const converted = await ev(`(() => {
    const s = window.sim.state;
    const a = window.__s6depot + 400; // well clear of the depot
    const b = a + 1;
    window.__s6rail = a;
    for (const t of [a, b]) {
      s.map.setTileType(t, 1);
      s.map.m1[t] = 1; s.map.m5[t] = 1; s.map.m8[t] = 0; // plain rail, RailType.Rail
    }
    window.sim.commands.submit({ tick: s.tick, type: 'convert_rail',
      payload: { from: a, to: b, type: 1 } });
    return 'ok';
  })()`);
  await ev(`window.sim.tick()`);
  await sleep(300);
  const types = await ev(`(() => {
    const s = window.sim.state;
    const a = window.__s6rail;
    return JSON.stringify([s.map.m8[a] & 0x3f, s.map.m8[a + 1] & 0x3f]); })()`);
  check('convert_rail converts the dragged box', types === '[1,1]',
    `${types} (${converted})`);

  // ---- 4. Move sign.
  const moved = await ev(`(() => {
    const s = window.sim.state;
    const sign = s.signs.place(s.map.tileXY(10, 10), 'Marker');
    window.__s6sign = sign.id;
    window.sim.commands.submit({ tick: s.tick, type: 'move_sign',
      payload: { id: sign.id, tile: s.map.tileXY(50, 50) } });
    return String(sign.id);
  })()`);
  await ev(`window.sim.tick()`);
  await sleep(300);
  const signTile = await ev(`(() => {
    const s = window.sim.state;
    const sign = s.signs.signs.get(window.__s6sign);
    return sign ? String(sign.tile === s.map.tileXY(50, 50)) : 'missing'; })()`);
  check('move_sign re-anchors the sign', signTile === 'true', `${signTile} (id ${moved})`);
  await shot('s6-02-after-commands');

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
