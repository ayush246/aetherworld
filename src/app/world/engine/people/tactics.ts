import { type BrainFile, isBrainFile, ruleParams } from './brain';
import { DISCIPLINES } from '../powers/powers';
import type { Simulation } from '../sim';

/** Load trained networks from /brains.json, falling back to copies of the hand-written rules. */
export async function loadBrains(sim: Simulation, learned: boolean): Promise<void> {
  const brains = sim.brains;
  await brains.init();
  let file: BrainFile | null = null;
  if (learned) {
    try {
      const res = await fetch('/brains.json', { cache: 'no-store' });
      const data: unknown = res.ok ? await res.json() : null;
      if (isBrainFile(data)) file = data;
    } catch {
      file = null;
    }
  }
  brains.setSlots(DISCIPLINES.map((d, i) => (file?.brains[d.id] ? Float32Array.from(file.brains[d.id]) : ruleParams(i + 1))));
  brains.generation = file?.generation ?? 0;
}
