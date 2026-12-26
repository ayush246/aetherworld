/** The physics engine (Rapier, WebAssembly), fetched once, when something first needs it. */
import type RAPIER_NS from '@dimforge/rapier3d-compat';

export type Rapier = typeof RAPIER_NS;

let loading: Promise<Rapier> | null = null;

export function loadRapier(): Promise<Rapier> {
  loading ??= import('@dimforge/rapier3d-compat').then(async (mod) => {
    const R = mod.default ?? mod;
    await R.init();
    return R;
  });
  return loading;
}

/**
 * Collision groups: what something is in the high half, what it meets in the low half.
 */
export const groups = (is: number, meets: number) => ((is << 16) | meets) >>> 0;
