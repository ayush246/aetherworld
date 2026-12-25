#!/usr/bin/env node
/**
 * Aetherfall duel lab: stages many 1v1 spars between every pair of disciplines in a throwaway
 * universe (?demo&fresh, rifts switched off) and prints a win matrix. Much faster than waiting
 * for spars to happen naturally in a balance run.
 *
 *   npm run duels -- --url http://localhost:4000 --rounds 6
 */
import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) args[a.slice(2)] = process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] === undefined ? true : process.argv[++i];
}
const url = String(args.url ?? 'http://localhost:4200').replace(/\/$/, '');
const rounds = Number(args.rounds ?? 6);
const concurrent = Number(args.concurrent ?? 8);
const browserPath =
  args.browser ??
  ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) =>
    existsSync(p),
  );

const browser = await puppeteer.launch({
  executablePath: browserPath,
  headless: !args.show,
  defaultViewport: { width: 1280, height: 720 },
  protocolTimeout: 600_000,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'],
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(`${url}/?demo&fresh`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
await page.waitForFunction(() => window.__aetherHandle && window.__aether?.sim?.people?.length, { timeout: 180_000 });

await page.evaluate(
  (rounds, concurrent) => {
   window.__duelLab = { status: 'starting' };
   (async () => {
    const ctx = window.__aether;
    const sim = ctx.sim;
    const h = window.__aetherHandle;
    // Quiet universe: no rifts, no Hollow, sky camera (cheap to render).
    sim.rifts.timer = 1e9;
    for (const x of [...sim.hollow]) sim.kill(x, null, true);
    h.setMode('free');
    ctx.camera.position.set(0, 3000, 0);
    ctx.camera.lookAt(0, 4000, 1);
    h.setSpeed(4);

    const discs = [...new Set(sim.people.filter((p) => p.discipline).map((p) => p.discipline.id))].sort();
    // Per-ability detail: casts and damage dealt during spars.
    const detail = {}; // disc -> { time, abilities: { name: { casts, dmg } } }
    let current = null; // ability being cast, so its immediate damage is attributed
    for (const D of new Set(sim.people.filter((p) => p.discipline).map((p) => p.discipline))) {
      detail[D.id] = { time: 0, dmg: 0, abilities: {} };
      for (const ab of D.abilities) {
        const orig = ab.cast;
        detail[D.id].abilities[ab.name] = { casts: 0 };
        ab.cast = function (ctx, c, t, at) {
          const ok = orig.call(this, ctx, c, t, at);
          if (ok && c.duelWith) detail[D.id].abilities[ab.name].casts++;
          return ok;
        };
      }
    }
    const origHurt = sim.hurt.bind(sim);
    sim.hurt = (target, amount, src, o) => {
      if (src && src.duelWith === target && target.duelWith === src && src.discipline && amount > 0 && target.invuln <= 0) {
        detail[src.discipline.id].dmg += amount;
      }
      return origHurt(target, amount, src, o);
    };
    void current;
    const pairs = [];
    for (let r = 0; r < rounds; r++)
      for (let i = 0; i < discs.length; i++) for (let j = i + 1; j < discs.length; j++) pairs.push([discs[i], discs[j]]);
    // Shuffle so concurrency doesn't cluster one discipline.
    for (let i = pairs.length - 1; i > 0; i--) {
      const k = Math.floor(Math.random() * (i + 1));
      [pairs[i], pairs[k]] = [pairs[k], pairs[i]];
    }
    const win = {};
    const games = {};
    const durations = [];
    let timeouts = 0;
    const active = new Map(); // a -> {b, start, da, db}
    const origEnd = sim.endDuel.bind(sim);
    sim.endDuel = (a, b, winner) => {
      const rec = active.get(a) ?? active.get(b);
      if (rec && winner) {
        const wd = winner.discipline.id;
        win[wd] = win[wd] ?? {};
        const ld = (winner === a ? b : a).discipline.id;
        win[wd][ld] = (win[wd][ld] ?? 0) + 1;
        durations.push(sim.time - rec.start);
      }
      if (rec) {
        detail[rec.da].time += sim.time - rec.start;
        detail[rec.db].time += sim.time - rec.start;
      }
      if (rec) {
        active.delete(rec.a);
        busySpots.delete(rec.spot);
        rec.done = true;
      }
      return origEnd(a, b, winner);
    };
    const free = (d, used) =>
      sim.people.find(
        (p) => p.kind === 'wielder' && p.discipline?.id === d && p.alive && !p.hidden && !p.duelWith && p.state !== 'gate' && !used.has(p),
      );
    const spots = sim.realms.flatMap((r) => [0, 1, 2].map((k) => ({ r, ang: (k / 3) * Math.PI * 2 })));
    const busySpots = new Set();
    const place = (p, r, x, z) => {
      p.realm = r;
      p.pos.set(x, r.height(x, z), z);
      p.vel.set(0, 0, 0);
      p.airborne = false;
      p.hp = p.maxHp;
      p.energy = p.maxEnergy;
      p.cd.fill(0);
      p.shield = 0;
      p.armor = 0;
      p.burn = 0;
      p.slow = 0;
      p.stun = 0;
    };
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    let next = 0;
    const startedAt = performance.now();
    while (next < pairs.length || active.size) {
      // Time out long spars.
      for (const rec of [...active.values()]) {
        if (sim.time - rec.start > 150) {
          timeouts++;
          (games.timeouts ??= []).push(`${rec.da}-${rec.db}`);
          origEnd(rec.a, rec.b, null);
          active.delete(rec.a);
          busySpots.delete(rec.spot);
        } else if (rec.done) busySpots.delete(rec.spot);
      }
      for (const [k, rec] of active) if (rec.done) active.delete(k);
      while (next < pairs.length && active.size < concurrent) {
        const spot = spots.find((s) => !busySpots.has(s));
        if (!spot) break;
        const [da, db] = pairs[next];
        const used = new Set([...active.values()].flatMap((r) => [r.a, r.b]));
        const a = free(da, used);
        const b = free(db, used);
        if (!a || !b) break;
        next++;
        const r = spot.r;
        const rad = r.walkRadius * 0.5;
        const cx = r.center.x + Math.cos(spot.ang) * rad;
        const cz = r.center.z + Math.sin(spot.ang) * rad;
        // Start 10 m apart, roughly where a natural spar begins.
        place(a, r, cx - 5, cz);
        place(b, r, cx + 5, cz);
        a.nextSpar = 0;
        b.nextSpar = 0;
        sim.startDuel(a, b);
        const rec = { a, b, da, db, start: sim.time, spot, done: false };
        active.set(a, rec);
        busySpots.add(spot);
        games[`${da}|${db}`] = (games[`${da}|${db}`] ?? 0) + 1;
      }
      window.__duelLab.status = `started ${next}/${pairs.length}, active ${active.size}, decided ${durations.length}, timeouts ${timeouts}, sim ${Math.round(sim.time)}s`;
      await sleep(250);
      if (performance.now() - startedAt > 40 * 60_000) break;
    }
    durations.sort((x, y) => x - y);
    window.__duelLab.result = { discs, win, detail, timeouts, timeoutPairs: games.timeouts ?? [], medianDuration: durations[Math.floor(durations.length / 2)] ?? null, n: durations.length };
   })().catch((e) => (window.__duelLab.error = String(e.stack ?? e)));
  },
  rounds,
  concurrent,
);
let result;
for (;;) {
  await new Promise((r) => setTimeout(r, 5000));
  const s = await page.evaluate(() => window.__duelLab);
  if (s.error) throw new Error(s.error);
  if (s.result) {
    result = s.result;
    break;
  }
  process.stdout.write(`\r  ${s.status}      `);
}
console.log();

const { discs, win } = result;
const rate = {};
const table = {};
for (const a of discs) {
  let w = 0;
  let n = 0;
  const row = {};
  for (const b of discs) {
    if (a === b) {
      row[b] = '·';
      continue;
    }
    const ab = win[a]?.[b] ?? 0;
    const ba = win[b]?.[a] ?? 0;
    w += ab;
    n += ab + ba;
    row[b] = ab + ba ? `${ab}-${ba}` : '–';
  }
  rate[a] = n ? w / n : null;
  table[a] = { 'win %': rate[a] == null ? '–' : `${Math.round(rate[a] * 100)}%`, ...row };
}
console.log(`Duel lab: ${result.n} decided spars, ${result.timeouts} timeouts, median ${Math.round(result.medianDuration ?? 0)}s`);
console.table(table);
if (args.detail) {
  console.log('Per discipline, per minute of sparring: raw damage dealt and casts of each ability');
  console.table(
    Object.fromEntries(
      discs.map((d) => {
        const x = result.detail[d];
        const min = Math.max(1e-6, x.time / 60);
        return [d, { 'dmg/min': Math.round(x.dmg / min), ...Object.fromEntries(Object.entries(x.abilities).map(([k, v]) => [k, +(v.casts / min).toFixed(1)])) }];
      }),
    ),
  );
}
if (result.timeoutPairs.length) console.log('Timeouts:', result.timeoutPairs.join(', '));
if (errors.length) console.log('Page errors:', errors.slice(0, 5));
console.log('JSON ' + JSON.stringify({ rate, win, timeouts: result.timeouts }));
await browser.close();
