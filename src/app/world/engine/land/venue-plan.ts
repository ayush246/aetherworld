/**
 * Where the places people go for company are to stand: markets, shops, taverns, halls, theatres,
 * arenas and fairs. Decided before the ground is made, so that each gets level ground, and written
 * into the save, so that a theatre is where it was yesterday. Pure: no three.js.
 */
import { seeded } from '../maths';

export type VenueKind = 'market' | 'shops' | 'tavern' | 'hall' | 'theatre' | 'arena' | 'fair';

export interface VenueSite {
  kind: VenueKind;
  name: string;
  /** World-space middle and ground height. */
  x: number;
  z: number;
  y: number;
  /** Radius of its grounds. */
  r: number;
  /** Which way its front faces (radians; 0 is +z). */
  yaw: number;
}

/** A venue in the save: kind, x, z, yaw. */
export type SavedVenue = [VenueKind, number, number, number];

/** Something already standing that a venue has to keep clear of. */
export interface Keep {
  x: number;
  z: number;
  r: number;
}

/** What the planner has to know about a realm. */
export interface Country {
  readonly def: { readonly id: string; readonly seed: number };
  readonly center: { x: number; y: number; z: number };
  readonly radius: number;
  readonly walkRadius: number;
  readonly training: { x: number; z: number };
  readonly gates: readonly { pos: { x: number; z: number } }[];
  readonly sites: readonly { kind: string; x: number; z: number; r: number }[];
}

export const VENUES: Record<VenueKind, { r: number; label: string; icon: string }> = {
  market: { r: 11, label: 'Market hall', icon: 'storefront' },
  shops: { r: 10, label: 'Shops', icon: 'shopping_bag' },
  tavern: { r: 9.5, label: 'Tavern', icon: 'sports_bar' },
  hall: { r: 10.5, label: 'Meeting hall', icon: 'account_balance' },
  theatre: { r: 14, label: 'Theatre', icon: 'theater_comedy' },
  arena: { r: 17.5, label: 'Arena', icon: 'stadium' },
  fair: { r: 11, label: 'Fairground', icon: 'attractions' },
};

/** What each realm has, the largest first: they are the hardest to find room for. */
export const HAS: Record<string, [VenueKind, string][]> = {
  nexus: [['arena', 'The Grand Coliseum'], ['theatre', 'The Starlight Theatre'], ['market', 'The Crossroads Market'], ['hall', 'The Hall of All Peoples'], ['shops', 'Lantern Row'], ['tavern', 'The Tenth Gate']],
  ember: [['arena', 'The Cinder Pit'], ['shops', 'Coal Street'], ['tavern', 'The Singed Beard']],
  mind: [['theatre', 'The Dreaming Stage'], ['hall', 'The Hall of Quiet Voices'], ['shops', 'Lilac Row']],
  arcane: [['theatre', 'The Moonlit Stage'], ['hall', 'The Observatory Hall'], ['tavern', 'The Tipsy Wisp']],
  forge: [['arena', 'The Anvil Ring'], ['market', 'The Iron Exchange'], ['tavern', 'The Hammer and Tankard']],
  umbra: [['theatre', 'The Shadow Playhouse'], ['fair', 'The Midnight Carnival'], ['tavern', 'The Last Candle']],
  citadel: [['arena', 'The Lists of Aegis'], ['market', 'The Golden Market'], ['hall', 'The Hall of Shields']],
  mirage: [['fair', 'The Fair of Wonders'], ['market', 'The Silk Bazaar'], ['shops', 'The Street of Veils']],
  circuit: [['arena', 'The Neon Ring'], ['fair', 'The Velocity Fair'], ['hall', 'Central Exchange']],
  shatter: [['hall', 'The Echoing Hall'], ['shops', 'Icicle Row'], ['tavern', 'The Avalanche']],
  wild: [['theatre', 'The Greenwood Stage'], ['fair', 'The Harvest Fair'], ['tavern', 'The Antler and Acorn']],
  abyss: [['theatre', 'The Pearl Stage'], ['shops', 'Barnacle Row'], ['tavern', 'The Drowned Bell']],
  aerie: [['fair', 'The Kite Fair'], ['hall', 'The Hall of Winds'], ['tavern', 'The Lowest Cloud']],
  under: [['arena', 'The Echo Pit'], ['market', 'The Lantern Market'], ['tavern', 'The Blind Mole']],
};

const gap = (a: { x: number; z: number }, x: number, z: number) => Math.hypot(a.x - x, a.z - z);

/** Whether a circle on the map is somewhere a venue may stand. */
function open(me: Country, x: number, z: number, r: number, keep: readonly Keep[], taken: readonly VenueSite[]): boolean {
  const { center: c, radius: R, def } = me;
  const hub = def.id === 'nexus';
  const d = gap(c, x, z);
  if (d + r > me.walkRadius - 2 || d < (hub ? 43 : 17) + r) return false;
  if (def.id === 'citadel' && Math.abs(d - R * 0.5) < r + 4) return false;
  if (def.id === 'ember' && Math.hypot(x - c.x - R * 0.45, z - c.z + R * 0.2) < 34 + r) return false;
  if (def.id === 'wild' && Math.hypot(x - c.x - R * 0.35, z - c.z - R * 0.4) < 13 + r) return false;
  if (gap(me.training, x, z) < 14 + r) return false;
  if (me.gates.some((g) => gap(g.pos, x, z) < 10 + r)) return false;
  // The stores and the watchtowers stand round a village.
  if (me.sites.some((s) => gap(s, x, z) < s.r + r + (s.kind === 'village' ? 8 : 5))) return false;
  if (keep.some((k) => gap(k, x, z) < k.r + r + 1)) return false;
  return !taken.some((v) => gap(v, x, z) < v.r + r + 5);
}

/** `height` is the land as it lies at a point measured from the realm's middle. `saved`: where they stood last time. */
export function planVenues(me: Country, keep: readonly Keep[], height: (x: number, z: number) => number, saved?: readonly SavedVenue[]): VenueSite[] {
  const out: VenueSite[] = [];
  const { center: c } = me;
  const ground = (x: number, z: number) => c.y + height(x - c.x, z - c.z);
  const village = me.sites.find((s) => s.kind === 'village');
  const life = village ?? c;
  (HAS[me.def.id] ?? []).forEach(([kind, name], i) => {
    const { r } = VENUES[kind];
    const was = saved?.find((s) => s?.[0] === kind);
    if (was && was.slice(1).every(Number.isFinite) && open(me, was[1], was[2], r - 1.5, [], [])) {
      out.push({ kind, name, x: was[1], z: was[2], y: ground(was[1], was[2]), r, yaw: was[3] });
      return;
    }
    const rand = seeded(me.def.seed * 977 + i * 131 + 7);
    let best: VenueSite | null = null;
    let least = Infinity;
    for (let tries = 0; tries < 900; tries++) {
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * me.walkRadius;
      const x = Math.round((c.x + Math.cos(a) * d) * 10) / 10;
      const z = Math.round((c.z + Math.sin(a) * d) * 10) / 10;
      if (!open(me, x, z, r, keep, out)) continue;
      // Level ground, not far from where people live.
      let lo = Infinity;
      let hi = -Infinity;
      for (let k = 0; k < 8; k++) {
        const h = ground(x + Math.cos((k * Math.PI) / 4) * r, z + Math.sin((k * Math.PI) / 4) * r);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      const cost = (hi - lo) * 5 + gap(life, x, z) * 0.35;
      if (cost < least) {
        least = cost;
        best = { kind, name, x, z, y: ground(x, z), r, yaw: Math.round((Math.atan2(life.x - x, life.z - z) - (kind === 'theatre' ? Math.PI / 2 : 0)) * 100) / 100 };
      }
    }
    if (best) out.push(best);
  });
  return out;
}
