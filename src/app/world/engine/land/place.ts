/**
 * The shapes of the realms that are not set into the land (see `Place` in realm.ts): how the sea bed
 * climbs away from the one, and how the roof closes over the other. Pure.
 */
import { smooth } from '../maths';

/** The height of the sea. (land.ts calls it SEA; here so that realm.ts needn't know the land.) */
export const SEA_LEVEL = -14;
/** Metres of sea bed round a realm under the sea. */
export const SKIRT = 190;
/** How far below its middle the sky realm still counts as one is falling from it. */
export const FAR_BELOW = 60;

/** How much higher than the realm's edge the sea bed is `d` metres out from it. */
export function skirtRise(d: number, x: number, z: number): number {
  const rough = Math.sin(x * 0.043) * Math.cos(z * 0.037) * 4 + Math.sin(x * 0.11 + z * 0.09) * 1.5;
  return smooth(0, SKIRT, d) * 44 + smooth(8, 60, d) * rough;
}

/** Height of a cavern's roof over its middle at `d` metres from it. */
export function roofAt(radius: number, d: number): number {
  const k = Math.min(1, d / (radius + 8));
  return Math.max(0, 78 * Math.sqrt(1 - k * k) - 4);
}
