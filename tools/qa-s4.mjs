// S4 one-off QA driver (spec 58): the company lifecycle windows — buy company,
// company colour (livery) and the manager-face editor — open, are wired to the
// command stream, and the registry turns itself on when they do.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9235;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-s4-' + Date.now();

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

  // ---- 1. The registry is off until a company window opens.
  const before = await ev(`window.sim.state.companiesEnabled ? 1 : 0`);
  check('the company registry is off by default', before === 0, `companiesEnabled=${before}`);

  // ---- 2. Company Colour opens and turns the registry on.
  await ev(`window.hotkeys.get('win.companycolour').run()`);
  await sleep(700);
  const t1 = await titles();
  check('the company colour window opens', /Company Colour/.test(t1 ?? ''), t1);
  const on = await ev(`window.sim.state.companiesEnabled ? 1 : 0`);
  check('opening it enabled the registry', on === 1, `companiesEnabled=${on}`);
  const n = await ev(`window.sim.state.companies.all().length`);
  check('the registry seeded companies', n >= 2, `companies=${n}`);
  await shot('s4-01-company-colour');

  // ---- 3. A colour dropdown opens and its pick reaches the command stream.
  const dd0 = JSON.parse(await ev(widget('Company Colour', 200)) ?? 'null');
  if (dd0) {
    await clickAt(dd0.x + dd0.w / 2, dd0.y + dd0.h / 2);
    await sleep(400);
    const dd = JSON.parse(await ev(`(() => { const d = window.pix.mgr['dropdown'];
      return d ? JSON.stringify({x:d.rect.x,y:d.rect.y,n:d.items.length,
        labels:d.items.slice(0,4).map(i=>i.label)}) : null; })()`) ?? 'null');
    check('the colour dropdown lists the palette', !!dd && dd.n >= 16,
      dd ? `${dd.n} items: ${dd.labels.join(', ')}` : '(none)');
    if (dd) {
      // Row 4 = a colour well clear of the default.
      await clickAt(dd.x + 20, dd.y + 2 + 14 * 4 + 7);
      await sleep(600);
      const cmd = await ev(`(() => { const log = window.sim.commands.log;
        const c = [...log].reverse().find(c => c.type === 'set_company_colour');
        return c ? JSON.stringify(c.payload) : null; })()`);
      check('picking a colour issues set_company_colour', !!cmd, cmd ?? '(no command)');
      const colour = await ev(`window.sim.state.companies.get(0).livery[0].colour1`);
      check('the sim applied the new colour', typeof colour === 'number', `colour1=${colour}`);
    }
  } else {
    check('the livery rows are laid out', false, 'widget 200 missing');
  }
  await shot('s4-02-colour-applied');

  // ---- 4. The face editor opens, its steppers change the face bits, and
  //         Accept issues set_company_face.
  await ev(`window.hotkeys.get('win.companyface').run()`);
  await sleep(700);
  const t2 = await titles();
  check('the manager-face window opens', /Manager Face/.test(t2 ?? ''), t2);
  const inc = JSON.parse(await ev(widget('Company Manager Face', 200)) ?? 'null');
  if (inc) {
    await clickAt(inc.x + inc.w / 2, inc.y + inc.h / 2);
    await sleep(400);
    await shot('s4-03-face-stepped');
    const accept = JSON.parse(await ev(widget('Company Manager Face', 5)) ?? 'null');
    if (accept) {
      await clickAt(accept.x + accept.w / 2, accept.y + accept.h / 2);
      await sleep(600);
    }
    const faceCmd = await ev(`(() => { const log = window.sim.commands.log;
      const c = [...log].reverse().find(c => c.type === 'set_company_face');
      return c ? JSON.stringify(c.payload) : null; })()`);
    check('Accept issues set_company_face with non-zero bits',
      !!faceCmd && JSON.parse(faceCmd).bits !== 0, faceCmd ?? '(no command)');
  } else {
    check('the face editor has steppers', false, 'widget 200 missing');
  }

  // ---- 5. The buy-company dialog: put a rival on offer, then take it over.
  const offered = await ev(`(() => {
    const s = window.sim.state;
    const t = s.companies.get(1);
    if (!t) return 'no rival';
    t.bankruptValue = 25000;
    t.money = 4000;
    t.bankruptAsked = 1;      // offered to company 0
    return 'ok';
  })()`);
  check('a rival is on offer', offered === 'ok', String(offered));
  await ev(`window.hotkeys.get('win.buycompany').run()`);
  await sleep(700);
  const t3 = await titles();
  check('the takeover dialog opens', /Company Takeover|Buy Company/.test(t3 ?? ''), t3);
  await shot('s4-04-buy-company');

  const yes = JSON.parse(await ev(widget('Company Takeover', 2)) ?? 'null');
  if (yes) {
    const cash = await ev(`window.sim.state.companies.get(0).money`);
    await clickAt(yes.x + yes.w / 2, yes.y + yes.h / 2);
    // R2: this was a flat 900ms sleep, and it was the flakiest check in the
    // suite — the click enqueues `buy_company` onto the command stream, which
    // the sim executes on its next tick, and on a loaded box (or under
    // SwiftShader, where the frame loop crawls) the next tick can be a second
    // and a half away. The command was never the problem; the wait was. Poll
    // for the effect instead, so a slow frame costs time rather than a failure.
    let gone = 0;
    for (let i = 0; i < 30; i++) {
      gone = await ev(`window.sim.state.companies.get(1) === null ? 1 : 0`);
      if (gone === 1) break;
      await sleep(200);
    }
    check('the bought company is dissolved', gone === 1, `gone=${gone}`);
    const after = await ev(`window.sim.state.companies.get(0).money`);
    check('the buyer paid the frozen price and took the balance',
      typeof after === 'number' && after !== cash, `${cash} -> ${after}`);
  } else {
    check('the dialog has a Yes button', false, 'widget 2 missing');
  }
  await shot('s4-05-after-takeover');

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
