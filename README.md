# Aetherfall

A living 3D world that runs itself, in the browser. Nearly three hundred people live, travel, build and fight across eleven realms, and you watch. You are an observer: you don't control anyone, and nobody is waiting for you.

Built with Angular and three.js.

## What happens in it

- **Eleven realms, one world.** Seas, mountains, rivers and cities, joined by roads and shipping lanes, with weather and a day and night cycle.
- **Factions.** Five powers hold two realms each. Tension grows into war, warbands march and storm realms, captured realms change colours and sometimes revolt, and wars end in truces.
- **Fighters.** Ten disciplines, each with its own weapons and powers. Fighters use small neural networks for their tactics and keep learning as they fight.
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
| `1` – `0`       | Fly to a realm               |
| `V`             | Next city, lake or mountain  |
| `Space`         | Pause time                   |
| `+` / `−`       | Time speed                   |
| `M`             | Mute                         |

## Your save

The universe is stored in `data/universe.json`, which Git ignores. Copy that file to back it up.

**Everything that opens the normal address shares that one save.** To experiment without touching it, add `?demo&fresh` to the address: that runs a throwaway universe that is never loaded or saved.

| Setting         | Effect                                                           |
| --------------- | ---------------------------------------------------------------- |
| `PORT`          | Server port (`4300` with `npm start`)                            |
| `UNIVERSE_DATA` | Path of the save file                                            |
| `?fresh`        | Throwaway universe: no load, no save                             |
| `?brains=rules` | Fighters start from hand-written tactics instead of trained ones |
| `?brains=off`   | No neural networks; the rules decide directly                    |

## Development

| Command               | What it does                                                       |
| --------------------- | ------------------------------------------------------------------ |
| `npm run dev`         | Development server on port 4200, reloading on changes              |
| `npm test`            | Unit tests (Vitest)                                                |
| `npm run balance`     | Runs a throwaway universe and reports how each discipline performs |
| `npm run duels`       | Stages one-on-one fights and prints a win matrix                   |
| `npm run train`       | Trains the fighters' networks and writes `public/brains.json`      |
| `npm run soak`        | Runs a throwaway universe for hours, looking for leaks and errors  |
| `npm run models:pack` | Compresses the 3D models                                           |

`balance`, `duels`, `train` and `soak` drive a headless Edge or Chrome against a server that is already running. Pass its address, for example `npm run balance -- --url http://localhost:4300`. Training and soak runs load the processor and graphics card heavily for a long time.

### Where things are

| Path                    | Contents                                |
| ----------------------- | --------------------------------------- |
| `src/app/world/engine/` | The simulation and everything drawn     |
| `src/app/world/ui/`     | Panels and lists over the world         |
| `src/server.ts`         | Express server and the save API         |
| `tools/`                | Launchers, test tools and asset scripts |
| `public/`               | Models, textures and trained networks   |

In the engine, start with `world.ts` (setup and main loop) and `sim.ts` (people, realms and events). `society.ts`, `factions.ts`, `ecology.ts` and `pirates.ts` hold the larger systems.

## Credits

- Characters and props: [KayKit](https://www.kaylousberg.com) packs by Kay Lousberg (CC0 1.0). The race models are modified from the Adventurers pack.
- Terrain textures: [Poly Haven](https://polyhaven.com) (CC0 1.0)

Full details are in the `LICENSE.txt` files beside the assets.
