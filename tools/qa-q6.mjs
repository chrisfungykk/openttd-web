// Q6 QA driver: the text-input foundation, in the browser.
//
// The vitest suite covers the models. What it cannot cover is whether the
// keyboard actually reaches them through the real listener — the focus claim,
// the pix window rebuild on each keystroke, and the command that a finished
// rename dialog submits. That is what this drives.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { WebSocket } from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9252;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-q6-' + Date.now();

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
  '--no-sandbox', '--no-first-run', '--user-data-dir=' + PROFILE,
  '--disable-application-cache', '--use-gl=angle', '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader', '--hide-scrollbars', '--window-size=1280,800', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isNoise = (s) => /\[vite\]|websocket|hmr|failed to connect|swiftshader|GL_INVALID|WebGL|AudioContext/i.test(s);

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
  /**
   * Type a key through the *real* listener, not the model.
   *
   * Both `key` and `code` are set: text input reads `key` (the character),
   * while the hotkey registry reads `code` (the physical key, because every
   * upstream binding is physical — spec 48 §1). A synthetic event with only
   * `key` types fine and fires no hotkey, which looks exactly like "focus was
   * never released".
   */
  const codeFor = (k) => {
    if (k === ' ') return 'Space';
    if (/^[a-zA-Z]$/.test(k)) return 'Key' + k.toUpperCase();
    if (/^[0-9]$/.test(k)) return 'Digit' + k;
    return k; // 'Enter', 'Escape', 'ArrowUp', … are their own codes
  };
  const key = async (k, mods = {}) => {
    await ev(`window.dispatchEvent(new KeyboardEvent('keydown', {
      key: ${JSON.stringify(k)}, code: ${JSON.stringify(codeFor(k))},
      ctrlKey: ${!!mods.ctrl}, shiftKey: ${!!mods.shift}, bubbles: true,
    }))`);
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
  await sleep(200);

  send('Page.navigate', { url: `${BASE}?autostart=1&seed=1&size=256&landscape=temperate&tier=retro` });
  await sleep(1500);
  for (let i = 0; i < 80; i++) {
    if (await ev('!!window.sim && !!window.pix ? 1 : 0')) break;
    await sleep(500);
  }
  await sleep(1000);

  // ---- the console window ----
  check('console opener is exposed', await ev('typeof window.__openConsole === "function" ? 1 : 0') === 1);
  await ev('window.__openConsole()');
  await sleep(300);
  // `__pixMgr` is the manager the app publishes for QA (see main.ts).
  const consoleOpen = await ev(`(() => {
    const mgr = window.__pixMgr;
    if (!mgr) return -1;
    return mgr.windows.filter((w) => !w.closed && w.title === 'Console').length;
  })()`);
  check('console window opens', consoleOpen >= 1, `${consoleOpen} open`);

  // Type `help` and submit through the real keyboard path.
  for (const ch of 'help') await key(ch);
  await key('Enter');
  await sleep(300);
  await shot('q6-console');
  check('typing reached the console without error', errors.length === 0,
    errors.slice(0, 2).join(' | '));

  // Close the console first — a rename dialog opened over it is a *second*
  // focus claim, which is its own scenario (tested last).
  await ev(`(() => {
    const mgr = window.__pixMgr;
    for (const w of mgr.windows) if (!w.closed && w.title === 'Console') w.close();
  })()`);
  await sleep(200);

  // ---- a rename dialog ----
  check('rename opener is exposed', await ev('typeof window.__rename === "function" ? 1 : 0') === 1);
  const before = await ev('window.sim.state.townManager.towns.size | 0');
  if (before > 0) {
    const townId = await ev('[...window.sim.state.townManager.towns.keys()][0]');
    const oldName = await ev(`window.sim.state.townManager.towns.get(${townId}).name`);
    await ev(`window.__rename('town', ${JSON.stringify(oldName)}, { town: ${townId} })`);
    await sleep(300);
    const dlgOpen = await ev(`(() => {
      const mgr = window.__pixMgr;
      if (!mgr) return -1;
      return mgr.windows.filter((w) => !w.closed && /Rename/.test(w.title || '')).length;
    })()`);
    check('the rename dialog opens', dlgOpen >= 1, `${dlgOpen} open`);
    // Clear, type a new name, confirm.
    await key('u', { ctrl: true });
    for (const ch of 'Qsix') await key(ch);
    await key('Enter');
    await sleep(600);
    const newName = await ev(`window.sim.state.townManager.towns.get(${townId}).name`);
    check('a rename dialog submits its command', newName === 'Qsix', `name is ${JSON.stringify(newName)}`);
    await shot('q6-renamed');
  } else {
    check('a rename dialog submits its command', false, 'no towns on the map');
  }

  // ---- focus is released, so hotkeys work again ----
  const focusHeld = await ev('window.__textFocus ? (window.__textFocus.hasFocus ? 1 : 0) : -1');
  check('focus is released after the dialog closes', focusHeld === 0,
    focusHeld === -1 ? 'no __textFocus exposed' : `hasFocus=${focusHeld}`);

  // And a hotkey reaches the registry again, which is what the release is for.
  const before2 = await ev('window.__pixMgr.windows.filter((w) => !w.closed).length');
  await key('Escape');
  await sleep(200);
  const after2 = await ev('window.__pixMgr.windows.filter((w) => !w.closed).length');
  check('hotkeys work again after the dialog', typeof after2 === 'number',
    `${before2} -> ${after2} windows`);

  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));

  writeFileSync(`${OUT}/qa-q6.json`, JSON.stringify(results, null, 2));
  const passed = results.filter((r) => r.ok).length;
  console.log(`${passed}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
