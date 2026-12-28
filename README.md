# Aetherfall

**A living 3D world that runs itself.** About four hundred people live, travel, build and fight across fourteen realms: on the land, under the sea, above the clouds and below the ground. You watch. You are an observer: you don't control anyone, and nobody is waiting for you.

![Aetherfall from the air](docs/pictures/aetherfall.jpg)

Built with Angular and three.js. Runs in the browser, or as a program of its own on Windows.

[What happens in it](#what-happens-in-it) · [The realms](#the-realms) · [Getting started](#getting-started) · [Controls](#controls) · [Statistics](#statistics) · [Your save](#your-save) · [Development](#development)

## Three realms off the map

<table>
  <tr>
    <td width="33%"><img src="docs/pictures/tidefall-deep.jpg" alt="Tidefall Deep: coral, kelp and jellyfish round a town on the sea bed"></td>
    <td width="33%"><img src="docs/pictures/cloudreach-aerie.jpg" alt="Cloudreach Aerie: a floating island of blossom trees and white columns"></td>
    <td width="33%"><img src="docs/pictures/glimmerdeep.jpg" alt="Glimmerdeep: giant mushrooms and glowing crystals in a cavern"></td>
  </tr>
  <tr>
    <td valign="top"><b>Tidefall Deep</b>, beneath the waves. Merfolk keep the Pearl Stage and an inn in a drowned bell. Visitors from the land wear their air in a glass bubble. Mantas and turtles graze, sharks and a longneck hunt.</td>
    <td valign="top"><b>Cloudreach Aerie</b>, above the clouds. The winged skyfolk live among blossom trees, and waterfalls run off the edge. Gryphons and rocs circle over herds of cloudrams.</td>
    <td valign="top"><b>Glimmerdeep</b>, under the roots. Deepfolk live among giant mushrooms by the light of a crystal in the roof. Stalkers and a wyrm hunt in the dark. The way in is the Maw, a hollow rock out at sea.</td>
  </tr>
</table>

People get there and back by turtle, by gryphon or balloon, and by cart on the deep rail.

## What happens in it

- **Fourteen realms, one world.** Seas, mountains, rivers and cities, joined by roads, shipping lanes and flyways, with weather and a day and night cycle.
- **Factions.** Five powers start with two realms each. Tension grows into war, warbands march and storm realms, and wars end in truces. A captured realm rises against its new rulers sooner if they are weak, hated or let it go hungry.
- **Fighters.** Ten disciplines, each with its own weapons and powers. Fighters use small neural networks for their tactics, and each discipline goes on learning new habits from the spars it wins and loses. What drives them is money, fame, adventure or staying alive: there is a bounty on every enemy, spars can be fought for a stake, and winnings go on healing draughts and better arms. The hurt, hungry or recently beaten play it safe.
- **Becoming a fighter.** Townspeople can take up training, practise with a wooden sword between their other business, and in time join a discipline for good.
- **Ventures.** People leave the road and cross open country on their own account. They hunt for the larder, raid outlaw camps and Hollow lairs for the hoard, look for old places, or simply walk to the next realm over the hills. Not every party comes back.
- **Minds of their own.** Everyone has a character, skills, memories, friends and rivals. They choose what they want and work out how to get it from what is at hand: cook a feast, steal a gem, teach a friend, get even, plant a garden, blow up a nest, make peace, found a fellowship.
- **Places to go.** Every realm has some of these: arenas, theatres, taverns, shops, market halls, meeting halls and fairs, 45 in all. People earn coins and spend them on goods, meals and carousel rides. They keep shop, put on plays and music, give talks, and fill the seats when two fighters meet in the ring.
- **Things.** Logs, stones, food, kegs, seeds and more behave by what they are made of: they burn, float, stack, roll, cook, grow or explode. People and you use the same ones.
- **Wildlife.** Rabbits, deer, boar, foxes, wolves and bears graze, hunt, starve and breed, so their numbers rise and fall. The sea, the sky and the cavern each have six animals and a food web of their own.
- **Pirates.** They rob travellers, shell ports and carry the loot home to Skull Cove, while each faction's warship hunts them.
- **The Hollow and the outlaws.** The Hollow pour out of rifts in squads with their own way of fighting: swarms, hunting packs, shield walls, covens, siege bands, and now and then a tyrant with its court. Outlaws hold camps in the open country. Both sometimes march on a realm.
- **Peoples.** Humans, elves, half-elves, dwarves, orcs, trolls, demons, merfolk, skyfolk, deepfolk and the Risen, who settle, gather, build and travel by horse, flying carpet, steam wagon, swan boat, gryphon and more.

The world is saved as it runs. When you come back, it writes the history of what happened while you were away, up to four hours' worth.

<table>
  <tr>
    <td width="50%"><img src="docs/pictures/battle.jpg" alt="Fighters against the Hollow"></td>
    <td width="50%"><img src="docs/pictures/town.jpg" alt="A market town"></td>
  </tr>
  <tr>
    <td><img src="docs/pictures/venue.jpg" alt="An arena"></td>
    <td><img src="docs/pictures/pirates.jpg" alt="Skull Cove, where the pirates live"></td>
  </tr>
</table>

## The realms

| Realm            | Where            | Discipline | First held by  |
| ---------------- | ---------------- | ---------- | -------------- |
| The Nexus        | land             | none       | nobody         |
| Ember Wastes     | land             | Elemental  | Cinder Pact    |
| Shatterpeak      | land             | Seismic    | Cinder Pact    |
| Starweave Grove  | land             | Arcane     | Verdant Accord |
| Wildheart Vale   | land             | Wildcaller | Verdant Accord |
| Iron Foundry     | land             | Engineer   | Iron Concord   |
| Aegis Citadel    | land             | Bastion    | Iron Concord   |
| Umbral Reach     | land             | Void       | Veiled Court   |
| Mirage Expanse   | land             | Phantom    | Veiled Court   |
| Mindscape Spires | land             | Psychic    | Tempest League |
| Velocity Circuit | land             | Tempo      | Tempest League |
| Tidefall Deep    | under the sea    | several    | nobody         |
| Cloudreach Aerie | above the clouds | several    | nobody         |
| Glimmerdeep      | under the ground | several    | nobody         |

## Getting started

You need:

- Node.js 26 or later (22.22.3+ and 24.15+ also work)
- a browser with WebGL 2, and preferably a dedicated graphics card

There are no graphics settings. The one setup is tuned for an NVIDIA RTX 4060 at 1440p, so weaker hardware will run it more slowly.

```bash
npm install
npm run build
npm start
```

Then open <http://localhost:4300>.

On Windows, `npm run desktop` makes Aetherfall a program of its own with [Electron](https://www.electronjs.org): `dist/desktop/Aetherfall-win32-x64/Aetherfall.exe`. Keep it inside the project folder: it uses the build and the save there. `F11` fills the screen. Its log is `%LOCALAPPDATA%\Aetherfall\app.log`. Make it again only after changing `desktop/` or the Electron version in `tools/desktop.mjs`.

Without it, `npm run app` starts the server and opens Aetherfall in a window of its own, using Edge or Chrome. Closing the window stops the server. If nothing appears, look in `%LOCALAPPDATA%\Aetherfall\app.log`.

Run `npm run build` again after changing the code: `npm start`, `npm run app` and `Aetherfall.exe` all use the built version.

## Controls

![The HUD: realms, chronicle, map and controls](docs/pictures/hud.jpg)

By default a director moves the camera to wherever something is happening. Take over at any time.

| Key             | Action                               |
| --------------- | ------------------------------------ |
| `Esc`           | Back to the director                 |
| `W` `A` `S` `D` | Fly the free camera                  |
| `Q` / `E`       | Fly down / up                        |
| `Shift`         | Fly faster                           |
| Click a person  | Follow them                          |
| `F`             | Follow the next fighter              |
| `←` / `→`       | Previous / next person here          |
| `P`             | Choose who to follow                 |
| `C`             | See what people have made            |
| `O`             | Factions, ships, places and wildlife |
| `B`             | Sandbox: put things in               |
| `T`             | Statistics                           |
| `G`             | HUD options                          |
| `H`             | Hide or show the HUD                 |
| `1` – `0`       | Fly to one of the first ten realms   |
| `V`             | Next city, lake or mountain          |
| `Space`         | Pause time                           |
| `+` / `−`       | Time speed                           |
| `M`             | Mute                                 |
| `?`             | List of keys                         |

Click a realm, ship, lair (triangle, red while it is held) or party abroad (small circle) on the map, bottom left, to go there. Realms with a dashed ring are not on the land. The Ventures tab of Powers (`O`) lists who is out, what drives them and what lurks where. The Places tab shows what is on at each venue; click one to visit it. HUD options choose what is on screen, how big and how dark it is, and which news the chronicle shows.

## Statistics

Press `T`, or open <http://localhost:4300/stats> in another window or on another screen. The world goes on behind the pages, and they update each time it is saved.

![The statistics pages](docs/pictures/statistics.jpg)

- **Overview:** the main numbers, how they have changed, the strongest fighters and the latest news.
- **People:** everyone, searchable and sortable, each with a page of their own.
- **Factions, Realms and Wildlife:** who holds what, what each tribe has stored, and how the animals are doing.
- **Learning:** how often each discipline wins, and the habits it has picked up from its fights.
- **Chronicle:** every event since records began, with search.

Records begin the first time this version runs.

## Thoughts (optional)

With [Ollama](https://ollama.com) and a small model on the same computer, people now and then have a thought in their own words, and set their hearts on something because of it:

```bash
ollama pull qwen3.5:4b
```

People think while the world is paused or you are reading the statistics: one short thought at a time, first for whoever you are following. A model at work nearly halves the frame rate, so it stops the moment you are watching again. It leaves the graphics card alone. The model only picks among things that person could do anyway; the world never waits for it. Nothing leaves your computer. Turn it off under HUD options (`G`), Minds. Without Ollama everything else works the same.

## Your save

The universe is stored in `data/universe.json`, which Git ignores. Copy that file to back it up. Beside it are `universe.json.bak`, a spare copy renewed about every ten minutes and used if the save can't be read, and `universe.history.db`, the history behind the statistics.

**Everything that opens the normal address shares that one save.** To experiment without touching it, add `?demo&fresh` to the address: that runs a throwaway universe that is never loaded or saved.

| Setting         | Effect                                                           |
| --------------- | ---------------------------------------------------------------- |
| `PORT`          | Server port (`4300` with `npm start`)                            |
| `UNIVERSE_DATA` | Path of the save file                                            |
| `MIND_MODEL`    | Which Ollama model to think with                                 |
| `OLLAMA_URL`    | Where Ollama answers (`http://127.0.0.1:11434`)                  |
| `?fresh`        | Throwaway universe: no load, no save                             |
| `?brains=rules` | Fighters start from hand-written tactics instead of trained ones |
| `?brains=off`   | No neural networks; the rules decide directly                    |

## Development

| Command                                                               | What it does                                                                                    |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `npm run dev`                                                         | Development server on port 4200, reloading on changes                                           |
| `npm test`                                                            | Unit tests (Vitest)                                                                             |
| `npm run lint`                                                        | ESLint, with type-aware TypeScript and Angular rules                                            |
| `npm run check`                                                       | Lint, types and unit tests in one go                                                            |
| `npm run balance`                                                     | Runs a throwaway universe and reports how each discipline performs                              |
| `npm run duels`                                                       | Stages one-on-one fights and prints a win matrix                                                |
| `npm run train`                                                       | Trains the fighters' networks and writes `public/brains.json`                                   |
| `npm run train -- --live 5000 --eval 60 --against public/brains.json` | Checks whether learning from fights helps: lives through that many spars quickly, then compares |
| `npm run soak`                                                        | Runs a throwaway universe for hours, looking for leaks and errors                               |
| `npm run soak -- --save --unseen --sim-hours 7`                       | Runs **your own** universe for that long without drawing it; back up `data/universe.json` first |
| `npm run models:pack`                                                 | Compresses the 3D models                                                                        |

`balance`, `duels`, `train` and `soak` drive a headless Edge or Chrome against a server that is already running. Pass its address, for example `npm run balance -- --url http://localhost:4300`. Training and soak runs load the processor and graphics card heavily for a long time.

### Where things are

| Path                    | Contents                                |
| ----------------------- | --------------------------------------- |
| `src/app/world/engine/` | The simulation and everything drawn     |
| `src/app/world/hud/`    | The parts of the HUD                    |
| `src/app/world/ui/`     | Panels and lists over the world         |
| `src/app/stats/`        | The statistics pages                    |
| `src/server/`           | The save, its history and the API       |
| `src/shared/`           | What server and pages both use          |
| `tools/`                | Launchers, test tools and asset scripts |
| `public/`               | Models, textures and trained networks   |

In the engine, start with `world.ts` (setup and main loop) and `sim.ts` (realms, people, time and events). `ctx.ts` lists what every part can reach. The rest is in folders:

| Folder     | Contents                                                                       | Start with                 |
| ---------- | ------------------------------------------------------------------------------ | -------------------------- |
| `people/`  | Bodies and races, daily life by role, fighting, travel, learned tactics        | `people.ts`                |
| `will/`    | What people want, how they plan it, what they do about it, and their thoughts  | `will.ts`, `deeds.ts`      |
| `society/` | Tribes and their stores, works, outings, ventures, warbands, factions and wars | `society.ts`, `ventures.ts` |
| `hollow/`  | The enemy: squads, rifts, nests, lairs and outlaws                             | `hollow.ts`, `squads.ts`   |
| `powers/`  | Abilities of each discipline, projectiles, summoned creatures                  | `powers.ts`                |
| `things/`  | Loose things, what they are made of and how they move                          | `matter.ts`, `things.ts`   |
| `land/`    | Realms, the land between them, buildings, venues, plants, water, finding a way | `realm.ts`, `land.ts`      |
| `nature/`  | Animals and the food web, birds, day and night, weather                        | `ecology.ts`               |
| `ships/`   | Pirates, skyships and the sea chart                                            | `pirates.ts`               |
| `drawing/` | Shaders, textures, models, particles and effects                               | `post.ts`, `effects.ts`    |
| `sound/`   | Sound effects and music                                                        | `audio.ts`                 |

A `Person` is a body and its abilities. What they do with their time acts on them from outside, in plain functions: `citizen.ts` and `wielder.ts` by role, `combat.ts` in a fight, `deeds.ts` for what they want for themselves.

**Solid ground.** `land/ground.ts` describes the drawn ground, and everything that stands or walks asks the realm for its height (`footing()` includes steps and floors), so nothing floats or sinks. `land/venue-plan.ts` picks level, empty plots before anything else is placed, and `land/venues.ts` builds on them.

**What is in the way.** Builders register the bulk of what they put up in the realm's `obstacles`. Once a realm is finished, `Realm.firm()` reads the rest straight from the models (`land/footprints.ts`), so new scenery becomes solid by itself; doors, seats and counters stay open. Walkers plan a route when something stands between them and their goal (`land/pathfind.ts`).

**Realms off the land.** `land/apart.ts` defines the realms under the sea, above the clouds and under the ground, and the ways to them. `Land` is made without them, so nothing on it moves. One spot on the map can have several heights: pass about how high you are to `sim.heightAt(x, z, y)`. `nature/surroundings.ts` knows which of these places the camera is in, sets its light and mist, and leaves the rest of the world out of the picture.

**Open country.** The land between the realms is one more `Realm` (`land/wilds.ts`), so walking and fighting work there as anywhere. It has no tribe, though, so check `realm.isWilds` before asking for one. `land/trails.ts` finds the way across it.

**Physics.** Loose things within 120 m of the camera are rigid bodies in [Rapier](https://rapier.rs) (`things/bodies.ts`): they stack, roll, collide and get pushed by people. Farther away they follow simpler rules. Broken buildings use Rapier too (`drawing/debris.ts`).

**Few draws.** `drawing/flock.ts` gathers everything that shares a kind of surface into a handful of multi-draws each frame, culling each thing on its own. It is automatic: add ordinary meshes to the scene. Without `WEBGL_multi_draw` each mesh is drawn by itself.

**A steady pace.** `drawing/pace.ts` draws the world a step smaller (down to 60% of the window's width and height) when the graphics card can't keep 80 frames a second, and larger again when it can. The HUD stays sharp. The sun's shadows are drawn every other frame.

**Townsfolk.** The people in the towns between the realms use the same bodies as everyone else, but their poses come from a texture (`people/crowd.ts`), so a whole trade is one draw. `people/townwear.ts` dresses them and `land/townsfolk.ts` walks them.

**One look.** Models come from several places (shapes in code, Blender, KayKit, photographed textures), and `drawing/look.ts` gives them all one hand-painted finish by extending three.js's standard material. New things get it without asking. `ownSurface(mat)` keeps a material's own detail and `ownLook(mat)` opts out. KayKit people are re-proportioned as they load (`people/proportions.ts`), and `remade()` in `drawing/props.ts` rebuilds KayKit towers and goods from materials that suit where they stand.

## Credits

- Characters and props: [KayKit](https://www.kaylousberg.com) packs by Kay Lousberg (CC0 1.0). The race models are modified from the Adventurers pack.
- Terrain textures: [Poly Haven](https://polyhaven.com) (CC0 1.0)
- Animals (`tools/blender/animals.py`) and the leaf sheet (`tools/blender/leaves.py`): made for this project with [Blender](https://www.blender.org)
- Physics: [Rapier](https://rapier.rs) (Apache 2.0)
- Fonts: Roboto (SIL OFL 1.1) and Material Symbols (Apache 2.0), both by Google

Full details are in the `LICENSE.txt` files beside the assets.
