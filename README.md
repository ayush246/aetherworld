# Aetherfall

A living 3D world that runs itself, in the browser. Nearly three hundred people live, travel, build and fight across eleven realms, and you watch. You are an observer: you don't control anyone, and nobody is waiting for you.

Built with Angular and three.js.

## What happens in it

- **Eleven realms, one world.** Seas, mountains, rivers and cities, joined by roads and shipping lanes, with weather and a day and night cycle.
- **Factions.** Five powers hold two realms each. Tension grows into war, warbands march and storm realms, and wars end in truces. A captured realm rises against its new rulers sooner if they are weak, hated or let it go hungry.
- **Fighters.** Ten disciplines, each with its own weapons and powers. Fighters use small neural networks for their tactics, and each discipline goes on learning new habits from the spars it wins and loses.
- **Minds of their own.** Everyone has a character, skills, memories, friends and rivals. They choose what they want and work out how to get it from what is at hand: cook a feast, steal a gem, teach a friend, get even, plant a garden, blow up a nest, make peace, found a fellowship.
- **Things.** Logs, stones, food, kegs, seeds and more behave by what they are made of: they burn, float, stack, cook, grow or explode. People and you use the same ones.
- **Wildlife.** Rabbits, deer, boar, foxes, wolves and bears graze, hunt, starve and breed, so their numbers rise and fall.
- **Pirates.** They rob travellers, shell ports and carry the loot home to Skull Cove, while each faction's warship hunts them.
- **The Hollow.** Creatures that pour out of rifts and have to be driven back.
- **Peoples.** Humans, elves, half-elves, dwarves, orcs, trolls, demons and the Risen, who settle, gather, build and travel by horse, flying carpet, steam wagon, swan boat and more.

The world is saved as it runs. When you come back, it writes the history of what happened while you were away, up to four hours' worth.

| Realm            | Discipline | First held by  |
| ---------------- | ---------- | -------------- |
| The Nexus        | none       | nobody         |
| Ember Wastes     | Elemental  | Cinder Pact    |
| Shatterpeak      | Seismic    | Cinder Pact    |
| Starweave Grove  | Arcane     | Verdant Accord |
| Wildheart Vale   | Wildcaller | Verdant Accord |
| Iron Foundry     | Engineer   | Iron Concord   |
| Aegis Citadel    | Bastion    | Iron Concord   |
| Umbral Reach     | Void       | Veiled Court   |
| Mirage Expanse   | Phantom    | Veiled Court   |
| Mindscape Spires | Psychic    | Tempest League |
| Velocity Circuit | Tempo      | Tempest League |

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

On Windows, `npm run app` starts the server and opens Aetherfall in a window of its own, using Edge or Chrome. Closing the window stops the server. If nothing appears, look in `%LOCALAPPDATA%\Aetherfall\app.log`.

Run `npm run build` again after changing the code: `npm start` and `npm run app` both use the built version.

## Controls

By default a director moves the camera to wherever something is happening. Take over at any time.

| Key             | Action                       |
| --------------- | ---------------------------- |
| `Esc`           | Back to the director         |
| `W` `A` `S` `D` | Fly the free camera          |
| `Q` / `E`       | Fly down / up                |
| `Shift`         | Fly faster                   |
| Click a person  | Follow them                  |
| `F`             | Follow the next fighter      |
| `←` / `→`       | Previous / next person here  |
| `P`             | Choose who to follow         |
| `C`             | See what people have made    |
| `O`             | Factions, ships and wildlife |
| `B`             | Sandbox: put things in       |
| `T`             | Statistics                   |
| `G`             | HUD options                  |
| `H`             | Hide or show the HUD         |
| `1` – `0`       | Fly to a realm               |
| `V`             | Next city, lake or mountain  |
| `Space`         | Pause time                   |
| `+` / `−`       | Time speed                   |
| `M`             | Mute                         |
| `?`             | List of keys                 |

Click a realm or a ship on the map, bottom left, to fly there. HUD options choose what is on screen, how big and how dark it is, and which news the chronicle shows.

## Statistics

Press `T`, or open <http://localhost:4300/stats> in another window or on another screen. The world goes on behind the pages, and they update each time it is saved.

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

One short thought is asked for about every 16 seconds, first for whoever you are following. It runs on two processor threads and leaves the graphics card alone. The model only picks among things that person could do anyway; the world never waits for it. Nothing leaves your computer. Turn it off under HUD options (`G`), Minds. Without Ollama everything else works the same.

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

| Command               | What it does                                                       |
| --------------------- | ------------------------------------------------------------------ |
| `npm run dev`         | Development server on port 4200, reloading on changes              |
| `npm test`            | Unit tests (Vitest)                                                |
| `npm run lint`        | ESLint, with type-aware TypeScript and Angular rules               |
| `npm run check`       | Lint, types and unit tests in one go                               |
| `npm run balance`     | Runs a throwaway universe and reports how each discipline performs |
| `npm run duels`       | Stages one-on-one fights and prints a win matrix                   |
| `npm run train`       | Trains the fighters' networks and writes `public/brains.json`      |
| `npm run train -- --live 5000 --eval 60 --against public/brains.json` | Checks whether learning from fights helps: lives through that many spars quickly, then compares |
| `npm run soak`        | Runs a throwaway universe for hours, looking for leaks and errors  |
| `npm run soak -- --save --unseen --sim-hours 7` | Runs **your own** universe for that long without drawing it; back up `data/universe.json` first |
| `npm run models:pack` | Compresses the 3D models                                           |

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

| Folder     | Contents                                                                         | Start with               |
| ---------- | -------------------------------------------------------------------------------- | ------------------------ |
| `people/`  | Bodies and races, daily life by role, fighting, travel, learned tactics          | `people.ts`              |
| `will/`    | What people want, how they plan it, what they do about it, and their thoughts    | `will.ts`, `deeds.ts`    |
| `society/` | Tribes and their stores, works, warbands, factions and wars                      | `society.ts`             |
| `hollow/`  | The enemy: rifts, packs and nests                                                | `hollow.ts`, `rifts.ts`  |
| `powers/`  | Abilities of each discipline, projectiles, summoned creatures                    | `powers.ts`              |
| `things/`  | Loose things and what they are made of                                           | `matter.ts`, `things.ts` |
| `land/`    | Realms, the land between them, buildings, plants, water, finding a way           | `realm.ts`, `land.ts`    |
| `nature/`  | Animals and the food web, birds, day and night, weather                          | `ecology.ts`             |
| `ships/`   | Pirates, skyships and the sea chart                                              | `pirates.ts`             |
| `drawing/` | Shaders, textures, models, particles and effects                                 | `post.ts`, `effects.ts`  |
| `sound/`   | Sound effects and music                                                          | `audio.ts`               |

A `Person` is a body and its abilities. What they do with their time acts on them from outside, in plain functions: `citizen.ts` and `wielder.ts` by role, `combat.ts` in a fight, `deeds.ts` for what they want for themselves.

## Credits

- Characters and props: [KayKit](https://www.kaylousberg.com) packs by Kay Lousberg (CC0 1.0). The race models are modified from the Adventurers pack.
- Terrain textures: [Poly Haven](https://polyhaven.com) (CC0 1.0)
- Animals (`tools/blender/animals.py`) and the leaf sheet (`tools/blender/leaves.py`): made for this project with [Blender](https://www.blender.org)
- Fonts: Roboto (SIL OFL 1.1) and Material Symbols (Apache 2.0), both by Google

Full details are in the `LICENSE.txt` files beside the assets.
