// D8 one-off QA driver (spec 72): a NewGRF's Action 0 feature-04 station tile
// layouts draw on a station in the running game, and a station no GRF claims
// still draws the built-in platform.
// Not part of the gate — tools/qa-screenshots.mjs is. Kept out of package.json.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:5177';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9243;
const OUT = 'tools/benchmark-scenes/out';
mkdirSync(OUT, { recursive: true });
const PROFILE = (process.env.TEMP ?? '/tmp') + '/ottd-d8-' + Date.now();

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

  // ---- 1. A container-v2 GRF whose Action 0 feature 04 defines station 0 with
  //         two tile layouts (X and Y), each using the GRF's own sprites.
  const built = await ev(`(() => {
    const u32 = v => [v & 0xff, (v>>>8)&0xff, (v>>>16)&0xff, (v>>>24)&0xff];
    const u16 = v => [v & 0xff, (v>>>8)&0xff];
    const chars = s => [...s].map(c => c.charCodeAt(0));
    const sig = [0x00, 0x00, 0x47, 0x52, 0x46, 0x82, 0x0d, 0x0a, 0x1a, 0x0a];
    const pseudo = (bytes) => [...u32(bytes.length), 0xff, ...bytes];
    const realRef = (id) => [...u32(4), 0xfd, ...u32(id)];
    const act8 = [0x08, 8, 0x53, 0x54, 0x41, 0x31, ...chars('StationSet'), 0, ...chars('info'), 0];
    // Action 1: feature 04 (stations), 1 set of 4 sprites.
    const act1 = [0x01, 0x04, 1, 4];
    // A tile layout: ground sprite, then one building sprite terminated by 0x80.
    // A CLEAR bit 15 palette means "the GRF's own sprite" for building sprites.
    const layout = (ground, own) => [
      ...u16(ground), ...u16(0),
      0, 0, 0, 16, 16, 16, ...u16(own), ...u16(0),
      0x80,
    ];
    const act0 = [0x00, 0x04, 2, 1, 0,
      0x08, 0x44, 0x46, 0x4c, 0x54,
      0x09, 2, ...layout(1012, 0), ...layout(1011, 1),
    ];
    const info = [...pseudo(act8), ...pseudo(act1),
      ...Array.from({ length: 4 }, (_, i) => realRef(i + 1)).flat(),
      ...pseudo(act0), ...u32(0)];

    const sprite = (id, px) => {
      const body = [0x04, 0, ...u16(2), ...u16(2), ...u16(0), ...u16(0), px.length, ...px];
      return [...u32(id), ...u32(body.length), ...body];
    };
    const data = [];
    for (let i = 0; i < 4; i++) { const v = 60 + i; data.push(...sprite(i + 1, [v, v, v, v])); }
    data.push(...u32(0));

    const bytes = new Uint8Array([...sig, ...u32(5), 0x00, ...info, ...data]);
    window.__d8grf = bytes;
    return String(bytes.length);
  })()`);
  check('a synthetic station GRF was built', Number(built) > 0, built + ' bytes');

  // ---- 2. The Action 0 walk finds the spec, its class and its layouts.
  const scan = await ev(`(async () => {
    const grf = await import('/src/sim/newgrf.ts');
    const st = await import('/src/sim/newgrf_stations.ts');
    const specs = st.scanStationSpecs(grf.readRecords(window.__d8grf).records);
    const s = specs.get(0);
    if (!s) return JSON.stringify({ err: 'no spec' });
    return JSON.stringify({
      classId: s.classId,
      layouts: s.renderdata.length,
      grounds: s.renderdata.map(l => l.ground.sprite),
      buildings: s.renderdata.map(l => l.seq.length),
    });
  })()`);
  const sc = JSON.parse(scan ?? 'null');
  check('the station spec carries its class id',
    !!sc && sc.classId === 'DFLT', scan ?? '(none)');
  check('both tile layouts parsed, each with one building sprite',
    !!sc && sc.layouts === 2 && JSON.stringify(sc.buildings) === '[1,1]', scan ?? '(none)');
  check('the ground sprites are base-set ids, not GRF sprites',
    !!sc && JSON.stringify(sc.grounds) === '[1012,1011]', scan ?? '(none)');

  // ---- 3. The building sprites resolved as the GRF's own (inverted bit 15).
  const custom = await ev(`(async () => {
    const grf = await import('/src/sim/newgrf.ts');
    const st = await import('/src/sim/newgrf_stations.ts');
    const lay = await import('/src/sim/newgrf_layout.ts');
    const s = st.scanStationSpecs(grf.readRecords(window.__d8grf).records).get(0);
    const sprites = s.renderdata.map(l => l.seq[0].image.sprite);
    return JSON.stringify({
      custom: sprites.map(x => (x & lay.SPRITE_MODIFIER_CUSTOM_SPRITE) !== 0),
      indices: sprites.map(x => (x & ~lay.SPRITE_MODIFIER_CUSTOM_SPRITE) >>> 0),
    });
  })()`);
  const cu = JSON.parse(custom ?? 'null');
  check('building sprites are marked as the GRF own sprites',
    !!cu && cu.custom[0] === true && cu.custom[1] === true, custom ?? '(none)');
  check('their set indices survived the parse',
    !!cu && JSON.stringify(cu.indices) === '[0,1]', custom ?? '(none)');

  // ---- 4. Build a station in the running game, then load the GRF and check
  //         the renderer produces GRF pieces for its tiles.
  const before = await ev(`(() => {
    const s = window.sim.state;
    let placed = null;
    for (let x = 60; x < 200 && !placed; x += 3) {
      for (let y = 60; y < 200 && !placed; y += 3) {
        const r = s.stationManager.build(x, y, 0, 2, 3, 0, true);
        if (r.ok) placed = [x, y];
      }
    }
    if (!placed) return JSON.stringify({ err: 'no station' });
    const st = [...s.stationManager.stations.values()][0];
    window.__d8tile = st.platformTiles[0];
    const gs = window.retro.grfStations;
    return JSON.stringify({ placed, tiles: st.platformTiles.length,
      active: gs ? gs.active : null });
  })()`);
  const bf = JSON.parse(before ?? 'null');
  check('a 2x3 station exists in the running game',
    !!bf && bf.tiles === 6, before ?? '(none)');
  check('no GRF supplies station art before one is loaded',
    !!bf && (bf.active === null || bf.active === false), before ?? '(none)');

  const loaded = await ev(`(() => {
    window.__grfList.add(window.__d8grf, 'stations.grf');
    window.__grfApply();
    window.__grfSprites();
    const gs = window.retro.grfStations;
    if (!gs) return JSON.stringify({ err: 'no source' });
    const pos = window.retro.stationTileAt(window.__d8tile);
    const pieces = pos ? gs.pieces(0, pos) : null;
    return JSON.stringify({ active: gs.active, all: gs.allSprites().length, pos, pieces });
  })()`);
  const ld = JSON.parse(loaded ?? 'null');
  check('the renderer takes the GRF as a station art source',
    !!ld && ld.active === true && ld.all === 2, loaded ?? '(none)');
  check('the tile resolves its position within the station',
    !!ld && ld.pos && ld.pos.platforms === 2 && ld.pos.length === 3, loaded ?? '(none)');
  check('the tile draws a ground piece plus a GRF building sprite',
    !!ld && Array.isArray(ld.pieces) && ld.pieces.length === 2
      && ld.pieces[0].kind === 'ground' && /^grf:/.test(ld.pieces[1].key),
    loaded ?? '(none)');

  // ---- 5. The GRF sprites reach the atlas, so a tile can actually draw them.
  const packed = await ev(`(() => {
    const r = window.retro;
    r.rebuild();
    let found = 0;
    for (let i = 0; i < 2; i++) if (r.hasAtlasKey('grf:0:' + i)) found++;
    return JSON.stringify({ found });
  })()`);
  check('the atlas packed the station GRF sprites',
    JSON.parse(packed ?? '{}').found === 2, packed ?? '(none)');
  await shot('d8-01-grf-station');

  // ---- 6. Removing the GRF returns the station to the built-in platform.
  const removed = await ev(`(() => {
    window.__grfList.remove(0);
    window.__grfApply();
    window.__grfSprites();
    const gs = window.retro.grfStations;
    const pos = window.retro.stationTileAt(window.__d8tile);
    return JSON.stringify({ active: gs.active, pieces: gs.pieces(0, pos) });
  })()`);
  const rm = JSON.parse(removed ?? 'null');
  check('removing the GRF returns stations to the built-in art',
    !!rm && rm.active === false && rm.pieces === null, removed ?? '(none)');

  check('zero JS errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  ws.close();
  chrome.kill();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });

