/**
 * Post-processing on pmndrs `postprocessing`: N8AO ambient occlusion (soft contact shadows
 * where walls meet the ground, in doorways and under roofs), mipmap bloom for everything
 * that glows, filmic tone mapping, a gentle vignette and SMAA edge smoothing.
 */
import * as THREE from 'three';
import { BloomEffect, EffectComposer, EffectPass, RenderPass, SMAAEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { SeeThrough } from './thrift';

export interface Post {
  /** The buffer the scene is drawn into. */
  readonly target: THREE.WebGLRenderTarget;
  render(dt: number): void;
  setSize(w: number, h: number): void;
  /** 0 (night) … 1 (day): AO is stronger in daylight, bloom stronger at night. */
  setDaylight(k: number): void;
  readonly ao: N8AOPostPass;
  dispose(): void;
}

export function createPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, w: number, h: number): Post {
  // Tone mapping happens in the effect chain, on the HDR buffer.
  renderer.toneMapping = THREE.NoToneMapping;
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
  composer.addPass(new RenderPass(scene, camera));

  const ao = new N8AOPostPass(scene, camera, w, h);
  ao.setQualityMode('High');
  Object.assign(ao.configuration, {
    // The usual 64 cost over a quarter of the whole frame, and nobody can tell them apart from 16.
    aoSamples: 16,
    aoRadius: 3,
    distanceFalloff: 1.2,
    intensity: 2.6,
    // At half the size, and laid over the picture along its edges: a third of the cost.
    halfRes: true,
    gammaCorrection: false,
    color: new THREE.Color(0, 0, 0.02),
  });
  // Off and on again: from here on it is our choice, and the pass stops searching the scene for it.
  ao.configuration.transparencyAware = false;
  ao.configuration.transparencyAware = true;
  // The pass's own version draws the whole world twice more every frame, shadows included, to find
  // the glows and particles that occlusion must not darken.
  const seeThrough = new SeeThrough(scene);
  const black = new THREE.Color(0, 0, 0);
  const oldClear = new THREE.Color();
  ao.renderTransparency = (r) => {
    r.getClearColor(oldClear);
    const oldAlpha = r.getClearAlpha();
    const oldAutoClearDepth = r.autoClearDepth;
    r.autoClearDepth = false;
    r.setClearColor(black, 0);
    ao.depthCopyPass.material.uniforms['depthTexture'].value = ao.depthTexture;
    seeThrough.collect();
    // Glows are soft and grass is fine: half the size does for those. What hides things has to line up exactly.
    const [w, h] = [Math.ceil(ao.transparencyRenderTargetDWTrue.width / 2), Math.ceil(ao.transparencyRenderTargetDWTrue.height / 2)];
    const soft = ao.transparencyRenderTargetDWFalse;
    if (soft.width !== w || soft.height !== h) soft.setSize(w, h);
    for (const [target, which] of [[ao.transparencyRenderTargetDWFalse, 'soft'], [ao.transparencyRenderTargetDWTrue, 'solid']] as const) {
      r.setRenderTarget(target);
      r.clear(true, true, true);
      if (which === 'solid' && !seeThrough.anySolid) continue;
      ao.depthCopyPass.render(r);
      seeThrough.draw(r, camera, which);
    }
    r.setClearColor(oldClear, oldAlpha);
    r.autoClearDepth = oldAutoClearDepth;
  };
  composer.addPass(ao);

  const bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.05, luminanceSmoothing: 0.35, intensity: 1.15, radius: 0.72 });
  const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
  const vignette = new VignetteEffect({ offset: 0.32, darkness: 0.55 });
  composer.addPass(new EffectPass(camera, bloom, tone, vignette));
  composer.addPass(new EffectPass(camera, new SMAAEffect()));

  return {
    target: composer.inputBuffer,
    render(dt) {
      composer.render(dt);
    },
    setSize(width, height) {
      // Sizes every pass as well, to as many pixels as the renderer draws.
      composer.setSize(width, height);
    },
    setDaylight(k) {
      ao.configuration.intensity = 1.6 + k * 1.4;
      bloom.intensity = 1.35 - k * 0.3;
    },
    ao,
    dispose() {
      composer.dispose();
    },
  };
}
