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

/** Minimal shape of r185 `RenderPipeline` (typed against @types/three 0.178,
 *  which still exports the old `PostProcessing` name — runtime three is r185). */
interface RenderPipelineLike {
  outputNode: unknown;
  render(): void;
}

export class PostFx {
  enabled = false;
  private pp: RenderPipelineLike | null = null;
  readonly bloomPass: ReturnType<typeof bloom>;

  constructor(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const scenePass = pass(scene, camera);
    const scenePassColor = scenePass.getTextureNode('output');
    // strength, radius, threshold — a soft glow biased to bright/emissive pixels.
    this.bloomPass = bloom(scenePassColor, 0.55, 0.25, 0.15);
    // The node post class is `PostProcessing` (three ≤0.178); r185 renamed it
    // `RenderPipeline`. Support both, and degrade gracefully if neither exists so
    // a missing/renamed class never aborts startGame (base render path is fine).
    const T = THREE as unknown as {
      RenderPipeline?: new (r: THREE.WebGPURenderer) => RenderPipelineLike;
      PostProcessing?: new (r: THREE.WebGPURenderer) => RenderPipelineLike;
    };
    const Ctor = T.RenderPipeline ?? T.PostProcessing;
    if (!Ctor) {
      console.warn('PostFx unavailable — three build exposes no PostProcessing/RenderPipeline');
      return;
    }
    try {
      this.pp = new Ctor(renderer);
      this.pp.outputNode = scenePassColor.add(this.bloomPass);
    } catch (e) {
      console.warn('PostFx unavailable — post chain failed to build', e);
      this.pp = null;
    }
  }

  /** Whether the post chain compiled on this backend. */
  get available(): boolean {
    return this.pp !== null;
  }

  /** Render the post chain (only call when `enabled`). */
  render(): void {
    this.pp?.render();
  }

  setEnabled(v: boolean): void {
    this.enabled = v && this.pp !== null;
  }

  toggle(): boolean {
    this.enabled = !this.enabled && this.pp !== null;
    return this.enabled;
  }
}
