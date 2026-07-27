#!/usr/bin/env node
/**
 * Tile a shot directory into one PNG plus a manifest.
 *
 * A critic that reads twelve separate images judges twelve separate images. A
 * critic that reads one sheet judges the *game* — and immediately sees the
 * things that only exist across frames: whether the palette is consistent,
 * whether every shot has the same value structure, whether one area is lit
 * completely differently from the rest.
 *
 * There is no text baked into the sheet. The manifest maps cell index to shot
 * name in reading order, which is more reliable than a rasterised label and
 * lets the reviewer quote the shot name back.
 *
 *   node tools/contactsheet.mjs --dir=shots/latest --out=shots/latest/sheet.png --cols=3
 */
import { PNG } from 'pngjs';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { resolve, join, basename } from 'node:path';
import { parseArgs, report } from './lib/harness.mjs';

const args = parseArgs();
const DIR = resolve(args.dir ?? 'shots/latest');
const OUT = resolve(args.out ?? join(DIR, 'sheet.png'));
const COLS = Number(args.cols ?? 3);
const CELL_W = Number(args.cellW ?? 640);
const GUTTER = Number(args.gutter ?? 8);

const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.png') && !f.endsWith('.diff.png') && basename(f) !== basename(OUT))
  .sort();

if (!files.length) report({ ok: false, error: `no PNGs in ${DIR}` });

const images = files.map((f) => ({ name: f.replace(/\.png$/, ''), png: PNG.sync.read(readFileSync(join(DIR, f))) }));
const aspect = images[0].png.height / images[0].png.width;
const cellH = Math.round(CELL_W * aspect);
const rows = Math.ceil(images.length / COLS);
const sheet = new PNG({
  width: COLS * CELL_W + (COLS + 1) * GUTTER,
  height: rows * cellH + (rows + 1) * GUTTER,
});
sheet.data.fill(0);

const manifest = [];
images.forEach((img, i) => {
  const col = i % COLS;
  const row = Math.floor(i / COLS);
  const ox = GUTTER + col * (CELL_W + GUTTER);
  const oy = GUTTER + row * (cellH + GUTTER);
  const { width: sw, height: sh, data } = img.png;

  // Nearest-neighbour box downsample. Averaging would be prettier, but a critic
  // judging aliasing and edge quality must see the pixels as rendered.
  for (let y = 0; y < cellH; y++) {
    const sy = Math.min(sh - 1, Math.floor((y / cellH) * sh));
    for (let x = 0; x < CELL_W; x++) {
      const sx = Math.min(sw - 1, Math.floor((x / CELL_W) * sw));
      const s = (sy * sw + sx) * 4;
      const d = ((oy + y) * sheet.width + ox + x) * 4;
      sheet.data[d] = data[s];
      sheet.data[d + 1] = data[s + 1];
      sheet.data[d + 2] = data[s + 2];
      sheet.data[d + 3] = 255;
    }
  }
  manifest.push({ cell: i, row, col, shot: img.name });
});

writeFileSync(OUT, PNG.sync.write(sheet));
const manifestPath = OUT.replace(/\.png$/, '.json');
writeFileSync(manifestPath, JSON.stringify({ cols: COLS, cells: manifest }, null, 2) + '\n');

report({
  ok: true,
  out: OUT,
  manifest: manifestPath,
  size: `${sheet.width}x${sheet.height}`,
  cols: COLS,
  order: manifest.map((m) => m.shot),
  summary: `${images.length} shots tiled ${COLS} across, reading order: ${manifest.map((m) => m.shot).join(', ')}`,
});
