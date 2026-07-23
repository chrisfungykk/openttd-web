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
import { ao } from 'three/addons/tsl/display/GTAONode.js';

/** Minimal shape of r185 `RenderPipeline` (typed against @types/three 0.178,
 *  which still exports the old `PostProcessing` name — runtime three is r185). */
interface RenderPipelineLike {
  outputNode: unknown;
  render(): void;
}

export class PostFx {
  enabled = false;
  /** G4: whether the GTAO ambient-occlusion node composited into the chain. */
  aoAvailable = false;
  private pp: RenderPipelineLike | null = null;
  readonly bloomPass: ReturnType<typeof bloom>;

  constructor(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const scenePass = pass(scene, camera);
    const scenePassColor = scenePass.getTextureNode('output');
    // strength, radius, threshold — a soft glow biased to bright/emissive pixels.
    this.bloomPass = bloom(scenePassColor, 0.55, 0.25, 0.15);

    // G4: GTAO ambient occlusion darkens crevices/contacts. Composited before
    // bloom, fully guarded — if the depth/normal passes or the AO node aren't
    // available on this backend it degrades to bloom-only (base render stays
    // correct since the whole chain is default-off). Visual verified on a real
    // GPU; SwiftShader is too slow to eyeball.
    let base = scenePassColor;
    try {
      const depthNode = scenePass.getTextureNode('depth');
      const normalNode = scenePass.getTextureNode('normal');
      const aoPass = ao(depthNode, normalNode, camera);
      // mul() yields an OperatorNode; base is only consumed via .add() below, so
      // bridge through unknown (the two ShaderNodeObject shapes don't overlap).
      base = scenePassColor.mul(aoPass) as unknown as typeof scenePassColor;
      this.aoAvailable = true;
    } catch (e) {
      console.warn('GTAO unavailable — bloom-only post chain', e);
    }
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
      this.pp.outputNode = base.add(this.bloomPass);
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
