/**
 * Company manager face styles (S4, spec 58 §7) — transcribed from
 * `src/table/company_face.h` (`_face_style_1`..`_face_style_4`,
 * `_original_faces`) at OpenTTD 15.3 (`14ec60f2`).
 *
 * Each row is `{type, position, offset, length, validValues, data, name}` in
 * upstream order — faces are drawn in listed order, so the array order is the sprite
 * layer order. `data` is the base SpriteID for Sprite vars, the palette base for
 * Palette vars, and the `(off, on)` pair of *variable-index* masks for Toggle
 * vars: the bits of `activeVars` a toggle clears when it is off / on.
 * `name` is the row's `STR_FACE_*` label; it belongs to the row, not to the UI
 * slot, because the same position means different features in different styles.
 */

import type { FaceVar } from '../companies';

/** A named face style with its variable table. */
export interface FaceStyle {
  name: string;
  vars: readonly FaceVar[];
}

const sprite = (position: number, offset: number, length: number, validValues: number, data: number, name = ''): FaceVar =>
  ({ type: 'sprite', position, offset, length, validValues, data, name });
const palette = (position: number, offset: number, length: number, validValues: number, data: number, name = ''): FaceVar =>
  ({ type: 'palette', position, offset, length, validValues, data, name });
const toggle = (position: number, offset: number, off: number, on: number, name = ''): FaceVar =>
  ({ type: 'toggle', position, offset, length: 1, validValues: 2, data: 0, toggleOff: off, toggleOn: on, name });

/** `_face_style_1` — first masculine (company_face.h:22-38). */
const FACE_STYLE_1: readonly FaceVar[] = [
  toggle(3, 3, 1 << 6, (1 << 7) | (1 << 8), 'Moustache'),
  toggle(11, 4, 1 << 13, 0, 'Glasses'),
  palette(2, 5, 2, 3, 1 << 5, 'Eye colour'),
  sprite(0, 0, 0, 1, 0x325),
  sprite(7, 7, 2, 4, 0x327, 'Chin'),
  sprite(1, 9, 4, 12, 0x32b, 'Eyebrows'),
  sprite(4, 13, 2, 3, 0x367, 'Moustache'),
  sprite(6, 13, 4, 12, 0x35b, 'Lips'),
  sprite(5, 17, 3, 8, 0x349, 'Nose'),
  sprite(0, 20, 4, 9, 0x382, 'Hair'),
  sprite(9, 26, 2, 4, 0x36e, 'Collar'),
  sprite(8, 24, 2, 3, 0x36b, 'Jacket'),
  sprite(10, 28, 3, 6, 0x372, 'Tie'),
  sprite(12, 31, 1, 2, 0x347, 'Glasses'),
];

/** `_face_style_2` — first feminine (:40-55). */
const FACE_STYLE_2: readonly FaceVar[] = [
  toggle(9, 3, 1 << 11, 0, 'Earring'),
  toggle(7, 4, 1 << 12, 0, 'Glasses'),
  palette(2, 5, 2, 3, 1 << 5, 'Eye colour'),
  sprite(0, 0, 0, 1, 0x326),
  sprite(0, 0, 0, 1, 0x327),
  sprite(1, 9, 4, 16, 0x337, 'Eyebrows'),
  sprite(4, 13, 4, 10, 0x351, 'Lips'),
  sprite(3, 17, 3, 4, 0x34c, 'Nose'),
  sprite(0, 20, 4, 5, 0x38b, 'Hair'),
  sprite(6, 26, 2, 4, 0x37b, 'Collar'),
  sprite(5, 24, 2, 3, 0x378, 'Jacket'),
  sprite(10, 28, 3, 3, 0x37f, 'Earring'),
  sprite(8, 31, 1, 2, 0x347, 'Glasses'),
];

/** `_face_style_3` — second masculine (:57-73). */
const FACE_STYLE_3: readonly FaceVar[] = [
  toggle(2, 3, 1 << 5, (1 << 6) | (1 << 7), 'Moustache'),
  toggle(10, 4, 1 << 12, 0, 'Glasses'),
  sprite(0, 0, 0, 1, 0x390),
  sprite(6, 7, 2, 2, 0x391, 'Chin'),
  sprite(1, 9, 4, 11, 0x39a, 'Eyebrows'),
  sprite(3, 13, 2, 3, 0x397, 'Moustache'),
  sprite(5, 13, 4, 9, 0x3a5, 'Lips'),
  sprite(4, 17, 3, 4, 0x393, 'Nose'),
  sprite(0, 20, 4, 5, 0x3d4, 'Hair'),
  sprite(8, 26, 2, 4, 0x36e, 'Collar'),
  sprite(7, 24, 2, 3, 0x36b, 'Jacket'),
  sprite(9, 28, 3, 6, 0x372, 'Tie'),
  sprite(11, 31, 1, 2, 0x3ae, 'Glasses'),
];

/** `_face_style_4` — second feminine (:75-90). */
const FACE_STYLE_4: readonly FaceVar[] = [
  toggle(9, 3, 1 << 10, 0, 'Earring'),
  toggle(7, 4, 1 << 11, 0, 'Glasses'),
  sprite(0, 0, 0, 1, 0x3b0),
  sprite(4, 7, 2, 2, 0x3b1, 'Chin'),
  sprite(1, 9, 4, 16, 0x3b8, 'Eyebrows'),
  sprite(3, 13, 4, 9, 0x3c8, 'Lips'),
  sprite(2, 17, 3, 5, 0x3b3, 'Nose'),
  sprite(0, 20, 4, 5, 0x3d9, 'Hair'),
  sprite(6, 26, 2, 4, 0x37b, 'Collar'),
  sprite(5, 24, 2, 3, 0x378, 'Jacket'),
  sprite(10, 28, 3, 3, 0x3d1, 'Earring'),
  sprite(8, 31, 1, 2, 0x3ae, 'Glasses'),
];

/** `_original_faces` (:92-98). */
export const FACE_STYLES: readonly FaceStyle[] = [
  { name: 'default/face1', vars: FACE_STYLE_1 },
  { name: 'default/face2', vars: FACE_STYLE_2 },
  { name: 'default/face3', vars: FACE_STYLE_3 },
  { name: 'default/face4', vars: FACE_STYLE_4 },
];

/** `GetCompanyManagerFaceVars(style)` — out-of-range styles fall back to 0. */
export function faceVarsFor(style: number): readonly FaceVar[] {
  return (FACE_STYLES[style] ?? FACE_STYLES[0]!).vars;
}
