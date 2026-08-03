// U7 one-off QA driver (spec 53): the five newspaper styles, the per-type
// display settings (newspaper / ticker / off), the status-bar ticker, and the
// onboarding hint card.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9233;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-u7-' + Date.now();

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
  const widgetText = async (title, wid) => await ev(
    `(() => { const w = window.pix.mgr.windows.find(w=>!w.closed && w.title===${JSON.stringify(title)});
      return w?.widgetRect(${wid})?.text ?? ''; })()`);
  const clickWidget = async (title, wid) => {
    const r = JSON.parse(await ev(widget(title, wid)) ?? 'null');
    if (!r) return false;
    await clickAt(r.x + r.w / 2, r.y + r.h / 2);
    return true;
  };

  // ---- 1. The onboarding hint appears on a fresh game.
  const hint = await ev(`window.__onboarding ? window.__onboarding.visibleHint : null`);
  check('a fresh game shows the first onboarding hint', hint === 'build-track', `hint=${hint}`);
  const hintText = await ev(`document.querySelector('.ottd-hint .hint-title')?.textContent ?? ''`);
  check('the hint card renders its title', /track/i.test(hintText ?? ''), hintText);
  await shot('u7-01-onboarding');

  // Its action button opens the rail toolbar.
  await ev(`document.querySelectorAll('.ottd-hint button')[0].click()`);
  await sleep(700);
  check('the hint action opens the rail toolbar',
    /Rail Construction/.test(await titles() ?? ''), await titles());

  // Dismissing persists.
  await ev(`[...document.querySelectorAll('.ottd-hint button')].find(b=>/Got it/.test(b.textContent)).click()`);
  await sleep(400);
  const dismissed = await ev(`localStorage.getItem('ottd.onboarding')`);
  check('dismissing a hint persists it', /build-track/.test(dismissed ?? ''), dismissed);
  // The card either hides, or (once the day boundary re-evaluates) shows the
  // *next* hint in the ladder — never the dismissed one again.
  await sleep(1200);
  const stillShown = await ev(`window.__onboarding.visibleHint`);
  check('the dismissed hint never returns; the next one may take its place',
    stillShown !== 'build-track', `now showing: ${stillShown}`);

  // ---- 2. Each news style renders its own layout.
  await ev(`window.pix.mgr.closeAll()`);
  // Raise one item per style through the sim's own news manager, then present.
  const styles = await ev(`(() => {
    const s = window.sim.state;
    // Accident=2 → Thin, Advice=11 → Small, Economy=7 → Normal,
    // NewVehicles=12 → Vehicle, CompanyInfo=4 → Company.
    for (const [t, text] of [[2,'Train crash near Sowham'],[11,'Train 1 is lost'],
        [7,'Recession!'],[12,'New engine available'],[4,'New company founded']]) {
      s.news.add(t, s.tick, undefined, text);
    }
    window.__presentNews();
    return JSON.stringify(window.pix.mgr.windows.filter(w=>!w.closed && w.newsStyle)
      .map(w => ({ title: w.title, style: w.newsStyle() })));
  })()`);
  const list = JSON.parse(styles ?? '[]');
  check('all five news items opened a newspaper window', list.length === 5, `${list.length} windows`);
  const styleSet = new Set(list.map((x) => x.style));
  check('each renders with a distinct NewsStyle layout (news_gui.cpp:303-309)',
    styleSet.size === 5, `styles: ${[...styleSet].sort().join(',')}`);
  await shot('u7-02-news-styles');

  // The styles must match the upstream mapping, not just be distinct.
  const mapping = await ev(`JSON.stringify([2,11,7,12,4].map(t => window.__newsStyleFor(t)))`);
  check('the mapping is upstream’s (Thin/Small/Normal/Vehicle/Company)',
    mapping === JSON.stringify([0, 1, 2, 3, 4]), mapping);

  // ---- 3. Per-type display settings.
  await ev(`window.pix.mgr.closeAll()`);
  await ev(`window.hotkeys.get('win.newssettings').run()`);
  await sleep(700);
  const S = 'Message Options';
  check('the message-options window opens', /Message Options/.test(await titles() ?? ''), await titles());
  const before = await widgetText(S, 1312); // "Accident" row
  await clickWidget(S, 1312);
  const after = await widgetText(S, 1312);
  check('cycling a type changes its display mode',
    before !== after, `${before} -> ${after}`);
  await shot('u7-03-message-options');

  // Set Accident to the ticker and check an item goes there, not to a window.
  await ev(`(() => { // cycle until it reads Ticker
    return 1; })()`);
  let mode = await widgetText(S, 1312);
  for (let i = 0; i < 3 && mode !== 'Ticker'; i++) {
    await clickWidget(S, 1312);
    mode = await widgetText(S, 1312);
  }
  check('Accident can be set to the ticker', mode === 'Ticker', `mode=${mode}`);
  await ev(`window.pix.mgr.closeAll()`);
  const winsBefore = await ev(`window.pix.mgr.windows.filter(w=>!w.closed).length`);
  await ev(`(() => { const s = window.sim.state;
    s.news.add(2, s.tick, undefined, 'Ticker-only accident'); window.__presentNews(); })()`);
  await sleep(600);
  const winsAfter = await ev(`window.pix.mgr.windows.filter(w=>!w.closed).length`);
  check('a ticker-mode item opens no window', winsAfter === winsBefore,
    `${winsBefore} -> ${winsAfter} windows`);
  const tickerText = await ev(`document.querySelector('.ottd-ticker-text')?.textContent ?? ''`);
  check('it goes to the status-bar ticker instead',
    /Ticker-only accident/.test(tickerText ?? ''), `ticker="${tickerText}"`);
  await shot('u7-04-ticker');

  // ---- 4. The ticker clears itself.
  await sleep(7000);
  const tickerAfter = await ev(`document.querySelector('.ottd-ticker-text')?.textContent ?? ''`);
  check('the ticker item leaves after its run', tickerAfter === '', `ticker="${tickerAfter}"`);

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
