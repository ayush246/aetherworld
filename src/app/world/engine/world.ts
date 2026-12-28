/**
 * Raises the world in order (stage, land, people, the save, beasts and ships), runs its main loop,
 * and hands back the few things the rest of the app may do with it (WorldHandle in ctx.ts).
 */
import * as THREE from 'three';
import { leaveMarks } from './drawing/aftermath';
import { bubble, emitters, splashes } from './drawing/ambience';
import { Sfx } from './sound/audio';
import { Birds } from './nature/birds';
import { loadCreatures } from './nature/creatures';
import type { Ctx, WorldCallbacks, WorldHandle } from './ctx';
import { Debris } from './drawing/debris';
import { farSights } from './land/apart';
import { Decor } from './land/decor';
import { Director } from './director';
import { Effects } from './drawing/effects';
import { loadLeaves } from './land/foliage';
import { Hand } from './hand';
import { hudState } from './hud-state';
import { Keeper } from './keeper';
import { doneWithKtx2 } from './drawing/ktx2';
import { Labels } from './drawing/labels';
import { Landscape } from './land/landscape';
import { mapImage, mapMarks, mapView } from './map-view';
import { loadModels } from './drawing/models';
import { Music } from './sound/music';
import { Particles } from './drawing/particles';
import { Pirates, type PiratesSave } from './ships/pirates';
import { createPost } from './drawing/post';
import { barrierMat } from './powers/powers';
import { powersView, visit } from './powers-view';
import { Projectiles } from './powers/projectiles';
import { loadProps } from './drawing/props';
import { SEA_LEVEL } from './land/place';
import type { Realm } from './land/realm';
import { Breath } from './people/breath';
import { everyRide } from './people/rides';
import { riftMat } from './hollow/rifts';
import { loadRaceModels, loadRisen } from './people/risen';
import { Scars } from './drawing/scars';
import { Simulation } from './sim';
import { Skyships } from './ships/skyships';
import { createStage } from './stage';
import { SURFACE_SETS, wetness } from './drawing/surfaces';
import { loadBrains } from './people/tactics';
import { GROUND_SETS } from './land/terrain';
import { loadTextures } from './drawing/textures';
import { Thoughts } from './will/thoughts';
import { Flocks } from './drawing/flock';
import { drawingOnlyShown } from './drawing/thrift';
import { Pace } from './drawing/pace';
import { Universe } from './drawing/universe';
import { ShaderKeeper, warmShaders } from './drawing/warm';
import { Surroundings } from './nature/surroundings';
import { Weather } from './nature/weather';
import { Wildlife, type WildSave } from './nature/wildlife';
import { wind } from './nature/wind';

/** Seconds the world moves on at once at most. A slow frame must not make the next one slower by taking two steps. */
const LONGEST_STEP = 1 / 20;
/** Most steps in one frame, however fast time runs: below 40 frames a second, 4x falls a little behind instead. */
const MOST_STEPS = 2;
/** Metres the camera has to jump for its shadows not to wait for the next frame. */
const CUT = 4;
const SPEEDS = [0, 0.5, 1, 2, 4];

export async function createWorld(container: HTMLElement, cb: WorldCallbacks): Promise<WorldHandle> {
  const yieldFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

  // ------------------------------------------------------------ renderer
  cb.onProgress(0.05, 'Waking the world');
  const stage = createStage(container);
  const { renderer, scene, camera, hemi, star } = stage;

  // ------------------------------------------------------------ systems
  cb.onProgress(0.12, 'Unfolding the universe');
  await yieldFrame();
  const universe = new Universe(scene);
  const glow = new Particles(40000, true);
  const smoke = new Particles(10000, false);
  scene.add(glow.points, smoke.points);
  const fx = new Effects(scene);
  const sfx = new Sfx();
  const labels = new Labels(scene, container);
  const sim = new Simulation();
  const weather = new Weather(scene);
  weather.onThunder((dist) => sfx.play('thunder', undefined, Math.max(0.25, 1 - dist / 600)));
  const projectiles: Projectiles = new Projectiles(() => ctx);
  const ctx: Ctx = { scene, camera, glow, smoke, fx, sfx, labels, projectiles, sim, universe, time: 0, shake: 0, frustum: new THREE.Frustum() };
  const viewProj = new THREE.Matrix4();
  /** Refresh ctx.frustum from the camera (systems use it to skip work for things out of view). */
  const updateFrustum = () => {
    camera.updateMatrixWorld();
    viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    ctx.frustum.setFromProjectionMatrix(viewProj);
  };

  cb.onProgress(0.2, 'Weaving the ground');
  // Ground textures before the realms are raised; if they're slow or missing the land stays plain.
  const assets = Promise.all([loadTextures(renderer, GROUND_SETS, SURFACE_SETS), loadProps(), loadModels(), loadCreatures(), loadLeaves(renderer)]).finally(doneWithKtx2);
  await Promise.race([assets, new Promise((r) => setTimeout(r, 10000))]);
  // ?fresh runs a throwaway universe (used by tests and the balance tool): no load, no save.
  const params = new URLSearchParams(location.search);
  // The save is read first: what people have built decides where there is room for what.
  const keeper = new Keeper(!params.has('fresh'));
  if (keeper.on) cb.onProgress(0.22, 'Recalling the universe');
  const { save: saved, away } = await keeper.recall();
  cb.onProgress(0.25, 'Raising the realms');
  await yieldFrame();
  sim.buildRealms(ctx, saved);
  if (!params.has('train')) {
    cb.onProgress(0.45, 'Filling the oceans');
    await yieldFrame();
    ctx.landscape = new Landscape(scene, sim.land, sim.grounded);
  }
  const birds = new Birds(scene, sim.realms.filter((r) => !r.def.place || r.def.place === 'sky'));
  const debris = new Debris(scene);
  // Sparks and chips land on the ground of whichever realm they fly over.
  glow.floorAt = smoke.floorAt = (p) => {
    const r = sim.realmAt(p);
    return r?.contains(p.x, p.z) ? Math.min(p.y, r.height(p.x, p.z)) : p.y < SEA_LEVEL - 1 ? -Infinity : sim.land.surface(p.x, p.z);
  };
  const music = new Music();
  let tension = 0;
  const scars = new Scars(scene);
  leaveMarks(ctx, debris, scars);
  // What people make is kept from the moment it is begun, not just at the next autosave.
  sim.society.works.onChange = save;
  await yieldFrame();
  cb.onProgress(0.62, 'Gathering the peoples');
  // The undead race is built from 3D models; without them it falls back to procedural bodies.
  await Promise.race([Promise.all([loadRisen(), loadRaceModels()]), new Promise((r) => setTimeout(r, 10000))]);
  cb.onProgress(0.7, 'Writing the people into being');
  await yieldFrame();
  sim.populate(ctx);
  ctx.landscape?.populate(sim.wilds.obstacles);
  // Learned combat tactics. ?brains=rules starts from the hand-written rules (untrained copy),
  // ?brains=off skips TensorFlow.js entirely (the rules decide directly).
  const brainMode = params.get('brains') ?? 'learned';
  if (brainMode !== 'off') {
    cb.onProgress(0.75, 'Teaching the fighters');
    await loadBrains(sim, brainMode === 'learned');
  }
  const training = params.has('train');
  if (sim.brains.ready && brainMode === 'learned' && !training) sim.startLearning();
  if (saved) {
    const restored = sim.restore(saved);
    cb.onResume?.({ simTime: sim.time, restored, away });
  }
  await yieldFrame();
  // Wonders, beasts and ships, once it is known what people have built and who holds what.
  let decor: Decor | null = null;
  if (ctx.landscape) {
    cb.onProgress(0.85, 'Letting the beasts out');
    decor = new Decor(scene, sim, ctx.landscape.vistas);
    ctx.landscape.vistas.push(...farSights(sim.realms));
    await yieldFrame();
    ctx.wild = new Wildlife(ctx, saved?.wild as WildSave | undefined);
    ctx.pirates = new Pirates(ctx, saved?.pirates as PiratesSave | undefined);
    ctx.sky = new Skyships(ctx);
    await yieldFrame();
  }
  const around = new Surroundings(sim, scene, hemi, star, universe.sky);
  const breath = new Breath(scene);
  const director = new Director(ctx, renderer.domElement);

  // ------------------------------------------------------------ post
  const size = new THREE.Vector2();
  renderer.getSize(size);
  const post = createPost(renderer, scene, camera, size.x, size.y);

  const resize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    post.setSize(w, h);
    labels.setSize(w, h);
    glow.setViewportHeight(h * renderer.getPixelRatio());
    smoke.setViewportHeight(h * renderer.getPixelRatio());
    glow.setAspect(w / h);
    smoke.setAspect(w / h);
  };
  resize();
  window.addEventListener('resize', resize);

  for (const r of sim.realms) {
    r.settle();
    r.firm(sim.society.nodesIn(r).filter((n) => n.kind !== 'wood').map((n) => ({ x: n.pos.x, z: n.pos.z, r: n.bulk })));
  }
  cb.onProgress(0.9, 'Warming shaders');
  await yieldFrame();
  director.update(0.016);
  const shaders = new ShaderKeeper(renderer);
  weather.prepare();
  const rides = everyRide();
  scene.add(rides);
  const flocks = Flocks.create(renderer, scene, star);
  await Promise.all([warmShaders(renderer, scene, camera, post.target, [riftMat(), barrierMat()], () => post.render(0)), debris.prepare(), training ? null : sim.things.bodies.prepare()]);
  drawingOnlyShown(scene, camera, renderer.domElement.height, flocks, true, () => post.render(0));
  scene.remove(rides);
  shaders.keep();
  cb.onProgress(1, 'Ready');

  // ------------------------------------------------------------ loop
  sim.deeds.on = sim.outings.on = sim.lairs.on = sim.ventures.on = !training;
  const thoughts = new Thoughts(sim);
  // A throwaway universe is for tests: it keeps its thoughts to itself unless told otherwise.
  const mayThink = !training && (keeper.on || params.has('think'));
  if (!mayThink) thoughts.status = 'Not in a throwaway universe';
  const hand = new Hand(ctx, renderer.domElement);
  const demo = params.has('demo');
  const clock = new THREE.Timer();
  let running = false;
  let raf = 0;
  let wetRealm: Realm | null = null;
  let speed = 1;
  let lastSpeed = 1;
  let hudAcc = 0;
  let fpsAcc = 0;
  let fpsFrames = 0;
  let fps = 60;

  const step = (dt: number) => {
    ctx.time += dt;
    sim.update(dt);
    projectiles.update(dt);
    ctx.wild?.update(dt);
    ctx.pirates?.update(dt);
    ctx.sky?.update(dt);
    for (const r of sim.realms) {
      const d = r.center.distanceTo(camera.position);
      r.setDistance(d);
      r.update(ctx.time, dt, !r.away && d < 1500 && ctx.frustum.intersectsSphere(r.bounds));
    }
    scars.update(dt);
    emitters(ctx, dt);
    glow.update(dt);
    smoke.update(dt);
    fx.update(dt);
  };

  const reported = new Set<string>();
  const guard = (what: string, fn: () => void) => {
    try {
      fn();
    } catch (err) {
      const key = `${what}:${err instanceof Error ? err.message : String(err)}`;
      if (!reported.has(key)) {
        reported.add(key);
        console.error(`[Aetherfall] ${what} update failed; continuing.`, err);
      }
    }
  };

  renderer.info.autoReset = false;
  let covered = false;
  let work = 0;
  const pace = new Pace();
  const ratio = renderer.getPixelRatio();
  let shadows = false;
  const shadowsFrom = new THREE.Vector3(Infinity, 0, 0);
  const frame = () => {
    raf = requestAnimationFrame(frame);
    const began = performance.now();
    clock.update();
    const real = Math.min(clock.getDelta(), 1 / 20);
    fpsAcc += real;
    fpsFrames++;
    if (fpsAcc > 0.5) {
      fps = Math.round(fpsFrames / fpsAcc);
      fpsAcc = 0;
      fpsFrames = 0;
    }
    // Fixed-ish substeps so high speeds stay stable. A failure in one system is reported
    // once and skipped, so a single bad frame can never freeze the whole view.
    let simDt = training ? speed / 20 : Math.min(real * speed, LONGEST_STEP * MOST_STEPS);
    while (simDt > 1e-5) {
      const s = Math.min(simDt, LONGEST_STEP);
      guard('simulation', () => step(s));
      simDt -= s;
    }
    wind.update(ctx.time, real);
    guard('camera', () => director.update(real));
    updateFrustum();
    guard('surroundings', () => around.look(camera, ctx.landscape?.group ?? null));
    guard('universe', () => universe.update(ctx.time, camera));
    guard('landscape', () => ctx.landscape?.update(ctx.time, real * Math.min(speed, 2), camera, scene, sim.day.sunDir, sim.day.daylight * (1 - weather.gloom * 0.6)));
    guard('wildlife', () => ctx.wild?.draw(real * speed));
    guard('things', () => sim.things.draw());
    if (mayThink) {
      if (speed > 0 && !covered) thoughts.hush();
      else guard('thoughts', () => thoughts.update(real, director.followed ?? null, camera.position));
    }
    guard('breath', () => breath.update(sim.people, around.place === 'sea', speed > 0 ? real : 0, (at) => bubble(ctx, at)));
    guard('birds', () => birds.update(speed > 0 ? real : 0, sim.time, camera));
    guard('debris', () => debris.update(real * Math.min(speed, 1.5)));
    guard('weather', () => {
      weather.update(real, sim.time, camera, sim.realms, 1 - sim.day.daylight, scene, around.within);
      const rain = weather.realm ? weather.rainLevel : 0;
      sim.things.rain.realm = weather.realm;
      sim.things.rain.level = rain;
      sfx.setWeather(rain, wind.strength.value);
      // Rain soaks things in seconds; they dry over a minute (or at once, seen from another realm).
      if (weather.realm !== wetRealm) wetness.value = rain;
      wetRealm = weather.realm;
      wetness.value += THREE.MathUtils.clamp(Math.min(1, rain * 1.3) - wetness.value, -real / 60, real / 12);
      if (speed > 0) splashes(ctx, weather.realm, rain, real);
      smoke.wind.set(1.6 * wind.strength.value, 0, 0.5 * wind.strength.value);
      const lit = sim.day.daylight * (1 - weather.gloom);
      smoke.setLight(0.42 + lit * 0.58, 0.46 + lit * 0.52, 0.58 + lit * 0.38);
    });
    guard('music', () => {
      const here = weather.realm;
      const threat = here && sim.rifts.list.some((r) => r.realm === here) ? 1 : 0;
      tension += (threat - tension) * Math.min(1, real * 0.25);
      music.update(real, here?.def.id ?? null, sim.day.daylight, tension, sfx.muted);
    });
    sfx.setListener(camera.position);

    // Day and night: the sun (or moon) moves, the sky, fog and lights follow, lamps light up.
    const day = sim.day;
    guard('daylight', () => {
      day.apply(scene, hemi, star, around.place === 'cave');
      // Heavy weather dims the sun and greys the sky.
      const gloom = weather.gloom;
      star.intensity *= 1 - gloom;
      hemi.intensity *= 1 - gloom * 0.4;
      universe.setDay(day.daylight * (1 - gloom * 0.6), day.sunDir, scene.fog);
      post.setDaylight(around.daylight * (1 - gloom));
      // Lightning.
      if (weather.flash > 0) {
        hemi.intensity += weather.flash * 2.5;
        star.intensity += weather.flash * 3;
      }
      around.apply();
    });
    stage.light(around.light);

    if (!covered) {
      // Counted over all passes of the frame, not just the last.
      renderer.info.reset();
      // The sun's shadows every other frame: nobody can tell, and it is a sixth of the card's work.
      shadows = !shadows || camera.position.distanceTo(shadowsFrom) > CUT;
      if (shadows) {
        star.shadow.needsUpdate = true;
        shadowsFrom.copy(camera.position);
      }
      drawingOnlyShown(scene, camera, renderer.domElement.height, flocks, shadows, () => post.render(real));
      labels.render(scene, camera, real);
    }

    hudAcc += real;
    // Nobody can read the HUD either while something covers it.
    if (hudAcc > (covered ? 1 : 0.1)) {
      hudAcc = 0;
      shaders.keep();
      decor?.update();
      cb.onState(hudState(ctx, director, speed, fps, weather.label, thoughts, hand.tool));
    }
    const took = performance.now() - began;
    work += (took - work) * 0.05;
    if (covered) pace.rest();
    else if (pace.frame(real, took / 1000)) {
      renderer.setPixelRatio(ratio * pace.scale);
      resize();
      // What was on the canvas is gone with its old size.
      drawingOnlyShown(scene, camera, renderer.domElement.height, flocks, false, () => post.render(0));
    }
  };

  /** Write the world down, once it is under way. */
  function save(): void {
    if (running && keeper.on) keeper.keep(sim.serialize());
  }

  const setSpeed = (s: number) => {
    if (s > 0) lastSpeed = s;
    // Training runs the (mostly empty) world much faster than anyone would watch it.
    speed = Math.max(0, Math.min(training ? 32 : 4, s));
  };

  const onKey = (e: KeyboardEvent) => {
    if (!running || covered || e.target instanceof HTMLInputElement) return;
    const realmKeys = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'];
    const ri = realmKeys.indexOf(e.code);
    if (ri >= 0 && sim.realms[ri]) director.focusRealm(sim.realms[ri]);
    else if (e.code === 'Space') {
      setSpeed(speed > 0 ? 0 : lastSpeed);
      e.preventDefault();
    } else if (e.code === 'KeyF') director.followNext();
    else if (e.code === 'KeyV') director.nextVista();
    // Previous / next person on the same realm.
    else if (e.code === 'BracketLeft' || (e.code === 'ArrowLeft' && director.mode === 'follow')) director.followStep(-1);
    else if (e.code === 'BracketRight' || (e.code === 'ArrowRight' && director.mode === 'follow')) director.followStep(1);
    else if (e.code === 'Escape') {
      // The first Esc only releases mouse look; the next one returns to the director.
      if (director.mouseLocked || performance.now() - director.unlockedAt < 400) return;
      director.setMode('director');
    }
    else if (e.code === 'Equal' || e.code === 'NumpadAdd') setSpeed(SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(nearest(speed)) + 1)]);
    else if (e.code === 'Minus' || e.code === 'NumpadSubtract') setSpeed(SPEEDS[Math.max(0, SPEEDS.indexOf(nearest(speed)) - 1)]);
  };
  window.addEventListener('keydown', onKey);

  const autosave = window.setInterval(save, 20000);
  const onPageHide = () => {
    if (running && keeper.on) keeper.keep(sim.serialize(), true);
  };
  window.addEventListener('pagehide', onPageHide);

  const handle: WorldHandle = {
    start() {
      if (running) return;
      running = true;
      sfx.resume();
      music.start();
      clock.reset();
      frame();
    },
    dispose() {
      save();
      clearInterval(autosave);
      window.removeEventListener('pagehide', onPageHide);
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onKey);
      director.dispose();
      sfx.dispose();
      labels.dispose();
      post.dispose();
      weather.dispose();
      birds.dispose();
      debris.dispose();
      scars.dispose();
      sim.things.dispose();
      ctx.wild?.dispose();
      ctx.pirates?.dispose();
      ctx.sky?.dispose();
      music.dispose();
      stage.dispose();
      sim.brains.dispose();
    },
    setSpeed,
    setTool(t) {
      hand.tool = t;
      // The director would cut away in the middle of it.
      if (t && director.mode === 'director') director.setMode('free');
      director.onTool = t ? (x, y) => hand.use(x, y) : null;
    },
    setThinking(on) {
      thoughts.on = on;
      if (!on) thoughts.hush();
    },
    setMode(m) {
      director.setMode(m, m === 'free');
    },
    focusRealm(id) {
      const r = sim.realmById(id);
      if (r) director.focusRealm(r);
    },
    followNext() {
      director.followNext();
    },
    followStep(dir) {
      director.followStep(dir);
    },
    followId(id) {
      return director.followId(id);
    },
    people() {
      return sim.people.map((p) => ({
        id: p.id,
        name: p.name,
        title: p.view().title,
        kind: p.kind,
        realm: p.realm.def.name,
        realmId: p.realm.def.id,
        activity: p.activity,
        color: p.css,
        alive: p.alive,
        away: p.hidden || p.state === 'transit',
      }));
    },
    works() {
      return sim.society.works.entries();
    },
    visitWork(id) {
      const w = sim.society.works.find(id);
      if (!w) return false;
      director.visit(w.tribe.realm, w.pos, w.yaw, `${w.name} · ${w.label}`);
      return true;
    },
    powers() {
      return powersView(ctx);
    },
    visit(key) {
      return visit(ctx, director, key);
    },
    toggleMute() {
      return sfx.toggleMute();
    },
    setCovered(c) {
      covered = c;
      director.deaf = c;
      // Whatever covers it (the statistics) reads the save: bring it up to date.
      if (c) save();
    },
    get saving() {
      return keeper.on;
    },
    map() {
      return mapView(ctx);
    },
    mapMarks() {
      return mapMarks(ctx);
    },
    mapImage(n) {
      return mapImage(ctx, n);
    },
    perf() {
      const { calls, triangles } = renderer.info.render;
      return { fps, frameMs: work, draws: calls, triangles };
    },
    async newUniverse() {
      await keeper.forget();
      location.reload();
    },
  };
  // One frame behind the title screen so the universe is visible.
  sim.day.update(sim.time);
  sim.day.apply(scene, hemi, star);
  universe.setDay(sim.day.daylight, sim.day.sunDir);
  stage.light(sim.day.lightDir, false);
  post.render(0);
  if (demo) handle.start();
  const w = window as unknown as Record<string, unknown>;
  w['__aether'] = ctx;
  w['__aetherDirector'] = director;
  w['__aetherHandle'] = handle;
  w['__aetherRenderer'] = renderer;
  w['__aetherWeather'] = weather;
  w['__aetherPost'] = post;
  w['__aetherPace'] = pace;
  w['__aetherFlocks'] = flocks;
  w['__aetherDebris'] = debris;
  w['__aetherBirds'] = birds;
  w['__aetherMusic'] = music;
  if (training) {
    const { Trainer } = await import('./trainer');
    w['__aetherTrain'] = new Trainer(ctx, handle);
  }
  return handle;
}

const nearest = (s: number) => SPEEDS.reduce((a, b) => (Math.abs(b - s) < Math.abs(a - s) ? b : a));
