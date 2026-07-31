// V5 (spec 46 §9): screenshot QA harness. Renders every benchmark scene in
// tools/benchmark-scenes/scenes.mjs headlessly and writes one PNG per scene to
// tools/benchmark-scenes/out/, plus a report.json with the per-scene render
// probe. Complements tools/smoke.mjs (a boot/JS-error gate over one session) —
// this one is the *visual* gate: comparable framing across runs, so a regression
// shows up as a diff against the previous run's PNGs.
//
// Usage:
//   node tools/qa-screenshots.mjs [url] [--scene <name>] [--out <dir>]
//
// Exit codes: 0 all scenes rendered clean, 1 console errors or a blank frame,
// 2 harness failure (no browser, no dev server).
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { SCENES, sceneUrl } from './benchmark-scenes/scenes.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : null;
};
const BASE = argv.find((a) => !a.startsWith('--') && /^https?:/.test(a)) ?? 'http://localhost:5173';
const ONLY = flag('scene');
const OUT = flag('out') ?? join(HERE, 'benchmark-scenes', 'out');
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9224;

const scenes = ONLY ? SCENES.filter((s) => s.name === ONLY) : SCENES;
if (scenes.length === 0) {
  console.error(`no scene matches --scene ${ONLY}`);
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  '--remote-allow-origins=*',
  '--no-sandbox',
  '--no-first-run',
  '--user-data-dir=' + (process.env.TEMP ?? '/tmp') + '/ottd-qa-' + Date.now(),
  '--disable-application-cache',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--hide-scrollbars',
  '--window-size=1280,800',
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getPageWs() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await r.json();
      const page = targets.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch { /* browser still starting */ }
    await sleep(250);
  }
  throw new Error('no devtools page target');
}

// Vite HMR chatter and the known SwiftShader picking warnings are not the app.
const isNoise = (s) => /\[vite\]|websocket|hmr|failed to connect|swiftshader|GL_INVALID|WebGL/i.test(s);

async function main() {
  const wsUrl = await getPageWs();
  const ws = new WebSocket(wsUrl, { perMessageDeflate: false });
  let id = 0;
  const send = (method, params = {}) => ws.send(JSON.stringify({ id: ++id, method, params }));
  const call = (method, params = {}) => new Promise((res) => {
    const rid = ++id;
    ws.send(JSON.stringify({ id: rid, method, params }));
    const h = (data) => {
      const m = JSON.parse(data.toString());
      if (m.id === rid) { ws.off('message', h); res(m.result); }
    };
    ws.on('message', h);
  });
  const evalExpr = async (expression) => {
    const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    return r?.result?.value;
  };
  await new Promise((res) => ws.on('open', res));

  /** Console/exception capture, reset per scene. */
  let errors = [];
  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    if (msg.method === 'Runtime.exceptionThrown') {
      const e = msg.params.exceptionDetails;
      errors.push('EXCEPTION: ' + (e.exception?.description ?? e.text));
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      const text = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
      if (!isNoise(text)) errors.push('CONSOLE.ERROR: ' + text);
    } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      if (!isNoise(msg.params.entry.text)) errors.push('LOG.ERROR: ' + msg.params.entry.text);
    }
  });

  send('Runtime.enable');
  send('Log.enable');
  send('Page.enable');
  send('Network.enable');
  send('Network.setCacheDisabled', { cacheDisabled: true });
  await sleep(200);

  const report = [];
  let failed = 0;

  const origin = new URL(BASE).origin;

  for (const scene of scenes) {
    errors = [];
    const url = sceneUrl(BASE, scene);
    process.stdout.write(`\n=== ${scene.name}\n    ${url}\n`);
    // Scenes must be independent. The app persists the V5 transparency masks to
    // localStorage (spec 46 §8), so without this a scene that sets options
    // contaminates every later scene in the same browser profile.
    await call('Storage.clearDataForOrigin', { origin, storageTypes: 'local_storage' });
    send('Page.navigate', { url });

    // Wait for the app to reach a running render loop. `window.sim` appears once
    // worldgen finishes; the veil is removed on the first rendered frame.
    let booted = false;
    for (let i = 0; i < 80 && !booted; i++) {
      const r = await evalExpr(`(() => {
        if (!window.sim || !window.renderer) return 'wait';
        return document.querySelector('.ottd-veil') ? 'veil' : 'ready';
      })()`);
      if (r === 'ready') booted = true;
      else await sleep(500);
    }
    if (!booted) {
      console.log('    BOOT: TIMEOUT');
      report.push({ scene: scene.name, ok: false, reason: 'boot timeout' });
      failed++;
      continue;
    }

    // Retro scenes need the async OpenGFX .grf fetch + atlas build to finish, or
    // the shot is a 3D-tier frame mislabelled as retro.
    if (scene.params.tier !== 'modern') {
      const retro = await evalExpr(`(async () => {
        for (let i = 0; i < 60 && !(window.retro && window.retro.spriteCount > 0); i++) {
          await new Promise(r => setTimeout(r, 250));
        }
        return window.retro ? window.retro.spriteCount : 0;
      })()`);
      process.stdout.write(`    retro sprites: ${retro}\n`);
    }

    if (scene.setup) {
      await evalExpr(scene.setup);
      await sleep(scene.settleMs ?? 2500);
    }
    await sleep(1500); // a few more frames so any rebuild lands before the shot

    const probe = JSON.parse(await evalExpr(`(() => JSON.stringify({
      tick: window.sim?.state?.tick ?? null,
      towns: window.sim?.state?.townManager?.towns?.size ?? null,
      drawCalls: window.renderer?.info?.render?.drawCalls ?? null,
      triangles: window.renderer?.info?.render?.triangles ?? null,
      retroSprites: window.retro?.spriteCount ?? null,
      transparencyGroups: window.retro?.transparencyGroupCount ?? null,
      transparencyOpt: window.transparency?.opt ?? null,
      invisibilityOpt: window.transparency?.invisibility ?? null,
    }))()`));

    const shot = (await call('Page.captureScreenshot', { format: 'png' }))?.data;
    const path = join(OUT, `${scene.name}.png`);
    if (shot) writeFileSync(path, Buffer.from(shot, 'base64'));

    // A frame with no draw calls is a dead renderer, not a scene — that's the
    // WebGL-context-exhaustion failure mode a long headless session hits.
    const blank = !probe.drawCalls;
    const ok = errors.length === 0 && !blank && !!shot;
    if (!ok) failed++;
    process.stdout.write(
      `    draws ${probe.drawCalls} · tris ${probe.triangles} · sprites ${probe.retroSprites}`
      + ` · opt ${probe.transparencyOpt} · ${ok ? 'OK' : 'FAIL'}\n`,
    );
    for (const e of errors.slice(0, 5)) process.stdout.write(`    ${e}\n`);
    report.push({ scene: scene.name, what: scene.what, url, ok, blank, probe, errors, png: path });
  }

  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`\n${scenes.length - failed}/${scenes.length} scenes OK -> ${OUT}`);
  ws.close();
  chrome.kill();
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error('QA FAIL', e); chrome.kill(); process.exit(2); });
