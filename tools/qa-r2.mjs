// R2 QA driver (spec 101): the main icon toolbar.
//
// The button *order* is pinned by a vitest oracle (test/ui/toolbar_parity.test.ts)
// because it is pure data. What that oracle cannot see is whether any of it
// reaches the screen, and this phase shipped a bug that lived exactly in that
// gap: the dropdowns were correct in the DOM — right entries, right height,
// `getBoundingClientRect` reporting 233px — and **invisible**, because the strip
// scrolls horizontally and CSS cannot clip one axis without clipping the other.
// A menu inside the scroll container was cropped to the 30px strip.
//
// Every check below is therefore about *rendered geometry* rather than
// structure: the menu is on screen, it sits under its own button, it does not
// run off the right edge, and it is the width it is supposed to be rather than
// a band stretched between two resolved offsets (which is what the first fix
// produced when it cleared `left` and let the stylesheet's `left: 0` back in).
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9253;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-r2-' + Date.now();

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

/** Upstream's arrangement, toolbar_widget.h:14 / toolbar_gui.cpp:1772. */
const ORDER = [
  'tn.pause', 'tn.fastforward', 'tn.settings', 'tn.save',
  'tn.smallmap', 'tn.towns', 'tn.subsidies', 'tn.stations', 'tn.finances',
  'tn.companies', 'tn.story', 'tn.goal', 'tn.graphs', 'tn.league', 'tn.industries',
  'tn.trains', 'tn.roadvehs', 'tn.ships', 'tn.aircraft',
  'tn.zoomin', 'tn.zoomout',
  'tn.rail', 'tn.road', 'tn.tram', 'tn.water', 'tn.air', 'tn.landscape',
  'tn.music', 'tn.messages', 'tn.help',
];

/** Buttons that carry a dropdown, and so must place one on screen. */
const WITH_MENU = [
  'tn.settings', 'tn.save', 'tn.smallmap', 'tn.towns', 'tn.companies',
  'tn.graphs', 'tn.league', 'tn.industries', 'tn.rail', 'tn.road',
  'tn.landscape', 'tn.messages', 'tn.help',
];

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
    if (await ev(`!!window.sim && !!window.pix && !!window.__toolbarButtons && !document.querySelector('.ottd-veil') ? 1 : 0`)) break;
    await sleep(500);
  }
  await sleep(1200);

  // ---- 1. The strip renders upstream's 30 buttons, in upstream's order.
  const ids = JSON.parse(await ev(
    `JSON.stringify([...document.querySelectorAll('.ottd-tb-btn')].map(b => b.dataset.id))`,
  ) ?? '[]');
  check('the strip renders 30 buttons', ids.length === 30, `${ids.length} buttons`);
  check('they are in upstream\'s arrangement', JSON.stringify(ids) === JSON.stringify(ORDER),
    ids.length === 30 ? 'order matches toolbar_widget.h:14' : ids.join(','));

  // The model and the DOM must not drift apart — the QA probe reads the model.
  const agree = await ev(
    `JSON.stringify(window.__toolbarButtons()) === JSON.stringify([...document.querySelectorAll('.ottd-tb-btn')].map(b=>b.dataset.id)) ? 1 : 0`,
  );
  check('the rendered order matches the model', agree === 1);

  // ---- 2. Five group gaps, at the five group changes (spec 101 §1).
  const gaps = await ev(`document.querySelectorAll('.ottd-tb-slot.gap').length`);
  check('five visual group gaps are drawn', gaps === 5, `${gaps} gaps`);

  // ---- 3. The old text menubar is gone, not merely hidden.
  const oldBar = await ev(`document.querySelectorAll('.ottd-menubar, .ottd-mb-menu').length`);
  check('the text menubar is removed', oldBar === 0, `${oldBar} leftover nodes`);
  await shot('r2-01-strip');

  // ---- 4. Every dropdown *paints*, under its own button, inside the viewport.
  //
  // This is the check that would have caught the clipping bug: the menu was
  // always in the DOM with the right entries, so a structural assertion passed
  // while nothing was visible. Geometry is the only thing that distinguishes
  // the two states.
  const probe = `(() => {
    const out = [];
    for (const id of ${JSON.stringify(WITH_MENU)}) {
      document.body.click(); // close whatever is open
      const b = document.querySelector('[data-id="' + id + '"]');
      if (!b) { out.push({ id, err: 'no button' }); continue; }
      b.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      const m = document.querySelector('.ottd-tb-menu.open');
      if (!m) { out.push({ id, err: 'no menu' }); continue; }
      const r = m.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      out.push({
        id,
        left: Math.round(r.left), right: Math.round(r.right),
        top: Math.round(r.top), bottom: Math.round(r.bottom),
        w: Math.round(r.width), h: Math.round(r.height),
        btnLeft: Math.round(br.left), btnRight: Math.round(br.right),
        btnBottom: Math.round(br.bottom),
        items: m.querySelectorAll('.ottd-menuitem').length,
        // The bug: a menu inside the scrolling strip was cropped to it. Any
        // scrolling ancestor between the menu and the toolbar reintroduces it.
        clipped: (() => {
          let p = m.parentElement;
          while (p && !p.classList.contains('ottd-toolbar')) {
            const cs = getComputedStyle(p);
            if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') return p.className;
            p = p.parentElement;
          }
          return null;
        })(),
      });
    }
    document.body.click();
    return JSON.stringify(out);
  })()`;
  const menus = JSON.parse(await ev(probe) ?? '[]');

  check('every menu button opens a menu', menus.length === WITH_MENU.length && menus.every((m) => !m.err),
    menus.filter((m) => m.err).map((m) => `${m.id}:${m.err}`).join(' ') || `${menus.length} menus`);

  const noClip = menus.filter((m) => m.clipped);
  check('no menu sits inside a scrolling ancestor', noClip.length === 0,
    noClip.map((m) => `${m.id} in .${m.clipped}`).join(' | '));

  const offscreen = menus.filter((m) => !m.err && (m.left < 0 || m.right > 1280 || m.bottom < 0));
  check('every menu lands inside the viewport', offscreen.length === 0,
    offscreen.map((m) => `${m.id} [${m.left}..${m.right}]`).join(' | '));

  const wrongWidth = menus.filter((m) => !m.err && (m.w < 150 || m.w > 400));
  check('no menu is stretched between two resolved offsets', wrongWidth.length === 0,
    wrongWidth.map((m) => `${m.id} w=${m.w}`).join(' | '));

  const empty = menus.filter((m) => !m.err && (m.items < 1 || m.h < 20));
  check('every menu has real, laid-out entries', empty.length === 0,
    empty.map((m) => `${m.id} items=${m.items} h=${m.h}`).join(' | '));

  // Anchoring: left-aligned under the button, or right-flipped so its right
  // edge meets the button's — either is correct, drifting is not.
  const misplaced = menus.filter((m) => !m.err
    && Math.abs(m.left - m.btnLeft) > 2 && Math.abs(m.right - m.btnRight) > 2);
  check('every menu anchors to its own button', misplaced.length === 0,
    misplaced.map((m) => `${m.id} btn@${m.btnLeft} menu@${m.left}`).join(' | '));

  const below = menus.filter((m) => !m.err && m.top < m.btnBottom);
  check('every menu opens below its button', below.length === 0,
    below.map((m) => `${m.id} top=${m.top} btnBottom=${m.btnBottom}`).join(' | '));

  // ---- 5. A menu near the right edge flips rather than overflowing.
  await ev(`(() => { document.body.click();
    document.querySelector('[data-id="tn.help"]').dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); })()`);
  await sleep(300);
  await shot('r2-02-help-menu');

  // ---- 6. A plain click runs the button's action.
  await ev(`document.body.click(); window.pix.mgr.closeAll();`);
  await ev(`document.querySelector('[data-id="tn.trains"]').click()`);
  await sleep(700);
  const oneList = await ev(`window.pix.mgr.windows.filter(w=>!w.closed).map(w=>w.title).join(',')`);
  check('a plain click runs the button action', /Trains/.test(oneList ?? ''), oneList);

  // ---- 7. The four per-type lists are four windows, not one (spec 101 §4).
  await ev(`(() => { for (const id of ['tn.roadvehs','tn.ships','tn.aircraft'])
    document.querySelector('[data-id="'+id+'"]').click(); })()`);
  await sleep(900);
  const fourTitles = await ev(`window.pix.mgr.windows.filter(w=>!w.closed).map(w=>w.title).sort().join(',')`);
  check('the four vehicle buttons open four separate lists',
    fourTitles === 'Aircraft,Road Vehicles,Ships,Trains', fourTitles);
  await shot('r2-03-four-lists');

  // ---- 8. Pause and fast-forward are stateful toggles that reach the sim.
  await ev(`window.pix.mgr.closeAll()`);
  // Pause lives on the Toolbar's control state, which the frame loop reads —
  // there is no `sim.paused`; the sim itself never knows it is stopped, the
  // stepper just stops calling it (loop.ts:61). So the check is that the button
  // and the control state move together, and that a paused sim stops ticking.
  const pauseCycle = await ev(`(() => {
    const b = document.querySelector('[data-id="tn.pause"]');
    const st = () => window.__toolbar?.controls?.paused;
    b.click(); const on = b.classList.contains('active') && st() === true;
    b.click(); const off = !b.classList.contains('active') && st() === false;
    return on && off ? 1 : 0;
  })()`);
  check('pause toggles the control state and the button together', pauseCycle === 1);

  const frozen = await ev(`(async () => {
    const b = document.querySelector('[data-id="tn.pause"]');
    b.click();                                  // pause
    await new Promise(r => setTimeout(r, 400)); // let the loop settle
    const a = window.sim.state.tick;
    await new Promise(r => setTimeout(r, 900));
    const z = window.sim.state.tick;
    b.click();                                  // resume
    return a === z ? 1 : 0;
  })()`);
  check('a paused game stops advancing the sim', frozen === 1);

  const badge = await ev(`(() => {
    const b = document.querySelector('[data-id="tn.fastforward"]');
    b.click();
    const t = b.querySelector('.tb-badge')?.textContent ?? '';
    return t;
  })()`);
  check('fast-forward shows the speed on the button', /^\d+×$/.test(badge ?? ''), badge);

  // ---- 9. The sim is still running underneath all of this.
  const t0 = await ev(`window.sim.state.tick`);
  await sleep(1500);
  const t1 = await ev(`window.sim.state.tick`);
  check('the sim keeps ticking with the toolbar in use', t1 > t0, `${t0} -> ${t1}`);

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
