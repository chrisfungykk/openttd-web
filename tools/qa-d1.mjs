// D1 one-off QA driver (spec 65): a NewGRF's Action 1 sprite sets, selected by
// its Action 2/3 pair, draw on a vehicle in the running game — and a vehicle no
// GRF claims still draws its base-set sprite.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9238;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-d1-' + Date.now();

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
    if (await ev(`!!window.sim && !!window.pix && !!window.hotkeys && !!window.retro ? 1 : 0`)) break;
    await sleep(500);
  }
  await sleep(1500);

  // ---- 1. Build a container-v2 GRF with an Action 1 sprite set of 8 direction
  //         sprites, a real sprite group naming set 0, and an Action 3 mapping
  //         engine id 0 (the first rail engine) to it.
  const built = await ev(`(() => {
    const chars = s => [...s].map(c => c.charCodeAt(0));
    const u32 = v => [v & 0xff, (v>>>8)&0xff, (v>>>16)&0xff, (v>>>24)&0xff];
    const u16 = v => [v & 0xff, (v>>>8)&0xff];
    const sig = [0x00, 0x00, 0x47, 0x52, 0x46, 0x82, 0x0d, 0x0a, 0x1a, 0x0a];
    const pseudo = (bytes) => [...u32(bytes.length), 0xff, ...bytes];
    const realRef = (id) => [...u32(4), 0xfd, ...u32(id)];
    const act8 = [0x08, 8, 0x56, 0x45, 0x48, 0x31, ...chars('VehSprites'), 0, ...chars('info'), 0];
    // Action 1: feature 0x00 (trains), 1 set, 8 entries (one per direction).
    const act1 = [0x01, 0x00, 1, 8];
    // Action 2: real sprite group id 1, 1 loaded set (set 0), 0 loading.
    const act2 = [0x02, 0x00, 1, 1, 0, ...u16(0)];
    // Action 3: feature 0x00, 1 id (engine 0), no cargo map, default group 1.
    const act3 = [0x03, 0x00, 1, 0x00, 0, ...u16(1)];
    const info = [...pseudo(act8), ...pseudo(act1),
      ...Array.from({ length: 8 }, (_, i) => realRef(i + 1)).flat(),
      ...pseudo(act2), ...pseudo(act3), ...u32(0)];

    // Data section: 8 distinct 2x2 8bpp sprites, palette index 40+dir so the
    // direction that got picked is readable straight off the decoded pixels.
    const sprite = (id, px) => {
      const body = [0x04, 0, ...u16(2), ...u16(2), ...u16(0), ...u16(0), px.length, ...px];
      return [...u32(id), ...u32(body.length), ...body];
    };
    const data = [];
    for (let i = 0; i < 8; i++) {
      const v = 40 + i;
      data.push(...sprite(i + 1, [v, v, v, v]));
    }
    data.push(...u32(0));

    const bytes = new Uint8Array([...sig, ...u32(5), 0x00, ...info, ...data]);
    window.__d1grf = bytes;
    return String(bytes.length);
  })()`);
  check('a synthetic GRF with an Action 1/2/3 vehicle chain was built', Number(built) > 0, `${built} bytes`);

  // ---- 2. The scan lays the set out against the real-sprite counter.
  const scan = await ev(`(async () => {
    const grf = await import('/src/sim/newgrf.ts');
    const vs = await import('/src/sim/newgrf_vehicle_sprites.ts');
    const recs = grf.readRecords(window.__d1grf).records;
    const d = vs.scanVehicleSprites(recs);
    return JSON.stringify({
      sets: [...d.sets].map(([k, r]) => [k, r.first, r.count]),
      groups: [...d.groups.keys()],
      maps: d.maps.map(m => [m.feature, m.ids, m.defaultGroup]),
    });
  })()`);
  const sc = JSON.parse(scan ?? 'null');
  check('the Action 1 set lands at real-sprite index 0 with 8 entries',
    !!sc && sc.sets.length === 1 && sc.sets[0][1] === 0 && sc.sets[0][2] === 8, scan ?? '(none)');
  check('the Action 2 group and the Action 3 map were both recorded',
    !!sc && sc.groups.length === 1 && sc.maps.length === 1 && sc.maps[0][2] === 1, scan ?? '(none)');

  // ---- 3. Resolution: direction indexes the set modulo its size.
  const resolved = await ev(`(async () => {
    const grf = await import('/src/sim/newgrf.ts');
    const vs = await import('/src/sim/newgrf_vehicle_sprites.ts');
    const d = vs.scanVehicleSprites(grf.readRecords(window.__d1grf).records);
    const at = (dir, engineId) => vs.resolveVehicleSprite(d, {
      feature: 0, engineId, direction: dir, cargoCount: 0, cargoCap: 10, loading: false,
    });
    return JSON.stringify({
      dirs: [0,1,2,3,4,5,6,7].map(dd => at(dd, 0)),
      unclaimed: at(0, 5),
    });
  })()`);
  const rz = JSON.parse(resolved ?? 'null');
  check('each direction resolves to its own sprite in the set',
    !!rz && JSON.stringify(rz.dirs) === JSON.stringify([0,1,2,3,4,5,6,7]), resolved ?? '(none)');
  check('an engine the GRF does not claim resolves to nothing (base set draws)',
    !!rz && rz.unclaimed === null, resolved ?? '(none)');

  // ---- 4. Load it through the manager the window uses, and confirm the
  //         renderer picked it up and packed the sprites into its atlas.
  // The source is created once at boot over an empty list, so what matters is
  // that it is *inactive* — no GRF draws a vehicle until one is added.
  const before = await ev(`(() => {
    const gv = window.retro?.grfVehicles;
    return JSON.stringify({ present: !!gv, active: gv ? gv.active : null,
      all: gv ? gv.allSprites().length : null });
  })()`);
  const bf = JSON.parse(before ?? 'null');
  check('no GRF supplies vehicle sprites before one is loaded',
    !!bf && bf.active === false && bf.all === 0, before ?? '(none)');

  const loaded = await ev(`(() => {
    window.__grfList.add(window.__d1grf, 'vehicles.grf');
    window.__grfApply();
    window.__grfSprites();
    const gv = window.retro.grfVehicles;
    if (!gv) return JSON.stringify({ err: 'no source' });
    const hit = gv.resolve({ feature: 0, engineId: 0, direction: 3,
      cargoCount: 0, cargoCap: 10, loading: false });
    return JSON.stringify({ active: gv.active, all: gv.allSprites().length, hit });
  })()`);
  const ld = JSON.parse(loaded ?? 'null');
  check('the renderer takes the GRF as a vehicle sprite source',
    !!ld && ld.active === true && ld.all === 8, loaded ?? '(none)');
  check("a vehicle resolves through the renderer to the GRF own sprite",
    !!ld && ld.hit && ld.hit.grf === 0 && ld.hit.spriteIndex === 3, loaded ?? '(none)');

  // The GRF's sprites must actually decode out of its own data section —
  // that is what the atlas packs.
  const decoded = await ev(`(() => {
    const gv = window.retro.grfVehicles;
    const a = gv.assetsFor(0);
    if (!a) return JSON.stringify({ err: 'no assets' });
    const out = [];
    for (let i = 0; i < 8; i++) {
      const s = a.getSpriteByIndex(i);
      out.push(s ? [s.width, s.height, s.m ? s.m[0] : null] : null);
    }
    return JSON.stringify(out);
  })()`);
  const dz = JSON.parse(decoded ?? 'null');
  check("all eight of the GRF own sprites decode from its data section",
    Array.isArray(dz) && dz.length === 8 && dz.every((s) => s && s[0] === 2 && s[1] === 2),
    decoded ?? '(none)');
  check('each decoded sprite carries its own pixels (direction is distinguishable)',
    Array.isArray(dz) && dz.every((s, i) => s && s[2] === 40 + i), decoded ?? '(none)');

  // ---- 5. The atlas packed them, so the per-frame lookup can find them.
  const packed = await ev(`(() => {
    const r = window.retro;
    r.rebuild();
    let found = 0;
    for (let i = 0; i < 8; i++) if (r.hasAtlasKey('grf:0:' + i)) found++;
    return JSON.stringify({ found });
  })()`);
  const pk = JSON.parse(packed ?? 'null');
  check('the atlas packed every GRF vehicle sprite under its grf: key',
    !!pk && pk.found === 8, packed ?? '(none)');
  await shot('d1-01-grf-vehicles-loaded');

  // ---- 6. Removing the GRF returns the fleet to its base-set art.
  const removed = await ev(`(() => {
    window.__grfList.remove(0);
    window.__grfApply();
    window.__grfSprites();
    const gv = window.retro.grfVehicles;
    return JSON.stringify({ active: gv.active, all: gv.allSprites().length,
      hit: gv.resolve({ feature: 0, engineId: 0, direction: 3,
        cargoCount: 0, cargoCap: 10, loading: false }) });
  })()`);
  const rm = JSON.parse(removed ?? 'null');
  check('removing the GRF returns vehicles to the base set',
    !!rm && rm.active === false && rm.all === 0 && rm.hit === null, removed ?? '(none)');

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
