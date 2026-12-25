/** What the powers panel shows (factions, wars, ships, wildlife), and flying to any of it. */
import type { Ctx, PowersView, VesselView } from './ctx';
import type { Director } from './director';
import { SPECIES, type SpeciesId } from './nature/ecology';
import { factionById, FACTIONS } from './society/factions';
import type { Ship } from './ships/pirates';

const PIRATE = '#ff8a5a';

export function powersView(ctx: Ctx): PowersView {
  const { sim } = ctx;
  const { society } = sim;
  const f = society.factions;
  const share = f.shares((r) => society.campaigns.strength(r));
  const named = (id: string) => factionById(id)!;
  const ships = ctx.pirates?.ships ?? [];
  const vessel = (s: Ship): VesselView => ({ key: `sea:${ships.indexOf(s)}`, name: s.name, under: s.captain, css: s.navy?.css ?? PIRATE, activity: s.activity, hull: Math.max(0, s.hull) });
  const brewing = f.fronts.filter((x) => !x.war && sim.time >= x.truce).sort((a, b) => b.tension - a.tension)[0];
  return {
    factions: FACTIONS.map((x) => ({
      id: x.id, name: x.name, css: x.css, motto: x.motto, share: share.get(x.id) ?? 0,
      realms: f.realmsOf(x).map((r) => ({ id: r, name: sim.realmById(r)?.def.name ?? r, taken: f.occupied(r), unrest: f.unrest.get(r) ?? 0 })),
      foes: f.enemies(x).map((e) => e.name),
    })).sort((a, b) => b.share - a.share),
    wars: f.fronts.filter((x) => x.war).map((x) => ({ a: named(x.a).name, b: named(x.b).name, aCss: named(x.a).css, bCss: named(x.b).css, weary: x.weary })),
    brewing: brewing ? { a: named(brewing.a).name, b: named(brewing.b).name, tension: brewing.tension } : null,
    hoard: Math.round(ctx.pirates?.hoard ?? 0),
    taken: Math.round(ctx.pirates?.taken ?? 0),
    sunk: ctx.pirates?.sunk ?? 0,
    pirates: ships.filter((s) => s.pirate).map(vessel),
    navy: ships.filter((s) => !s.pirate).map(vessel),
    sky: (ctx.sky?.ships ?? []).map((s, i) => ({ key: `sky:${i}`, name: `${s.faction.name} skyship`, under: s.faction.name, css: s.faction.css, activity: s.activity, hull: 1 })),
    wild: ctx.wild?.view() ?? [],
  };
}

/** Fly to something the panel lists. False if it is gone, or there was never such a thing. */
export function visit(ctx: Ctx, director: Director, key: string): boolean {
  const [what, id, species] = key.split(':');
  if (what === 'cove' && ctx.pirates) {
    director.behold(ctx.pirates.den, 74, 20, 'Skull Cove · where the pirates keep their hoard');
    return true;
  }
  if (what === 'sea') {
    const s = ctx.pirates?.ships[Number(id)];
    if (!s?.afloat) return false;
    director.behold(s.pos.clone().setY(s.pos.y + 7), 52, 13, `The ${s.name} · ${s.captain}`, s.pos);
    return true;
  }
  if (what === 'sky') {
    const s = ctx.sky?.ships[Number(id)];
    if (!s || s.activity === 'Laid up') return false;
    director.behold(s.pos.clone().setY(s.pos.y - 3), 50, 6, `Skyship of the ${s.faction.name}`, s.pos);
    return true;
  }
  if (what === 'wild') {
    const realm = ctx.sim.realmById(id);
    const at = realm && ctx.wild?.find(realm, species as SpeciesId | undefined);
    if (!realm || !at) return false;
    const kind = SPECIES[species as SpeciesId];
    director.behold(at.setY(at.y + 0.7), kind && kind.radius < 0.4 ? 6 : 11, 3.2, `${kind ? kind.plural[0].toUpperCase() + kind.plural.slice(1) : 'Wildlife'} of ${realm.def.name}`);
    return true;
  }
  return false;
}
