// Fetch the freely-licensed OpenGFX base set (GPLv2, OpenTTD's default graphics)
// into public/assets/opengfx/ for retro sprite mode (G-P4). The .grf is not
// committed (see .gitignore) — run this once after cloning: node tools/fetch-assets.mjs
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { unzipSync } from 'fflate';

const VERSION = '8.0';
const URL = `https://cdn.openttd.org/opengfx-releases/${VERSION}/opengfx-${VERSION}-all.zip`;
const OUT = 'public/assets/opengfx';
// V4: the per-climate files overwrite a subset of the base sprite ids (ground,
// foundations, trees) — gfxinit.cpp:186-197 loads exactly one of them for any
// landscape other than temperate. Without them every climate draws temperate
// art, which puts snow sprites on desert tiles.
// OpenGFX's own filenames for the climate files (upstream's baseset metadata
// maps them to GFT_ARCTIC/TROPIC/TOYLAND).
const WANT = [
  'ogfx1_base.grf', 'ogfxe_extra.grf',
  'ogfxc_arctic.grf', 'ogfxh_tropical.grf', 'ogfxt_toyland.grf',
  'license.txt', 'readme.txt',
];

// Minimal POSIX tar extractor (ustar): returns Map<name, Uint8Array>.
function untar(buf) {
  const files = new Map();
  let o = 0;
  const str = (s, e) => { let r = ''; for (let i = s; i < e && buf[i]; i++) r += String.fromCharCode(buf[i]); return r; };
  while (o + 512 <= buf.length) {
    const name = str(o, o + 100).replace(/\0+$/, '');
    if (!name) break; // two zero blocks = end
    const size = parseInt(str(o + 124, o + 136).trim() || '0', 8);
    const data = buf.subarray(o + 512, o + 512 + size);
    files.set(name.split('/').pop(), data);
    o += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

if (WANT.every((f) => existsSync(`${OUT}/${f}`))) {
  console.log('OpenGFX assets already present in', OUT);
  process.exit(0);
}

console.log('Fetching OpenGFX', VERSION, '…');
const zip = new Uint8Array(await (await fetch(URL)).arrayBuffer());
const entries = unzipSync(zip); // { 'opengfx-8.0.tar': Uint8Array, ... }
const tarName = Object.keys(entries).find((k) => k.endsWith('.tar'));
if (!tarName) throw new Error('no .tar inside the OpenGFX zip');
const files = untar(entries[tarName]);

mkdirSync(OUT, { recursive: true });
for (const f of WANT) {
  const data = files.get(f);
  if (!data) { console.warn('  missing in archive:', f); continue; }
  writeFileSync(`${OUT}/${f}`, data);
  console.log('  wrote', `${OUT}/${f}`, `(${(data.length / 1024).toFixed(0)} KB)`);
}
console.log('Done.');
