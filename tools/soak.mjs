#!/usr/bin/env node
/**
 * Aetherfall soak test: runs a throwaway universe (?demo&fresh, your save is untouched) for hours
 * in a headless browser, and records errors and health samples so slow problems show up:
 * leaks, stuck people, NaN positions, a stalled clock, falling frame rate.
 *
 *   npm run soak -- --hours 5 --url http://localhost:4000
 *   npm run soak -- --resume            # continue toward the deadline of the last run
 *   npm run soak -- --save --serve dist/ui-section --unseen --sim-hours 7 --speed 4 --url http://localhost:4310
 *
 * --save       runs the saved universe instead of a throwaway one, and saves it. Back it up first.
 *              Should the app itself be opened meanwhile (--yield, http://localhost:4300), this
 *              steps aside until it is closed again: two worlds must never write to one save.
 * --serve DIR  starts the server of that build, on the port of --url
 * --unseen     draws nothing: only the simulation runs, which is quick and easy on the machine
 * --sim-hours  stop after this much universe time instead of --hours of real time
 *
 * --dumps DIR  keeps the browser's crash dumps, in DIR/Crashpad/reports
 *
 * --trace  keeps a rolling trace of the browser, and writes it out (trace-N.json, at most 6) after a hitch
 *
 * Output (tools/reports/soak/):
 *   samples.jsonl   one health sample a minute, with frame times and hitches (frames over 70 ms)
 *   errors.jsonl    each distinct error or anomaly, once, with a stack
 *   status.json     latest sample plus totals, rewritten every minute
 *   life.json       for each start: what people spent their time on, who got stuck where, and the
 *                   counters the balance tool uses
 *
 * The browser restarts itself if the page crashes or the GPU context is lost.
 * Every few minutes the camera mode, focus and speed are changed, to exercise more code.
 */
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const args = parseArgs(process.argv.slice(2));
const url = String(args.url ?? 'http://localhost:4000').replace(/\/$/, '');
const speed = Number(args.speed ?? 2);
const simLimit = args['sim-hours'] ? Number(args['sim-hours']) * 3600 : Infinity;
const yieldTo = args.save ? String(args.yield ?? 'http://localhost:4300') : null;
const outDir = args.out ?? join(dirname(fileURLToPath(import.meta.url)), 'reports', 'soak');
const browserPath =
  args.browser ??
  ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) =>
    existsSync(p),
  );
mkdirSync(outDir, { recursive: true });
const stateFile = join(outDir, 'state.json');
const samplesFile = join(outDir, 'samples.jsonl');
const errorsFile = join(outDir, 'errors.jsonl');
const statusFile = join(outDir, 'status.json');
const lifeFile = join(outDir, 'life.json');

let state;
if (args.resume && existsSync(stateFile)) {
  state = JSON.parse(readFileSync(stateFile, 'utf8'));
  state.segments++;
} else {
  const hours = Number(args.hours ?? (simLimit < Infinity ? (simLimit / 3600 / speed) * 3 : 5));
  state = { startedAt: Date.now(), deadline: Date.now() + hours * 3600_000, segments: 1, restarts: 0, simTotal: 0 };
  for (const f of [samplesFile, errorsFile]) writeFileSync(f, '');
  writeFileSync(lifeFile, '[]');
}
writeFileSync(stateFile, JSON.stringify(state, null, 2));

const seen = new Set();
if (existsSync(errorsFile)) {
  for (const line of readFileSync(errorsFile, 'utf8').split('\n').filter(Boolean)) seen.add(JSON.parse(line).key);
}
const logError = (kind, message, extra = {}) => {
  const key = `${kind}:${String(message).slice(0, 200)}`;
  if (seen.has(key)) return;
  seen.add(key);
  const rec = { at: new Date().toISOString(), segment: state.segments, kind, key, message, ...extra };
  appendFileSync(errorsFile, JSON.stringify(rec) + '\n');
  console.log(`\n[${rec.at}] ${kind}: ${String(message).slice(0, 300)}`);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Hooks installed before the app loads: keep every error with its stack.
const hooks = () => {
  window.__soakErrors = [];
  const push = (source, e) => {
    const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : JSON.stringify(e);
    window.__soakErrors.push({ source, message: msg, stack: e instanceof Error ? e.stack : undefined });
  };
  const orig = console.error.bind(console);
  console.error = (...a) => {
    const err = a.find((x) => x instanceof Error);
    const text = a.filter((x) => typeof x === 'string').join(' ');
    push('console.error', err ? Object.assign(new Error(`${text} ${err.message}`.trim()), { stack: err.stack }) : text || a);
    orig(...a);
  };
  window.addEventListener('error', (e) => push('window.onerror', e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => push('unhandledrejection', e.reason));
  document.addEventListener(
    'webglcontextlost',
    () => push('webgl', 'WebGL context lost'),
    true,
  );
};

// One health sample, taken inside the page.
const sampleFn = () => {
  const ctx = window.__aether;
  const sim = ctx.sim;
  const r = window.__aetherRenderer;
  const errs = window.__soakErrors.splice(0);
  const times = window.__soakTimes.splice(0).sort((a, b) => a - b);
  const frame = (k) => Math.round((times[Math.floor(times.length * k)] ?? 0) * 10) / 10;
  let objects = 0;
  ctx.scene.traverse(() => objects++);
  const bad = [];
  const far = [];
  const hidden = [];
  const indoors = [];
  const hiddenInfo = {};
  for (const a of sim.actors) {
    const p = a.pos;
    if (![p.x, p.y, p.z, a.hp, a.vel.x, a.vel.y, a.vel.z].every(Number.isFinite)) bad.push(`${a.name}#${a.id}`);
    if (a.alive && !a.hidden && !a.airborne && !a.held && a.realm) {
      const d = Math.hypot(p.x - a.realm.center.x, p.z - a.realm.center.z);
      if (d > a.realm.radius * 1.5 || Math.abs(p.y - a.realm.center.y) > 200) far.push(`${a.name}#${a.id}`);
    }
    // People inside a building are hidden too; only a bridge crossing counts as transit.
    if (a.hidden && a.alive) (a.inTransit === false ? indoors : hidden).push(a.id);
    if (a.hidden && a.alive && a.inTransit !== false)
      hiddenInfo[a.id] = { name: a.name, type: a.constructor?.name, kind: a.kind, state: a.state, u: a.transit ? Math.round(a.transit.u * 100) / 100 : null, activity: a.activity ?? null };
  }
  const people = sim.people;
  const alive = people.filter((p) => p.alive).length;
  const byRealm = {};
  for (const p of people) byRealm[p.realm.def.id] = (byRealm[p.realm.def.id] ?? 0) + 1;
  // Rifts whose spawn is not yet all defeated, oldest first.
  const uncleared = (sim.rifts.history ?? []).map((r) => ({
    realm: r.realm.def.id,
    age: Math.round(sim.time - r.log.opened),
    left: r.spawned.filter((h) => h.alive).map((h) => ({
      kind: h.kind, state: h.state, held: h.held, hidden: h.hidden, airborne: h.airborne,
      distCenter: Math.round(r.realm.distToCenter(h.pos)), y: Math.round(h.pos.y - r.realm.center.y),
    })),
  }));
  // The society: tribe stores, hunger, packs and nests.
  const soc = sim.society;
  const society = soc
    ? {
        stats: JSON.parse(JSON.stringify(soc.stats)),
        tribes: Object.fromEntries(soc.tribes.map((t) => [t.realm.def.id, { store: Object.values(t.store).map((v) => Math.round(v)), arms: t.arms, towers: t.towers.length }])),
        packs: soc.packs.length,
        nests: sim.hollow.filter((h) => h.alive && h.kind === 'nest').length,
        starvingNow: people.filter((p) => p.alive && p.hunger >= 1).length,
        starvers: people
          .filter((p) => p.alive && p.hunger >= 1)
          .slice(0, 6)
          .map((p) => ({ id: p.id, kind: p.kind, state: p.state, act: p.activity, realm: p.realm.def.id, home: p.home.def.id, hidden: p.hidden, carry: !!p.carry, hp: Math.round(p.hp), food: Math.round(soc.tribeOf(p.realm.isWilds ? p.home : p.realm).store.food) })),
        carrying: people.filter((p) => p.carry).length,
        banded: people.filter((p) => p.band).length,
        badStore: soc.tribes.filter((t) => !Object.values(t.store).every((v) => Number.isFinite(v) && v >= 0)).map((t) => t.realm.def.id),
      }
    : null;
  return {
    uncleared,
    society,
    simTime: sim.time,
    frames: window.__soakFrames,
    ms: { p50: frame(0.5), p95: frame(0.95), p99: frame(0.99), worst: Math.round(times.at(-1) ?? 0) },
    hitches: window.__soakHitches.splice(0),
    people: people.length,
    alive,
    hollow: sim.hollow.length,
    minions: sim.minions.length,
    actors: sim.actors.length,
    rifts: sim.rifts.list.length,
    riftsOpened: sim.rifts.opened,
    defeated: sim.defeated,
    duels: sim.activeDuels(),
    projectiles: ctx.projectiles.list.length,
    fx: ctx.fx.list?.length ?? null,
    glow: ctx.glow.count,
    smoke: ctx.smoke.count,
    objects,
    sceneChildren: ctx.scene.children.length,
    geometries: r.info.memory.geometries,
    textures: r.info.memory.textures,
    programs: r.info.programs?.length ?? null,
    domNodes: document.getElementsByTagName('*').length,
    timers: sim.timers?.length ?? null,
    hotspots: sim.hotspots.length,
    events: sim.events.length,
    nan: bad.slice(0, 10),
    nanCount: bad.length,
    far: far.slice(0, 10),
    farCount: far.length,
    hidden,
    hiddenInfo,
    indoors,
    byRealm,
    kills: { ...sim.stats.hollowKills },
    deaths: JSON.parse(JSON.stringify(sim.stats.deaths)),
    speed: window.__soakSpeed,
    errs,
  };
};

// A random camera / speed change, to exercise director, free cam, follow and focus code.
const chaos = async (page, realms) => {
  const roll = Math.random();
  await page.evaluate(
    (roll, realms, base) => {
      const h = window.__aetherHandle;
      const ctx = window.__aether;
      if (roll < 0.25) h.setMode('director');
      else if (roll < 0.45) {
        h.setMode('free');
        const r = ctx.sim.realms[Math.floor(Math.random() * ctx.sim.realms.length)];
        ctx.camera.position.set(r.center.x + (Math.random() - 0.5) * 120, r.center.y + 15 + Math.random() * 80, r.center.z + (Math.random() - 0.5) * 120);
        ctx.camera.lookAt(r.center);
      } else if (roll < 0.65) h.focusRealm(realms[Math.floor(Math.random() * realms.length)]);
      else if (roll < 0.8) h.followNext();
      else if (roll < 0.9) {
        const s = [0, 1, 4][Math.floor(Math.random() * 3)];
        h.setSpeed(s);
        window.__soakSpeed = s;
        setTimeout(() => {
          h.setSpeed(base);
          window.__soakSpeed = base;
        }, 20000);
      } else h.setMode('director');
    },
    roll,
    realms,
    speed,
  );
};

// Looks at everyone once a second, inside the page: how they spend their time, and who is going nowhere.
const watchLife = () => {
  const life = (window.__life = { states: {}, activities: {}, stuck: {}, looks: 0 });
  const seen = new Map();
  const going = /^(Going|Heading|Walking|Bringing|Hauling|Riding|Running|Roaming|Carrying|Fetching|Travelling|Marching|Falling back|Fleeing|Calling)/;
  const sim = window.__aether.sim;
  const names = new RegExp([...new Set(sim.people.flatMap((p) => p.name.split(' ')))].filter((n) => n.length > 2).join('|'), 'g');
  let last = sim.time;
  setInterval(() => {
    const dt = sim.time - last;
    last = sim.time;
    if (dt <= 0) return;
    life.looks++;
    for (const p of sim.people) {
      if (!p.alive) continue;
      const s = (life.states[p.kind] ??= {});
      s[p.state] = (s[p.state] ?? 0) + dt;
      const act = String(p.activity ?? '').replace(names, 'X').replace(/\d+/g, '#');
      const a = (life.activities[p.kind] ??= {});
      a[act] = (a[act] ?? 0) + dt;
      const was = seen.get(p.id);
      const moved = !was || Math.hypot(p.pos.x - was.x, p.pos.z - was.z) > 1.5;
      if (moved || p.hidden || p.held || !going.test(p.activity ?? '')) {
        seen.set(p.id, { x: p.pos.x, z: p.pos.z, t: sim.time, told: false });
      } else if (!was.told && sim.time - was.t > 45) {
        was.told = true;
        const k = `${p.kind} ${p.state}: ${act}`;
        const e = (life.stuck[k] ??= { times: 0, where: [] });
        e.times++;
        if (e.where.length < 8) e.where.push({ realm: p.realm.def.id, x: +(p.pos.x - p.realm.center.x).toFixed(1), z: +(p.pos.z - p.realm.center.z).toFixed(1), name: p.name, at: Math.round(sim.time) });
      }
    }
  }, 1000);
};
const readLife = () => {
  const sim = window.__aether.sim;
  const m = sim.minds;
  return JSON.parse(JSON.stringify({ simTime: sim.time, ...window.__life, stats: sim.stats, wielders: sim.people.filter((p) => p.discipline).map((p) => p.discipline.id), lessons: m?.lessons ?? null }));
};

/** The last minute or so of what the browser was at, always being written over. */
const TRACE = {
  transferMode: 'ReturnAsStream',
  traceConfig: {
    recordMode: 'recordContinuously',
    traceBufferSizeInKb: 90_000,
    includedCategories: ['devtools.timeline', 'v8.gc', 'gpu', '__metadata'],
    excludedCategories: ['*'],
  },
};
let tracer = null;
let traces = 0;
const startTrace = async (page) => {
  tracer = await page.createCDPSession();
  await tracer.send('Tracing.start', TRACE);
};
const keepTrace = async (page, hitches) => {
  if (traces >= 6) return;
  try {
    const whole = new Promise((done) => tracer.once('Tracing.tracingComplete', done));
    await tracer.send('Tracing.end');
    const { stream } = await whole;
    const parts = [];
    for (let end = false; !end; ) {
      const part = await tracer.send('IO.read', { handle: stream });
      parts.push(Buffer.from(part.data, part.base64Encoded ? 'base64' : 'utf8'));
      end = part.eof;
    }
    await tracer.send('IO.close', { handle: stream });
    writeFileSync(join(outDir, `trace-${++traces}.json`), Buffer.concat(parts));
    writeFileSync(join(outDir, `trace-${traces}.hitches.json`), JSON.stringify(hitches, null, 1));
    await tracer.send('Tracing.start', TRACE);
  } catch (e) {
    logError('harness', `No trace: ${e.message}`);
  }
};

const up = (u) => fetch(u, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false);
let server = null;
const serve = async () => {
  if (!args.serve) return;
  server = spawn(process.execPath, [join(String(args.serve), 'server', 'server.mjs')], { env: { ...process.env, PORT: new URL(url).port, NG_ALLOWED_HOSTS: 'localhost' }, stdio: 'ignore' });
  for (let i = 0; i < 40 && !(await up(url)); i++) await sleep(250);
};
const stopServer = async () => {
  if (!server) return;
  const gone = new Promise((r) => server.once('exit', r));
  server.kill();
  await gone;
  server = null;
};
/** Wait while the app is open. The server is started afresh afterwards, as it keeps the save in memory. */
const stepAside = async () => {
  if (!yieldTo || !(await up(yieldTo))) return false;
  console.log('\nThe app is open: stepping aside until it is closed.');
  // Covering the world saves it.
  await session?.page.evaluate(() => window.__aetherHandle.setCovered(true)).catch(() => {});
  await sleep(session ? 700 : 0);
  await browser?.close().catch(() => {});
  await stopServer();
  while (await up(yieldTo)) await sleep(5000);
  await sleep(2000);
  return true;
};

let browser = null;
let session = null;
/** What the page was up to, every five seconds, to tell what led up to a crash. */
const trail = [];
const breadcrumb = async () => {
  try {
    trail.push(
      await session.page.evaluate(() => {
        const { sim, camera, projectiles, fx, glow } = window.__aether;
        const near = sim.realms.reduce((a, b) => (camera.position.distanceTo(b.center) < camera.position.distanceTo(a.center) ? b : a));
        const info = window.__aetherRenderer.info;
        return {
          at: new Date().toISOString().slice(11, 19), sim: Math.round(sim.time), realm: near.def.id, cam: camera.position.toArray().map(Math.round),
          frames: window.__soakFrames, heap: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1048576), geo: info.memory.geometries, tex: info.memory.textures,
          programs: info.programs?.length, shots: projectiles.list.length, fx: fx.list?.length, glow: glow.count, hollow: sim.hollow.length, last: sim.events.at(-1)?.text ?? null,
        };
      }),
    );
    if (trail.length > 60) trail.shift();
  } catch {
    // A page that cannot answer is reported by the sample.
  }
};
const launch = async () => {
  await stepAside();
  if (!server) await serve();
  browser = await puppeteer.launch({
    executablePath: browserPath,
    headless: !args.show,
    defaultViewport: { width: 1600, height: 900 },
    protocolTimeout: 120_000,
    ...(args.dumps && { userDataDir: String(args.dumps), ignoreDefaultArgs: ['--disable-breakpad', '--disable-crash-reporter'] }),
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', ...(args.dumps ? ['--enable-crash-reporter'] : [])],
  });
  const page = await browser.newPage();
  let crashed = false;
  // Why a page died, which the 'error' event below does not say.
  const devtools = await browser.target().createCDPSession();
  devtools.on('Target.targetCrashed', (e) => logError('crash code', `${new Date().toISOString().slice(11, 19)} ${e.status} ${e.errorCode}`, { trail: trail.slice(-24) }));
  await devtools.send('Target.setDiscoverTargets', { discover: true });
  page.on('pageerror', (e) => logError('pageerror', e.message, { stack: e.stack }));
  page.on('error', (e) => {
    crashed = true;
    logError('crash', e.message);
  });
  await page.evaluateOnNewDocument(hooks);
  await page.goto(`${url}/?demo${args.save ? '' : '&fresh'}`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.waitForFunction(() => window.__aetherHandle && window.__aether?.sim?.people?.length && window.__aetherRenderer, {
    timeout: 180_000,
  });
  await page.evaluate((s) => {
    window.__aetherHandle.setSpeed(s);
    window.__soakSpeed = s;
    window.__soakFrames = 0;
    // How long every frame took, and what the camera was at when one took far too long.
    window.__soakTimes = [];
    window.__soakHitches = [];
    let was = performance.now();
    // Where the time of a slow frame went: the world's own thinking, the drawing, and jumps of the camera.
    const spent = { think: 0, draw: 0 };
    const timed = (on, name, as) => {
      const run = on[name];
      on[name] = function (...a) {
        const t = performance.now();
        try {
          return run.apply(this, a);
        } finally {
          spent[as] += performance.now() - t;
        }
      };
    };
    timed(window.__aether.sim, 'update', 'think');
    timed(window.__aetherPost, 'render', 'draw');
    // Was the page busy, or was the whole computer held up? A worker with nothing to do counts along.
    const busy = [];
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) busy.push([e.startTime, e.duration, (e.scripts ?? []).map((x) => `${Math.round(x.duration)} ${x.invoker} ${x.sourceFunctionName}`)]);
      busy.splice(0, busy.length - 30);
    }).observe({ type: 'long-animation-frame' });
    let pauses = [];
    const beat = new Worker(URL.createObjectURL(new Blob(['let w = Date.now(); setInterval(() => { const n = Date.now(); if (n - w > 45) postMessage([w, n - w]); w = n; }, 10);'])));
    beat.onmessage = (e) => (pauses = [...pauses.slice(-20), e.data]);
    const stood = window.__aether.camera.position.clone();
    const info = window.__aetherRenderer.info;
    let held = { ...info.memory, programs: info.programs.length };
    const tick = (now) => {
      window.__soakFrames++;
      const ms = now - was;
      was = now;
      const { think, draw } = spent;
      spent.think = spent.draw = 0;
      const jump = Math.round(stood.distanceTo(window.__aether.camera.position));
      stood.copy(window.__aether.camera.position);
      const holds = { ...info.memory, programs: info.programs.length };
      const fresh = Object.fromEntries(Object.keys(holds).map((k) => [k, holds[k] - held[k]]));
      held = holds;
      window.__soakTimes.push(ms);
      if (ms > 70 && window.__soakHitches.length < 40) {
        const { sim, camera } = window.__aether;
        const near = sim.realms.reduce((a, b) => (camera.position.distanceTo(b.center) < camera.position.distanceTo(a.center) ? b : a));
        const hitch = { ms: Math.round(ms), sim: Math.round(sim.time), realm: near.def.id, think: Math.round(think), draw: Math.round(draw), jump, fresh, last: sim.events.at(-1)?.text ?? null };
        window.__soakHitches.push(hitch);
        const [from, wall] = [now - ms, Date.now()];
        setTimeout(() => {
          hitch.busy = busy.filter(([t, d]) => t + d > from && t < now + 20).map(([, d, by]) => [Math.round(d), ...by]);
          hitch.held = pauses.filter(([t, d]) => t + d > wall - ms - 30 && t < wall + 30).map(([, d]) => d);
        }, 700);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, speed);
  if (args.save && !(await page.evaluate(() => window.__aetherHandle.saving))) throw new Error('The save could not be read; not running over it.');
  await page.evaluate(watchLife);
  if (args.trace) await startTrace(page);
  if (args.unseen) await page.evaluate(() => window.__aetherHandle.setCovered(true));
  const simStart = await page.evaluate(() => window.__aether.sim.time);
  state.launches = (state.launches ?? 0) + 1;
  const realms = await page.evaluate(() => window.__aether.sim.realms.map((r) => r.def.id));
  return { page, realms, simStart, isCrashed: () => crashed };
};

console.log(`Aetherfall soak: until ${new Date(state.deadline).toLocaleString()} at ${speed}× (${url}), segment ${state.segments}`);
session = await launch();
let last = null;
let lastAt = Date.now();
let nextChaos = Date.now() + 3 * 60_000;
let segmentSimBase = state.simTotal;
let segmentSimStart = session.simStart;
let lowFps = 0;
let stall = 0;
const hiddenSince = new Map();
const indoorsSince = new Map();

const restart = async () => {
  session = await launch();
  segmentSimBase = state.simTotal;
  segmentSimStart = session.simStart;
  last = null;
  hiddenSince.clear();
  indoorsSince.clear();
};

while (Date.now() < state.deadline && state.simTotal < simLimit) {
  let aside = false;
  for (let i = 0; i < 12 && !aside; i++) {
    await sleep(5000);
    if (session.isCrashed()) break;
    await breadcrumb();
    aside = await stepAside();
  }
  if (aside) {
    await restart();
    continue;
  }
  let s;
  try {
    if (session.isCrashed()) throw new Error('page crashed');
    s = await session.page.evaluate(sampleFn);
    const lives = JSON.parse(readFileSync(lifeFile, 'utf8'));
    lives[state.launches - 1] = await session.page.evaluate(readLife);
    writeFileSync(lifeFile, JSON.stringify(lives));
    const m = await session.page.metrics();
    s.heapMB = Math.round(m.JSHeapUsedSize / 1048576);
  } catch (e) {
    logError('harness', `Sample failed, restarting the browser: ${e.message}`);
    state.restarts++;
    try {
      await browser.close();
    } catch {}
    await restart();
    continue;
  }
  if (args.trace && s.hitches.length && last) await keepTrace(session.page, s.hitches);
  const now = Date.now();
  const fps = last ? ((s.frames - last.frames) * 1000) / (now - lastAt) : null;
  for (const e of s.errs) logError(e.source, e.message, { stack: e.stack, simTime: s.simTime });
  delete s.errs;

  // Anomalies.
  if (s.nanCount) logError('anomaly', `Non-finite position or hp: ${s.nan.join(', ')}`, { simTime: s.simTime });
  if (s.farCount) logError('anomaly', `Actors far outside their realm: ${s.far.join(', ')}`, { simTime: s.simTime });
  // A long journey is several crossings, often one straight after another: each is timed for itself.
  // Someone who is less far along than a minute ago has been there and set out again.
  for (const id of s.hidden) {
    const { activity: leg = '', u = 0 } = s.hiddenInfo?.[id] ?? {};
    const before = hiddenSince.get(id);
    if (before?.leg === leg && u >= before.u) before.u = u;
    else hiddenSince.set(id, { leg, u, t: s.simTime });
  }
  for (const [id, { t }] of hiddenSince) {
    if (!s.hidden.includes(id)) hiddenSince.delete(id);
    else if (s.simTime - t > 300) logError('anomaly', `Actor #${id} has been in transit (hidden) for over 5 sim minutes`, { simTime: s.simTime, info: s.hiddenInfo?.[id] });
  }
  // Residents sleep and shelter indoors, and are only looked in on once a minute: they may well
  // have been out in between. Only a much longer stay is suspicious.
  for (const id of s.indoors ?? []) if (!indoorsSince.has(id)) indoorsSince.set(id, s.simTime);
  for (const [id, t] of indoorsSince) {
    if (!(s.indoors ?? []).includes(id)) indoorsSince.delete(id);
    else if (s.simTime - t > 3600) logError('anomaly', `Actor #${id} has been indoors for over 60 sim minutes`, { simTime: s.simTime });
  }
  if (last && s.speed > 0 && last.speed > 0 && s.simTime - last.simTime < 1) {
    if (++stall >= 2) logError('anomaly', 'Simulation clock is not advancing', { simTime: s.simTime });
  } else stall = 0;
  if (fps != null && fps < 20) {
    if (++lowFps >= 3) logError('anomaly', `Frame rate under 20 fps for 3 minutes (${Math.round(fps)})`, { simTime: s.simTime });
  } else lowFps = 0;
  for (const r of s.uncleared) {
    if (r.age > 600) logError('anomaly', `A rift in ${r.realm} has not been cleared after 10 sim minutes`, { simTime: s.simTime, left: r.left });
  }
  if (s.society) {
    if (s.society.badStore.length) logError('anomaly', `Tribe store is not finite or negative: ${s.society.badStore.join(', ')}`, { simTime: s.simTime });
    if (s.society.starvingNow > s.alive * 0.3) logError('anomaly', `Over 30% of people are starving (${s.society.starvingNow})`, { simTime: s.simTime });
    if (s.society.nests > 3) logError('anomaly', `Too many nests (${s.society.nests})`, { simTime: s.simTime });
  }
  if (s.alive < s.people * 0.5) logError('anomaly', `Over half of all people are dead (${s.alive}/${s.people})`, { simTime: s.simTime });

  state.simTotal = segmentSimBase + (s.simTime - segmentSimStart);
  const sample = { at: new Date(now).toISOString(), segment: state.segments, fps: fps == null ? null : Math.round(fps), ...s };
  delete sample.hidden;
  appendFileSync(samplesFile, JSON.stringify(sample) + '\n');
  writeFileSync(stateFile, JSON.stringify(state, null, 2));
  writeFileSync(
    statusFile,
    JSON.stringify(
      {
        elapsedMin: Math.round((now - state.startedAt) / 60000),
        remainingMin: Math.round((state.deadline - now) / 60000),
        simHoursThisSegment: +(s.simTime / 3600).toFixed(2),
        simHoursTotal: +(state.simTotal / 3600).toFixed(2),
        restarts: state.restarts,
        distinctErrors: seen.size,
        last: sample,
      },
      null,
      2,
    ),
  );
  process.stdout.write(
    `\r  ${sample.at.slice(11, 19)}  sim ${(s.simTime / 3600).toFixed(2)}h  ${sample.fps ?? '–'} fps  people ${s.alive}/${s.people}  hollow ${s.hollow}  objects ${s.objects}  geo ${s.geometries}  heap ${s.heapMB}MB  errors ${seen.size}   `,
  );
  last = s;
  lastAt = now;

  if (!args.unseen && now > nextChaos) {
    nextChaos = now + (2 + Math.random() * 4) * 60_000;
    try {
      await chaos(session.page, session.realms);
    } catch (e) {
      logError('harness', `Chaos step failed: ${e.message}`);
    }
  }
}

console.log(`\nSoak finished: ${(state.simTotal / 3600).toFixed(2)} sim hours, ${seen.size} distinct errors, ${state.restarts} restarts.`);
if (args.save) {
  await session.page.evaluate(() => window.__aetherHandle.setCovered(true));
  await sleep(1500);
}
await browser.close();
await stopServer();
process.exit(0);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[a.slice(2)] = true;
    else out[a.slice(2)] = argv[++i];
  }
  return out;
}
