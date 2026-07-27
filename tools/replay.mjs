#!/usr/bin/env node
/**
 * DETERMINISM GATE — the gameplay equivalent of the per-pixel screenshot gate.
 *
 * Runs each committed input tape through a headless simulation (no rendering,
 * no frame loop, no wall clock) and hashes the result. Two things are checked:
 *
 *   1. SELF-CONSISTENCY — each tape runs twice in the same page. Different
 *      hashes mean the simulation is not a pure function of (seed, tape, steps),
 *      which is almost always Math.random(), a `performance.now()` read inside
 *      fixedUpdate, or state that survived __RESET__.
 *   2. REGRESSION — the hashes are compared against tools/golden/replay.json.
 *
 * TWO hashes per tape, and the second one is the one that earns its keep:
 *
 *   hash      final world state — every subsystem's snapshot() at the last step
 *   pathHash  the whole per-step trajectory
 *
 * A final-state hash alone is much weaker than it looks. Dropping Clawde's jump
 * velocity from 16.14 to 13.0 changes how the game plays immediately, but he
 * still ends the `jump-full` tape stood on the same tile at rest — so seven of
 * ten tapes reported "unchanged" for it. `pathHash` catches the trajectory,
 * which is what "the simulation is unchanged" was always meant to assert.
 *
 * A failing regression check is not automatically a bug. It means the gameplay
 * meaning of a tape changed. If that was the intent, re-bless:
 *
 *   node tools/replay.mjs --bless
 *
 * and say in the commit message what changed and why. Blessing without reading
 * the diff throws away the only automated protection gameplay has.
 *
 *   node tools/replay.mjs
 *   node tools/replay.mjs --tapes=dash,gauntlet --verbose
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs, ensureServer, launchBrowser, openGame, errorLogs, report, ROOT } from './lib/harness.mjs';
import { REPLAY_TAPES } from '../src/dev/tapes.js';

const args = parseArgs();
const PORT = Number(args.port ?? 5173);
const GOLDEN = resolve(ROOT, 'tools/golden/replay.json');
const wanted = args.tapes ? String(args.tapes).split(',').map((s) => s.trim()) : REPLAY_TAPES;

const golden = existsSync(GOLDEN) ? JSON.parse(readFileSync(GOLDEN, 'utf8')) : {};

const server = await ensureServer(PORT);
const { browser, backend, renderer } = await launchBrowser();
const out = { ok: true, gate: 'replay', backend, renderer, tapes: [], errors: [] };

try {
  // Small viewport: nothing is rendered during a tape, and a large drawing
  // buffer only slows the boot.
  const page = await openGame(browser, { port: PORT, w: 480, h: 270, query: 'capture=1&lockstep=1' });

  for (const name of wanted) {
    // trace: true — pathHash needs the per-step rows. They stay in the page;
    // only the two hashes and the final snapshot cross the RPC boundary.
    const run = (n) => {
      const r = window.__RUN_TAPE__(n);
      return r.error ? r : { error: null, spawn: r.spawn, steps: r.steps, hash: r.hash, pathHash: r.pathHash, snapshot: r.snapshot };
    };
    const a = await page.evaluate(run, name);
    if (a.error) {
      out.ok = false;
      out.tapes.push({ tape: name, ok: false, error: a.error });
      continue;
    }
    const b = await page.evaluate(run, name);

    const stable = a.hash === b.hash && a.pathHash === b.pathHash;
    const exp = golden[name];
    // Golden entries are {hash, pathHash}. Older single-string entries are
    // treated as having no blessed path, so an upgrade re-blesses rather than
    // failing everything at once.
    const expHash = typeof exp === 'string' ? exp : exp?.hash;
    const expPath = typeof exp === 'string' ? undefined : exp?.pathHash;
    const matches = expHash === undefined ? null : expHash === a.hash && (expPath === undefined || expPath === a.pathHash);

    const row = {
      tape: name,
      spawn: a.spawn,
      steps: a.steps,
      hash: a.hash,
      pathHash: a.pathHash,
      stable,
      expected: exp ?? null,
      matches,
      // Names the weaker check the change would have slipped past, which is the
      // whole reason the path hash exists.
      ...(matches === false && expHash === a.hash ? { note: 'final state identical — only the trajectory changed' } : {}),
      ok: stable && matches !== false,
    };
    if (args.verbose || !row.ok) row.snapshot = a.snapshot;
    if (!row.ok) out.ok = false;
    out.tapes.push(row);
  }

  out.errors = errorLogs(page.logs);
  if (out.errors.length) out.ok = false;

  if (args.bless) {
    const next = { ...golden };
    for (const t of out.tapes) if (t.stable) next[t.tape] = { hash: t.hash, pathHash: t.pathHash };
    mkdirSync(resolve(ROOT, 'tools/golden'), { recursive: true });
    writeFileSync(GOLDEN, JSON.stringify(next, null, 2) + '\n');
    out.blessed = GOLDEN;
    // Self-consistency still has to hold — an unstable tape can never be blessed.
    out.ok = out.tapes.every((t) => t.stable) && out.errors.length === 0;
  }

  const unstable = out.tapes.filter((t) => !t.stable).map((t) => t.tape);
  const drifted = out.tapes.filter((t) => t.matches === false).map((t) => t.tape);
  const missing = out.tapes.filter((t) => t.matches === null).map((t) => t.tape);
  out.summary =
    (unstable.length ? `NONDETERMINISTIC: ${unstable.join(', ')}. ` : '') +
    (drifted.length ? `CHANGED vs golden: ${drifted.join(', ')} — review the diff, then --bless if intended. ` : '') +
    (missing.length ? `NO GOLDEN YET: ${missing.join(', ')} — run with --bless. ` : '') +
    (out.ok ? `${out.tapes.length} tapes deterministic and unchanged.` : '');
} catch (e) {
  out.ok = false;
  out.fatal = e.message;
} finally {
  await browser.close();
  server?.kill();
}

report(out);
