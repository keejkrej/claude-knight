#!/usr/bin/env node
/**
 * LEVEL INTEGRITY GATE.
 *
 * Drives a greedy bot (src/dev/autopilot.js) from the spawn to the goal as pure
 * simulation and fails if it cannot get there. This is the check that a hash
 * cannot do — the level is *supposed* to change — and that a screenshot cannot
 * do, because an unjumpable gap and a jumpable one look identical in a frame.
 *
 * Failure modes it reports, all with coordinates:
 *   died     — a hazard or an enemy is unavoidable on the critical path
 *   stuck    — the bot made no forward progress for 8 s: a wall it cannot climb,
 *              a gap it cannot clear, or a ledge that eats its jump
 *   timeout  — the route exists but is longer than the step budget
 *
 * A `stuck` at a specific x is the most useful output in this repo: it names
 * the exact metre of level design that broke.
 *
 *   node tools/solvable.mjs
 *   node tools/solvable.mjs --verbose --maxSteps=40000
 */
import { parseArgs, ensureServer, launchBrowser, openGame, errorLogs, report } from './lib/harness.mjs';

const args = parseArgs();
const PORT = Number(args.port ?? 5173);
const maxSteps = Number(args.maxSteps ?? 24000);
const runs = Number(args.runs ?? 1);
const REQUIRED_MILESTONES = ['dash-acquired', 'lock-crossed', 'shortcut-opened', 'bridge-traversed', 'shortcut-returned'];

const server = await ensureServer(PORT);
const { browser, backend, renderer } = await launchBrowser();
const out = { ok: true, gate: 'solvable', backend, renderer, runs: [], errors: [] };

try {
  const page = await openGame(browser, { port: PORT, w: 480, h: 270, query: 'capture=1&lockstep=1' });

  for (let i = 0; i < runs; i++) {
    const res = await page.evaluate(
      ({ maxSteps, verbose }) => window.__AUTOPILOT__({ maxSteps, verbose }),
      { maxSteps, verbose: !!args.verbose }
    );
    const names = (res.milestones ?? []).map((m) => m.name);
    const ordered = REQUIRED_MILESTONES.every((name, index) => names[index] === name);
    if (res.ok && !ordered) {
      res.ok = false;
      res.reason = `missing progression milestone: ${REQUIRED_MILESTONES.find((name, index) => names[index] !== name)}`;
    }
    out.runs.push(res);
    if (!res.ok) out.ok = false;
  }

  out.errors = errorLogs(page.logs);
  if (out.errors.length) out.ok = false;

  const first = out.runs[0] ?? {};
  out.summary = out.ok
    ? `progression loop complete at x=${first.goalX} in ${first.seconds}s: ${first.milestones.map((m) => m.name).join(' → ')}, ${first.hp} masks left`
    : // maxX is the furthest column reached, which during a fall keeps climbing
      // while the bot drifts sideways through empty space — so always name the
      // place it actually stopped, or the summary reads as "nearly made it".
      `UNSOLVABLE (${first.reason}): furthest x=${first.maxX} of ${first.goalX}` +
      (first.stuckAt ? ` — wedged at (${first.stuckAt.x}, ${first.stuckAt.y}) in state "${first.stuckAt.state}"` : '') +
      (first.diedAt ? ` — died at (${first.diedAt.x}, ${first.diedAt.y})` : '') +
      (first.fellAt ? ` — left the level at (${first.fellAt.x}, ${first.fellAt.y})` : '');
} catch (e) {
  out.ok = false;
  out.fatal = e.message;
} finally {
  await browser.close();
  server?.kill();
}

report(out);
