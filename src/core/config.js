/**
 * Central engine + quality configuration.
 *
 * Subsystems read from here instead of hardcoding magic numbers, so the quality
 * scaler and the capture harness can drive everything from one place. Gameplay
 * feel constants do NOT live here — they live in src/player/tuning.js, which is
 * the file the feel gate reads its targets from.
 */

/** Gameplay runs at a fixed 120 Hz. Never make gameplay depend on frame rate. */
export const PHYSICS_HZ = 120;
export const FIXED_DT = 1 / PHYSICS_HZ;

/** Spiral-of-death guard: never simulate more than this many steps in one frame. */
export const MAX_SUBSTEPS = 8;

/**
 * The gameplay plane. This is a 2.5D game: everything that collides or moves
 * under player control lives at z = 0 and has zero z-velocity. Depth is used for
 * parallax and lighting only. Physics is strictly 2D.
 */
export const PLANE_Z = 0;

/** World units are metres. Clawde is 0.86 m tall at rest. */
export const UNITS = {
  gravity: -42.0, // Exaggerated; platformers need a snappy fall, not 9.81.
  tile: 1.0,
  bodyHeight: 0.86,
  bodyWidth: 0.74,
  crouchHeight: 0.52,
};

export const QUALITY_PRESETS = {
  low: {
    renderScale: 0.75,
    shadows: false,
    shadowMapSize: 1024,
    bloom: true,
    bloomIterations: 3,
    ssao: false,
    volumetricFog: false,
    parallaxLayers: 3,
    motes: 200,
    particleBudget: 800,
    anisotropy: 4,
  },
  medium: {
    renderScale: 0.9,
    shadows: true,
    shadowMapSize: 1024,
    bloom: true,
    bloomIterations: 4,
    ssao: false,
    volumetricFog: true,
    parallaxLayers: 4,
    motes: 500,
    particleBudget: 2000,
    anisotropy: 8,
  },
  high: {
    renderScale: 1.0,
    shadows: true,
    shadowMapSize: 2048,
    bloom: true,
    bloomIterations: 5,
    ssao: true,
    volumetricFog: true,
    parallaxLayers: 5,
    motes: 900,
    particleBudget: 4000,
    anisotropy: 16,
  },
  ultra: {
    renderScale: 1.0,
    shadows: true,
    shadowMapSize: 4096,
    bloom: true,
    bloomIterations: 6,
    ssao: true,
    volumetricFog: true,
    parallaxLayers: 6,
    motes: 1600,
    particleBudget: 8000,
    anisotropy: 16,
  },
};

export const DEFAULTS = {
  quality: 'ultra',
  /** Vertical FOV. The 2.5D camera is perspective so parallax reads as depth. */
  fov: 34,
  /** Under 1.0 on purpose: the palette is authored at physical reflectance and
   *  the mood is dialled in here, which keeps shading gradients intact. */
  exposure: 0.82,
  /** Capture mode disables anything nondeterministic. */
  deterministic: false,
  /** Master audio gain; the harness runs muted. */
  volume: 0.7,
};

export function createConfig(overrides = {}) {
  const cfg = { ...DEFAULTS, ...overrides };
  if (!QUALITY_PRESETS[cfg.quality]) throw new Error(`unknown quality preset "${cfg.quality}"`);
  cfg.q = { ...QUALITY_PRESETS[cfg.quality] };
  cfg.setQuality = (name) => {
    if (!QUALITY_PRESETS[name]) throw new Error(`unknown quality preset "${name}"`);
    cfg.quality = name;
    Object.assign(cfg.q, QUALITY_PRESETS[name]);
  };
  return cfg;
}
