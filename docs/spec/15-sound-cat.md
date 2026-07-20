# Spec 15 — TTD sound catalogue (.cat) + WAV sample decode

Upstream: ref/openttd @ 15.3 (`14ec60f2`).
- `src/sound.cpp:40-70` — `OpenBankFile` (.cat index)
- `src/soundloader.cpp:22-72` — `LoadSoundData` / `LoadBasesetSound` (name prefix + loader dispatch)
- `src/soundloader_raw.cpp:22-46` — raw PCM fallback
- `src/soundloader_wav.cpp:20-110` — RIFF/WAVE chunk walk
- `src/sound_type.h:124` — `ORIGINAL_SAMPLE_COUNT = 73`

Canonical for the P17a parser (`src/sim/sound.ts`). Pure byte→PCM transform. WebAudio
playback + music/MIDI are the render/browser-tier follow-ups. All multi-byte reads
little-endian.

## Catalogue index (sound.cpp:42-68)

```
pos   = start (0)
count = u32
newFormat = bit31(count)            # high bit set = new format
count &= 0x7FFFFFFF; count /= 8      # table is count entries of 8 bytes
seek back to pos
per entry (count of them):
  file_offset = (u32 & 0x7FFFFFFF) + pos    # GB(x,0,31)
  file_size   = u32
```
The first entry's `file_offset` dword *is* the `count` dword (the loader seeks back and
re-reads), so `count*8` = byte offset of the first sample payload. Upstream requires
`count == 73` for the original set; the parser stays generic.

## Per-sample framing (soundloader.cpp:54-64)

At `file_offset`: `name_len u8`, then `name_len` name bytes (diagnostics only), then the
sample payload. Loaders are tried in order (WAV, then raw) from the post-name position;
`file_size` is the payload byte count used by the raw loader.

## WAV loader (soundloader_wav.cpp:26-108)

```
'RIFF' (4 bytes ASCII); skip u32 size; 'WAVE' (4 bytes)
loop:
  tag  = 4 bytes ASCII
  size = u32
  body = current pos
  if tag == 'fmt ':
    format   u16   # must be 1 (uncompressed PCM) else fail
    channels u16   # must be 1
    rate     u32   # if !newFormat -> forced 11025
    (skip u32 avg-bytes, u16 align)
    bits     u16   # 8 or 16 else fail  (body+14)
  elif tag == 'data':
    align = channels*bits/8; size must be align-aligned
    read `size` PCM bytes; 8-bit -> XOR 0x80 (unsigned→signed); 16-bit LE (native)
    return
  advance to body + size   # skip rest of chunk (SkipBytes)
```

## Raw PCM fallback (soundloader_raw.cpp:26-46)

Rejected when `newFormat`. Otherwise fixed: `channels=1`, `rate=11025`, `bits=8`;
read `file_size` bytes; XOR 0x80 (unsigned→signed). This is the original "Corrupt
sound" jackhammer sample which is headerless PCM, not RIFF.

## Output

`SoundEntry { channels, rate, bitsPerSample, pcm: Uint8Array }` where `pcm` holds the
post-XOR signed byte pattern (8-bit) or LE 16-bit samples.

## Deferred (documented)

WebAudio playback + resampling, OpenMSX/MIDI music, NewGRF Action 11 sound import,
the 73-sample-count check + sound-id → slot mapping, base-set (.obg) metadata.
