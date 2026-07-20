/**
 * TTD sound catalogue (.cat) + WAV sample decode — P17a. Pure byte→PCM transform.
 *
 * Exact port. Spec: docs/spec/15-sound-cat.md.
 * Upstream: ref/openttd @ 15.3
 *   src/sound.cpp:40-70 (OpenBankFile — .cat index)
 *   src/soundloader.cpp:22-72 (name prefix + loader dispatch)
 *   src/soundloader_raw.cpp:22-46 (raw PCM fallback)
 *   src/soundloader_wav.cpp:20-110 (RIFF/WAVE chunk walk)
 *
 * WebAudio playback + music/MIDI are render/browser-tier follow-ups. All reads LE.
 */

export interface CatEntry {
  /** Byte offset of the sample framing (name_len byte) within the file. */
  offset: number;
  /** Payload size (used by the raw loader). */
  size: number;
}

export interface SoundCatalogue {
  newFormat: boolean;
  entries: CatEntry[];
}

export interface SoundEntry {
  channels: number;
  rate: number;
  bitsPerSample: number;
  /** Signed PCM byte pattern (8-bit XOR-0x80'd, or LE 16-bit). */
  pcm: Uint8Array;
}

export class SoundParseError extends Error {}

function dvOf(buf: Uint8Array): DataView {
  return new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
}

function ascii4(buf: Uint8Array, p: number): string {
  return String.fromCharCode(buf[p]!, buf[p + 1]!, buf[p + 2]!, buf[p + 3]!);
}

/** Parse the .cat index table (sound.cpp:42-68). */
export function parseCatalogue(buf: Uint8Array): SoundCatalogue {
  const dv = dvOf(buf);
  const pos = 0;
  const raw = dv.getUint32(pos, true);
  const newFormat = (raw & 0x80000000) !== 0;
  const count = Math.floor((raw & 0x7fffffff) / 8);

  const entries: CatEntry[] = [];
  let p = pos;
  for (let i = 0; i < count; i++) {
    const offset = ((dv.getUint32(p, true) & 0x7fffffff) >>> 0) + pos;
    const size = dv.getUint32(p + 4, true);
    p += 8;
    entries.push({ offset, size });
  }
  return { newFormat, entries };
}

/** Decode a WAV/RIFF sample starting at `pos`; null if not a valid WAV (soundloader_wav.cpp). */
export function parseWav(buf: Uint8Array, pos: number, newFormat: boolean): SoundEntry | null {
  const dv = dvOf(buf);
  let p = pos;
  if (p + 12 > buf.length || ascii4(buf, p) !== 'RIFF') return null;
  p += 4;
  p += 4; // skip riff size
  if (ascii4(buf, p) !== 'WAVE') return null;
  p += 4;

  let channels = 0;
  let rate = 0;
  let bits = 0;
  for (;;) {
    if (p + 8 > buf.length) return null;
    const tag = ascii4(buf, p);
    const size = dv.getUint32(p + 4, true);
    const body = p + 8;
    if (body + size > buf.length) return null;

    if (tag === 'fmt ') {
      if (dv.getUint16(body, true) !== 1) return null; // PCM only
      channels = dv.getUint16(body + 2, true);
      if (channels !== 1) return null;
      rate = dv.getUint32(body + 4, true);
      if (!newFormat) rate = 11025; // old samples always 11025 Hz
      bits = dv.getUint16(body + 14, true);
      if (bits !== 8 && bits !== 16) return null;
    } else if (tag === 'data') {
      const align = (channels * bits) / 8;
      if (align === 0 || size % align !== 0) return null;
      const pcm = buf.slice(body, body + size);
      if (bits === 8) for (let i = 0; i < pcm.length; i++) pcm[i] = pcm[i]! ^ 0x80;
      // 16-bit samples are LE in the file; runtime is LE, no swap needed.
      return { channels, rate, bitsPerSample: bits, pcm };
    }
    p = body + size; // skip rest of chunk
  }
}

/** Raw headerless 8-bit PCM at 11025 Hz (soundloader_raw.cpp); null in new-format files. */
export function parseRawPcm(buf: Uint8Array, pos: number, size: number, newFormat: boolean): SoundEntry | null {
  if (newFormat) return null;
  const pcm = buf.slice(pos, pos + size);
  for (let i = 0; i < pcm.length; i++) pcm[i] = pcm[i]! ^ 0x80;
  return { channels: 1, rate: 11025, bitsPerSample: 8, pcm };
}

/** Read one catalogue sample: name prefix then WAV (else raw) payload. */
export function readCatSample(buf: Uint8Array, entry: CatEntry, newFormat: boolean): { name: string; sound: SoundEntry } {
  let p = entry.offset;
  const nameLen = buf[p++]!;
  let name = '';
  for (let i = 0; i < nameLen; i++) name += String.fromCharCode(buf[p++]!);

  if (entry.size === 0) throw new SoundParseError('empty sample');
  const sound = parseWav(buf, p, newFormat) ?? parseRawPcm(buf, p, entry.size, newFormat);
  if (!sound) throw new SoundParseError('no sound loader matched');
  return { name, sound };
}
