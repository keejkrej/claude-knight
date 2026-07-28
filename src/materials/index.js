import * as THREE from 'three';
import { fbm, ridged, worley } from './noise.js';
import { PALETTE, rgb } from './palette.js';

/**
 * Procedural material forge.
 *
 * There are no image files in this project. Every texture is baked here at load
 * time from src/materials/noise.js, then shared — a material asked for twice is
 * the same object twice, so the renderer's program cache stays small.
 *
 * Adding a surface: write a `bake` entry, give it albedo variation, a derived
 * normal map and roughness variation. A flat-coloured MeshStandardMaterial is a
 * defect; the quality bar in ARCHITECTURE.md rejects it.
 */
export class MaterialSystem {
  static id = 'materials';
  static deps = [];

  constructor() {
    this.textures = new Map();
    this.materials = new Map();
    this._disposables = [];
  }

  async init(ctx) {
    this.ctx = ctx;
    const aniso = ctx.config.q.anisotropy;

    this._surface('rock', {
      base: PALETTE.rockMid,
      dark: PALETTE.rockDark,
      light: PALETTE.rockLight,
      accent: PALETTE.rockMoss,
      accentAmount: 0.38,
      albedoContrast: 0.46,
      roughBase: 0.86,
      normalScale: 0.85,
      aniso,
      height: (x, y) => {
        const r = ridged(x * 3, y * 3, { octaves: 5, period: 8, seed: 11 });
        const grain = fbm(x * 14, y * 14, { octaves: 3, period: 32, seed: 23 });
        const pits = 1 - worley(x * 9, y * 9, 9, 41) * 0.55;
        return r * 0.6 + grain * 0.25 + pits * 0.15;
      },
    });

    this._surface('rockDark', {
      base: PALETTE.rockDark,
      dark: 0x0a0f1a,
      light: PALETTE.rockMid,
      accent: PALETTE.rockMoss,
      accentAmount: 0.1,
      albedoContrast: 0.52,
      roughBase: 0.92,
      normalScale: 0.8,
      aniso,
      height: (x, y) => ridged(x * 2.2, y * 2.2, { octaves: 5, period: 8, seed: 77 }) * 0.8 + fbm(x * 11, y * 11, { octaves: 3, period: 32, seed: 5 }) * 0.2,
    });

    this._surface('shell', {
      base: PALETTE.crabShell,
      dark: PALETTE.crabShellDark,
      light: PALETTE.crabShellLight,
      accent: PALETTE.crabShellLight,
      accentAmount: 0.14,
      roughBase: 0.42,
      normalScale: 0.7,
      aniso,
      height: (x, y) => {
        // Shell plating: broad cells with a fine pore texture inside each.
        const cell = worley(x * 5, y * 5, 5, 91);
        const pore = fbm(x * 26, y * 26, { octaves: 3, period: 64, seed: 17 });
        return cell * 0.7 + pore * 0.3;
      },
    });

    this._surface('husk', {
      base: PALETTE.husk,
      dark: PALETTE.huskDark,
      light: 0xe4dfd2,
      accent: PALETTE.huskDark,
      accentAmount: 0.3,
      roughBase: 0.74,
      normalScale: 1.0,
      aniso,
      height: (x, y) => fbm(x * 7, y * 7, { octaves: 4, period: 16, seed: 303 }),
    });

    // Unlit background planes: flat-shaded silhouettes, fog does the depth work.
    for (let i = 0; i < PALETTE.bg.length; i++) {
      this.materials.set(
        `bg${i}`,
        this._track(
          new THREE.MeshBasicMaterial({
            color: new THREE.Color(PALETTE.bg[i]),
            fog: true,
            depthWrite: true,
          })
        )
      );
    }

    this.materials.set(
      'foreground',
      this._track(new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE.foreground), fog: false }))
    );

    this.materials.set(
      'hazard',
      this._track(
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(PALETTE.hazard),
          roughness: 0.35,
          metalness: 0.0,
          emissive: new THREE.Color(PALETTE.hazard),
          emissiveIntensity: 0.25,
        })
      )
    );

    this.materials.set(
      'glow',
      this._track(
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(PALETTE.soul),
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        })
      )
    );
  }

  /** Named material, or a clone if you need to mutate one. */
  get(name) {
    const m = this.materials.get(name);
    if (!m) throw new Error(`unknown material "${name}" (have: ${[...this.materials.keys()].join(', ')})`);
    return m;
  }

  clone(name) {
    const m = this.get(name).clone();
    this._track(m);
    return m;
  }

  has(name) {
    return this.materials.has(name);
  }

  /** Simple flat-lit standard material in an arbitrary colour, cached by key. */
  solid(name, { color, roughness = 0.8, metalness = 0, emissive = 0x000000, emissiveIntensity = 0 } = {}) {
    if (this.materials.has(name)) return this.materials.get(name);
    const m = this._track(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(color),
        roughness,
        metalness,
        emissive: new THREE.Color(emissive),
        emissiveIntensity,
      })
    );
    this.materials.set(name, m);
    return m;
  }

  // ------------------------------------------------------------------ baking

  _surface(name, opts) {
    const size = opts.size ?? 256;
    const height = new Float32Array(size * size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        height[y * size + x] = opts.height(x / size, y / size);
      }
    }

    const albedo = this._albedoTexture(name, size, height, opts);
    const normal = this._normalTexture(name, size, height, opts.normalScale ?? 1);
    const rough = this._roughTexture(name, size, height, opts.roughBase ?? 0.8);

    for (const t of [albedo, normal, rough]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = opts.aniso ?? 8;
      this._track(t);
    }
    albedo.colorSpace = THREE.SRGBColorSpace;

    this.textures.set(name, { albedo, normal, rough });
    this.materials.set(
      name,
      this._track(
        new THREE.MeshStandardMaterial({
          map: albedo,
          normalMap: normal,
          roughnessMap: rough,
          metalness: 0,
          normalScale: new THREE.Vector2(1, 1),
        })
      )
    );
  }

  _albedoTexture(name, size, height, opts) {
    const data = new Uint8Array(size * size * 4);
    const [dr, dg, db] = rgb(opts.dark);
    const [br, bg, bb] = rgb(opts.base);
    const [lr, lg, lb] = rgb(opts.light);
    const [ar, ag, ab] = rgb(opts.accent);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        const h = 0.5 + (height[i] - 0.5) * (opts.albedoContrast ?? 1);
        // Two-segment ramp so mid-tones get the most range, like a real surface.
        let r, g, b;
        if (h < 0.5) {
          const t = h * 2;
          r = dr + (br - dr) * t;
          g = dg + (bg - dg) * t;
          b = db + (bb - db) * t;
        } else {
          const t = (h - 0.5) * 2;
          r = br + (lr - br) * t;
          g = bg + (lg - bg) * t;
          b = bb + (lb - bb) * t;
        }
        // Blotchy accent (moss, staining) driven by an independent low frequency.
        const blotch = fbm(x / size * 2.5, y / size * 2.5, { octaves: 3, period: 3, seed: 555 });
        const w = Math.max(0, (blotch - 0.55) * 2.2) * (opts.accentAmount ?? 0);
        r += (ar - r) * w;
        g += (ag - g) * w;
        b += (ab - b) * w;
        const o = i * 4;
        data[o] = Math.round(Math.min(1, r) * 255);
        data[o + 1] = Math.round(Math.min(1, g) * 255);
        data[o + 2] = Math.round(Math.min(1, b) * 255);
        data[o + 3] = 255;
      }
    }
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.name = `${name}.albedo`;
    t.needsUpdate = true;
    return t;
  }

  /** Sobel the height field into a tangent-space normal map. */
  _normalTexture(name, size, height, scale) {
    const data = new Uint8Array(size * size * 4);
    const at = (x, y) => height[(((y % size) + size) % size) * size + (((x % size) + size) % size)];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx =
          at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1) - (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1));
        const dy =
          at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1) - (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1));
        let nx = dx * scale;
        let ny = dy * scale;
        const nz = 1;
        const len = Math.hypot(nx, ny, nz);
        nx /= len;
        ny /= len;
        const o = (y * size + x) * 4;
        data[o] = Math.round((nx * 0.5 + 0.5) * 255);
        data[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        data[o + 2] = Math.round((nz / len * 0.5 + 0.5) * 255);
        data[o + 3] = 255;
      }
    }
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.name = `${name}.normal`;
    t.needsUpdate = true;
    return t;
  }

  /** Rougher in the crevices, smoother on the peaks — where wear actually goes. */
  _roughTexture(name, size, height, base) {
    const data = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      const v = Math.max(0, Math.min(1, base + (0.5 - height[i]) * 0.35));
      const o = i * 4;
      data[o] = data[o + 1] = data[o + 2] = Math.round(v * 255);
      data[o + 3] = 255;
    }
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.name = `${name}.rough`;
    t.needsUpdate = true;
    return t;
  }

  _track(x) {
    this._disposables.push(x);
    return x;
  }

  dispose() {
    for (const d of this._disposables) d.dispose?.();
    this._disposables.length = 0;
    this.materials.clear();
    this.textures.clear();
  }
}
