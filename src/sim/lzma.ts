/**
 * xz-container + LZMA2 + LZMA1 decoder — OTTX savegame support (K7).
 *
 * OpenTTD's OTTX saves are produced by liblzma's `lzma_easy_encoder` under
 * `LZMA_CHECK_CRC32` (ref/openttd/src/saveload/saveload.cpp: the `LZMALoadFilter`
 * / `LZMASaveFilter` pair, and `_saveload_formats[]` listing "lzma" with
 * compression level 2 default — saveload.cpp:2674-2853 area). That API always
 * emits exactly **one** xz Block containing a **single** LZMA2 filter (no
 * multithreaded block-splitting, no filter chains), so this decoder only
 * implements that shape of the xz format: one block, one filter, decode until
 * the LZMA2 end-of-stream marker. It does not parse (or need) the xz Index or
 * Footer, and does not verify the CRC32 check value — we only need the bytes.
 *
 * None of this is OpenTTD source: OpenTTD only *links* liblzma and never
 * reimplements the codec. The container framing here follows the public
 * "The .xz File Format" spec (Lasse Collin, xz-utils project) and the LZMA2
 * chunk framing it defines on top of "The LZMA SDK" (Igor Pavlov, 7-Zip,
 * public domain) LZMA1 range-coder algorithm — the classic reference
 * decoder (probability-model bit coding, bit-tree/reverse-bit-tree literal
 * and distance decoding, the 12-state FSM). All constants and offset
 * formulas below were re-derived and verified byte-for-byte against real
 * `xz -2 -C crc32` output (see test/sim/sav_import_k7.test.ts) rather than
 * transcribed from memory, per project rule "never port from memory."
 *
 * Determinism: integer-only, no Math.random/Date.now, no DOM. Every value
 * that participates in range-coder arithmetic is kept in [0, 2^32) via
 * `>>> 0` so results don't depend on host float rounding.
 */

// ---- xz container -----------------------------------------------------

const XZ_MAGIC = [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00];

/** xz "VLI" (variable-length integer): little-endian base-128, MSB = continue. */
function readVli(b: Uint8Array, pos: number): { value: number; next: number } {
  let value = 0;
  let shift = 0;
  let p = pos;
  for (;;) {
    if (p >= b.length) throw new Error('xz stream truncated reading a VLI');
    const byte = b[p]!;
    value |= (byte & 0x7f) << shift;
    p++;
    if ((byte & 0x80) === 0) break;
    shift += 7;
    if (shift > 28) throw new Error('xz VLI too large');
  }
  return { value: value >>> 0, next: p };
}

/**
 * Decode an OTTX payload (the bytes after the 8-byte OpenTTD container
 * header) into the raw savegame body. Structure verified against a real
 * `xz -2 -C crc32` stream:
 *  - magic (6) + stream flags (2) + header CRC32 (4) = 12-byte stream header
 *  - block header: size byte (real size = (byte+1)*4, including itself and
 *    its own trailing CRC32), block flags (must be 0 — one filter, no
 *    optional size fields, matching what lzma_easy_encoder emits), filter id
 *    VLI (must be 0x21 = LZMA2), properties-size VLI (must be 1), 1
 *    properties byte (dictionary size — irrelevant to a whole-buffer
 *    decoder), then zero-padding to `12 + blockHeaderSize`.
 *  - LZMA2 chunk stream starts at `12 + blockHeaderSize` and ends at its own
 *    0x00 end marker; we stop there and ignore the rest (padding, check
 *    value, index, footer).
 */
export function xzDecode(file: Uint8Array): Uint8Array {
  if (file.length < 12) throw new Error('xz stream truncated (no stream header)');
  for (let i = 0; i < 6; i++) {
    if (file[i] !== XZ_MAGIC[i]) throw new Error('not an xz stream (bad magic)');
  }
  // bytes 6-7: stream flags (byte6 reserved=0, byte7 = check type). bytes 8-11: header CRC32.
  // Neither is validated — we only need the block that follows.

  if (file.length < 14) throw new Error('xz stream truncated (no block header)');
  const sizeByte = file[12]!;
  if (sizeByte === 0) throw new Error('xz stream has no data blocks (index, not a block)');
  const blockHeaderSize = (sizeByte + 1) * 4;
  const blockFlags = file[13]!;
  if (blockFlags !== 0) {
    throw new Error('unsupported xz block (expected a single LZMA2 filter with no size fields — the only shape liblzma\'s easy encoder emits)');
  }
  let p = 14;
  const filterId = readVli(file, p);
  p = filterId.next;
  if (filterId.value !== 0x21) {
    throw new Error(`unsupported xz filter id 0x${filterId.value.toString(16)} (only LZMA2 = 0x21 is decoded)`);
  }
  const propsSize = readVli(file, p);
  p = propsSize.next;
  if (propsSize.value !== 1) throw new Error('unexpected LZMA2 filter properties size');
  // p now points at the 1-byte dictionary-size code; unused by a whole-buffer decoder.

  const dataStart = 12 + blockHeaderSize;
  if (dataStart > file.length) throw new Error('xz stream truncated (block header overruns file)');
  return decodeLzma2Stream(file, dataStart);
}

// ---- LZMA2 chunk framing ------------------------------------------------

const PROB_INIT = 1024;
const NUM_BIT_MODEL_TOTAL_BITS = 11;
const NUM_MOVE_BITS = 5;
const TOP_VALUE = 1 << 24;

const NUM_STATES = 12;
const NUM_POS_SLOTS_PER_LEN_STATE = 4; // kNumLenToPosStates
const NUM_ALIGN_BITS = 4;
const END_POS_MODEL_INDEX = 14;
const NUM_FULL_DISTANCES = 1 << (END_POS_MODEL_INDEX >> 1); // 128
const MATCH_MIN_LEN = 2;

/** Growable output buffer; also the whole-history LZ77 "dictionary" (§ header note). */
class Out {
  buf: Uint8Array;
  pos = 0;
  constructor(initialCapacity: number) {
    this.buf = new Uint8Array(Math.max(initialCapacity, 1 << 12));
  }
  private grow(min: number): void {
    let cap = this.buf.length * 2;
    if (cap < min) cap = min;
    const nb = new Uint8Array(cap);
    nb.set(this.buf.subarray(0, this.pos));
    this.buf = nb;
  }
  push(b: number): void {
    if (this.pos >= this.buf.length) this.grow(this.pos + 1);
    this.buf[this.pos++] = b & 0xff;
  }
  at(i: number): number {
    return this.buf[i]!;
  }
  finish(): Uint8Array {
    return this.buf.subarray(0, this.pos);
  }
}

/** Classic LZMA range decoder (LZMA SDK, public domain). */
class RangeDecoder {
  range = 0xffffffff;
  code = 0;
  buf: Uint8Array;
  pos: number;
  end: number;
  constructor(buf: Uint8Array, pos: number, len: number) {
    this.buf = buf;
    this.end = pos + len;
    this.pos = pos + 1; // first byte of an LZMA chunk is always 0 and is skipped
    for (let i = 0; i < 4; i++) this.code = ((this.code << 8) | this.byteIn()) >>> 0;
  }
  private byteIn(): number {
    return this.pos < this.end ? this.buf[this.pos++]! : 0;
  }
  private normalize(): void {
    if (this.range < TOP_VALUE) {
      this.range = (this.range << 8) >>> 0;
      this.code = ((this.code << 8) | this.byteIn()) >>> 0;
    }
  }
  decodeBit(probs: Uint16Array, idx: number): number {
    const prob = probs[idx]!;
    const bound = (this.range >>> NUM_BIT_MODEL_TOTAL_BITS) * prob;
    let bit: number;
    if (this.code < bound) {
      this.range = bound;
      probs[idx] = prob + (((1 << NUM_BIT_MODEL_TOTAL_BITS) - prob) >>> NUM_MOVE_BITS);
      bit = 0;
    } else {
      this.range = (this.range - bound) >>> 0;
      this.code = (this.code - bound) >>> 0;
      probs[idx] = prob - (prob >>> NUM_MOVE_BITS);
      bit = 1;
    }
    // Normalize *after* the update (matches the reference decoder) so that
    // any direct call to decodeDirectBits() right after — no leading
    // normalize of its own, used for long-distance align decoding — sees an
    // already-renormalized range instead of a stale one.
    this.normalize();
    return bit;
  }
  decodeDirectBits(numBits: number): number {
    let res = 0;
    for (let i = 0; i < numBits; i++) {
      this.range = (this.range >>> 1) >>> 0;
      this.code = (this.code - this.range) >>> 0;
      const t = 0 - (this.code >>> 31); // 0 or -1
      this.code = (this.code + (this.range & t)) >>> 0;
      this.normalize();
      res = (((res << 1) >>> 0) + t + 1) >>> 0;
    }
    return res >>> 0;
  }
}

function bitTreeDecode(rc: RangeDecoder, probs: Uint16Array, offset: number, numBits: number): number {
  let m = 1;
  for (let i = 0; i < numBits; i++) m = (m << 1) + rc.decodeBit(probs, offset + m);
  return m - (1 << numBits);
}

function bitTreeReverseDecode(rc: RangeDecoder, probs: Uint16Array, offset: number, numBits: number): number {
  let m = 1;
  let result = 0;
  for (let i = 0; i < numBits; i++) {
    const bit = rc.decodeBit(probs, offset + m);
    m = (m << 1) + bit;
    result |= bit << i;
  }
  return result;
}

interface LenCoderProbs {
  choice: Uint16Array; // [2]: choice, choice2
  low: Uint16Array; // [16 posStates * 8]
  mid: Uint16Array; // [16 posStates * 8]
  high: Uint16Array; // [256]
}

function newLenCoder(): LenCoderProbs {
  return {
    choice: new Uint16Array(2).fill(PROB_INIT),
    low: new Uint16Array(16 * 8).fill(PROB_INIT),
    mid: new Uint16Array(16 * 8).fill(PROB_INIT),
    high: new Uint16Array(256).fill(PROB_INIT),
  };
}

function decodeLen(rc: RangeDecoder, c: LenCoderProbs, posState: number): number {
  if (rc.decodeBit(c.choice, 0) === 0) return bitTreeDecode(rc, c.low, posState * 8, 3);
  if (rc.decodeBit(c.choice, 1) === 0) return 8 + bitTreeDecode(rc, c.mid, posState * 8, 3);
  return 16 + bitTreeDecode(rc, c.high, 0, 8);
}

/** Full LZMA1 probability-model state, persistent across LZMA2 chunks until a reset. */
interface Lzma1Ctx {
  lc: number;
  lp: number;
  pb: number;
  state: number;
  rep0: number;
  rep1: number;
  rep2: number;
  rep3: number;
  isMatch: Uint16Array; // [state*16+posState], 12*16
  isRep: Uint16Array; // [state], 12
  isRepG0: Uint16Array;
  isRepG1: Uint16Array;
  isRepG2: Uint16Array;
  isRep0Long: Uint16Array; // [state*16+posState]
  posSlot: Uint16Array; // [lenState*64+m], 4*64
  specPos: Uint16Array; // [114]
  align: Uint16Array; // [16]
  lenCoder: LenCoderProbs;
  repLenCoder: LenCoderProbs;
  literal: Uint16Array; // [0x300 << (lc+lp)]
}

function newLzma1Ctx(lc: number, lp: number, pb: number): Lzma1Ctx {
  return {
    lc, lp, pb,
    state: 0, rep0: 0, rep1: 0, rep2: 0, rep3: 0,
    isMatch: new Uint16Array(NUM_STATES * 16).fill(PROB_INIT),
    isRep: new Uint16Array(NUM_STATES).fill(PROB_INIT),
    isRepG0: new Uint16Array(NUM_STATES).fill(PROB_INIT),
    isRepG1: new Uint16Array(NUM_STATES).fill(PROB_INIT),
    isRepG2: new Uint16Array(NUM_STATES).fill(PROB_INIT),
    isRep0Long: new Uint16Array(NUM_STATES * 16).fill(PROB_INIT),
    posSlot: new Uint16Array(NUM_POS_SLOTS_PER_LEN_STATE * 64).fill(PROB_INIT),
    specPos: new Uint16Array(NUM_FULL_DISTANCES - END_POS_MODEL_INDEX).fill(PROB_INIT),
    align: new Uint16Array(1 << NUM_ALIGN_BITS).fill(PROB_INIT),
    lenCoder: newLenCoder(),
    repLenCoder: newLenCoder(),
    literal: new Uint16Array(0x300 << (lc + lp)).fill(PROB_INIT),
  };
}

function stateUpdateLiteral(s: number): number { return s < 4 ? 0 : s < 10 ? s - 3 : s - 6; }
function stateUpdateMatch(s: number): number { return s < 7 ? 7 : 10; }
function stateUpdateRep(s: number): number { return s < 7 ? 8 : 11; }
function stateUpdateShortRep(s: number): number { return s < 7 ? 9 : 11; }

function decodeLiteral(rc: RangeDecoder, probs: Uint16Array, base: number, matchByte: number, isMatchState: boolean): number {
  let symbol = 1;
  if (isMatchState) {
    let mb = matchByte;
    do {
      mb <<= 1;
      const matchBit = mb & 0x100;
      const bit = rc.decodeBit(probs, base + 0x100 + matchBit + symbol);
      symbol = (symbol << 1) | bit;
      if (matchBit !== (bit << 8)) break;
    } while (symbol < 0x100);
  }
  while (symbol < 0x100) symbol = (symbol << 1) | rc.decodeBit(probs, base + symbol);
  return symbol & 0xff;
}

/** Decode exactly `unpackSize` bytes of one LZMA1 chunk into `out`, mutating `ctx`. */
function lzma1DecodeChunk(rc: RangeDecoder, ctx: Lzma1Ctx, out: Out, unpackSize: number): void {
  const posMask = (1 << ctx.pb) - 1;
  const litPosMask = (1 << ctx.lp) - 1;
  let remaining = unpackSize;
  while (remaining > 0) {
    const posState = out.pos & posMask;
    if (rc.decodeBit(ctx.isMatch, ctx.state * 16 + posState) === 0) {
      const prevByte = out.pos > 0 ? out.at(out.pos - 1) : 0;
      const litState = ((out.pos & litPosMask) << ctx.lc) + (prevByte >>> (8 - ctx.lc));
      const isMatchState = ctx.state >= 7;
      const matchByte = isMatchState ? out.at(out.pos - ctx.rep0 - 1) : 0;
      const b = decodeLiteral(rc, ctx.literal, litState * 0x300, matchByte, isMatchState);
      out.push(b);
      ctx.state = stateUpdateLiteral(ctx.state);
      remaining--;
      continue;
    }

    let len: number;
    if (rc.decodeBit(ctx.isRep, ctx.state) === 1) {
      if (rc.decodeBit(ctx.isRepG0, ctx.state) === 0) {
        if (rc.decodeBit(ctx.isRep0Long, ctx.state * 16 + posState) === 0) {
          // short rep: single byte from the current rep0 distance.
          ctx.state = stateUpdateShortRep(ctx.state);
          out.push(out.at(out.pos - ctx.rep0 - 1));
          remaining--;
          continue;
        }
        // else: full match at the (unchanged) rep0 distance.
      } else {
        // rep2=rep1 only shifts when NOT reusing rep1 itself (matches the
        // reference decoder's nesting exactly — this was previously hoisted
        // out to run unconditionally, which corrupted rep2 whenever the
        // rep1 sub-case was taken).
        let dist: number;
        if (rc.decodeBit(ctx.isRepG1, ctx.state) === 0) {
          dist = ctx.rep1;
        } else {
          if (rc.decodeBit(ctx.isRepG2, ctx.state) === 0) {
            dist = ctx.rep2;
          } else {
            dist = ctx.rep3;
            ctx.rep3 = ctx.rep2;
          }
          ctx.rep2 = ctx.rep1;
        }
        ctx.rep1 = ctx.rep0;
        ctx.rep0 = dist;
      }
      len = decodeLen(rc, ctx.repLenCoder, posState) + MATCH_MIN_LEN;
      ctx.state = stateUpdateRep(ctx.state);
    } else {
      ctx.rep3 = ctx.rep2;
      ctx.rep2 = ctx.rep1;
      ctx.rep1 = ctx.rep0;
      const rawLen = decodeLen(rc, ctx.lenCoder, posState);
      len = rawLen + MATCH_MIN_LEN;
      ctx.state = stateUpdateMatch(ctx.state);
      const lenState = Math.min(rawLen, NUM_POS_SLOTS_PER_LEN_STATE - 1);
      const posSlot = bitTreeDecode(rc, ctx.posSlot, lenState * 64, 6);
      if (posSlot < 4) {
        ctx.rep0 = posSlot;
      } else {
        const numDirectBits = (posSlot >> 1) - 1;
        let dist = (2 | (posSlot & 1)) << numDirectBits;
        if (posSlot < END_POS_MODEL_INDEX) {
          dist += bitTreeReverseDecode(rc, ctx.specPos, dist - posSlot - 1, numDirectBits);
        } else {
          dist = (dist + rc.decodeDirectBits(numDirectBits - NUM_ALIGN_BITS) * (1 << NUM_ALIGN_BITS)) >>> 0;
          dist += bitTreeReverseDecode(rc, ctx.align, 0, NUM_ALIGN_BITS);
        }
        ctx.rep0 = dist >>> 0;
      }
    }
    for (let i = 0; i < len && remaining > 0; i++, remaining--) {
      out.push(out.at(out.pos - ctx.rep0 - 1));
    }
  }
}

/** LZMA2 properties byte → (lc, lp, pb) (same packing as plain LZMA: (pb*5+lp)*9+lc). */
function decodeProps(propByte: number): { lc: number; lp: number; pb: number } {
  const lc = propByte % 9;
  const rem = (propByte / 9) | 0;
  const lp = rem % 5;
  const pb = (rem / 5) | 0;
  return { lc, lp, pb };
}

function decodeLzma2Stream(file: Uint8Array, start: number): Uint8Array {
  const out = new Out(1 << 16);
  let p = start;
  let ctx: Lzma1Ctx | null = null;
  for (;;) {
    if (p >= file.length) throw new Error('xz stream truncated (missing LZMA2 end marker)');
    const control = file[p]!;
    p++;
    if (control === 0x00) break; // end of LZMA2 stream
    if (control < 0x80) {
      // Uncompressed chunk: 0x01 = also resets the dictionary, 0x02 = doesn't.
      // Either way it invalidates rep-distance state, so the next LZMA chunk
      // must open with reset >= 1 (enforced below by requiring ctx to exist).
      if (control !== 0x01 && control !== 0x02) {
        throw new Error(`bad LZMA2 control byte 0x${control.toString(16)}`);
      }
      if (p + 2 > file.length) throw new Error('xz stream truncated (uncompressed chunk header)');
      const size = ((file[p]! << 8) | file[p + 1]!) + 1;
      p += 2;
      if (p + size > file.length) throw new Error('xz stream truncated (uncompressed chunk body)');
      for (let i = 0; i < size; i++) out.push(file[p + i]!);
      p += size;
      ctx = null;
      continue;
    }
    const reset = (control >>> 5) & 0x3;
    if (p + 4 > file.length) throw new Error('xz stream truncated (LZMA2 chunk header)');
    const unpackSize = (((control & 0x1f) << 16) | (file[p]! << 8) | file[p + 1]!) + 1;
    const packSize = ((file[p + 2]! << 8) | file[p + 3]!) + 1;
    p += 4;
    if (reset >= 2) {
      if (p >= file.length) throw new Error('xz stream truncated (LZMA2 properties byte)');
      const { lc, lp, pb } = decodeProps(file[p]!);
      p++;
      ctx = newLzma1Ctx(lc, lp, pb);
    } else if (reset === 1) {
      if (!ctx) throw new Error('LZMA2 chunk resets state before any properties were set');
      ctx = newLzma1Ctx(ctx.lc, ctx.lp, ctx.pb);
    } else if (!ctx) {
      throw new Error('LZMA2 stream does not open with a state+properties reset');
    }
    if (p + packSize > file.length) throw new Error('xz stream truncated (LZMA2 chunk body)');
    const rc = new RangeDecoder(file, p, packSize);
    lzma1DecodeChunk(rc, ctx, out, unpackSize);
    p += packSize;
  }
  return out.finish();
}
