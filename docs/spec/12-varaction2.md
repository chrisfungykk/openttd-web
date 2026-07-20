# Spec 12 — NewGRF VarAction2 (deterministic sprite group) VM

Upstream: ref/openttd @ 15.3 (`14ec60f2`).
- `src/newgrf_spritegroup.cpp:137-179` — `EvalAdjustT<U,S>` (per-adjust eval)
- `src/newgrf_spritegroup.cpp:186-246` — `DeterministicSpriteGroup::Resolve`
- `src/newgrf_spritegroup.h:93-142` — size/type/operation enums + adjust struct
- `src/newgrf_spritegroup.cpp:21` — `TemporaryStorageArray<int32_t, 0x110>` temp registers

Canonical for the P14c VM (`src/sim/newgrf_var2.ts`). This ports the **evaluation
engine** only. Binding real game variables, and wiring Action 1/2/3 sprite groups /
callbacks, are follow-ups — the VM takes a `VariableProvider` and generic range
payloads so it is testable in isolation.

## Adjust struct (`spritegroup.h:132-142`)

```
operation   u8   DeterministicSpriteGroupAdjustOperation
type        u8   DSGA_TYPE_NONE(0) | DSGA_TYPE_DIV(1) | DSGA_TYPE_MOD(2)
variable    u8   variable id (0x7B indirect, 0x7E subroutine — see below)
parameter   u8   extra param for vars 0x60–0x7F
shiftNum    u8   right-shift applied to the raw variable read
andMask     u32
addVal      u32
divmodVal   u32
subroutine       nested group (variable 0x7E)
```

## Group / size (`spritegroup.h:93-97`)

`size ∈ { BYTE=1, WORD=2, DWORD=4 }` bytes. `U`/`S` = unsigned/signed type of that
width. All per-adjust arithmetic truncates to that width (see masking).

## Eval loop (`Resolve`, cpp:203-232)

```
last_value = 0
for adjust in adjusts:
  if adjust.variable == 0x7E:  value = subroutine result (CallbackResult) else UINT16_MAX
  elif adjust.variable == 0x7B: value = GetVariable(adjust.parameter, last_value)
  else:                         value = GetVariable(adjust.variable, adjust.parameter)
  if not available: return error_group          # first range's group, or default
  value = EvalAdjustT<U,S>(adjust, last_value, value)   # width per size
  last_value = value
# range selection on the FINAL value:
result = default_result
for range in ranges: if range.low <= value <= range.high: result = range; break
                      (>4 ranges: binary search, same inclusive semantics)
if result.calculated_result: return CallbackResult = value & 0x7FFF   # GB(value,0,15)
else: return result.group
```

`last_value` re-enters each iteration truncated to `U` (it is the previous return,
already width-truncated). The freshly-read `value` is a full uint32 going into
`EvalAdjustT`.

## EvalAdjustT operand pipeline (cpp:137-150)

On the raw uint32 `value`:
1. `value >>= shiftNum`   (logical, uint32)
2. `value &= andMask`     (uint32)
3. type:
   - NONE: unchanged (still full uint32)
   - DIV:  `value = (uint32)( ((S)value + (S)addVal) / (S)divmodVal )`
   - MOD:  `value = (uint32)( ((S)value + (S)addVal) % (S)divmodVal )`
   where `(S)x` = sign-extend the low `size`-bytes of `x`; C truncated division.

## Operators (cpp:152-177) — return value truncated to `U`

`last` = `(U)last_value` (0..mask). `v` = the pipelined uint32 `value`.
`S(x)`/`U(x)` = signed/unsigned reinterpret of low `size` bytes. `n = v & 0x1F`.

| op | expression (before final `U()` truncation) |
|----|---------------------------------------------|
| ADD  | `last + v` |
| SUB  | `last - v` |
| SMIN | `min(S(last), S(v))` |
| SMAX | `max(S(last), S(v))` |
| UMIN | `min(U(last), U(v))` |
| UMAX | `max(U(last), U(v))` |
| SDIV | `v==0 ? S(last) : trunc(S(last) / S(v))` |
| SMOD | `v==0 ? S(last) : S(last) % S(v)` |
| UDIV | `v==0 ? U(last) : floor(U(last) / U(v))` |
| UMOD | `v==0 ? U(last) : U(last) % U(v)` |
| MUL  | `last * v` (dword via 32-bit wrap / imul) |
| AND  | `last & v` |
| OR   | `last \| v` |
| XOR  | `last ^ v` |
| STO  | `reg[U(v)] = S(last)`; return `last` |
| RST  | return `v` |
| STOP | `persistent[U(v)] = S(last)`; return `last` |
| ROR  | `rotr32(U(last), n)` |
| SCMP | `S(last)==S(v) ? 1 : (S(last) < S(v) ? 0 : 2)` |
| UCMP | `U(last)==U(v) ? 1 : (U(last) < U(v) ? 0 : 2)` |
| SHL  | `(U(last) << n) & 0xFFFFFFFF` |
| SHR  | `U(last) >>> n` |
| SAR  | `S(last) >> n`  (arithmetic) |

`STO`/`STOP` store the **signed** running value; `STO` uses temp registers,
`STOP` a persistent-storage array. Both leave the accumulator unchanged. `RST`
replaces the accumulator with the pipelined operand.

### Masking

`U(x)`: `size<4 ? (x & mask) : (x >>> 0)` with `mask = 0xFF/0xFFFF/0xFFFFFFFF`.
`S(x)`: sign-extend — byte `(x<<24)>>24`, word `(x<<16)>>16`, dword `x|0`.
Every operator result is passed through `U()` before becoming the new accumulator,
matching the C++ `U` return type truncation.

## Registers (cpp:21, 309)

`TemporaryStorageArray<int32_t, 0x110>` — 272 temp registers, **cleared each top-level
resolve**. `STO` writes; a later adjust reads register N via variable `0x7D` (parameter =
N) through the `VariableProvider`. Persistent storage (`STOP`, variable `0x7C`) is a
per-object map; not cleared between resolves.

## Deferred (documented)

Real variable bindings (feature-specific `GetVariable`), Action 1/2/3 linkage + real
sprite-group tree, randomized groups (Action 2 variant), procedure calls (0x7E) beyond a
supplied resolver hook, callback dispatch. The VM here is exact and oracle-tested; these
are wiring layers on top.
