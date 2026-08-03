// P4 one-off QA driver (spec 64): the built-in tutorial starts, drives the
// hint card with a highlighted control, advances as the world changes, and
// can be walked to the end.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9235;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-p4-' + Date.now();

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

  // ---- 1. The tutorial is off until asked for.
  const before = await ev(`String(window.sim.state.tutorialEnabled)`);
  check('the tutorial is off by default', before === 'false', `enabled=${before}`);

  await ev(`window.hotkeys.get('game.tutorial').run()`);
  await sleep(800);
  const started = await ev(`(() => {
    const s = window.sim.state;
    return JSON.stringify({ on: s.tutorialEnabled, step: s.tutorial.step,
      goals: s.gs.allGoals().length, pages: s.gs.pagesFor(0).length }); })()`);
  const st = JSON.parse(started ?? 'null');
  check('starting it posts step 1 and a story page',
    !!st && st.on === true && st.goals === 1 && st.pages === 1, started ?? '(none)');
  check('the goals window opened with it', /Goals/.test(await titles() ?? ''), await titles());
  await shot('p4-01-tutorial-started');

  // ---- 2. The hint card shows the step and outlines its control.
  const card = await ev(`(() => {
    const o = window.__onboarding;
    return o ? String(o.visibleHint) : 'no overlay'; })()`);
  check('the hint card shows the tutorial step', /^tutorial-lay-track$/.test(card ?? ''),
    `hint=${card}`);
  const outlined = await ev(`(() => {
    const el = document.querySelector('.ottd-highlight');
    return el ? String(el.dataset.cmd) : 'none'; })()`);
  check('the step outlines its control', outlined === 'build.rail', `highlight=${outlined}`);

  // ---- 3. Satisfy step 1 and confirm the tutorial advances on the month tick.
  const laid = await ev(`(() => {
    const s = window.sim.state;
    // Lay eight tiles of plain rail — what step 1 asks for.
    let n = 0;
    for (let x = 20; x < 28; x++) {
      const t = s.map.tileXY(x, 20);
      s.map.setTileType(t, 1);
      s.map.m1[t] = 1; s.map.m5[t] = 1; s.map.m8[t] = 0;
      n++;
    }
    return String(n); })()`);
  check('eight tiles of track exist', laid === '8', `tiles=${laid}`);

  // Run far enough to cross a month boundary (30 days x 74 ticks).
  await ev(`(() => { for (let i = 0; i < 30 * 74 + 100; i++) window.sim.tick(); return 'ok'; })()`);
  await sleep(400);
  const advanced = await ev(`(() => {
    const s = window.sim.state;
    return JSON.stringify({ step: s.tutorial.step,
      firstDone: s.gs.allGoals()[0].completed,
      goals: s.gs.allGoals().map(g => g.text) }); })()`);
  const adv = JSON.parse(advanced ?? 'null');
  check('the tutorial advanced past step 1',
    !!adv && adv.step === 1 && adv.firstDone === true, advanced ?? '(none)');
  check('it posted step 2', !!adv && adv.goals.length === 2, advanced ?? '');
  await shot('p4-02-advanced');

  // ---- 4. The story page recorded the completed step.
  const story = await ev(`(async () => {
    const m = await import('/src/ui/gs_windows.ts');
    const gs = window.sim.state.gs;
    return JSON.stringify(m.storyElements(gs, gs.pagesFor(0)[0].id).map(e => e.text)); })()`);
  check('the story page records the completed step',
    /first stretch of railway/.test(story ?? ''), story ?? '(none)');

  // ---- 5. Walk it to the end and confirm it finishes cleanly.
  const finished = await ev(`(async () => {
    const t = await import('/src/sim/scripts/tutorial.ts');
    const s = window.sim.state;
    // Drive the remaining steps through the script directly: building a real
    // train end to end is a game, not a QA check. The step machine is what the
    // acceptance criterion is about.
    const full = { railTiles: 8, stations: 2, depots: 1, vehicles: 1,
      vehiclesWithOrders: 1, lastQuarterIncome: 100 };
    let ev2 = null;
    for (let i = 0; i < 10 && s.tutorial.step < t.TUTORIAL_STEPS.length; i++) {
      ev2 = t.tickTutorial(s.gs, s.tutorial, full);
    }
    return JSON.stringify({ step: s.tutorial.step, kind: ev2 && ev2.kind,
      total: t.TUTORIAL_STEPS.length,
      allDone: s.gs.allGoals().every(g => g.completed) }); })()`);
  const fin = JSON.parse(finished ?? 'null');
  check('the tutorial can be completed end to end',
    !!fin && fin.step === fin.total && fin.kind === 'finished' && fin.allDone === true,
    finished ?? '(none)');
  await shot('p4-03-finished');

  // ---- 6. Stopping leaves no residue.
  await ev(`window.hotkeys.get('game.tutorial').run()`);
  // The toggle submits a command; give the sim a tick to run it. (At 1 fps
  // under SwiftShader the render loop is not a reliable clock.)
  await ev(`window.sim.tick()`);
  await sleep(400);
  const stopped = await ev(`(() => {
    const s = window.sim.state;
    return JSON.stringify({ on: s.tutorialEnabled, pages: s.gs.pages.size }); })()`);
  check('stopping removes the tutorial’s page', /"pages":0/.test(stopped ?? ''),
    stopped ?? '(none)');

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
