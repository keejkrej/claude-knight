#!/usr/bin/env node
/**
 * Crop and optionally magnify a region of a PNG.
 *
 * Critics review 1920×1080 frames scaled down, which hides exactly the defects
 * that matter at close range: normal-map noise, aliased silhouettes, texel
 * density on a wall Clawde stands next to. Crop in and magnify to judge those.
 *
 *   node tools/crop.mjs shots/latest/crab.png /tmp/eye.png 820 380 280 200 4
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const [, , inp, outp, X, Y, W, H, S] = process.argv;
if (!inp || !outp) {
  console.error('usage: crop.mjs in.png out.png x y w h [scale]');
  process.exit(1);
}

const src = PNG.sync.read(readFileSync(inp));
const x = +X;
const y = +Y;
const w = +W;
const h = +H;
const s = S ? +S : 1;

const dst = new PNG({ width: Math.round(w * s), height: Math.round(h * s) });
for (let j = 0; j < dst.height; j++) {
  for (let i = 0; i < dst.width; i++) {
    // Nearest neighbour: magnification must show real pixels, not invented ones.
    const sx = Math.min(src.width - 1, x + Math.floor(i / s));
    const sy = Math.min(src.height - 1, y + Math.floor(j / s));
    const a = (sy * src.width + sx) * 4;
    const b = (j * dst.width + i) * 4;
    dst.data[b] = src.data[a];
    dst.data[b + 1] = src.data[a + 1];
    dst.data[b + 2] = src.data[a + 2];
    dst.data[b + 3] = 255;
  }
}
writeFileSync(outp, PNG.sync.write(dst));

let r = 0;
let g = 0;
let bl = 0;
let n = 0;
for (let j = y; j < y + h; j++) {
  for (let i = x; i < x + w; i++) {
    const a = (Math.min(src.height - 1, j) * src.width + Math.min(src.width - 1, i)) * 4;
    r += src.data[a];
    g += src.data[a + 1];
    bl += src.data[a + 2];
    n++;
  }
}
console.log(
  JSON.stringify({
    ok: true,
    in: inp,
    out: outp,
    region: [x, y, w, h],
    scale: s,
    mean: [+(r / n).toFixed(1), +(g / n).toFixed(1), +(bl / n).toFixed(1)],
  })
);
