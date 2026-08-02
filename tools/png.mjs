// H2 (Roadmap v5): a minimal PNG reader for the golden-image differ.
//
// Only what Chrome's `Page.captureScreenshot` emits: 8-bit RGB or RGBA, no
// interlace, no palette. Anything else is rejected rather than guessed at — a
// silently mis-decoded baseline would make the whole check meaningless.
//
// Split from tools/golden.mjs so the row filters (the part with real edge
// cases) are covered by test/tools/qa_h2.test.ts.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { inflateSync, deflateSync } from 'node:zlib';

const PNG_MAGIC = 0x89504e47;

/** Undo one scanline's filter in place. `cur` is the row being reconstructed. */
export function unfilterRow(filter, row, cur, prev, channels, stride, label = 'png') {
  for (let x = 0; x < stride; x++) {
    const a = x >= channels ? cur[x - channels] : 0;
    const b = prev ? prev[x] : 0;
    const c = prev && x >= channels ? prev[x - channels] : 0;
    let v = row[x];
    switch (filter) {
      case 0: break; // None
      case 1: v += a; break; // Sub
      case 2: v += b; break; // Up
      case 3: v += (a + b) >> 1; break; // Average
      case 4: { // Paeth
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        break;
      }
      default: throw new Error(`${label}: unknown row filter ${filter}`);
    }
    cur[x] = v & 0xff;
  }
}

/**
 * Decode a PNG to `{ width, height, channels, data }`.
 *
 * Takes any `Uint8Array` (not only a node `Buffer`) so the vitest suite, which
 * runs without node typings, can hand it a plain array.
 */
export function decodePng(input, label = 'png') {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (buf.length < 8 || buf.readUInt32BE(0) !== PNG_MAGIC) throw new Error(`${label}: not a PNG`);
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      if (data[12] !== 0) throw new Error(`${label}: interlaced PNG unsupported`);
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + len; // length + type + data + crc
  }
  if (bitDepth !== 8) throw new Error(`${label}: bit depth ${bitDepth} unsupported`);
  const channels = colorType === 2 ? 3 : colorType === 6 ? 4 : 0;
  if (channels === 0) throw new Error(`${label}: colour type ${colorType} unsupported`);

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(height * stride);
  let ip = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[ip++];
    const row = raw.subarray(ip, ip + stride);
    ip += stride;
    unfilterRow(
      filter, row,
      out.subarray(y * stride, (y + 1) * stride),
      y > 0 ? out.subarray((y - 1) * stride, y * stride) : null,
      channels, stride, label,
    );
  }
  return { width, height, channels, data: out };
}

/** Read and decode a PNG file. */
export function readPng(file) {
  return decodePng(readFileSync(file), basename(file));
}

// ---- encoder (tests only) -------------------------------------------------
// The differ never writes a PNG; the tests need one to read back, and a fixture
// built by the same file's own understanding of the format would prove nothing
// if it were the decoder in reverse. This writes filter-type 0 rows only —
// deliberately the dumbest possible encoder, so decoding it exercises the
// decoder rather than mirroring it.

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/**
 * Encode 8-bit RGB(A) pixel data as a PNG. `filters` optionally gives a filter
 * type per row, so a test can produce a Sub/Up/Average/Paeth image.
 */
export function encodePng({ width, height, channels, data: pixels }, filters = null) {
  const data = Buffer.isBuffer(pixels)
    ? pixels
    : Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength);
  const stride = width * channels;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const f = filters ? filters[y] ?? 0 : 0;
    raw[y * (stride + 1)] = f;
    const src = data.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? data.subarray((y - 1) * stride, y * stride) : null;
    const dst = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? src[x - channels] : 0;
      const b = prev ? prev[x] : 0;
      const c = prev && x >= channels ? prev[x - channels] : 0;
      let v = src[x];
      switch (f) {
        case 0: break;
        case 1: v -= a; break;
        case 2: v -= b; break;
        case 3: v -= (a + b) >> 1; break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          v -= pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          break;
        }
        default: throw new Error(`encodePng: unknown filter ${f}`);
      }
      dst[x] = v & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = channels === 4 ? 6 : 2; // colour type
  // 10 compression, 11 filter method, 12 interlace — all 0.
  const magic = Buffer.alloc(8);
  magic.writeUInt32BE(PNG_MAGIC, 0);
  magic.writeUInt32BE(0x0d0a1a0a, 4);
  return Buffer.concat([
    magic,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
