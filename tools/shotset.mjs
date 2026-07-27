#!/usr/bin/env node
/**
 * Fast review set: every shot in one browser session.
 *
 * This is what a critic looks at. It is NOT reproducible at the pixel level —
 * one page renders all the shots, so particle age, hit state and camera history
 * leak from each shot into the next. That is fine for "does this look good?"
 * and useless for "did this change anything", which is what baseline.mjs is for.
 *
 *   node tools/shotset.mjs --out=shots/iter-03
 *   node tools/shotset.mjs --shots=crab,crab-attack --out=/tmp/crab
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs, ensureServer, launchBrowser, openGame, errorLogs, report } from './lib/harness.mjs';

const args = parseArgs();
const PORT = Number(args.port ?? 5173);
const W = Number(args.w ?? 1920);
const H = Number(args.h ?? 1080);
const OUTDIR = resolve(args.out ?? 'shots/latest');

const server = await ensureServer(PORT);
const { browser, backend, renderer } = await launchBrowser();
const out = { ok: true, outDir: OUTDIR, size: `${W}x${H}`, backend, renderer, shots: [], errors: [] };

try {
  mkdirSync(OUTDIR, { recursive: true });
  const page = await openGame(browser, { port: PORT, w: W, h: H, query: 'capture=1&lockstep=1' });

  const all = await page.evaluate(() => Object.keys(window.__SHOTS__ ?? {}));
  const wanted = args.shots ? String(args.shots).split(',').map((s) => s.trim()) : all;

  for (const name of wanted) {
    if (!all.includes(name)) {
      out.ok = false;
      out.shots.push({ shot: name, ok: false, error: 'unknown shot' });
      continue;
    }
    const before = page.logs.length;
    const applied = await page.evaluate((s) => window.__APPLY_SHOT__(s), name);
    await page.evaluate((n) => window.__PUMP__(n), Number(args.settle ?? applied.settle));
    await page.evaluate(() => window.__PRESENT__(2));
    const file = `${OUTDIR}/${name}.png`;
    await page.screenshot({ path: file, type: 'png' });
    out.shots.push({
      shot: name,
      ok: true,
      file,
      doc: applied.doc,
      info: await page.evaluate('window.__RENDER_INFO__ ?? null'),
      newLogs: page.logs.slice(before),
    });
  }

  out.errors = errorLogs(page.logs);
  if (out.errors.length) out.ok = false;
  out.summary = `${out.shots.filter((s) => s.ok).length}/${out.shots.length} shots in ${OUTDIR}`;
  writeFileSync(`${OUTDIR}/report.json`, JSON.stringify(out, null, 2) + '\n');
} catch (e) {
  out.ok = false;
  out.fatal = e.message;
} finally {
  await browser.close();
  server?.kill();
}

report(out);
