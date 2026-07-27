/**
 * CPU value noise + fBm, seeded. Used to bake procedural textures at load time.
 *
 * Everything is periodic over `period` so generated textures tile seamlessly —
 * a visible seam on a repeated cavern wall is the single most obvious tell that
 * a surface was generated rather than authored.
 */

const hash2 = (x, y, seed) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;

/** Value noise, periodic over `period` lattice cells. */
export function valueNoise(x, y, period, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const wrap = (v) => ((v % period) + period) % period;
  const x0 = wrap(xi);
  const y0 = wrap(yi);
  const x1 = wrap(xi + 1);
  const y1 = wrap(yi + 1);
  const u = smooth(xf);
  const v = smooth(yf);
  return lerp(
    lerp(hash2(x0, y0, seed), hash2(x1, y0, seed), u),
    lerp(hash2(x0, y1, seed), hash2(x1, y1, seed), u),
    v
  );
}

export function fbm(x, y, { octaves = 5, period = 8, seed = 1, gain = 0.5, lacunarity = 2 } = {}) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let freq = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * freq, y * freq, period * freq, seed + o * 131);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

/** Ridged fBm — gives rock the sharp creases that plain fBm never produces. */
export function ridged(x, y, opts = {}) {
  const { octaves = 5, period = 8, seed = 1, gain = 0.5, lacunarity = 2 } = opts;
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let freq = 1;
  for (let o = 0; o < octaves; o++) {
    const n = 1 - Math.abs(valueNoise(x * freq, y * freq, period * freq, seed + o * 977) * 2 - 1);
    sum += amp * n * n;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

/** Periodic Worley/cellular F1 distance — pitting, pores, cobble. */
export function worley(x, y, period, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let best = 1e9;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = xi + i;
      const cy = yi + j;
      const wx = ((cx % period) + period) % period;
      const wy = ((cy % period) + period) % period;
      const px = cx + hash2(wx, wy, seed);
      const py = cy + hash2(wx, wy, seed + 7919);
      const d = (px - x) ** 2 + (py - y) ** 2;
      if (d < best) best = d;
    }
  }
  return Math.min(1, Math.sqrt(best));
}
