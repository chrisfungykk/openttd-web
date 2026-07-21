// Temporary: montage OpenGFX sprites over a global-id range into a PNG so we can
// identify tree/house/ground sprite numbers. Run: npx tsx tools/contact.ts <from> <to>
import { readFileSync, writeFileSync } from 'node:fs';
import { zlibSync } from 'fflate';
import { GrfAssets } from '../src/render/grf_assets.ts';
import { spriteToRgba } from '../src/render/sprite.ts';

const from = Number(process.argv[2] ?? 1400);
const to = Number(process.argv[3] ?? 1800);
const CELL = 48, COLS = 7;

const assets = new GrfAssets(new Uint8Array(readFileSync('public/assets/opengfx/ogfx1_base.grf')));
console.log('mapped sprites:', assets.mappedCount);

const ids: number[] = [];
for (let g = from; g <= to; g++) if (assets.getSprite(g)) ids.push(g);
console.log(`present in [${from},${to}]:`, ids.length);

const rows = Math.ceil(ids.length / COLS);
const W = COLS * CELL, H = Math.max(1, rows * CELL);
const img = new Uint8Array(W * H * 4);
// dark bg
for (let i = 0; i < W * H; i++) { img[i * 4] = 30; img[i * 4 + 1] = 34; img[i * 4 + 2] = 40; img[i * 4 + 3] = 255; }

ids.forEach((g, k) => {
  const spr = assets.getSprite(g)!;
  const rgba = spriteToRgba(spr, assets.isIndexed(g));
  const cx = (k % COLS) * CELL + Math.floor((CELL - Math.min(spr.width, CELL)) / 2);
  const cy = Math.floor(k / COLS) * CELL + Math.floor((CELL - Math.min(spr.height, CELL)) / 2);
  for (let y = 0; y < spr.height && y < CELL; y++) {
    for (let x = 0; x < spr.width && x < CELL; x++) {
      const a = rgba[(y * spr.width + x) * 4 + 3]!;
      if (!a) continue;
      const dx = cx + x, dy = cy + y;
      if (dx < 0 || dy < 0 || dx >= W || dy >= H) continue;
      const o = (dy * W + dx) * 4, so = (y * spr.width + x) * 4;
      img[o] = rgba[so]!; img[o + 1] = rgba[so + 1]!; img[o + 2] = rgba[so + 2]!; img[o + 3] = 255;
    }
  }
});

// Minimal PNG (RGBA, no interlace) via fflate zlib.
function png(w: number, h: number, rgba: Uint8Array): Uint8Array {
  const raw = new Uint8Array(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1); }
  const idat = zlibSync(raw, { level: 6 });
  const chunks: Uint8Array[] = [];
  const crcTab = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = crcTab[(c ^ x) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Uint8Array) => {
    const len = data.length; const t = new Uint8Array(4); for (let i = 0; i < 4; i++) t[i] = type.charCodeAt(i);
    const body = new Uint8Array(4 + data.length); body.set(t); body.set(data, 4);
    const out = new Uint8Array(4 + body.length + 4);
    out[0] = (len >>> 24) & 255; out[1] = (len >>> 16) & 255; out[2] = (len >>> 8) & 255; out[3] = len & 255;
    out.set(body, 4); const c = crc(body); out[out.length - 4] = (c >>> 24) & 255; out[out.length - 3] = (c >>> 16) & 255; out[out.length - 2] = (c >>> 8) & 255; out[out.length - 1] = c & 255;
    return out;
  };
  const ihdr = new Uint8Array(13);
  ihdr[0] = (w >>> 24) & 255; ihdr[1] = (w >>> 16) & 255; ihdr[2] = (w >>> 8) & 255; ihdr[3] = w & 255;
  ihdr[4] = (h >>> 24) & 255; ihdr[5] = (h >>> 16) & 255; ihdr[6] = (h >>> 8) & 255; ihdr[7] = h & 255;
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  chunks.push(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
  chunks.push(chunk('IHDR', ihdr)); chunks.push(chunk('IDAT', idat)); chunks.push(chunk('IEND', new Uint8Array(0)));
  const total = chunks.reduce((s, c) => s + c.length, 0); const out = new Uint8Array(total); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; } return out;
}

writeFileSync('tools/contact.png', png(W, H, img));
console.log(`wrote tools/contact.png ${W}x${H} (${ids.length} sprites, ${COLS} cols, ids ${ids[0]}..${ids[ids.length - 1]})`);
