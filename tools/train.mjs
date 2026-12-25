#!/usr/bin/env node
/**
 * Aetherfall tactics trainer: evolves each discipline's TensorFlow.js combat network in a
 * throwaway universe (?demo&fresh&train) and saves the result to public/brains.json, which
 * the live universe loads at startup.
 *
 *   npm run train -- --url http://localhost:4400 --generations 30
 *   npm run train -- --resume --generations 10     continue from public/brains.json
 *   npm run train -- --eval 8                      only compare trained vs rule networks
 *
 *   npm run train -- --eval 21 --from a.json --against b.json    compare two sets of networks
 *     (either may be a brain file or a saved universe, whose fighters have learned from life)
 *
 *   npm run train -- --live 5000 --eval 60 --against public/brains.json    does learning from life help?
 *     (lives through that many spars quickly, then compares; nothing is published)
 *
 * Options: --pairs 6 --sigma 0.1 --lr 0.03 --duels 2 --gauntlets 1 --speed 24 --concurrent 24
 *          --show (visible browser)  --dist dist-test/browser/brains.json (copy target)
 */
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) args[a.slice(2)] = process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] === undefined ? true : process.argv[++i];
}
const url = String(args.url ?? 'http://localhost:4400').replace(/\/$/, '');
const num = (k, d) => (args[k] === undefined ? d : Number(args[k]));
const opts = {
  generations: num('generations', 20),
  pairs: num('pairs', 6),
  sigma: num('sigma', 0.1),
  lr: num('lr', 0.03),
  duels: num('duels', 2),
  gauntlets: num('gauntlets', 1),
  speed: num('speed', 24),
  concurrent: num('concurrent', 24),
};
const evalOnly = (args.eval !== undefined || args.live !== undefined) && args.generations === undefined;
const evalEpisodes = args.eval === true ? 8 : num('eval', 0);
const brainsPath = join(root, 'public', 'brains.json');
// Where the finished brains are also copied so a running prod build serves them (--dist to change).
const distBrains = args.dist ? join(root, String(args.dist)) : join(root, 'dist', 'ui-section', 'browser', 'brains.json');
const reportDir = join(root, 'tools', 'reports');
mkdirSync(reportDir, { recursive: true });
const logPath = join(reportDir, 'train-log.jsonl');

const browserPath =
  args.browser ??
  ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) =>
    existsSync(p),
  );
const browser = await puppeteer.launch({
  executablePath: browserPath,
  headless: !args.show,
  defaultViewport: { width: 960, height: 540 },
  // Generous: the page can be busy for a long time and the run should wait, not crash.
  protocolTimeout: 3_600_000,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
// Training starts from the hand-written rules unless resuming (or evaluating) saved brains.
const resume = !!args.resume || evalOnly;
await page.goto(`${url}/?demo&fresh&train&brains=rules`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
await page.waitForFunction(() => window.__aetherTrain && window.__aether?.sim?.people?.length, { timeout: 180_000 });

/** A brain file, or the networks inside a saved universe. */
const readBrains = (path) => {
  const f = JSON.parse(readFileSync(path, 'utf8'));
  const minds = (f.save ?? f).minds;
  return minds?.brains ? { version: 1, generation: minds.from, brains: minds.brains } : f;
};
if (args.against && !(await page.evaluate((f) => window.__aetherTrain.against(f), readBrains(String(args.against))))) throw new Error(`${args.against} holds no networks`);
if (resume) {
  // Prefer an unfinished run's checkpoint when resuming training; evaluate what's published.
  const from = args.from ? String(args.from) : !evalOnly && existsSync(join(reportDir, 'brains-checkpoint.json')) ? join(reportDir, 'brains-checkpoint.json') : brainsPath;
  if (!existsSync(from)) throw new Error(`--resume/--eval: ${from} not found`);
  const file = readBrains(from);
  const ok = await page.evaluate((f) => window.__aetherTrain.load(f), file);
  if (!ok) throw new Error(`${from} is not a valid brain file`);
  console.log(`Resuming from generation ${file.generation}`);
}

// Each generation is checkpointed outside public/ (the dev server reloads open pages whenever
// anything in public/ changes); public/brains.json is written once, when training ends.
const checkpointPath = join(reportDir, 'brains-checkpoint.json');
const save = async (publish = false) => {
  const file = await page.evaluate(() => window.__aetherTrain.toFile());
  file.notes = 'Trained by tools/train.mjs (evolution strategies). Delete this file to fall back to the hand-written rules.';
  writeFileSync(checkpointPath, JSON.stringify(file));
  if (publish) {
    writeFileSync(brainsPath, JSON.stringify(file));
    if (existsSync(dirname(distBrains))) copyFileSync(brainsPath, distBrains);
  }
  return file.generation;
};

const poll = async (until) => {
  let seen = await page.evaluate(() => window.__aetherTrain.log.length);
  for (;;) {
    await new Promise((r) => setTimeout(r, 4000));
    const t = Date.now();
    const s = await page.evaluate(() => ({
      status: window.__aetherTrain.status,
      running: window.__aetherTrain.running,
      error: window.__aetherTrain.error,
      log: window.__aetherTrain.log,
    }));
    if (Date.now() - t > 30_000) console.log(`\n  (page was busy for ${Math.round((Date.now() - t) / 1000)}s)`);
    if (s.error) throw new Error(s.error);
    for (; seen < s.log.length; seen++) {
      const g = s.log[seen];
      appendFileSync(logPath, JSON.stringify({ at: new Date().toISOString(), ...g }) + '\n');
      const gen = await save();
      process.stdout.write('\n');
      console.log(`Generation ${g.generation} (${g.realSeconds}s real, ${g.simSeconds}s sim, ${g.episodes} episodes, ${g.timeouts} timeouts) checkpointed gen ${gen}`);
      console.table(
        Object.fromEntries(
          Object.entries(g.disc).map(([k, v]) => [k, { 'spar win': v.win, gauntlet: v.gauntlet, clear: v.clear, death: v.death, drift: g.drift[k] }]),
        ),
      );
    }
    process.stdout.write(`\r  ${s.status}        `);
    if (until(s)) return s;
  }
};

if (!evalOnly) {
  console.log('Training with', opts);
  await page.evaluate((o) => window.__aetherTrain.start(o), opts);
  await poll((s) => !s.running);
  console.log(`\nTraining finished: ${await save(true)} generations in public/brains.json`);
}

if (args.live) {
  await page.evaluate((n, o) => window.__aetherTrain.startLiving(n, { speed: o.speed, concurrent: o.concurrent }), num('live', 5000), opts);
  await poll((s) => !s.running);
  const lived = await page.evaluate(() => window.__aetherTrain.lived);
  console.log(`\nLived through ${num('live', 5000)} spars, ${lived.lessons} lessons:`);
  console.table(Object.fromEntries(Object.entries(lived.schools).map(([id, s]) => [id, { won: +(s.won / (s.won + s.lost)).toFixed(2), edge: s.edge, habits: s.habits.join(' ') }])));
}

if (evalEpisodes > 0) {
  console.log(`Evaluating trained networks vs ${args.against ?? 'the rules'} (${evalEpisodes} episodes each)...`);
  await page.evaluate((n, o) => window.__aetherTrain.startEval({ episodes: n, speed: o.speed, concurrent: o.concurrent }), evalEpisodes, opts);
  await poll((s) => !s.running);
  const r = await page.evaluate(() => window.__aetherTrain.lastEval);
  console.log(`\nTrained (learned) vs ${args.against ?? 'untrained'} (rules):`);
  console.table(r);
  appendFileSync(logPath, JSON.stringify({ at: new Date().toISOString(), eval: r }) + '\n');
  console.log('JSON ' + JSON.stringify(r));
}

if (errors.length) console.log('Page errors:', [...new Set(errors)].slice(0, 8));
await browser.close();
