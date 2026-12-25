import { FACTIONS } from '../world/engine/society/factions';

/**
 * Chart colours of the factions: their own hues, stepped to be told apart on the dark page, also
 * by the colour-blind. The order is part of that (neighbours in a stack must differ), so keep it.
 */
export const FACTION_CHART = [
  { id: 'cinder', color: '#e76624' },
  { id: 'tempest', color: '#338ced' },
  { id: 'iron', color: '#d28e05' },
  { id: 'veil', color: '#9887ef' },
  { id: 'verdant', color: '#0aac23' },
].map((c) => ({ ...c, name: FACTIONS.find((f) => f.id === c.id)!.name }));

/** The colour of anything charted on its own. */
export const ONE = '#338ced';

const byId = new Map(FACTION_CHART.map((f) => [f.id, f]));
export const factionName = (id: string | null): string => (id && byId.get(id)?.name) || 'No faction';
export const factionColor = (id: string | null): string => (id && byId.get(id)?.color) || '#7b8496';
