// D3 one-off QA driver (spec 67): the company manager face draws real OpenGFX
// sprites composited in layer order, instead of S4's hex placeholder.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9240;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-d3-' + Date.now();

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
    if (await ev(`!!window.sim && !!window.pix && !!window.hotkeys && !!window.grfAssets ? 1 : 0`)) break;
    await sleep(500);
  }
  await sleep(1500);

  // ---- 1. The face sprites exist in the loaded base set.
  const sprites = await ev(`(async () => {
    const f = await import('/src/sim/company_face_draw.ts');
    const a = window.grfAssets;
    const ids = f.faceSpriteIds();
    let found = 0;
    for (const id of ids) if (a.getSprite(id)) found++;
    const grad = a.getSprite(f.SPR_GRADIENT);
    return JSON.stringify({ total: ids.length, found,
      gradient: grad ? [grad.width, grad.height] : null });
  })()`);
  const sp = JSON.parse(sprites ?? 'null');
  check('the base set has the gradient sprite (874)',
    !!sp && Array.isArray(sp.gradient) && sp.gradient[0] > 0, sprites ?? '(none)');
  check('the base set has the face-part sprites',
    !!sp && sp.found > sp.total * 0.9, sprites ?? '(none)');

  // ---- 2. Composition: a face resolves to an ordered layer list.
  const composed = await ev(`(async () => {
    const f = await import('/src/sim/company_face_draw.ts');
    const face = f.composeFace(0, 0);
    return JSON.stringify({
      gradient: face.gradient,
      layers: face.layers.length,
      indices: face.layers.map(l => l.varIndex),
      sprites: face.layers.map(l => l.sprite),
    });
  })()`);
  const cp = JSON.parse(composed ?? 'null');
  check('a face composes into an ordered layer list',
    !!cp && cp.layers > 4 && cp.gradient === 874, composed ?? '(none)');
  check('the layer indices ascend — table order is z-order',
    !!cp && cp.indices.every((v, i, a) => i === 0 || a[i - 1] < v), composed ?? '(none)');

  // ---- 3. Painting: every layer's pixels come out of the base set.
  const painted = await ev(`(async () => {
    const p = await import('/src/render/face_paint.ts');
    const face = p.paintFace(window.grfAssets, 0, 0, 4);
    if (!face) return JSON.stringify({ err: 'null face' });
    const nonEmpty = face.layers.filter(l => l.rgba.some(v => v !== 0)).length;
    return JSON.stringify({ layers: face.layers.length, nonEmpty,
      w: face.width, h: face.height });
  })()`);
  const pt = JSON.parse(painted ?? 'null');
  check('the face paints, gradient included',
    !!pt && pt.layers > 4 && pt.w > 0 && pt.h > 0, painted ?? '(none)');
  check('every painted layer has visible pixels',
    !!pt && pt.nonEmpty === pt.layers, painted ?? '(none)');

  // ---- 4. Different faces paint differently — the steppers do something.
  const differs = await ev(`(async () => {
    const p = await import('/src/render/face_paint.ts');
    const f = await import('/src/sim/company_face_draw.ts');
    const c = await import('/src/sim/companies.ts');
    const d = await import('/src/sim/data/company_faces.ts');
    const vars = d.faceVarsFor(0);
    const nose = vars.find(v => v.type === 'sprite' && v.name === 'Nose');
    const a = f.composeFace(0, 0);
    const b = f.composeFace(0, c.setFaceBits(0, nose, 2));
    const pa = p.paintFace(window.grfAssets, 0, 0, 4);
    const pb = p.paintFace(window.grfAssets, 0, c.setFaceBits(0, nose, 2), 4);
    const hash = (fc) => fc.layers.reduce((h, l) => {
      for (let i = 0; i < l.rgba.length; i += 97) h = (h * 31 + l.rgba[i]) >>> 0;
      return h;
    }, 7);
    return JSON.stringify({
      spritesDiffer: JSON.stringify(a.layers.map(l=>l.sprite)) !== JSON.stringify(b.layers.map(l=>l.sprite)),
      pixelsDiffer: hash(pa) !== hash(pb),
    });
  })()`);
  const df = JSON.parse(differs ?? 'null');
  check('changing a face variable changes the sprite list',
    !!df && df.spritesDiffer === true, differs ?? '(none)');
  check('changing a face variable changes the painted pixels',
    !!df && df.pixelsDiffer === true, differs ?? '(none)');

  // ---- 5. Eye colour recolours through the company-colour remap.
  const eyes = await ev(`(async () => {
    const p = await import('/src/render/face_paint.ts');
    const f = await import('/src/sim/company_face_draw.ts');
    const c = await import('/src/sim/companies.ts');
    const d = await import('/src/sim/data/company_faces.ts');
    const eye = d.faceVarsFor(0).find(v => v.type === 'palette');
    // Hash every byte: the recoloured pixels are the eyes, a few dozen out of
    // ~11k, so any sampling stride can miss them entirely.
    const hash = (fc) => fc.layers.reduce((h, l) => {
      for (let i = 0; i < l.rgba.length; i++) h = (h * 33 + l.rgba[i]) >>> 0;
      return h;
    }, 11);
    const hashes = [0,1,2].map(v =>
      hash(p.paintFace(window.grfAssets, 0, c.setFaceBits(0, eye, v), 4)));
    const recolours = [0,1,2].map(v =>
      f.composeFace(0, c.setFaceBits(0, eye, v)).layers.find(l => l.recolour !== null)?.recolour);
    // The recoloured layer's palette indices say whether a 2CC remap can bite:
    // the remap only touches indices 198-205 (spec 41's PALETTE_CC_START).
    const layer = f.composeFace(0, 0).layers.find(l => l.recolour !== null);
    const s = layer ? window.grfAssets.getSprite(layer.sprite) : null;
    const idx = new Set();
    if (s) for (let i = 0; i < s.m.length; i++) if (s.a[i] !== 0) idx.add(s.m[i]);
    const ccIdx = [...idx].filter(v => v >= 198 && v < 206);
    return JSON.stringify({ hashes, recolours,
      unique: new Set(hashes).size, colours: recolours.map(f.recolourToCompanyColour),
      layerSprite: layer?.sprite, indices: [...idx].sort((a,b)=>a-b).slice(0, 24), ccIdx });
  })()`);
  const ey = JSON.parse(eyes ?? 'null');
  check('the three eye colours select brown / blue / green recolours',
    !!ey && JSON.stringify(ey.recolours) === JSON.stringify([788, 783, 781]), eyes ?? '(none)');
  check('those recolours resolve to company colours 13 / 8 / 6',
    !!ey && JSON.stringify(ey.colours) === JSON.stringify([13, 8, 6]), eyes ?? '(none)');
  check('each eye colour paints different pixels', !!ey && ey.unique === 3, eyes ?? '(none)');

  // ---- 6. The window shows the portrait rather than the hex placeholder.
  await ev(`window.hotkeys.get('win.companyface')?.run?.()`);
  await sleep(800);
  const opened = await ev(`window.pix.mgr.windows.filter(w=>!w.closed).map(w=>w.title).join(',')`);
  check('the company face window opens', /Face/.test(opened ?? ''), opened ?? '(none)');
  await shot('d3-01-company-face');

  const drawn = await ev(`(() => {
    const w = window.pix.mgr.windows.find(x => !x.closed && /Face/.test(x.title));
    if (!w) return JSON.stringify({ err: 'no window' });
    const r = w.widgetRect(1);
    if (!r) return JSON.stringify({ err: 'no portrait rect' });
    // Read the canvas back: a painted portrait has many distinct colours,
    // the placeholder box has about three.
    const cv = window.pix.canvas.canvas;
    const ctx = window.pix.canvas.ctx;
    const dpr = cv.width / cv.clientWidth;
    const img = ctx.getImageData(Math.round(r.x*dpr), Math.round(r.y*dpr),
      Math.max(1, Math.round(r.w*dpr)), Math.max(1, Math.round(r.h*dpr)));
    const seen = new Set();
    for (let i = 0; i < img.data.length; i += 4) {
      seen.add((img.data[i]<<16)|(img.data[i+1]<<8)|img.data[i+2]);
    }
    return JSON.stringify({ colours: seen.size, rect: [r.w, r.h] });
  })()`);
  const dr = JSON.parse(drawn ?? 'null');
  check('the portrait widget shows painted art, not the placeholder box',
    !!dr && dr.colours > 12, drawn ?? '(none)');

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
