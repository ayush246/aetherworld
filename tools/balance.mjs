#!/usr/bin/env node
/**
 * Aetherfall balance report.
 *
 * Runs a throwaway universe (?demo&fresh, so your saved universe is untouched) in a
 * headless browser at high speed, then reports how each discipline performs, how long
 * rifts take to clear, how often people die, and the frame rate.
 *
 *   npm run balance                       # 10 sim minutes against http://localhost:4200
 *   npm run balance -- --minutes 30 --url http://localhost:4300
 *   npm run balance -- --show             # watch it in a visible window
 *
 * Needs the app running (npm start) and Edge or Chrome installed (or --browser <path>).
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const args = parseArgs(process.argv.slice(2));
const url = String(args.url ?? 'http://localhost:4200').replace(/\/$/, '');
const minutes = Number(args.minutes ?? 10);
const speed = Number(args.speed ?? 4);
const show = !!args.show;
const browserPath = args.browser ?? findBrowser();

if (!browserPath) {
  console.error('No Edge or Chrome found. Pass --browser "C:/path/to/chrome.exe" or set CHROME_PATH.');
  process.exit(1);
}

// Kill-share limits are multiples of a fair share (1 / number of disciplines).
const LIMITS = {
  killShareHigh: 1.75,
  killShareLow: 0.4,
  sparWinHigh: 0.65,
  sparWinLow: 0.35,
  minSpars: 6,
  riftMedianSec: 120,
  riftStuckSec: 240,
  fpsLow: 45,
};

const browser = await puppeteer.launch({
  executablePath: browserPath,
  headless: !show,
  defaultViewport: { width: 1280, height: 720 },
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});

let exitCode = 0;
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  console.log(`Aetherfall balance run: ${minutes} sim min at ${speed}× (${url})`);
  try {
    await page.goto(`${url}/?demo&fresh`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  } catch (e) {
    throw new Error(`Could not open ${url}. Is the app running (npm start)? ${e.message}`);
  }
  await page.waitForFunction(() => window.__aetherHandle && window.__aether?.sim?.people?.length, { timeout: 120000 });
  await page.evaluate((s) => {
    window.__aetherHandle.setSpeed(s);
    // Frame counter for fps sampling.
    window.__balanceFrames = 0;
    const tick = () => {
      window.__balanceFrames++;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, speed);

  const target = minutes * 60;
  const fpsSamples = [];
  const started = Date.now();
  let lastFrames = 0;
  let lastAt = Date.now();
  let simTime = 0;
  while (simTime < target) {
    await sleep(2000);
    const s = await page.evaluate(() => ({ t: window.__aether.sim.time, f: window.__balanceFrames }));
    const now = Date.now();
    fpsSamples.push(((s.f - lastFrames) * 1000) / (now - lastAt));
    lastFrames = s.f;
    lastAt = now;
    simTime = s.t;
    process.stdout.write(`\r  sim ${fmtTime(simTime)} / ${fmtTime(target)}  ·  ${Math.round(fpsSamples.at(-1))} fps  `);
    if (now - started > (target / speed) * 1000 * 4 + 120000) {
      console.log('\n  The run is far slower than expected; reporting what we have.');
      break;
    }
  }
  console.log('\n');

  const raw = await page.evaluate(() => {
    const sim = window.__aether.sim;
    const wielders = {};
    for (const p of sim.people) {
      if (p.kind === 'wielder' && p.discipline) wielders[p.discipline.id] = (wielders[p.discipline.id] ?? 0) + 1;
    }
    const names = {};
    for (const p of sim.people) if (p.discipline) names[p.discipline.id] = p.discipline.name;
    return {
      simTime: sim.time,
      stats: JSON.parse(JSON.stringify(sim.stats)),
      wielders,
      names,
      people: { wielders: sim.people.filter((p) => p.kind !== 'citizen').length, citizens: sim.people.filter((p) => p.kind === 'citizen').length },
      riftsOpened: sim.rifts.opened,
      defeated: sim.defeated,
    };
  });

  const report = analyse(raw, fpsSamples, errors);
  printReport(report);

  const outDir = join(dirname(fileURLToPath(import.meta.url)), 'reports');
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, `balance-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify({ url, minutes, speed, limits: LIMITS, ...report, raw }, null, 2));
  console.log(`\nFull report: ${file}`);
  if (errors.length) exitCode = 2;
} catch (e) {
  console.error(`\n${e.message}`);
  exitCode = 1;
} finally {
  await browser.close();
}
process.exit(exitCode);

// ------------------------------------------------------------------ analysis

function analyse(raw, fpsSamples, errors) {
  const st = raw.stats;
  const hours = raw.simTime / 3600;
  const discs = Object.keys(raw.names).sort();
  const perWielder = (rec, d) => (rec[d] ?? 0) / Math.max(1, raw.wielders[d] ?? 1);
  const killNorm = discs.reduce((a, d) => a + perWielder(st.hollowKills, d), 0) || 1;
  const dmgNorm = discs.reduce((a, d) => a + perWielder(st.damage, d), 0) || 1;

  const disciplines = discs.map((d) => {
    const sp = st.spars[d] ?? { wins: 0, losses: 0 };
    const n = sp.wins + sp.losses;
    return {
      id: d,
      name: raw.names[d],
      wielders: raw.wielders[d] ?? 0,
      hollowKills: st.hollowKills[d] ?? 0,
      killShare: perWielder(st.hollowKills, d) / killNorm,
      damageShare: perWielder(st.damage, d) / dmgNorm,
      spars: n,
      sparWinRate: n ? sp.wins / n : null,
      casts: st.casts[d] ?? 0,
      ultimates: st.ultimates[d] ?? 0,
    };
  });

  const clears = st.rifts.filter((r) => r.cleared != null).map((r) => r.cleared - r.opened).sort((a, b) => a - b);
  const stuck = st.rifts.filter((r) => r.cleared == null && raw.simTime - r.opened > LIMITS.riftStuckSec);
  const rifts = {
    opened: st.rifts.length,
    cleared: clears.length,
    active: st.rifts.length - clears.length,
    medianClearSec: clears.length ? clears[Math.floor(clears.length / 2)] : null,
    maxClearSec: clears.length ? clears.at(-1) : null,
    stuck: stuck.map((r) => ({ realm: r.realm, openFor: Math.round(raw.simTime - r.opened) })),
    byRealm: Object.fromEntries(
      [...new Set(st.rifts.map((r) => r.realm))].map((realm) => [realm, st.rifts.filter((r) => r.realm === realm).length]),
    ),
  };

  const deaths = Object.fromEntries(
    Object.entries(st.deaths).map(([kind, causes]) => {
      const total = Object.values(causes).reduce((a, b) => a + b, 0);
      return [kind, { total, perHour: hours ? total / hours : 0, causes }];
    }),
  );

  const steady = fpsSamples.slice(2); // skip warm-up
  const fps = steady.length
    ? { min: Math.min(...steady), avg: steady.reduce((a, b) => a + b, 0) / steady.length }
    : { min: null, avg: null };

  const warnings = [];
  const fair = 1 / Math.max(1, disciplines.length);
  for (const d of disciplines) {
    const hi = LIMITS.killShareHigh * fair;
    const lo = LIMITS.killShareLow * fair;
    if (d.killShare > hi) warnings.push(`${d.name} takes ${pct(d.killShare)} of Hollow kills per wielder (over ${pct(hi)}): consider toning it down.`);
    if (d.killShare < lo) warnings.push(`${d.name} takes only ${pct(d.killShare)} of Hollow kills per wielder (under ${pct(lo)}): it may be too weak.`);
    if (d.spars >= LIMITS.minSpars && d.sparWinRate > LIMITS.sparWinHigh) warnings.push(`${d.name} wins ${pct(d.sparWinRate)} of spars (${d.spars} fought).`);
    if (d.spars >= LIMITS.minSpars && d.sparWinRate < LIMITS.sparWinLow) warnings.push(`${d.name} wins only ${pct(d.sparWinRate)} of spars (${d.spars} fought).`);
    if (d.casts > 20 && d.ultimates === 0) warnings.push(`${d.name} never used its ultimate.`);
  }
  if (rifts.medianClearSec != null && rifts.medianClearSec > LIMITS.riftMedianSec) warnings.push(`Rifts take ${Math.round(rifts.medianClearSec)}s to clear at the median (over ${LIMITS.riftMedianSec}s).`);
  for (const s of rifts.stuck) warnings.push(`A rift in ${s.realm} has been open for ${s.openFor}s without being cleared.`);
  if (rifts.opened === 0 && raw.simTime > 120) warnings.push('No rifts opened at all.');
  if (fps.avg != null && fps.avg < LIMITS.fpsLow) warnings.push(`Average frame rate ${Math.round(fps.avg)} fps is under ${LIMITS.fpsLow}.`);
  if (errors.length) warnings.push(`${errors.length} page error(s), first: ${errors[0]}`);

  return { simTime: raw.simTime, disciplines, rifts, deaths, fps, errors: errors.slice(0, 20), warnings };
}

function printReport(r) {
  console.log(`Simulated ${fmtTime(r.simTime)} of universe time.\n`);
  console.log('Disciplines (kill and damage shares are per wielder)');
  console.table(
    Object.fromEntries(
      r.disciplines.map((d) => [
        d.name,
        {
          wielders: d.wielders,
          'hollow kills': d.hollowKills,
          'kill share': pct(d.killShare),
          'damage share': pct(d.damageShare),
          spars: d.spars,
          'spar win %': d.sparWinRate == null ? '–' : pct(d.sparWinRate),
          casts: d.casts,
          ultimates: d.ultimates,
        },
      ]),
    ),
  );
  console.log('Rifts');
  console.table({
    rifts: {
      opened: r.rifts.opened,
      cleared: r.rifts.cleared,
      active: r.rifts.active,
      'median clear': r.rifts.medianClearSec == null ? '–' : `${Math.round(r.rifts.medianClearSec)}s`,
      'slowest clear': r.rifts.maxClearSec == null ? '–' : `${Math.round(r.rifts.maxClearSec)}s`,
    },
  });
  console.log('Deaths');
  console.table(
    Object.fromEntries(
      Object.entries(r.deaths).map(([k, v]) => [k, { total: v.total, 'per sim hour': v.perHour.toFixed(1), ...v.causes }]),
    ),
  );
  console.log(`Frame rate: avg ${r.fps.avg == null ? '–' : Math.round(r.fps.avg)} fps, min ${r.fps.min == null ? '–' : Math.round(r.fps.min)} fps\n`);
  if (r.warnings.length) {
    console.log('Balance warnings');
    for (const w of r.warnings) console.log(`  ! ${w}`);
  } else {
    console.log('No balance warnings.');
  }
}

// ------------------------------------------------------------------ helpers

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true;
    else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

function findBrowser() {
  const env = process.env['CHROME_PATH'];
  const candidates = [
    env,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    process.env['LOCALAPPDATA'] && join(process.env['LOCALAPPDATA'], 'Google/Chrome/Application/chrome.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/microsoft-edge',
  ];
  return candidates.find((p) => p && existsSync(p)) ?? null;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function pct(x) {
  return x == null ? '–' : `${Math.round(x * 100)}%`;
}

function fmtTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}m ${String(s).padStart(2, '0')}s`;
}
