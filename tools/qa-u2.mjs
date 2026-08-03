// U2 one-off QA driver (spec 48): the hotkey registry, the rebinding window and
// the Ctrl+K command palette, driven through real key events so the browser's
// own `event.code` is what the registry sees.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9228;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-u2-' + Date.now();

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

/** CDP modifier bitmask: 1 alt, 2 ctrl, 4 meta, 8 shift. */
const MOD = { alt: 1, ctrl: 2, meta: 4, shift: 8 };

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
  const move = async (x, y) => { await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await sleep(100); };
  const clickAt = async (x, y) => {
    await move(x, y);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    }
    await sleep(300);
  };
  /** Press a physical key. `code` is what the registry reads (spec 48 §1.1). */
  const key = async (code, { text, mods = 0, keyName } = {}) => {
    const common = { code, key: keyName ?? text ?? code, modifiers: mods, windowsVirtualKeyCode: 0 };
    await call('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...common, ...(text ? { text } : {}) });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', ...common });
    await sleep(250);
  };
  const type = async (s) => {
    for (const ch of s) await call('Input.insertText', { text: ch });
    await sleep(250);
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
    await sleep(1500);
    for (let i = 0; i < 80; i++) {
      if (await ev(`!!window.sim && !!window.hotkeys && !!window.palette && !document.querySelector('.ottd-veil') ? 1 : 0`)) break;
      await sleep(500);
    }
    await sleep(1200);
  };
  await boot();

  const openTitles = () => ev(`window.pix.mgr.windows.filter(w=>!w.closed).map(w=>w.title).join(',')`);

  // ---- 1. The registry registered the full table.
  const n = await ev(`window.hotkeys.all().length`);
  check('hotkey registry holds every command', n >= 60, `${n} commands`);
  const unbound = await ev(`window.hotkeys.all().filter(c => window.hotkeys.keycodesOf(c.id).length === 0).length`);
  console.log(`   (${unbound} commands ship deliberately unbound)`);

  // ---- 2. An F-key opens its window (maintoolbar port).
  await ev(`window.pix.mgr.closeAll(); window.pix.mgr.windows.forEach(w=>w.close());`);
  await key('F5');
  let titles = await openTitles();
  check('F5 opens the town directory (toolbar_gui.cpp:2124)', /Town/.test(titles ?? ''), titles);
  await shot('u2-01-f5-towns');

  // ---- 3. Shift+F7 opens the rail toolbar.
  await key('F7', { mods: MOD.shift });
  titles = await openTitles();
  check('Shift+F7 opens rail construction (toolbar_gui.cpp:2140)', /Rail/.test(titles ?? ''), titles);

  // ---- 4. A tool key routes through the FSM, not a direct command submit.
  const before = await ev(`window.sim.state.tick`);
  await key('KeyT', { text: 't' });
  const tool = await ev(`window.tools.activeKind`);
  check('T sets the raise-land tool on the FSM (spec 48 §7)', tool === 'terraform', `activeKind=${tool}`);
  const queued = await ev(`window.sim.commands.pending ? window.sim.commands.pending.length : -1`);
  console.log(`   tick ${before} → ${await ev(`window.sim.state.tick`)}, pending=${queued}`);
  await key('Escape');
  check('Escape cancels the active tool', (await ev(`window.tools.activeKind`)) === null);

  // ---- 5. Ctrl+1 toggles transparency (main_gui.cpp:500).
  const beforeMask = await ev(`window.transparency.transparencyMask ?? JSON.stringify(window.transparency)`);
  await key('Digit1', { mods: MOD.ctrl });
  const afterMask = await ev(`window.transparency.transparencyMask ?? JSON.stringify(window.transparency)`);
  check('Ctrl+1 toggles TO_SIGNS transparency', beforeMask !== afterMask, `${beforeMask} → ${afterMask}`);
  await key('Digit1', { mods: MOD.ctrl });

  // ---- 6. Ctrl+K opens the palette; typing filters; Enter runs.
  await ev(`window.pix.mgr.windows.forEach(w=>{w.sticky=false}); window.pix.mgr.closeAll();`);
  await key('KeyK', { mods: MOD.ctrl });
  const open = await ev(`window.palette.isOpen ? 1 : 0`);
  check('Ctrl+K opens the command palette', open === 1);
  const rowCount = await ev(`document.querySelectorAll('.ottd-palette .pal-row').length`);
  check('the palette lists every command with an empty query', rowCount === n, `${rowCount} rows / ${n} commands`);
  await shot('u2-02-palette-open');

  await type('finan');
  const filtered = await ev(`[...document.querySelectorAll('.ottd-palette .pal-row .pal-title')].map(e=>e.textContent).join('|')`);
  check('typing filters the list', /Finances/.test(filtered ?? ''), filtered);
  const firstSelected = await ev(`document.querySelector('.ottd-palette .pal-row.sel .pal-title')?.textContent ?? ''`);
  check('the best match is preselected', /Finances/.test(firstSelected ?? ''), firstSelected);
  await shot('u2-03-palette-filtered');

  await key('Enter', { keyName: 'Enter' });
  const closedAfterRun = await ev(`window.palette.isOpen ? 1 : 0`);
  titles = await openTitles();
  check('Enter runs the command and closes the palette',
    closedAfterRun === 0 && /Finance|Graph/i.test(titles ?? ''), titles);
  await shot('u2-04-palette-ran');

  // ---- 7. The palette owns the keyboard while open (spec 48 §4).
  await key('KeyK', { mods: MOD.ctrl });
  const camParked = await ev(`window.palette.isOpen ? 1 : 0`);
  const before2 = await openTitles();
  await type('f'); // 'F' would otherwise be nothing, but digits/letters are bound
  await type('5');
  const after2 = await openTitles();
  check('keys typed into the palette do not fire hotkeys', before2 === after2, `${before2} → ${after2}`);
  check('the palette reports itself open while typing', camParked === 1);
  await key('Escape', { keyName: 'Escape' });
  check('Escape closes the palette', (await ev(`window.palette.isOpen ? 1 : 0`)) === 0);

  // ---- 8. Rebinding: capture a new key, verify it works, verify it persists.
  await ev(`window.__openHotkeys()`);
  await sleep(700);
  const hkWin = JSON.parse(await ev(`(() => { const w = window.pix.mgr.windows.find(w=>!w.closed && w.title==='Hotkeys');
    return w ? JSON.stringify({x:w.x,y:w.y,w:w.w,h:w.h,panel:w.widgetRect(900)}) : null; })()`) ?? 'null');
  check('the hotkeys window opens', !!hkWin, hkWin ? `${hkWin.w}x${hkWin.h}` : '(none)');
  await shot('u2-05-hotkeys-window');

  if (hkWin?.panel) {
    // Row 0 is the first command (Game · Pause / resume). Click it, then press F6.
    await clickAt(hkWin.panel.x + 40, hkWin.panel.y + 4);
    const capturing = await ev(`(() => { const w = window.pix.mgr.windows.find(w=>!w.closed&&w.title==='Hotkeys'); return 1; })()`);
    await shot('u2-06-capture-armed');
    await key('F6');
    const codes = await ev(`window.hotkeys.keycodesOf('game.pause').join(',')`);
    check('capturing a key rebinds the command', codes === String(33 + 5), `keycodes=[${codes}] (F6=38)`);
    const stored = await ev(`localStorage.getItem('ottd.hotkeys')`);
    check('the rebinding persists to localStorage',
      !!stored && /"game.pause":"F6"/.test(stored), (stored ?? '').slice(0, 120));
    // And the *old* default must no longer fire.
    const pausedBefore = await ev(`window.toolbarPaused ?? null`);
    await key('F1');
    check('the replaced default no longer matches', (await ev(`window.hotkeys.match(33)?.id ?? 'none'`)) === 'none',
      `F1 → ${await ev(`window.hotkeys.match(33)?.id ?? 'none'`)}`);
    console.log(`   (pause state probe: ${pausedBefore})`);
    // Reset restores it.
    await ev(`window.hotkeys.resetDefaults()`);
    check('reset restores the default binding',
      (await ev(`window.hotkeys.match(33)?.id ?? 'none'`)) === 'game.pause');
  }

  // ---- 9. Bindings survive a reload.
  await ev(`window.hotkeys.setKeycodes('win.help', [window.hotkeys.keycodesOf('win.help').length ? 0 : 0, 38].filter(Boolean))`);
  const preReload = await ev(`window.hotkeys.keycodesOf('win.help').join(',')`);
  await boot();
  const postReload = await ev(`window.hotkeys.keycodesOf('win.help').join(',')`);
  check('bindings survive a reload', preReload === postReload, `${preReload} → ${postReload}`);
  await ev(`window.hotkeys.resetDefaults()`);

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
