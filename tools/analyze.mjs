#!/usr/bin/env node
/**
 * Pixel statistics for a shot directory.
 *
 * A critic's eye and a histogram disagree constantly, and the histogram is
 * usually right about the thing the eye cannot name. Three failure modes this
 * catches that "it looks a bit off" does not:
 *
 *   - CRUSHED BLACKS: `<8%` above a few percent means shadow detail is gone,
 *     which reads as "cheap" long before anyone can say why.
 *   - CLIPPED HIGHLIGHTS: `>250%` above ~0.5% outside an actual light source is
 *     bloom or exposure doing damage.
 *   - NO VALUE SEPARATION: if p10 and p90 are close, the frame has no depth no
 *     matter how many parallax planes are in it. This is THE number to watch
 *     for a Hollow-Knight-like — the whole look is built on value separation
 *     between foreground, playfield and background.
 *
 *   node tools/analyze.mjs shots/latest
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { PNG } from 'pngjs';

const dir = resolve(process.argv[2] ?? 'shots/latest');
const only = process.argv[3]?.split(',');

const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Regions as fractions of the frame, sampled as flat means. */
const REGIONS = {
  topLeft: [0.02, 0.03, 0.22, 0.25],
  centre: [0.38, 0.38, 0.62, 0.62],
  floor: [0.3, 0.74, 0.7, 0.94],
  farLeft: [0.0, 0.35, 0.12, 0.65],
  farRight: [0.88, 0.35, 1.0, 0.65],
};

const files = readdirSync(dir)
  .filter((f) => f.endsWith('.png') && !f.endsWith('.diff.png') && f !== 'sheet.png')
  .filter((f) => !only || only.includes(f.replace('.png', '')))
  .sort();

if (!files.length) {
  console.error(`no PNGs in ${dir}`);
  process.exit(1);
}

console.log(`# ${dir}`);
for (const f of files) {
  const path = join(dir, f);
  if (!existsSync(path)) continue;
  const png = PNG.sync.read(readFileSync(path));
  const { width: W, height: H, data } = png;

  const hist = new Uint32Array(256);
  let n = 0;
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let satSum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    hist[Math.min(255, Math.round(lum(r, g, b)))]++;
    n++;
    sr += r;
    sg += g;
    sb += b;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    satSum += mx > 0 ? (mx - mn) / mx : 0;
  }

  const pct = (p) => {
    let c = 0;
    const t = n * p;
    for (let i = 0; i < 256; i++) {
      c += hist[i];
      if (c >= t) return i;
    }
    return 255;
  };
  let dark = 0;
  let hot = 0;
  for (let i = 0; i < 8; i++) dark += hist[i];
  for (let i = 250; i < 256; i++) hot += hist[i];

  const p10 = pct(0.1);
  const p90 = pct(0.9);
  const parts = [];
  for (const [k, [x0, y0, x1, y1]] of Object.entries(REGIONS)) {
    let rr = 0;
    let gg = 0;
    let bb = 0;
    let cnt = 0;
    for (let y = Math.floor(y0 * H); y < Math.floor(y1 * H); y++) {
      for (let x = Math.floor(x0 * W); x < Math.floor(x1 * W); x++) {
        const i = (y * W + x) * 4;
        rr += data[i];
        gg += data[i + 1];
        bb += data[i + 2];
        cnt++;
      }
    }
    parts.push(`${k}=L${lum(rr / cnt, gg / cnt, bb / cnt).toFixed(0)}`);
  }

  const name = f.replace('.png', '');
  console.log(
    `${name.padEnd(13)} L=${lum(sr / n, sg / n, sb / n).toFixed(1).padStart(5)} sat=${((100 * satSum) / n).toFixed(1).padStart(4)}% ` +
      `p1=${String(pct(0.01)).padStart(3)} p10=${String(p10).padStart(3)} p50=${String(pct(0.5)).padStart(3)} ` +
      `p90=${String(p90).padStart(3)} p99=${String(pct(0.99)).padStart(3)} ` +
      `spread=${String(p90 - p10).padStart(3)} <8=${((100 * dark) / n).toFixed(2)}% >250=${((100 * hot) / n).toFixed(3)}%`
  );
  console.log(`              ${parts.join('  ')}`);
}
console.log(
  '\n# spread = p90-p10 luminance. Under ~60 the frame is mush; a Hollow-Knight-like\n' +
    '# wants clear separation between near-black foreground, mid playfield and hazy background.'
);
