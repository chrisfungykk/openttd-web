// Temporary: reverse-engineer the OpenGFX container-v2 data-section framing so
// grf_assets.ts can extract real sprites. Run: npx tsx tools/grfprobe.ts
import { readFileSync } from 'node:fs';
import { detectContainerVersion } from '../src/sim/newgrf.ts';
import { decodeSprite } from '../src/sim/newgrf_sprite.ts';

const buf = new Uint8Array(readFileSync('public/assets/opengfx/ogfx1_base.grf'));
console.log('len', buf.length, 'container', detectContainerVersion(buf));

const u32 = (o: number) => (buf[o]! | (buf[o + 1]! << 8) | (buf[o + 2]! << 16) | (buf[o + 3]! << 24)) >>> 0;
const u16 = (o: number) => buf[o]! | (buf[o + 1]! << 8);

// header: 2 zero + 8 sig + u32 offset + 1 compression byte
const offset = u32(10);
console.log('offset field @10 =', offset, ' compression byte @14 =', buf[14]);

// Info section starts at 15. Walk it: [u32 size][u8 type][size bytes]; size 0 ends.
let p = 15;
let pseudo = 0, real = 0;
for (;;) {
  if (p + 5 > buf.length) break;
  const size = u32(p);
  if (size === 0) { p += 4; break; }
  const type = buf[p + 4]!;
  p += 5;
  if (type === 0xff) { pseudo++; } else { real++; }
  p += size;
}
console.log('info section: pseudo', pseudo, 'real-refs', real, ' ended @', p, ' (offset+15=', offset + 15, ')');

// Data section: try starting right after info section. Each entry:
// [u32 id][u32 size][u8 info][u8 zoom][u16 height][u16 width][i16 x][i16 y][data...]
let d = p;
console.log('--- data section @', d, '---');
for (let i = 0; i < 6 && d + 12 < buf.length; i++) {
  const id = u32(d);
  if (id === 0) { console.log('id 0 = EOF @', d); break; }
  const size = u32(d + 4);
  const info = buf[d + 8]!;
  const zoom = buf[d + 9]!;
  const height = u16(d + 10);
  const width = u16(d + 12);
  const xoff = (u16(d + 14) << 16) >> 16;
  const yoff = (u16(d + 16) << 16) >> 16;
  console.log(`id=${id} size=${size} info=0x${info.toString(16)} zoom=${zoom} ${width}x${height} off(${xoff},${yoff})`);
  // mini-header = info,zoom,height(2),width(2),xoff(2),yoff(2) = 10 bytes
  const dataStart = d + 8 + 10;
  const comp = buf.subarray(dataStart, d + 8 + size);
  try {
    const colourFmt = info & 0x07;
    const spr = decodeSprite({ width, height, type: info, colourFmt, containerVersion: 2, decompSize: (info & 0x08) ? (size - 10) : undefined }, comp);
    let opaque = 0; for (const a of spr.a) if (a) opaque++;
    console.log(`   decoded OK ${spr.width}x${spr.height} opaque=${opaque}`);
  } catch (e) {
    console.log('   decode FAIL', (e as Error).message);
  }
  d += 8 + size;
}
