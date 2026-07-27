#!/usr/bin/env node
/**
 * REPRODUCIBLE capture — the input to the per-pixel gate.
 *
 * Three things make it bit-identical across runs where a naive capture is not:
 *
 *  1. ISOLATION. Each shot gets a brand new page. Sharing one page across
 *     shots leaks particle age, hit state, camera smoothing and HUD state
 *     forward, so shot N depends on shots 1..N-1 and two runs differ on
 *     everything after the first.
 *  2. LOCKSTEP. The engine schedules no frames of its own; this driver advances
 *     an exact number through __PUMP__. Otherwise the number of frames that fit
 *     inside Playwright's round trips is wall-clock dependent, and everything
 *     phase-locked to the step index resolves differently every run.
 *  3. FIXED STEP BUDGET. The shot is applied at a known step and exactly
 *     `settle` frames are pumped, so every accumulator converges from the same
 *     starting phase.
 *
 * SIZE. 1280x720 by default. This capture only has to be comparable with
 * ITSELF, so it is sized for a fast gate rather than for looking at — review
 * captures (tools/shotset.mjs) run at full size and are what you actually
 * inspect. A regression too subtle to show at 720p is one this gate does not
 * claim to catch.
 *
 * The output is gitignored, including shots/base; see .gitignore for why. On a
 * fresh clone there is no baseline, and tools/verify.mjs skips the pixel gate
 * and says to run `npm run bless` once.
 *
 *   node tools/baseline.mjs --out=shots/base
 *   node tools/baseline.mjs --out=shots/after --shots=hero,crab
 *   node tools/baseline.mjs --w=1920 --h=1080     # a closer look, not for blessing
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs, ensureServer, launchBrowser, openGame, errorLogs, report } from './lib/harness.mjs';

const args = parseArgs();
const PORT = Number(args.port ?? 5173);
const W = Number(args.w ?? 1280);
const H = Number(args.h ?? 720);
const OUTDIR = resolve(args.out ?? 'shots/base');
const EXTRA = args.query ? `&${args.query}` : '';

const server = await ensureServer(PORT);
const { browser, backend, renderer } = await launchBrowser();
const out = { ok: true, gate: 'baseline', outDir: OUTDIR, size: `${W}x${H}`, backend, renderer, isolated: true, shots: [], errors: [] };

try {
  mkdirSync(OUTDIR, { recursive: true });

  // Discover the shot list from a throwaway page.
  const probe = await openGame(browser, { port: PORT, w: 320, h: 180, query: 'capture=1&lockstep=1' });
  const all = await probe.evaluate(() => Object.keys(window.__SHOTS__ ?? {}));
  await probe.close();

  const wanted = args.shots ? String(args.shots).split(',').map((s) => s.trim()) : all;

  for (const name of wanted) {
    if (!all.includes(name)) {
      out.ok = false;
      out.shots.push({ shot: name, ok: false, error: `unknown shot (have: ${all.join(', ')})` });
      continue;
    }
    let page = null;
    try {
      page = await openGame(browser, {
        port: PORT,
        w: W,
        h: H,
        query: `capture=1&lockstep=1&shot=${encodeURIComponent(name)}${EXTRA}`,
      });
      const applied = await page.evaluate((s) => window.__APPLY_SHOT__(s), name);
      const settle = Number(args.settle ?? applied.settle);
      await page.evaluate((n) => window.__PUMP__(n), settle);
      // Yield rAFs with the simulation frozen so the compositor has certainly
      // picked up the final rendered frame before the shutter.
      await page.evaluate(() => window.__PRESENT__(2));

      await page.screenshot({ path: `${OUTDIR}/${name}.png`, type: 'png' });
      out.shots.push({
        shot: name,
        ok: true,
        settle,
        doc: applied.doc,
        info: await page.evaluate('window.__RENDER_INFO__ ?? null'),
        logs: errorLogs(page.logs),
      });
    } catch (e) {
      out.ok = false;
      out.shots.push({ shot: name, ok: false, error: e.message });
    } finally {
      await page?.close();
    }
  }

  out.errors = out.shots.flatMap((s) => s.logs ?? []);
  if (out.errors.length) out.ok = false;
  out.summary = `${out.shots.filter((s) => s.ok).length}/${out.shots.length} shots captured to ${OUTDIR}`;
  writeFileSync(`${OUTDIR}/report.json`, JSON.stringify(out, null, 2) + '\n');
} catch (e) {
  out.ok = false;
  out.fatal = e.message;
} finally {
  await browser.close();
  server?.kill();
}

report(out);
