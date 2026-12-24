import * as THREE from 'three';
import { createPost } from './post';
import { drawingOnlyShown } from './thrift';
import { wind } from './wind';
import { Weather } from './weather';
import { Birds } from './birds';
import { Debris } from './debris';
import { Music } from './music';
import { loadRaceModels, loadRisen } from './risen';
import { Scars } from './scars';
import { loadTerrainTextures } from './terrain';
import { loadProps } from './props';
import { loadModels } from './models';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Ctx, HudState, WorldCallbacks, WorldHandle } from './ctx';
import { Particles } from './particles';
import { Effects } from './effects';
import { Sfx } from './audio';
import { Labels } from './labels';
import { Projectiles } from './projectiles';
import { Universe } from './universe';
import { Landscape } from './landscape';
import { riftMat, Simulation } from './sim';
import { Director } from './director';
import type { Realm } from './realm';
import { isUniverseSave, type AwaySummary, type UniverseSave } from './save';
import { isBrainFile, ruleParams, type BrainFile } from './brain';
import { barrierMat, DISCIPLINES } from './powers';
import { ShaderKeeper, warmShaders } from './warm';
import { wetness } from './surfaces';
import { Decor } from './decor';
import { Pirates, type PiratesSave } from './pirates';
import { everyRide } from './rides';
import { Skyships } from './skyships';
import { Wildlife, type WildSave } from './wildlife';
import { powersView, visit } from './powers-view';

const EXPOSURE = 0.85;
/** Shadow map size: 3 cm a texel. */
const SHADOW = 4096;
const SPEEDS = [0, 0.5, 1, 2, 4];

export async function createWorld(container: HTMLElement, cb: WorldCallbacks): Promise<WorldHandle> {
  const yieldFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

  // ------------------------------------------------------------ renderer
  cb.onProgress(0.05, 'Waking the world');
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Tone mapping runs in the post chain (post.ts); exposure still comes from the renderer.
  renderer.toneMappingExposure = EXPOSURE;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.classList.add('world-canvas');
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x02030a);
  const camera = new THREE.PerspectiveCamera(58, container.clientWidth / container.clientHeight, 0.1, 9000);
  scene.fog = new THREE.FogExp2(0x060914, 0.00065);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.22;

  const hemi = new THREE.HemisphereLight(0x8fb4ff, 0x1a1428, 1.1);
  scene.add(hemi);
  const star = new THREE.DirectionalLight(0xd6e4ff, 2.2);
  star.castShadow = true;
  star.shadow.mapSize.set(SHADOW, SHADOW);
  const sc = star.shadow.camera;
  sc.left = -60;
  sc.right = 60;
  sc.top = 60;
  sc.bottom = -60;
  sc.near = 1;
  sc.far = 400;
  star.shadow.bias = -0.0004;
  star.shadow.normalBias = 0.05;
  scene.add(star, star.target);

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
  let ctx!: Ctx;
  const projectiles = new Projectiles(() => ctx);
  ctx = { scene, camera, glow, smoke, fx, sfx, labels, projectiles, sim, universe, time: 0, shake: 0, frustum: new THREE.Frustum() };
  const viewProj = new THREE.Matrix4();
  /** Refresh ctx.frustum from the camera (systems use it to skip work for things out of view). */
  const updateFrustum = () => {
    camera.updateMatrixWorld();
    viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    ctx.frustum.setFromProjectionMatrix(viewProj);
  };

  cb.onProgress(0.2, 'Weaving the ground');
  // Ground textures before the realms are raised; if they're slow or missing the land stays plain.
  await Promise.race([Promise.all([loadTerrainTextures(renderer), loadProps(), loadModels()]), new Promise((r) => setTimeout(r, 10000))]);
  cb.onProgress(0.25, 'Raising the realms');
  await yieldFrame();
  sim.buildRealms(ctx);
  if (!new URLSearchParams(location.search).has('train')) {
    cb.onProgress(0.45, 'Filling the oceans');
    await yieldFrame();
    ctx.landscape = new Landscape(scene, sim.land, sim.realms);
  }
  const birds = new Birds(scene, sim.realms);
  // Big impacts throw physical debris. Every big blast already plays a positioned boom, so
  // that is where we listen, instead of in each of the many abilities.
  const debris = new Debris(scene);
  debris.onLand = (at, size) => smoke.emit({ pos: at, count: 2, speed: 0.7, spread: size, color: 0x8a7e70, size: size * 1.6, sizeEnd: size * 5, life: 0.9, drag: 2.5 });
  // Sparks and chips land on the ground of whichever realm they fly over.
  glow.floorAt = smoke.floorAt = (p) => {
    const r = sim.realmAt(p);
    return r && r.contains(p.x, p.z) ? Math.min(p.y, r.height(p.x, p.z)) : sim.land.surface(p.x, p.z);
  };
  const music = new Music();
  let tension = 0;
  const BLASTS: Record<string, number> = { bigboom: 1, explosion: 0.6, shock: 0.45 };
  const play = sfx.play.bind(sfx);
  // Blasts leave their mark: scorched ground, and houses worn down until they fall.
  const scars = new Scars(scene);
  sfx.play = (name, pos, vol = 1) => {
    play(name, pos, vol);
    const k = BLASTS[name];
    if (k && pos) {
      const realm = sim.realms.find((r) => r.bounds.containsPoint(pos));
      if (realm) {
        const power = k * Math.min(1, vol + 0.3);
        debris.burst(realm, pos, power, camera, sim.time);
        if (power > 0.4) scars.add(realm, pos, 1.6 + power * 2.6);
        realm.structures.damage(pos, 4 + power * 6, 85 * power);
      }
    }
  };
  // What people make is kept from the moment it is begun, not just at the next autosave.
  sim.society.works.onChange = () => save();
  for (const realm of sim.realms) {
    realm.structures.onCollapse = (b) => {
      const top = b.pos.clone().setY(b.pos.y + 2.5);
      smoke.emit({ pos: top, count: 28, speed: 3.5, spread: b.r * 0.8, color: 0x6e6458, size: 2.2, sizeEnd: 6, life: 3.2, drag: 1.5, gravity: -0.4 });
      smoke.emit({ pos: b.pos, count: 16, speed: 6, spread: b.r, vel: new THREE.Vector3(0, 0.5, 0), color: 0x8a7e70, size: 1.4, sizeEnd: 4.5, life: 2.2, drag: 2.5 });
      const wall = b.parts[0]?.mesh.material as THREE.MeshStandardMaterial | undefined;
      debris.burst(realm, b.pos, 0.9, camera, sim.time, wall?.color ? { color: wall.color, r: b.r } : null);
      play('shock', b.pos, 0.8);
      ctx.shake = Math.max(ctx.shake, b.pos.distanceTo(camera.position) < 60 ? 0.35 : 0);
      sim.event('combat', `A house in ${realm.def.name} collapsed`, '#ffb070', realm);
      sim.ping(b.pos, 8, null, realm);
    };
    realm.structures.onRebuilt = (b) => {
      fx.ring(b.pos, 0x9dffb0, b.r + 2, 0.8);
      sim.event('life', `The people of ${realm.def.name} rebuilt a fallen house`, '#9dffb0', realm);
      sim.ping(b.pos, 4, null, realm);
    };
  }
  await yieldFrame();
  cb.onProgress(0.62, 'Gathering the peoples');
  // The undead race is built from 3D models; without them it falls back to procedural bodies.
  await Promise.race([Promise.all([loadRisen(), loadRaceModels()]), new Promise((r) => setTimeout(r, 10000))]);
  cb.onProgress(0.7, 'Writing the people into being');
  await yieldFrame();
  sim.populate(ctx);
  // ?fresh runs a throwaway universe (used by tests and the balance tool): no load, no save.
  const params = new URLSearchParams(location.search);
  // Learned combat tactics. ?brains=rules starts from the hand-written rules (untrained copy),
  // ?brains=off skips TensorFlow.js entirely (the rules decide directly).
  const brainMode = params.get('brains') ?? 'learned';
  if (brainMode !== 'off') {
    cb.onProgress(0.75, 'Teaching the fighters');
    await loadBrains(sim, brainMode === 'learned');
  }
  const training = params.has('train');
  if (sim.brains.ready && brainMode === 'learned' && !training) sim.startLearning();
  let persist = !params.has('fresh');
  let saved: UniverseSave | null = null;
  if (persist) {
    cb.onProgress(0.8, 'Recalling the universe');
    const loaded = await loadUniverse();
    if (loaded?.save) {
      saved = loaded.save;
      const restored = sim.restore(saved);
      cb.onResume?.({ simTime: sim.time, restored, away: loaded.away ?? null });
    } else if (loaded === null) {
      // Server unreachable: run, but don't risk overwriting a save we couldn't read.
      persist = false;
    }
  }
  await yieldFrame();
  // Wonders, beasts and ships, once it is known what people have built and who holds what.
  let decor: Decor | null = null;
  if (ctx.landscape) {
    cb.onProgress(0.85, 'Letting the beasts out');
    decor = new Decor(scene, sim, ctx.landscape.vistas);
    await yieldFrame();
    ctx.wild = new Wildlife(ctx, saved?.wild as WildSave | undefined);
    ctx.pirates = new Pirates(ctx, saved?.pirates as PiratesSave | undefined);
    ctx.sky = new Skyships(ctx);
    await yieldFrame();
  }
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

  cb.onProgress(0.9, 'Warming shaders');
  await yieldFrame();
  director.update(0.016);
  const shaders = new ShaderKeeper(renderer);
  weather.prepare();
  const rides = everyRide();
  scene.add(rides);
  await Promise.all([warmShaders(renderer, scene, camera, post.target, [riftMat(), barrierMat()], () => post.render(0)), debris.prepare()]);
  scene.remove(rides);
  shaders.keep();
  cb.onProgress(1, 'Ready');

  // ------------------------------------------------------------ loop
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
  const fwd = new THREE.Vector3();
  const focus = new THREE.Vector3();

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
      r.update(ctx.time, dt, d < 1500 && ctx.frustum.intersectsSphere(r.bounds));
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

  const frame = () => {
    raf = requestAnimationFrame(frame);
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
    let simDt = (training ? 1 / 20 : real) * speed;
    while (simDt > 1e-5) {
      const s = Math.min(simDt, 1 / 30);
      guard('simulation', () => step(s));
      simDt -= s;
    }
    wind.update(ctx.time, real);
    guard('camera', () => director.update(real));
    updateFrustum();
    guard('universe', () => universe.update(ctx.time, camera));
    guard('landscape', () => ctx.landscape?.update(ctx.time, real * Math.min(speed, 2), camera, scene, sim.day.sunDir, sim.day.daylight * (1 - weather.gloom * 0.6)));
    guard('wildlife', () => ctx.wild?.draw(real * speed));
    guard('birds', () => birds.update(speed > 0 ? real : 0, sim.time, camera));
    guard('debris', () => debris.update(real * Math.min(speed, 1.5)));
    guard('weather', () => {
      weather.update(real, sim.time, camera, sim.realms, 1 - sim.day.daylight, scene);
      const rain = weather.realm ? weather.rainLevel : 0;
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
      const threat = here && sim.rifts.some((r) => r.realm === here) ? 1 : 0;
      tension += (threat - tension) * Math.min(1, real * 0.25);
      music.update(real, here?.def.id ?? null, sim.day.daylight, tension, sfx.muted);
    });
    sfx.setListener(camera.position);

    // Shadows follow what the camera looks at; snap to texels to avoid shimmer.
    camera.getWorldDirection(fwd);
    focus.copy(camera.position).addScaledVector(fwd, 30);
    const texel = 120 / SHADOW;
    focus.x = Math.round(focus.x / texel) * texel;
    focus.z = Math.round(focus.z / texel) * texel;
    star.target.position.copy(focus);
    // Day and night: the sun (or moon) moves, the sky, fog and lights follow, lamps light up.
    const day = sim.day;
    guard('daylight', () => {
      day.apply(scene, hemi, star);
      // Heavy weather dims the sun and greys the sky.
      const gloom = weather.gloom;
      star.intensity *= 1 - gloom;
      hemi.intensity *= 1 - gloom * 0.4;
      universe.setDay(day.daylight * (1 - gloom * 0.6), day.sunDir);
      post.setDaylight(day.daylight * (1 - gloom));
      // Lightning.
      if (weather.flash > 0) {
        hemi.intensity += weather.flash * 2.5;
        star.intensity += weather.flash * 3;
      }
    });
    star.position.copy(focus).addScaledVector(day.lightDir, 200);

    drawingOnlyShown(camera, renderer.domElement.height, () => post.render(real));
    labels.render(scene, camera, real);

    hudAcc += real;
    if (hudAcc > 0.1) {
      hudAcc = 0;
      shaders.keep();
      decor?.update();
      cb.onState(hudState(ctx, director, speed, fps, weather.label));
    }
  };

  const setSpeed = (s: number) => {
    if (s > 0) lastSpeed = s;
    // Training runs the (mostly empty) world much faster than anyone would watch it.
    speed = Math.max(0, Math.min(training ? 32 : 4, s));
  };

  const onKey = (e: KeyboardEvent) => {
    if (!running || e.target instanceof HTMLInputElement) return;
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

  // ------------------------------------------------------------ persistence
  const save = (beacon = false) => {
    if (!persist || !running) return;
    const body = JSON.stringify(sim.serialize());
    // Browsers refuse beacons over 64 KB; an ordinary request is the next best thing.
    if (beacon && navigator.sendBeacon?.('/api/universe', new Blob([body], { type: 'application/json' }))) return;
    fetch('/api/universe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: body.length < 60000 })
      .catch(() => undefined);
  };
  const autosave = window.setInterval(() => save(), 20000);
  const onPageHide = () => save(true);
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
      ctx.wild?.dispose();
      ctx.pirates?.dispose();
      ctx.sky?.dispose();
      music.dispose();
      renderer.dispose();
      envRT.dispose();
      pmrem.dispose();
      sim.brains.dispose();
      renderer.domElement.remove();
    },
    setSpeed,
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
    async newUniverse() {
      persist = false;
      await fetch('/api/universe', { method: 'DELETE' }).catch(() => undefined);
      location.reload();
    },
  };
  // One frame behind the title screen so the universe is visible.
  sim.day.update(sim.time);
  sim.day.apply(scene, hemi, star);
  universe.setDay(sim.day.daylight, sim.day.sunDir);
  star.position.copy(star.target.position).addScaledVector(sim.day.lightDir, 200);
  post.render(0);
  if (demo) handle.start();
  const w = window as unknown as Record<string, unknown>;
  w['__aether'] = ctx;
  w['__aetherDirector'] = director;
  w['__aetherHandle'] = handle;
  w['__aetherRenderer'] = renderer;
  w['__aetherWeather'] = weather;
  w['__aetherPost'] = post;
  w['__aetherDebris'] = debris;
  w['__aetherBirds'] = birds;
  w['__aetherMusic'] = music;
  if (training) {
    const { Trainer } = await import('./trainer');
    w['__aetherTrain'] = new Trainer(ctx, handle);
  }
  return handle;
}

/** Load trained networks from /brains.json, falling back to copies of the hand-written rules. */
async function loadBrains(sim: Simulation, learned: boolean): Promise<void> {
  const brains = sim.brains;
  await brains.init();
  let file: BrainFile | null = null;
  if (learned) {
    try {
      const res = await fetch('/brains.json', { cache: 'no-store' });
      const data = res.ok ? await res.json() : null;
      if (isBrainFile(data)) file = data;
    } catch {
      file = null;
    }
  }
  brains.setSlots(DISCIPLINES.map((d, i) => (file?.brains[d.id] ? Float32Array.from(file.brains[d.id]) : ruleParams(i + 1))));
  brains.generation = file?.generation ?? 0;
}

/**
 * Ask the server for the saved universe. Resolves to the response (save may be null
 * when there is none yet), or null if the server couldn't be reached.
 */
async function loadUniverse(): Promise<{ save: UniverseSave | null; away?: AwaySummary | null } | null> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 3000);
  try {
    const res = await fetch('/api/universe', { signal: ac.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    return isUniverseSave(data?.save) ? data : { save: null };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const nearest = (s: number) => SPEEDS.reduce((a, b) => (Math.abs(b - s) < Math.abs(a - s) ? b : a));

// ----------------------------------------------------------------- helpers

const _e = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Raindrops breaking on the ground around the camera. */
function splashes(ctx: Ctx, realm: Realm | null, rain: number, dt: number): void {
  if (!realm || rain < 0.05) return;
  for (let n = rain * dt * 240; n > 0; n--) {
    if (n < 1 && Math.random() > n) break;
    const a = Math.random() * Math.PI * 2;
    const d = 2 + Math.random() * 20;
    const x = ctx.camera.position.x + Math.cos(a) * d;
    const z = ctx.camera.position.z + Math.sin(a) * d;
    if (!realm.contains(x, z)) continue;
    _e.set(x, realm.height(x, z) + 0.04, z);
    ctx.smoke.emit({ pos: _e, count: 2, vel: SPLASH, speed: 0.7, color: 0xc4d4ea, size: 0.05, sizeEnd: 0.03, life: 0.26, lifeVar: 0.08, gravity: 9, drag: 0.5, sprite: 'soft' });
  }
}
const SPLASH = new THREE.Vector3(0, 1.5, 0);

/** Realm particle emitters (smoke stacks, embers, sparks, motes) near the camera. */
function emitters(ctx: Ctx, dt: number): void {
  const cam = ctx.camera.position;
  for (const em of ctx.landscape?.emitters ?? []) {
    if (em.pos.distanceTo(cam) < 260 && Math.random() < em.rate * dt) ctx.smoke.emit({ pos: em.pos, count: 1, spread: 0.3, speed: 0.4, vel: _e.set(0.5, 1.8, 0.2), color: 0x5a5458, size: 0.7, sizeEnd: 3, life: 4, gravity: -0.2, drag: 0.2 });
  }
  for (const r of ctx.sim.realms) {
    if (r.center.distanceTo(cam) > r.radius + 220) continue;
    for (const em of r.emitters) {
      const d = em.pos.distanceTo(cam);
      if (d > 180 || Math.random() > em.rate * dt) continue;
      switch (em.kind) {
        case 'smoke':
          ctx.smoke.emit({ pos: em.pos, count: 1, spread: 0.6, speed: 0.5, vel: _e.set(0.6, 2.2, 0.2), color: 0x3a3440, size: 1.6, sizeEnd: 4.5, life: 4, gravity: -0.3, drag: 0.2 });
          break;
        case 'ember':
          ctx.glow.emit({ pos: em.pos, count: 1, spread: 2, speed: 0.6, vel: _e.set(0, 2.5, 0), color: 0xff8a3a, color2: 0x661100, size: 0.28, life: 2.5, intensity: 3, gravity: -0.4, drag: 0.3, sprite: 'flame' });
          break;
        case 'spark':
          ctx.glow.emit({ pos: em.pos, count: 4, speed: 4, color: 0xffd080, color2: 0xff5500, size: 0.16, life: 0.6, intensity: 3, gravity: 12 });
          break;
        case 'mote':
          ctx.glow.emit({ pos: em.pos, count: 1, spread: 3, speed: 0.2, vel: _e.copy(UP).multiplyScalar(0.6), color: r.def.color, size: 0.22, life: 4, intensity: 2.5, drag: 0.2, sprite: Math.random() < 0.3 ? 'star' : 'soft' });
          break;
      }
    }
  }
  // Ambient data motes around the camera when near a realm.
  const realm = ctx.sim.realmAt(cam);
  if (realm && Math.random() < dt * 20) {
    const a = Math.random() * Math.PI * 2;
    const rr = 4 + Math.random() * 35;
    const x = cam.x + Math.cos(a) * rr;
    const z = cam.z + Math.sin(a) * rr;
    if (realm.contains(x, z)) {
      _e.set(x, realm.height(x, z) + 0.5 + Math.random() * 4, z);
      ctx.glow.emit({ pos: _e, count: 1, vel: new THREE.Vector3(0, 0.3, 0), speed: 0.1, color: realm.def.color, size: 0.2, life: 4, lifeVar: 1.5, intensity: 2.2, drag: 0.2 });
    }
  }
}

function hudState(ctx: Ctx, director: Director, speed: number, fps: number, sky: string): HudState {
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
  return {
    realms: sim.realmViews(),
    events: sim.events.slice(0, 12),
    wielders,
    citizens,
    hollow,
    rifts: sim.riftsOpened,
    defeated: sim.defeated,
    simTime: sim.time,
    speed,
    mode: director.mode,
    mouseLook: director.mouseLocked,
    caption: director.caption,
    selected: sel ? sel.view() : null,
    followedId: sel ? sel.id : null,
    made: sel ? sim.society.works.entries().filter((w) => w.maker === sel.name && w.realm === sel.home.def.name) : [],
    fps,
    clock: sky ? `${sim.day.label()} · ${sky}` : sim.day.label(),
    tactics: !sim.brains.ready ? 'Rule tactics' : sim.brains.generation > 0 ? `Learned tactics · gen ${sim.brains.generation}${sim.minds?.lessons ? ` · ${sim.minds.lessons} ${sim.minds.lessons === 1 ? 'lesson' : 'lessons'} lived` : ''}` : 'Rule tactics (network)',
  };
}
