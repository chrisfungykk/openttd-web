// P2 one-off QA driver (spec 62): a NewGRF's Action 5 block claims built-in
// sprite ids, the renderer serves those ids from the GRF instead of the base
// set, and the inspector says so.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9235;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-p2-' + Date.now();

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

  // ---- 1. Build a container-v2 GRF whose Action 5 replaces two signal sprites.
  const built = await ev(`(() => {
    const chars = s => [...s].map(c => c.charCodeAt(0));
    const u32 = v => [v & 0xff, (v>>>8)&0xff, (v>>>16)&0xff, (v>>>24)&0xff];
    const u16 = v => [v & 0xff, (v>>>8)&0xff];
    // Container v2: 00 00 "GRF" 82 0D 0A 1A 0A, u32 data offset, compression byte.
    const sig = [0x00, 0x00, 0x47, 0x52, 0x46, 0x82, 0x0d, 0x0a, 0x1a, 0x0a];
    // Info section records: [u32 size][u8 type][data]. type 0xff = pseudo.
    const pseudo = (bytes) => [...u32(bytes.length), 0xff, ...bytes];
    // Real-sprite reference: type 0xfd, then a u32 data-section id.
    const realRef = (id) => [...u32(4), 0xfd, ...u32(id)];
    const act8 = [0x08, 8, 0x53, 0x50, 0x52, 0x31, ...chars('SpriteSet'), 0, ...chars('info'), 0];
    const act5 = [0x05, 0x04, 2]; // signals, 2 sprites, no offset
    const info = [...pseudo(act8), ...pseudo(act5), ...realRef(1), ...realRef(2), ...u32(0)];

    // Data section: [u32 id][u32 size][info][zoom][h u16][w u16][x i16][y i16][data].
    // An 8bpp 2x2 sprite: info 0x04 (palette). Sprite data is always LZ-coded,
    // so the pixels go in as one literal run: [count, ...bytes].
    const sprite = (id, px) => {
      const body = [0x04, 0, ...u16(2), ...u16(2), ...u16(0), ...u16(0), px.length, ...px];
      return [...u32(id), ...u32(body.length), ...body];
    };
    const data = [...sprite(1, [10, 10, 10, 10]), ...sprite(2, [20, 20, 20, 20]), ...u32(0)];

    const dataOffset = 4 + 1; // header's own u32 + compression byte, per the loader
    const bytes = new Uint8Array([...sig, ...u32(dataOffset), 0x00, ...info, ...data]);
    window.__p2grf = bytes;
    return String(bytes.length);
  })()`);
  check('a synthetic container-v2 GRF was built', Number(built) > 0, `${built} bytes`);

  // ---- 2. The scan finds the Action 5 block and its ids.
  const scan = await ev(`(async () => {
    const grf = await import('/src/sim/newgrf.ts');
    const a5 = await import('/src/sim/newgrf_act5.ts');
    const recs = grf.readRecords(window.__p2grf).records;
    const s = a5.scanSpriteBlocks(recs);
    return JSON.stringify({
      reals: s.realSprites,
      blocks: s.blocks.map(b => [b.name, b.firstSprite, b.count]),
      overrides: s.overrides.map(o => [o.global, o.index]),
    });
  })()`);
  const sc = JSON.parse(scan ?? 'null');
  check('the Action 5 block claims the signal sprite ids',
    !!sc && sc.overrides.length === 2 && sc.overrides[0][0] === 5088 && sc.overrides[1][0] === 5089,
    scan ?? '(none)');

  // ---- 3. Load it through the manager and confirm the renderer serves those
  //         ids from the GRF rather than the base set.
  const before = await ev(`(() => {
    const a = window.grfAssets;
    if (!a) return 'no assets';
    const s = a.getSprite(5088);
    return JSON.stringify({ has: !!s, override: a.hasGrfOverride(5088), count: a.overrideCount });
  })()`);
  const b4 = JSON.parse(before ?? 'null');
  check('the base set serves 5088 before any GRF loads',
    !!b4 && b4.override === false, before ?? '(none)');

  await ev(`window.hotkeys.get('win.newgrf').run()`);
  await sleep(700);
  const loaded = await ev(`(() => {
    window.__grfList.add(window.__p2grf, 'sprites.grf');
    window.__grfApply();
    window.__grfSprites && window.__grfSprites();
    const a = window.grfAssets;
    return JSON.stringify({ count: a.overrideCount, has: a.hasGrfOverride(5088) });
  })()`);
  const ld = JSON.parse(loaded ?? 'null');
  check('the renderer takes the GRF override for 5088',
    !!ld && ld.has === true && ld.count === 2, loaded ?? '(none)');

  const pixels = await ev(`(() => {
    const a = window.grfAssets;
    const s = a.getSprite(5088);
    if (!s) return JSON.stringify({ err: 'null sprite', override: a.hasGrfOverride(5088) });
    // m is the palette-index channel for an 8bpp sprite.
    return JSON.stringify({ w: s.width, h: s.height, first: s.m ? s.m[0] : null });
  })()`);
  check('the overridden sprite decodes from the GRF, with the GRF pixels',
    /"w":2/.test(pixels ?? '') && /"first":10/.test(pixels ?? ''), pixels ?? '(none)');
  await shot('p2-01-override-loaded');

  // ---- 4. The inspector reports the block and resolves the probe to the GRF.
  await ev(`window.hotkeys.get('win.spriteinspect').run()`);
  await sleep(700);
  const t = await titles();
  check('the sprite inspector opens', /Sprite Inspector/.test(t ?? ''), t);
  const rows = await ev(`(() => {
    const w = window.pix.mgr.windows.find(x => !x.closed && x.title === 'Sprite Inspector');
    if (!w) return 'no window';
    let n = 0;
    for (let i = 0; i < 8; i++) if (w.widgetRect(100 + i)) n++;
    return String(n); })()`);
  check('the inspector lists the block', rows === '1', `rows=${rows}`);
  await shot('p2-02-sprite-inspector');

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
