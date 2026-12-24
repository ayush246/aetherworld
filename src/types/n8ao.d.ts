// n8ao ships without type declarations; this covers what the world uses.
declare module 'n8ao' {
  import type { Camera, Color, Scene, Texture, WebGLRenderer, WebGLRenderTarget } from 'three';
  import type { Pass } from 'postprocessing';

  export interface N8AOConfiguration {
    aoRadius: number;
    distanceFalloff: number;
    intensity: number;
    color: Color;
    halfRes: boolean;
    gammaCorrection: boolean;
    screenSpaceRadius: boolean;
    transparencyAware: boolean;
    accumulate: boolean;
    aoSamples: number;
    denoiseSamples: number;
    denoiseRadius: number;
  }

  export class N8AOPostPass extends Pass {
    constructor(scene: Scene, camera: Camera, width?: number, height?: number);
    configuration: N8AOConfiguration;
    /** Internals of the pass that keeps occlusion off see-through things (replaced in post.ts). */
    renderTransparency(renderer: WebGLRenderer): void;
    depthTexture: Texture;
    depthCopyPass: { material: { uniforms: Record<string, { value: unknown }> }; render(renderer: WebGLRenderer): void };
    transparencyRenderTargetDWFalse: WebGLRenderTarget;
    transparencyRenderTargetDWTrue: WebGLRenderTarget;
    setQualityMode(mode: 'Performance' | 'Low' | 'Medium' | 'High' | 'Ultra'): void;
    setSize(width: number, height: number): void;
  }
}
