/** What the HUD shows, gathered from the world ten times a second. */
import type { Ctx, HudState, Tool } from './ctx';
import type { Director } from './director';
import type { Thoughts } from './will/thoughts';

export function hudState(ctx: Ctx, director: Director, speed: number, fps: number, sky: string, thoughts: Thoughts, tool: Tool | null): HudState {
  const sim = ctx.sim;
  let wielders = 0, citizens = 0;
  for (const p of sim.people) {
    if (!p.alive) continue;
    if (p.kind === 'citizen') citizens++;
    else wielders++;
  }
  let hollow = 0;
  for (const h of sim.hollow) if (h.alive) hollow++;
  const sel = director.followed ?? null;
  const fellows = sel ? sim.deeds.company.fellowshipOf(sel.name) : null;
  return {
    realms: sim.realmViews(),
    events: sim.events.slice(0, 50),
    wielders,
    citizens,
    hollow,
    rifts: sim.rifts.opened,
    defeated: sim.defeated,
    simTime: sim.time,
    speed,
    mode: director.mode,
    mouseLook: director.mouseLocked,
    caption: director.caption,
    selected: sel ? sel.view() : null,
    aim: sel ? sim.deeds.purpose(sel) : '',
    fellowship: fellows ? { name: fellows.name, css: fellows.css, members: fellows.members.length } : null,
    thinking: thoughts.status,
    tool,
    followedId: sel ? sel.id : null,
    made: sel ? sim.society.works.entries().filter((w) => w.maker === sel.name && w.realm === sel.home.def.name) : [],
    fps,
    clock: sky ? `${sim.day.label()} · ${sky}` : sim.day.label(),
    tactics: !sim.brains.ready ? 'Rule tactics' : sim.brains.generation > 0 ? `Learned tactics · gen ${sim.brains.generation}${sim.minds?.lessons ? ` · ${sim.minds.lessons} ${sim.minds.lessons === 1 ? 'lesson' : 'lessons'} lived` : ''}` : 'Rule tactics (network)',
  };
}
