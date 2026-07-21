// Headless on-device smoke: launch Chrome (SwiftShader WebGL2, the WebGPU→WebGL2
// fallback path this dev box takes), load the app, drive to a running game,
// collect console errors + uncaught exceptions, screenshot. Not a unit test —
// a boot/JS-error gate. Usage: node tools/smoke.mjs [url]
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import WebSocket from 'ws';

const URL = process.argv[2] ?? 'http://localhost:5173';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9223;

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  '--remote-allow-origins=*',
  '--no-sandbox',
  '--no-first-run',
  '--user-data-dir=' + process.env.TEMP + '\\ottd-smoke',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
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
    } catch {}
    await sleep(250);
  }
  throw new Error('no devtools page target');
}

const errors = [];
const logs = [];

async function main() {
  const wsUrl = await getPageWs();
  const ws = new WebSocket(wsUrl, { perMessageDeflate: false });
  let id = 0;
  const send = (method, params = {}) => ws.send(JSON.stringify({ id: ++id, method, params }));
  await new Promise((res) => ws.on('open', res));

  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    if (msg.method === 'Runtime.exceptionThrown') {
      const e = msg.params.exceptionDetails;
      errors.push('EXCEPTION: ' + (e.exception?.description ?? e.text));
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      const t = msg.params.type;
      const text = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
      logs.push(`[${t}] ${text}`);
      if (t === 'error') errors.push('CONSOLE.ERROR: ' + text);
    } else if (msg.method === 'Log.entryAdded') {
      const e = msg.params.entry;
      logs.push(`[log:${e.level}] ${e.text}`);
      if (e.level === 'error') errors.push('LOG.ERROR: ' + e.text);
    }
  });

  send('Runtime.enable');
  send('Log.enable');
  send('Page.enable');
  await sleep(200);
  send('Page.navigate', { url: URL });
  await sleep(6000); // landing render

  // Click "Quick start" / start button by evaluating the DOM: trigger a new game.
  send('Runtime.evaluate', {
    expression: `(() => {
      const btns = [...document.querySelectorAll('button')];
      const b = btns.find(x => /generate|random seed|quick|play/i.test(x.textContent||''));
      if (b) { b.click(); return 'clicked:'+b.textContent.trim(); }
      return 'no-start-button:'+btns.map(x=>x.textContent.trim()).join('|');
    })()`,
    returnByValue: true,
  });
  await sleep(9000); // worldgen + several render frames on SwiftShader

  // G-P2: plant every new entity class (dock/ship/airport/aircraft/tram/
  // crossing/canal/lock) and zoom to the cluster.
  send('Runtime.evaluate', { expression: `window.coverageDemo && window.coverageDemo()` });
  await sleep(6000); // rebuild + several render frames on SwiftShader

  // Probe the live sim + canvas.
  const probeId = ++id;
  ws.send(JSON.stringify({ id: probeId, method: 'Runtime.evaluate', params: {
    expression: `(() => {
      const c = document.querySelector('canvas');
      const sim = window.sim;
      return JSON.stringify({
        canvas: !!c, w: c?.width||0, h: c?.height||0,
        tick: sim?.state?.tick ?? null,
        towns: sim?.state?.townManager?.towns?.size ?? null,
        ships: sim?.state?.waterAir?.ships?.size ?? null,
        aircraft: sim?.state?.waterAir?.aircraft?.size ?? null,
      });
    })()`, returnByValue: true } }));
  const probe = await new Promise((res) => {
    const h = (data) => {
      const m = JSON.parse(data.toString());
      if (m.id === probeId) { ws.off('message', h); res(m.result?.result?.value); }
    };
    ws.on('message', h);
  });

  // Screenshot.
  const shotId = ++id;
  ws.send(JSON.stringify({ id: shotId, method: 'Page.captureScreenshot', params: { format: 'png' } }));
  const shot = await new Promise((res) => {
    const h = (data) => {
      const m = JSON.parse(data.toString());
      if (m.id === shotId) { ws.off('message', h); res(m.result?.data); }
    };
    ws.on('message', h);
  });
  if (shot) writeFileSync('tools/smoke.png', Buffer.from(shot, 'base64'));

  // Second angle: rotate 90° to reveal the road/tram/crossing + ship.
  send('Runtime.evaluate', { expression: `window.dispatchEvent(new KeyboardEvent('keydown',{key:'e'}))` });
  await sleep(3500);
  const shot2Id = ++id;
  ws.send(JSON.stringify({ id: shot2Id, method: 'Page.captureScreenshot', params: { format: 'png' } }));
  const shot2 = await new Promise((res) => {
    const h = (data) => { const m = JSON.parse(data.toString()); if (m.id === shot2Id) { ws.off('message', h); res(m.result?.data); } };
    ws.on('message', h);
  });
  if (shot2) writeFileSync('tools/smoke2.png', Buffer.from(shot2, 'base64'));

  console.log('PROBE:', probe);
  console.log('SCREENSHOT:', shot ? 'tools/smoke.png ('+Math.round(shot.length*0.75/1024)+' KB)' : 'FAILED');
  console.log('ERRORS:', errors.length);
  errors.slice(0, 20).forEach((e) => console.log('  ' + e));
  console.log('--- last logs ---');
  logs.slice(-15).forEach((l) => console.log('  ' + l));

  ws.close();
  chrome.kill();
  process.exit(errors.length ? 1 : 0);
}

main().catch((e) => { console.error('SMOKE FAIL', e); chrome.kill(); process.exit(2); });
