# Spec 17 — NewGRF control-flow actions D / 7 / 9 / 6

Upstream: ref/openttd @ 15.3 (`14ec60f2`).
- `src/newgrf/newgrf_actd.cpp:182-483` — Action D (ParamSet)
- `src/newgrf/newgrf_act7_9.cpp:116-338` — Action 7/9 (SkipIf)
- `src/newgrf/newgrf_act6.cpp:21-111` — Action 6 (CfgApply)

Canonical for the P14f parser (`src/sim/newgrf_control.ts`). Ports the arithmetic +
conditional control flow (pure, deterministic, oracle-testable). Global/patch-var reads,
GRM, cross-GRF param reads, and the actual sprite-substitution + skip execution are
wiring layers on top. All values are uint32; `(int32)x` = `x | 0`.

## Action D — ParamSet (actd.cpp)

Layout (actd.cpp:182-212):
```
target u8
oper   u8
src1   u8
src2   u8
data   u32   (present when ≥4 bytes remain)
```
Conditional apply (actd.cpp:220): if `oper & 0x80`, apply only when `target` is still
undefined; the bit is cleared before dispatch.

Source resolution (`GetParamVal`, actd.cpp:229-337): `src == 0xFF` → the `data` dword;
`src < 0x80` → `param[src]` (0 if unset). `src2 == 0xFE` selects a special src1 (patch
var / GRM / cross-GRF param) and `src >= 0x80` reads a global var — both **deferred**
(need global state); the port marks the op unsupported and does not apply.

Operations (actd.cpp:341-419), `res` = uint32:

| oper | computation |
|------|-------------|
| 0x00 | `src1` |
| 0x01 | `src1 + src2` |
| 0x02 | `src1 - src2` |
| 0x03 | `src1 * src2` (unsigned, low 32) |
| 0x04 | `(int32)src1 * (int32)src2` (low 32) |
| 0x05 | `src2<0 ? src1 >>> -src2 : src1 << (src2 & 0x1F)` (logical) |
| 0x06 | `src2<0 ? (int32)src1 >> -src2 : (int32)src1 << (src2 & 0x1F)` (arithmetic) |
| 0x07 | `src1 & src2` |
| 0x08 | `src1 \| src2` |
| 0x09 | `src2==0 ? src1 : src1 / src2` (unsigned) |
| 0x0A | `src2==0 ? src1 : (int32)src1 / (int32)src2` (trunc) |
| 0x0B | `src2==0 ? src1 : src1 % src2` (unsigned) |
| 0x0C | `src2==0 ? src1 : (int32)src1 % (int32)src2` |

Target write (actd.cpp:421-483): `target < 0x80` → `param[target] = res`. Targets
`0x8E/0x8F/0x9E/0x9F/…` (train pitch / rail cost / misc features / locale) are patch
globals — **deferred**.

## Action 7/9 — SkipIf (act7_9.cpp:162-338)

Layout:
```
param     u8
paramsize u8      (forced to 1 when condtype < 2)
condtype  u8
cond_val + mask by paramsize:
  8 → u32 cond_val, u32 mask
  4 → u32 cond_val, mask 0xFFFFFFFF
  2 → u16 cond_val, mask 0x0000FFFF
  1 → u8  cond_val, mask 0x000000FF
numsprites u8     (records to skip if the test passes; 0 → skip to GRF end)
```

Condition test on the read param value `pv` (act7_9.cpp:278-291):

| condtype | test |
|----------|------|
| 0x00 | `pv & (1 << cond_val)` set |
| 0x01 | `pv & (1 << cond_val)` clear |
| 0x02 | `(pv & mask) == cond_val` |
| 0x03 | `(pv & mask) != cond_val` |
| 0x04 | `(pv & mask) < cond_val` (unsigned) |
| 0x05 | `(pv & mask) > cond_val` (unsigned) |
| 0x06-0x0A | GRFID status (param 0x88) — **deferred** (needs GRF registry) |
| 0x0B-0x12 | cargo / rail / road-type validity — **deferred** |

`param` reads: `0x00-0x7F` GRF config params, `0x80+` global vars (deferred), `0x88`
GRFID check (deferred). The port evaluates conditions 0x00-0x05 against a caller
`getParam(param)`; unsupported conditions report `supported: false`.

## Action 6 — CfgApply (act6.cpp:63-111)

Record loop, terminated by `param_num == 0xFF`:
```
param_num u8       (0xFF = end)
param_size u8      (bit7 = add-with-carry vs replace; low7 = byte count)
offset ExtendedByte
```
Each record substitutes/adds `size` bytes from GRF param `param_num` (+i/4) into the
following pseudo-sprite at `offset`. The port parses the records; application to the next
sprite is wiring (deferred).

## Deferred (documented)

Patch/global-var reads + writes, GRM (GRF resource management), cross-GRF param reads,
GRFID/cargo/rail/road-type SkipIf conditions, and the actual skip-execution + Action 6
sprite mutation — all need the whole-GRF load context.
