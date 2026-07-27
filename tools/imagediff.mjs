#!/usr/bin/env node
/**
 * PER-PIXEL GATE.
 *
 * This is what makes "this refactor changes no visuals" a fact instead of a
 * claim. Capture a baseline before the work, capture again after, and diff:
 *
 *   node tools/baseline.mjs --out=shots/before
 *   ...do the work...
 *   node tools/baseline.mjs --out=shots/after
 *   node tools/imagediff.mjs --a=shots/before --b=shots/after --write-diff
 *
 * Exits non-zero unless every shot is within epsilon. `--write-diff` writes a
 * companion PNG per shot with changed pixels in magenta over a dimmed original,
 * which is the artefact to actually look at — a percentage tells you something
 * moved, the diff image tells you what.
 *
 * `tol` is the per-channel 0-255 delta below which a pixel counts as unchanged.
 * Default 0: for a deterministic renderer on the same machine, identical means
 * identical, and any epsilon you allow is an epsilon of drift you will not see.
 */
import { PNG } from 'pngjs';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { parseArgs, report } from './lib/harness.mjs';

const args = parseArgs();
const A = resolve(args.a ?? 'shots/before');
const B = resolve(args.b ?? 'shots/after');
const TOL = Number(args.tol ?? 0);
/** Fraction of pixels allowed to differ before the gate fails. */
const MAX_PCT = Number(args.maxPct ?? 0.05);
const MAX_DELTA = Number(args.maxDelta ?? Math.max(2, TOL));

const pngNames = (dir) => readdirSync(dir).filter((f) => f.endsWith('.png') && !f.endsWith('.diff.png'));
const namesA = new Set(pngNames(A));
const namesB = new Set(pngNames(B));
const names = [...new Set([...namesA, ...namesB])].sort();
const rows = [];
let worst = null;

for (const n of names) {
  if (!namesA.has(n)) {
    rows.push({ shot: n, status: 'MISSING_IN_A' });
    continue;
  }
  if (!namesB.has(n)) {
    rows.push({ shot: n, status: 'MISSING_IN_B' });
    continue;
  }
  const pb = join(B, n);
  const a = PNG.sync.read(readFileSync(join(A, n)));
  const b = PNG.sync.read(readFileSync(pb));
  if (a.width !== b.width || a.height !== b.height) {
    rows.push({ shot: n, status: 'SIZE_MISMATCH', a: `${a.width}x${a.height}`, b: `${b.width}x${b.height}` });
    continue;
  }

  let diffPx = 0;
  let sum = 0;
  let maxD = 0;
  // Track where the change is, not just how much: a diff concentrated in one
  // corner is a different problem from one spread over the whole frame.
  let cx = 0;
  let cy = 0;
  const total = a.width * a.height;
  const diff = args['write-diff'] ? new PNG({ width: a.width, height: a.height }) : null;

  for (let i = 0; i < a.data.length; i += 4) {
    const d = Math.max(
      Math.abs(a.data[i] - b.data[i]),
      Math.abs(a.data[i + 1] - b.data[i + 1]),
      Math.abs(a.data[i + 2] - b.data[i + 2])
    );
    sum += d;
    if (d > maxD) maxD = d;
    const changed = d > TOL;
    if (changed) {
      diffPx++;
      const px = (i / 4) % a.width;
      const py = Math.floor(i / 4 / a.width);
      cx += px;
      cy += py;
    }
    if (diff) {
      diff.data[i] = changed ? 255 : a.data[i] >> 2;
      diff.data[i + 1] = changed ? 0 : a.data[i + 1] >> 2;
      diff.data[i + 2] = changed ? 255 : a.data[i + 2] >> 2;
      diff.data[i + 3] = 255;
    }
  }

  if (diff) writeFileSync(join(B, n.replace('.png', '.diff.png')), PNG.sync.write(diff));
  const pct = (diffPx / total) * 100;
  const row = {
    shot: n,
    changedPct: +pct.toFixed(4),
    maxDelta: maxD,
    meanDelta: +(sum / total).toFixed(3),
    ...(diffPx ? { centroid: [Math.round(cx / diffPx), Math.round(cy / diffPx)] } : {}),
  };
  rows.push(row);
  if (!worst || pct > (worst.changedPct ?? 0)) worst = row;
}

const identical = rows.every((r) => r.changedPct === 0);
const clean = rows.every((r) => (r.changedPct ?? 100) < MAX_PCT && (r.maxDelta ?? 255) <= MAX_DELTA);
const structural = rows.filter((r) => r.status);
const structuralSummary = structural.map((r) => `${r.shot} ${r.status}`).join(', ');

report({
  ok: clean,
  gate: 'imagediff',
  a: A,
  b: B,
  tol: TOL,
  identical,
  withinEpsilon: clean,
  worst,
  rows,
  summary: identical
    ? `${rows.length} shots bit-identical`
    : clean
      ? `${rows.length} shots within epsilon; worst ${worst?.shot} at ${worst?.changedPct}% of pixels`
      : structural.length
        ? `SHOT SET MISMATCH: ${structuralSummary}`
      : `PIXELS MOVED: ${worst?.shot} changed ${worst?.changedPct}% of pixels (max delta ${worst?.maxDelta})` +
        (args['write-diff'] ? '' : ' — rerun with --write-diff and look at the diff PNGs'),
});
