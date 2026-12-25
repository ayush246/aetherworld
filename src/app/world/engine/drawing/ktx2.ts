import type * as THREE from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

let loader: KTX2Loader | null = null;

/** The one loader of compressed textures: each has workers of its own, so everything shares it. */
export function ktx2(renderer: THREE.WebGLRenderer): KTX2Loader {
  return (loader ??= new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer));
}

/** Everything is loaded: stop the workers. */
export function doneWithKtx2(): void {
  loader?.dispose();
  loader = null;
}
