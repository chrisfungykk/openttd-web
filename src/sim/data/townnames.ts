/**
 * English (Original) town name generator — exact port.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/townname.cpp:162-266 (SeedChance/Bias, generator, ReplaceEnglishWords)
 *   src/table/townname.h:12-105 (tables verbatim)
 */

const T1 = ['Great ', 'Little ', 'New ', 'Fort '];
const T2 = ['Wr', 'B', 'C', 'Ch', 'Br', 'D', 'Dr', 'F', 'Fr', 'Fl', 'G', 'Gr', 'H', 'L', 'M', 'N', 'P', 'Pr', 'Pl', 'R', 'S', 'S', 'Sl', 'T', 'Tr', 'W'];
const T3 = ['ar', 'a', 'e', 'in', 'on', 'u', 'un', 'en'];
const T4 = ['n', 'ning', 'ding', 'd', '', 't', 'fing'];
const T5 = ['ville', 'ham', 'field', 'ton', 'town', 'bridge', 'bury', 'wood', 'ford', 'hall', 'ston', 'way', 'stone', 'borough', 'ley', 'head', 'bourne', 'pool', 'worth', 'hill', 'well', 'hattan', 'burg'];
const T6 = ['-on-sea', ' Bay', ' Market', ' Cross', ' Bridge', ' Falls', ' City', ' Ridge', ' Springs'];

/** SeedChance — townname.cpp:165-168. */
function seedChance(shiftBy: number, max: number, seed: number): number {
  const bits = (seed >>> shiftBy) & 0xffff;
  return (bits * Math.min(max, 0xffff)) >>> 16;
}

/** SeedChanceBias — townname.cpp:201-204. */
function seedChanceBias(shiftBy: number, max: number, seed: number, bias: number): number {
  return seedChance(shiftBy, max + bias, seed) - bias;
}

/** ReplaceEnglishWords (original variant) — townname.cpp:226-240. */
function replaceEnglishWords(str: string): string {
  const reps: Array<[string, string]> = [
    ['Ce', 'Ke'], ['Ci', 'Ki'], ['Cunt', 'East'], ['Slag', 'Pits'],
    ['Slut', 'Edin'], ['Drar', 'Quar'], ['Dreh', 'Bash'], ['Frar', 'Shor'],
    ['Grar', 'Aber'], ['Brar', 'Over'], ['Wrar', 'Inve'],
  ];
  for (const [org, rep] of reps) {
    if (str.startsWith(org)) str = rep + str.slice(org.length);
    // Also check after optional prefix (upstream replaces at word start within first 4 chars of the name part)
    for (const p of T1) {
      if (str.startsWith(p + org)) str = p + rep + str.slice(p.length + org.length);
    }
  }
  return str;
}

/** MakeEnglishOriginalTownName — townname.cpp:247-266. */
export function englishOriginalTownName(seed: number): string {
  let name = '';
  const i1 = seedChanceBias(0, T1.length, seed, 50);
  if (i1 >= 0) name += T1[i1];
  name += T2[seedChance(4, T2.length, seed)];
  name += T3[seedChance(7, T3.length, seed)];
  name += T4[seedChance(10, T4.length, seed)];
  name += T5[seedChance(13, T5.length, seed)];
  const i6 = seedChanceBias(15, T6.length, seed, 60);
  if (i6 >= 0) name += T6[i6];
  return replaceEnglishWords(name);
}
