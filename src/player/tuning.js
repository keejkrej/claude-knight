/**
 * Clawde's movement constants, and the measurable behaviour they must produce.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * WHY THIS FILE HAS TWO HALVES
 *
 * `TUNING` is the cause. `FEEL_TARGETS` is the effect, in units a person can
 * actually argue about: "the jump is 3.1 metres tall and takes 0.38 s to reach
 * its peak". tools/feel.mjs runs input tapes through a headless simulation,
 * measures the effect, and fails if it drifts outside tolerance.
 *
 * That split is the whole point. Without it, "does the movement still feel
 * right?" is a question only a human with the game open can answer, so an
 * autonomous agent either never asks it or lies about the answer. With it, an
 * agent can change TUNING, run one command, and get a number back.
 *
 * CHANGING FEEL ON PURPOSE: edit the target in the same commit as the constant.
 * A target edited alone is a moved goalpost; a constant edited alone is a
 * regression. The gate cannot tell them apart, but a reviewer reading one diff
 * can.
 *
 * All *_STEPS values are in fixed simulation steps at 120 Hz (see
 * src/core/config.js). 12 steps = 0.1 s. Never express timing in frames.
 * ────────────────────────────────────────────────────────────────────────────
 */

export const STEPS_PER_SECOND = 120;
export const steps = (seconds) => Math.round(seconds * STEPS_PER_SECOND);

export const TUNING = {
  // --- body ---------------------------------------------------------------
  width: 0.74,
  height: 0.86,
  maxHp: 5,

  // --- ground movement -----------------------------------------------------
  runSpeed: 8.4, // m/s
  runAccel: 90, // m/s² — reaches top speed in ~0.093 s
  runDecel: 120, // m/s² — stops from top speed in ~0.29 m
  turnBoost: 1.8, // accel multiplier when reversing, so direction changes snap

  // --- air -----------------------------------------------------------------
  gravity: 42, // m/s², positive magnitude
  fallGravityMult: 1.45, // fall faster than you rise; the single biggest "snappy" lever
  apexGravityMult: 0.72, // float slightly near the apex, where aiming happens
  apexVyThreshold: 3.0, // |vy| under which the apex multiplier applies
  maxFallSpeed: 26,
  airAccel: 55,
  airDrag: 6,
  hardLandSpeed: 22,
  hardLandSteps: 12, // 0.10 s commitment after a long fall; normal jumps recover instantly

  // --- jump ----------------------------------------------------------------
  /** Apex height = jumpVelocity² / (2 · gravity) = 16.14² / 84 = 3.10 m. */
  jumpVelocity: 16.14,
  jumpCutMult: 0.45, // vy multiplier when jump is released while rising
  coyoteSteps: 8, // 0.067 s of grace after walking off a ledge
  jumpBufferSteps: 10, // 0.083 s of grace for a press made before landing

  // --- dash ----------------------------------------------------------------
  dashSpeed: 26,
  dashSteps: 18, // 0.15 s → 3.90 m
  dashCooldownSteps: 48, // 0.40 s
  dashIframeSteps: 18,
  dashEndVxMult: 0.35, // bleed most of the speed so a dash is not a speed exploit

  // --- wall ----------------------------------------------------------------
  wallSlideSpeed: 5.0,
  wallJumpVx: 9.0,
  wallJumpVy: 14.5,
  wallJumpLockSteps: 14, // input-locked away from the wall, so you cannot re-cling
  wallStickSteps: 6, // grace after leaving a wall during which a wall jump still works

  // --- nail ----------------------------------------------------------------
  attackStartupSteps: 3,
  attackActiveSteps: 8,
  attackRecoverySteps: 13,
  attackCooldownSteps: 4,
  nailReach: 1.35,
  nailWidth: 0.9,
  nailDamage: 1,
  /** Frames the whole game freezes on a connected hit. Impact is mostly this. */
  hitstopSteps: 7,
  /** Upward velocity from a connected down-attack. Hollow Knight's pogo. */
  pogoVy: 15.0,
  attackRecoilVx: 3.2, // pushback on the attacker when a side hit connects

  // --- damage --------------------------------------------------------------
  hurtIframeSteps: 78, // 0.65 s
  hurtKnockbackVx: 9.0,
  hurtKnockbackVy: 6.0,
  hurtLockSteps: 24,
  deathRespawnSteps: 90, // 0.75 s: enough to read defeat, short enough to retry immediately
};

/**
 * What the constants above must actually produce, measured by tools/feel.mjs in
 * the frozen chamber (src/world/level.js). `[min, max]`, SI units.
 *
 * Tolerances are tight on purpose: they are wide enough to survive a tuning
 * nudge that a player would not notice, and narrow enough to catch a physics
 * refactor that quietly changed integration order.
 */
export const FEEL_TARGETS = {
  'jump.height.full': { range: [2.95, 3.25], unit: 'm', doc: 'Apex height of a fully held jump.' },
  'jump.height.tap': { range: [0.5, 1.45], unit: 'm', doc: 'Apex height of a one-step tap. Variable jump height must exist.' },
  'jump.tapRatio': { range: [0.14, 0.48], unit: '', doc: 'tap ÷ full. If this approaches 1 the jump cut is broken.' },
  'jump.timeToApex': { range: [0.33, 0.44], unit: 's', doc: 'Rise duration. Under 0.3 s feels twitchy, over 0.5 s feels floaty.' },
  'jump.airtime': { range: [0.62, 0.82], unit: 's', doc: 'Total time off the ground for a full jump on flat ground.' },
  'jump.coyoteWindow': { range: [0.05, 0.085], unit: 's', doc: 'Grace period after leaving a ledge during which jump still fires.' },
  'jump.bufferWindow': { range: [0.065, 0.1], unit: 's', doc: 'Grace period before landing during which a jump press is remembered.' },

  'run.topSpeed': { range: [8.2, 8.6], unit: 'm/s', doc: 'Steady-state ground speed.' },
  'run.timeToTopSpeed': { range: [0.05, 0.14], unit: 's', doc: 'Time from rest to 99% of top speed.' },
  'run.stopDistance': { range: [0.15, 0.5], unit: 'm', doc: 'Distance travelled after releasing the stick at top speed.' },
  'landing.recovery': { range: [0.09, 0.11], unit: 's', doc: 'Grounded recovery after a fall faster than 22 m/s.' },

  'dash.distance': { range: [3.5, 4.3], unit: 'm', doc: 'Horizontal distance of a standing dash.' },
  'dash.duration': { range: [0.13, 0.17], unit: 's', doc: 'How long the dash state lasts.' },
  'dash.cooldown': { range: [0.35, 0.45], unit: 's', doc: 'Time until a second dash is available.' },

  'wall.slideSpeed': { range: [4.6, 5.4], unit: 'm/s', doc: 'Terminal descent speed while clinging.' },
  'wall.jumpPeak': { range: [1.9, 3.0], unit: 'm', doc: 'Height gained by a wall jump from a cling.' },
  'wall.jumpPushoff': { range: [1.4, 3.2], unit: 'm', doc: 'Horizontal distance from the wall at the wall-jump apex.' },

  'nail.startup': { range: [0.02, 0.045], unit: 's', doc: 'Press to first active frame. Above 0.06 s the nail feels unresponsive.' },
  'nail.active': { range: [0.055, 0.085], unit: 's', doc: 'Duration the hitbox is live.' },
  'nail.hitstop': { range: [0.045, 0.075], unit: 's', doc: 'Freeze duration on a connected hit.' },
  'nail.pogoHeight': { range: [2.3, 3.3], unit: 'm', doc: 'Height gained by bouncing off an enemy with a down-attack.' },
};
