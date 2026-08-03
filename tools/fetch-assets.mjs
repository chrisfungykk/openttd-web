// Fetch the freely-licensed OpenTTD base sets into public/assets/ — OpenGFX
// (graphics, GPLv2) and, since Q5, OpenSFX (sound effects, CC-BY-SA 3.0).
// Neither is committed (see .gitignore); run this once after cloning:
//
//   node tools/fetch-assets.mjs            # both sets
//   node tools/fetch-assets.mjs --only sfx # just one
//
// Every asset this writes is logged in assets/ATTRIBUTION.md — no entry, no
// ship.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { unzipSync } from 'fflate';

/** Minimal POSIX tar extractor (ustar): returns Map<basename, Uint8Array>. */
function untar(buf) {
  const files = new Map();
  let o = 0;
  const str = (s, e) => { let r = ''; for (let i = s; i < e && buf[i]; i++) r += String.fromCharCode(buf[i]); return r; };
  while (o + 512 <= buf.length) {
    const name = str(o, o + 100).replace(/\0+$/, '');
    if (!name) break; // two zero blocks = end
    const size = parseInt(str(o + 124, o + 136).trim() || '0', 8);
    const data = buf.subarray(o + 512, o + 512 + size);
    // A ustar directory entry has a trailing slash, so its basename is empty —
    // skip it rather than trying to write a file with no name. (OpenGFX's tar
    // has no directory entries; OpenMSX's does, which is how this surfaced.)
    const base = name.split('/').pop();
    if (base) files.set(base, data);
    o += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

const SETS = {
  gfx: {
    name: 'OpenGFX',
    version: '8.0',
    url: (v) => `https://cdn.openttd.org/opengfx-releases/${v}/opengfx-${v}-all.zip`,
    out: 'public/assets/opengfx',
    // V4: the per-climate files overwrite a subset of the base sprite ids
    // (ground, foundations, trees) — gfxinit.cpp:186-197 loads exactly one of
    // them for any landscape other than temperate. Without them every climate
    // draws temperate art, which puts snow sprites on desert tiles.
    want: [
      'ogfx1_base.grf', 'ogfxe_extra.grf',
      'ogfxc_arctic.grf', 'ogfxh_tropical.grf', 'ogfxt_toyland.grf',
      'license.txt', 'readme.txt',
    ],
  },
  sfx: {
    name: 'OpenSFX',
    version: '1.0.3',
    url: (v) => `https://cdn.openttd.org/opensfx-releases/${v}/opensfx-${v}-all.zip`,
    out: 'public/assets/opensfx',
    // Q5: the sound catalogue our `parseCatalogue` (src/sim/sound.ts, ported in
    // P17a and unit-tested since) has been waiting for. One `.cat` holds every
    // effect sample, indexed by the sound ids in src/audio/sound_ids.ts.
    //
    // The `.obs` is the base-set metadata: it names the file and carries the
    // MD5 upstream checks. We keep it because it is the machine-readable record
    // of *which* OpenSFX this is, which matters when a sample index shifts
    // between releases.
    want: ['opensfx.cat', 'opensfx.obs', 'license.txt', 'readme.txt'],
  },
  msx: {
    name: 'OpenMSX',
    version: '0.4.2',
    url: (v) => `https://cdn.openttd.org/openmsx-releases/${v}/openmsx-${v}-all.zip`,
    out: 'public/assets/openmsx',
    // Q5: the music set — standard MIDI files, one per track, plus the `.obm`
    // metadata naming them. J2 built the jukebox against a `MusicSource` that
    // was never given anything to fetch.
    //
    // MIDI is *notation*, not audio: playing it needs a synth with an
    // instrument bank. That is the remaining half, and it is why the tracks
    // are fetched separately from any soundfont — the files are small (140 KB
    // for the set) and useful on their own for the playlist, while a General
    // MIDI soundfont is tens of megabytes.
    want: null, // take every file in the archive: the track list is the set
  },
};

const argv = process.argv.slice(2);
const onlyArg = argv.indexOf('--only');
const only = onlyArg >= 0 ? argv[onlyArg + 1] : null;
const selected = only ? [only] : Object.keys(SETS);

for (const key of selected) {
  const set = SETS[key];
  if (!set) {
    console.error(`unknown set "${key}" — expected one of: ${Object.keys(SETS).join(', ')}`);
    process.exitCode = 2;
    continue;
  }

  // `want: null` means "everything in the archive" — used where the file list
  // *is* the content (OpenMSX's track set) rather than a known subset.
  if (set.want && set.want.every((f) => existsSync(`${set.out}/${f}`))) {
    console.log(`${set.name} assets already present in ${set.out}`);
    continue;
  }

  console.log(`Fetching ${set.name} ${set.version} …`);
  const res = await fetch(set.url(set.version));
  if (!res.ok) {
    console.error(`  ${set.name}: HTTP ${res.status} — skipped`);
    process.exitCode = 1;
    continue;
  }
  const zip = new Uint8Array(await res.arrayBuffer());
  const entries = unzipSync(zip); // { 'opensfx-1.0.3.tar': Uint8Array, ... }
  const tarName = Object.keys(entries).find((k) => k.endsWith('.tar'));
  if (!tarName) {
    console.error(`  no .tar inside the ${set.name} zip — skipped`);
    process.exitCode = 1;
    continue;
  }
  const files = untar(entries[tarName]);

  mkdirSync(set.out, { recursive: true });
  const wanted = set.want ?? [...files.keys()];
  for (const f of wanted) {
    const data = files.get(f);
    if (!data) { console.warn('  missing in archive:', f); continue; }
    writeFileSync(`${set.out}/${f}`, data);
    console.log('  wrote', `${set.out}/${f}`, `(${(data.length / 1024).toFixed(0)} KB)`);
  }
}

console.log('Done.');
