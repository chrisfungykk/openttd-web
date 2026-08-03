// P3 one-off QA driver (spec 63): a script posts a goal, a story page and a
// league table through the command stream, and all three render live.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9235;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-p3-' + Date.now();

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

  // ---- 1. Post a goal, a story page and a league table, as a script would.
  const posted = await ev(`(() => {
    const s = window.sim.state;
    const push = (type, payload) =>
      window.sim.commands.submit({ tick: s.tick, type, payload });
    push('gs_create_goal', { company: -1, type: 0, dst: 0, text: 'Connect two towns by rail' });
    push('gs_create_table', { title: 'Top hauliers', header: 'This quarter', footer: 'Updated monthly' });
    push('gs_create_page', { company: -1, title: 'Chapter One' });
    return 'ok';
  })()`);
  await ev(`window.sim.tick()`);
  await sleep(300);
  const state1 = await ev(`(() => {
    const gs = window.sim.state.gs;
    return JSON.stringify({
      goals: gs.allGoals().length, tables: gs.allTables().length,
      pages: gs.pagesFor(0).length, empty: gs.isEmpty });
  })()`);
  const st = JSON.parse(state1 ?? 'null');
  check('the script posted a goal, a table and a page',
    !!st && st.goals === 1 && st.tables === 1 && st.pages === 1 && st.empty === false,
    `${state1} (${posted})`);

  // Fill them in, the way a running script would.
  await ev(`(() => {
    const s = window.sim.state;
    const gs = s.gs;
    const push = (type, payload) =>
      window.sim.commands.submit({ tick: s.tick, type, payload });
    const goal = gs.allGoals()[0].id;
    const table = gs.allTables()[0].id;
    const page = gs.pagesFor(0)[0].id;
    push('gs_set_goal_progress', { goal, text: '1 / 2 towns' });
    push('gs_add_element', { page, type: 0, reference: 0, text: 'The railway age begins.' });
    push('gs_add_element', { page, type: 2, reference: goal, text: '' });
    push('gs_add_league_element', { table, rating: 90, company: -1, text: 'Acme Rail', score: '£90k' });
    push('gs_add_league_element', { table, rating: 10, company: -1, text: 'Slow Freight', score: '£10k' });
    return 'ok';
  })()`);
  await ev(`window.sim.tick()`);
  await sleep(300);

  // ---- 2. The goals window shows the goal and its progress.
  await ev(`window.hotkeys.get('win.goals').run()`);
  await sleep(700);
  const t1 = await titles();
  check('the goals window opens', /Goals/.test(t1 ?? ''), t1);
  const goalRow = JSON.parse(await ev(widget('Goals', 100)) ?? 'null');
  check('it lists the posted goal', !!goalRow, goalRow ? 'row 0 present' : '(no row)');
  await shot('p3-01-goals');

  // ---- 3. The story book renders the page, with the goal element following
  //         the goal's own text.
  await ev(`window.hotkeys.get('win.storybook').run()`);
  await sleep(700);
  const t2 = await titles();
  check('the story book opens', /Story Book/.test(t2 ?? ''), t2);
  const elems = await ev(`(async () => {
    const m = await import('/src/ui/gs_windows.ts');
    const gs = window.sim.state.gs;
    const page = gs.pagesFor(0)[0].id;
    return JSON.stringify(m.storyElements(gs, page).map(e => e.text));
  })()`);
  check('the goal element renders the goal text', /Connect two towns/.test(elems ?? ''),
    elems ?? '(none)');
  await shot('p3-02-storybook');

  // Change the goal's text and confirm the story page follows it.
  await ev(`(() => {
    const s = window.sim.state;
    window.sim.commands.submit({ tick: s.tick, type: 'gs_set_goal_text',
      payload: { goal: s.gs.allGoals()[0].id, text: 'Connect THREE towns by rail' } });
    return 'ok'; })()`);
  await ev(`window.sim.tick()`);
  await sleep(300);
  const followed = await ev(`(async () => {
    const m = await import('/src/ui/gs_windows.ts');
    const gs = window.sim.state.gs;
    return JSON.stringify(m.storyElements(gs, gs.pagesFor(0)[0].id).map(e => e.text));
  })()`);
  check('the story page follows the goal it points at',
    /THREE/.test(followed ?? ''), followed ?? '(none)');

  // ---- 4. The league table ranks by rating, highest first.
  await ev(`window.hotkeys.get('win.league').run()`);
  await sleep(700);
  const t3 = await titles();
  check('the league window opens', /League Table/.test(t3 ?? ''), t3);
  const ranked = await ev(`(async () => {
    const m = await import('/src/ui/gs_windows.ts');
    const gs = window.sim.state.gs;
    return JSON.stringify(m.leagueRows(gs, gs.allTables()[0].id).map(r => [r.rank, r.text]));
  })()`);
  check('the league ranks by rating, highest first',
    ranked === '[[1,"Acme Rail"],[2,"Slow Freight"]]', ranked ?? '(none)');
  await shot('p3-03-league');

  // ---- 5. A question opens as a modal, and only its offered buttons answer it.
  await ev(`(() => {
    const s = window.sim.state;
    window.sim.commands.submit({ tick: s.tick, type: 'gs_goal_question',
      payload: { id: 77, company: -1, kind: 0, buttons: 3, text: 'Accept the contract?' } });
    return 'ok'; })()`);
  await ev(`window.sim.tick()`);
  await sleep(300);
  await ev(`window.pix.mgr.windows.forEach(w => { if (!w.closed && w.refresh) w.refresh(); })`);
  await sleep(600);
  const t4 = await titles();
  check('the question opens as a modal', /Question/.test(t4 ?? ''), t4);
  await shot('p3-04-question');

  const answered = await ev(`(() => {
    const s = window.sim.state;
    // Button 5 was never offered (mask 0b11), so it must be refused.
    window.sim.commands.submit({ tick: s.tick, type: 'gs_goal_answer', payload: { id: 77, button: 5 } });
    return 'ok'; })()`);
  await ev(`window.sim.tick()`);
  await sleep(200);
  const stillOpen = await ev(`String(window.sim.state.gs.questions.has(77))`);
  check('an unoffered button does not answer the question', stillOpen === 'true',
    `open=${stillOpen} (${answered})`);

  await ev(`(() => {
    const s = window.sim.state;
    window.sim.commands.submit({ tick: s.tick, type: 'gs_goal_answer', payload: { id: 77, button: 0 } });
    return 'ok'; })()`);
  await ev(`window.sim.tick()`);
  await sleep(200);
  const closed = await ev(`String(window.sim.state.gs.questions.has(77))`);
  check('an offered button answers and closes it', closed === 'false', `open=${closed}`);

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
