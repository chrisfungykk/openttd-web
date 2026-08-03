// P1 one-off QA driver (spec 61): the NewGRF manager lists loaded GRFs, reads
// their Action 14 parameters, reorders the list, and re-folds the roster.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9235;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-p1-' + Date.now();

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

  // ---- 1. The window opens (empty, since nothing is loaded at boot).
  await ev(`window.hotkeys.get('win.newgrf').run()`);
  await sleep(800);
  const t1 = await titles();
  check('the NewGRF window opens', /NewGRF Settings/.test(t1 ?? ''), t1);
  const empty = await ev(`(() => {
    const w = window.pix.mgr.windows.find(x => !x.closed && x.title === 'NewGRF Settings');
    return w ? String(!!w.widgetRect(1)) : 'no window'; })()`);
  check('it offers an add button with nothing loaded', empty === 'true', String(empty));
  await shot('p1-01-newgrf-empty');

  // ---- 2. Feed it two synthetic GRFs, the second overriding the first, and
  //         check the list renders both with their ids.
  const built = await ev(`(() => {
    const chars = (s) => [...s].map(c => c.charCodeAt(0));
    const grf = (...payloads) => new Uint8Array([
      ...payloads.flatMap(p => [p.length & 0xff, (p.length >> 8) & 0xff, 0xff, ...p]), 0, 0]);
    const act8 = (id, name) => [0x08, 8, ...id, ...chars(name), 0, ...chars('info'), 0];
    // Action 0, feature 0 (trains), one item, prop 0x00 = intro date (2 bytes).
    const intro = (engine, days) => [0x00, 0x00, 1, 1, engine, 0x00, days & 0xff, (days >> 8) & 0xff];
    const a = grf(act8([0x41, 0x41, 0x41, 0x41], 'First Set'), intro(0, 100));
    const b = grf(act8([0x42, 0x42, 0x42, 0x42], 'Second Set'), intro(0, 500));
    window.__p1 = { a, b };
    return 'ok';
  })()`);
  check('two synthetic GRFs built', built === 'ok', String(built));

  // Add both to the window's *own* list, then confirm the rendered rows and the
  // roster the app folded from it.
  const added = await ev(`(() => {
    const list = window.__grfList;
    if (!list) return 'no list';
    list.add(window.__p1.a, 'a.grf');
    list.add(window.__p1.b, 'b.grf');
    window.__grfApply();
    window.pix.mgr.windows.forEach(w => { if (!w.closed && w.refresh) w.refresh(); });
    return JSON.stringify({ n: list.items.length,
      intro: window.sim.state.trainManager.roster[0].introDate });
  })()`);
  const add = JSON.parse(added ?? 'null');
  check('the window list takes both GRFs and re-folds the roster',
    !!add && add.n === 2 && add.intro === 500, added ?? '(none)');
  await sleep(400);

  const rendered = await ev(`(() => {
    const w = window.pix.mgr.windows.find(x => !x.closed && x.title === 'NewGRF Settings');
    if (!w) return 'no window';
    let rows = 0;
    for (let i = 0; i < 8; i++) if (w.widgetRect(100 + i)) rows++;
    return String(rows); })()`);
  check('the list renders one row per GRF', rendered === '2', `rows=${rendered}`);
  await shot('p1-02-newgrf-list');

  // Move the first entry down through the window's own button and confirm the
  // roster flips — the ordering rule, exercised end to end.
  const moveBtn = JSON.parse(await ev(widget('NewGRF Settings', 100)) ?? 'null');
  if (moveBtn) {
    await clickAt(moveBtn.x + moveBtn.w / 2, moveBtn.y + moveBtn.h / 2); // select row 0
    await sleep(300);
    const down = JSON.parse(await ev(widget('NewGRF Settings', 3)) ?? 'null');
    if (down) {
      await clickAt(down.x + down.w / 2, down.y + down.h / 2);
      await sleep(500);
    }
  }
  const afterMove = await ev(`String(window.sim.state.trainManager.roster[0].introDate)`);
  check('moving a GRF down flips which one wins', afterMove === '100',
    `introDate=${afterMove}`);

  // The pure model, checked directly for the same rule.
  const ordering = await ev(`(async () => {
    const mod = await import('/src/sim/newgrf_manager.ts');
    const list = new mod.GrfConfigList();
    list.add(window.__p1.a, 'a.grf');
    list.add(window.__p1.b, 'b.grf');
    const first = mod.rosterFromList(list)[0].introDate;
    list.move(0, 1);
    const second = mod.rosterFromList(list)[0].introDate;
    return JSON.stringify({ ids: list.ids(), first, second });
  })()`);
  const ord = JSON.parse(ordering ?? 'null');
  check('the list keeps load order and the later GRF wins',
    !!ord && ord.first === 500 && ord.second === 100,
    ordering ?? '(none)');
  check('both GRF ids parsed from Action 8',
    !!ord && ord.ids.length === 2 && ord.ids[0] !== ord.ids[1], ord ? ord.ids.join(',') : '');

  // ---- 3. Action 14 parameters round-trip through the packing.
  const params = await ev(`(async () => {
    const a14 = await import('/src/sim/newgrf_act14.ts');
    const be32 = v => [(v>>>24)&0xff,(v>>>16)&0xff,(v>>>8)&0xff,v&0xff];
    const le32 = v => [v&0xff,(v>>>8)&0xff,(v>>>16)&0xff,(v>>>24)&0xff];
    const le16 = v => [v&0xff,(v>>>8)&0xff];
    const chars = s => [...s].map(c => c.charCodeAt(0));
    const T = (id, s) => [0x54, ...be32(a14.tag(id)), 0x7f, ...chars(s), 0];
    const B = (id, d) => [0x42, ...be32(a14.tag(id)), ...le16(d.length), ...d];
    const C = (id, ...kids) => [0x43, ...be32(a14.tag(id)), ...kids.flat(), 0];
    const payload = new Uint8Array([
      ...C('INFO', T('NAME', 'Params'), B('NPAR', [1]),
        C('PARA', [0x43, ...be32(0), ...T('NAME', 'Mode'),
          ...B('LIMI', [...le32(0), ...le32(3)]), ...B('DFLT', le32(2)), 0])), 0]);
    const info = a14.parseAction14(payload);
    const vals = a14.setParameterDefaults(info);
    const read = a14.getParamValue(vals, info.params[0]);
    a14.setParamValue(vals, info.params[0], 99); // clamped to 3
    return JSON.stringify({ name: info.name, n: info.params.length, read,
      clamped: a14.getParamValue(vals, info.params[0]) });
  })()`);
  const p = JSON.parse(params ?? 'null');
  check('Action 14 parses a parameter and applies its default',
    !!p && p.name === 'Params' && p.n === 1 && p.read === 2, params ?? '(none)');
  check('a written parameter is clamped to its declared range',
    !!p && p.clamped === 3, params ?? '(none)');

  // ---- 4. The window still renders after all that.
  await ev(`window.pix.mgr.windows.forEach(w => { if (!w.closed) w.refresh && w.refresh(); })`);
  await sleep(400);
  await shot('p1-03-newgrf-window');
  const stillThere = await titles();
  check('the window survives a refresh', /NewGRF Settings/.test(stillThere ?? ''), stillThere);

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
