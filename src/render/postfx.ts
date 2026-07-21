/**
 * Post-processing scaffold (G-P1) — node-based `PostProcessing` on the WebGPU
 * renderer (the legacy EffectComposer path is dead on WebGPU). A scene pass feeds
 * a bloom node so emissive geometry (rail signals, later vehicle lights) blooms.
 *
 * Toggleable and **default off**: the base `renderer.render(scene, camera)` path
 * always produces a correct image, so if the post chain fails to compile on a
 * given backend the game still renders. Enable it from the Perf HUD (`O`).
 *
 * MSAA anti-aliasing is handled by the renderer itself (`antialias: true`), so
 * it is always on regardless of this chain. Ambient occlusion is deferred to the
 * G-P5 polish pass (GTAO node).
 */

import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

export class PostFx {
  enabled = false;
  private pp: THREE.RenderPipeline;
  readonly bloomPass: ReturnType<typeof bloom>;

  constructor(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera) {
    // r185: `PostProcessing` was renamed `RenderPipeline` (same node API).
    this.pp = new THREE.RenderPipeline(renderer);
    const scenePass = pass(scene, camera);
    const scenePassColor = scenePass.getTextureNode('output');
    // strength, radius, threshold — a soft glow biased to bright/emissive pixels.
    this.bloomPass = bloom(scenePassColor, 0.55, 0.25, 0.15);
    this.pp.outputNode = scenePassColor.add(this.bloomPass);
  }

  /** Render the post chain (only call when `enabled`). */
  render(): void {
    this.pp.render();
  }

  setEnabled(v: boolean): void {
    this.enabled = v;
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    return this.enabled;
  }
}
