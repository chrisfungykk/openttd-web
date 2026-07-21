/**
 * NewGRF sprite billboards ("retro mode") — browser/three.js tier. Turns a decoded
 * sprite into a nearest-filtered texture on a camera-facing sprite. The pure pixel
 * step (spriteToRgba) is unit-tested in test/render; this wiring is browser-QA'd.
 */

import * as THREE from 'three/webgpu';
import type { DecodedSprite } from '../sim/newgrf_sprite';
import { spriteToRgba } from './sprite';

/** Build a nearest-filtered RGBA texture from a decoded sprite (pixel-art crisp). */
export function spriteTexture(sprite: DecodedSprite, indexed: boolean): THREE.DataTexture {
  const rgba = spriteToRgba(sprite, indexed);
  const tex = new THREE.DataTexture(rgba, sprite.width, sprite.height, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = true;
  tex.needsUpdate = true;
  return tex;
}

/** A camera-facing billboard displaying a decoded sprite. */
export function spriteBillboard(sprite: DecodedSprite, indexed: boolean, scale = 1): THREE.Sprite {
  const material = new THREE.SpriteMaterial({ map: spriteTexture(sprite, indexed), transparent: true });
  const billboard = new THREE.Sprite(material);
  const aspect = sprite.width / sprite.height;
  billboard.scale.set(scale * aspect, scale, 1);
  return billboard;
}
