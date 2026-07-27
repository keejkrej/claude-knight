/**
 * The palette is the art direction, in one file.
 *
 * Hollow Knight's look is not "blue" — it is a *disciplined* three-value system:
 * a near-black foreground that reads only as silhouette, a mid-value desaturated
 * cool playfield, and a small number of saturated accents that always mean
 * something (a light source, a hazard, the player). Adding a fourth competing
 * hue is the fastest way to lose it.
 *
 * Clawde is the one warm object on screen. That is deliberate: the eye should
 * find the player instantly in any frame, and complementary orange against
 * teal is the strongest tool available for it. Do not tint the environment
 * orange — it costs the player their own contrast.
 */

/**
 * ────────────────────────────────────────────────────────────────────────────
 * ALBEDO IS NOT THE FINAL COLOUR.
 *
 * The lit values below are surface *reflectance* — what fraction of incoming
 * light the material returns. They go through lighting (×), ACES tone mapping
 * and the grade before anyone sees them, and every one of those steps darkens.
 * Authoring them at the intended on-screen darkness is the single easiest way
 * to end up with a black screen, and it was how the first version of this file
 * was wrong: rock at 0x131b2b rendered at luminance 8 out of 255.
 *
 * Rule: keep lit albedo in 0.05–0.7 (roughly 0x30 to 0xd0 per channel) and get
 * the darkness from exposure and the grade, where it belongs. The UNLIT values
 * — background planes, foreground silhouettes — are different: those skip
 * lighting entirely, so they are close to final and are authored dark on purpose.
 * ────────────────────────────────────────────────────────────────────────────
 */
export const PALETTE = {
  /** UNLIT. Foreground occluders — near-black, faintly blue, pure shape. */
  foreground: 0x0a0f1a,
  foregroundRim: 0x2a4a63,

  /** LIT. Playfield rock — the surfaces Clawde actually stands on. */
  rockDark: 0x394a4c,
  rockMid: 0x5b7270,
  rockLight: 0x91a69e,
  rockMoss: 0x52765f,

  /** UNLIT. Background planes, in order of increasing distance. Each is cooler,
   *  lower contrast and closer to the fog colour than the one in front of it. */
  bg: [0x101b26, 0x172735, 0x203541, 0x2c454f, 0x3b575e, 0x526d70],

  /** Atmosphere. Fog colour must equal the furthest background plane, or that
   *  plane's silhouette pops out of the haze it is supposed to dissolve into. */
  fog: 0x526d70,
  ambientSky: 0x739fa0,
  ambientGround: 0x202d30,

  /** Light. Key is cool moonlight; practicals are warm and rare. */
  key: 0xb5d5d2,
  fill: 0x3d6b6a,
  lantern: 0xffb066,
  soul: 0xdff3ff,

  /** Clawde. Claude's crab orange, plus the darker shell shadow and pale belly. */
  crabShell: 0xd97757,
  crabShellDark: 0x8c4530,
  crabShellLight: 0xf0a882,
  crabBelly: 0xf4e3d7,
  crabEye: 0x0b0d12,
  crabEyeGlint: 0xffffff,

  /** Enemies read as bone/husk — desaturated, never orange. */
  husk: 0xb9b3a4,
  huskDark: 0x5c584e,

  /** Accents that always mean something. */
  hazard: 0xd94f4f,
  damage: 0xff6b6b,
  nail: 0xe8f4ff,
};

/** 0xRRGGBB -> [r,g,b] in 0..1 linear-ish sRGB values for DataTexture writes. */
export const rgb = (hex) => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];

export const mixHex = (a, b, t) => {
  const [ar, ag, ab] = rgb(a);
  const [br, bg, bb] = rgb(b);
  const c = (x, y) => Math.round((x + (y - x) * t) * 255);
  return (c(ar, br) << 16) | (c(ag, bg) << 8) | c(ab, bb);
};
