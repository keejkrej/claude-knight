#!/usr/bin/env node
/**
 * Single named shot. The quick "what does it look like right now" tool.
 *
 * For anything that will be compared against a previous run, use baseline.mjs
 * instead — this one reuses whatever state the page is in and is not
 * bit-reproducible by design.
 *
 *   node tools/capture.mjs --shot=hero --out=shots/hero.png
 *   node tools/capture.mjs --list
 */
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs, ensureServer, launchBrowser, openGame, errorLogs, report } from './lib/harness.mjs';

const args = parseArgs();
const PORT = Number(args.port ?? 5173);
const W = Number(args.w ?? 1920);
const H = Number(args.h ?? 1080);
const SHOT = args.shot ?? 'hero';
const OUT = resolve(args.out ?? `shots/${SHOT}.png`);

const server = await ensureServer(PORT);
const { browser, backend, renderer } = await launchBrowser();
const out = { ok: true, backend, renderer };

try {
  const page = await openGame(browser, {
    port: PORT,
    w: W,
    h: H,
    query: `capture=1&lockstep=1&shot=${encodeURIComponent(SHOT)}`,
  });

  if (args.list) {
    out.shots = await page.evaluate(() =>
      Object.entries(window.__SHOTS__).map(([name, s]) => ({ name, settle: s.settle ?? 40, doc: s.doc }))
    );
  } else {
    const applied = await page.evaluate((s) => window.__APPLY_SHOT__(s), SHOT);
    if (applied.error) throw new Error(`${applied.error} (available: ${applied.available.join(', ')})`);
    await page.evaluate((n) => window.__PUMP__(n), Number(args.settle ?? applied.settle));
    await page.evaluate(() => window.__PRESENT__(2));

    mkdirSync(dirname(OUT), { recursive: true });
    await page.screenshot({ path: OUT, type: 'png' });
    out.shot = SHOT;
    out.out = OUT;
    out.size = `${W}x${H}`;
    out.doc = applied.doc;
    out.info = await page.evaluate('window.__RENDER_INFO__ ?? null');
  }

  out.errors = errorLogs(page.logs);
} catch (e) {
  out.ok = false;
  out.error = e.message;
} finally {
  await browser.close();
  server?.kill();
}

report(out);
