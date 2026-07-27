/**
 * 2D AABB physics. Deliberately not a library, and deliberately not swept.
 *
 * At 120 Hz the fastest thing in the game (a dash at 34 m/s) moves 0.28 m per
 * step, which is well under the 0.74 m body width, so discrete resolution can
 * never tunnel. If you ever raise a speed past ~85 m/s, this stops being true
 * and you must add sweeping — there is a guard below that throws rather than
 * letting a body teleport through a wall silently.
 *
 * Axis order is X then Y. That order is a design decision, not an accident: it
 * means a body pressed into a wall while falling resolves the wall first and
 * still registers `grounded` on the same step, which is what makes wall-sliding
 * into a floor corner feel right instead of catching.
 */

const EPS = 1e-6;
/** Per-step displacement above which discrete resolution could tunnel. */
const MAX_STEP_MOVE = 0.7;

export class PhysicsSystem {
  static id = 'physics';
  static deps = ['world'];

  async init(ctx) {
    this.ctx = ctx;
    this.world = ctx.get('world');
    this.solids = this.world.solids;
    this.hazards = this.world.hazards;
  }

  createBody({ x = 0, y = 0, w = 1, h = 1, gravityScale = 1 }) {
    return {
      x,
      y,
      w,
      h,
      vx: 0,
      vy: 0,
      gravityScale,
      grounded: false,
      wasGrounded: false,
      ceiling: false,
      wallLeft: false,
      wallRight: false,
      /** Y velocity at the moment of the most recent landing — impact strength. */
      landingVy: 0,
    };
  }

  static aabb(b) {
    return { left: b.x - b.w / 2, right: b.x + b.w / 2, bottom: b.y - b.h / 2, top: b.y + b.h / 2 };
  }

  /**
   * Integrate one fixed step: apply `dx`/`dy` and resolve against static solids.
   * Mutates the body's position and clears the velocity component on any axis
   * that collided.
   */
  move(body, dx, dy) {
    if (Math.abs(dx) > MAX_STEP_MOVE || Math.abs(dy) > MAX_STEP_MOVE) {
      throw new Error(
        `physics: per-step move (${dx.toFixed(3)}, ${dy.toFixed(3)}) exceeds ${MAX_STEP_MOVE} m — ` +
          'discrete resolution can tunnel. Cap the speed or implement sweeping.'
      );
    }

    body.wasGrounded = body.grounded;
    body.grounded = false;
    body.ceiling = false;
    body.wallLeft = false;
    body.wallRight = false;

    const hw = body.w / 2;
    const hh = body.h / 2;

    // --- X ---
    body.x += dx;
    if (dx !== 0) {
      for (const s of this.solids) {
        if (body.x + hw <= s.left + EPS || body.x - hw >= s.right - EPS) continue;
        if (body.y + hh <= s.bottom + EPS || body.y - hh >= s.top - EPS) continue;
        if (dx > 0) {
          body.x = s.left - hw;
          body.wallRight = true;
        } else {
          body.x = s.right + hw;
          body.wallLeft = true;
        }
        body.vx = 0;
      }
    }

    // --- Y ---
    body.y += dy;
    if (dy !== 0) {
      for (const s of this.solids) {
        if (body.x + hw <= s.left + EPS || body.x - hw >= s.right - EPS) continue;
        if (body.y + hh <= s.bottom + EPS || body.y - hh >= s.top - EPS) continue;
        if (dy > 0) {
          body.y = s.bottom - hh;
          body.ceiling = true;
        } else {
          body.y = s.top + hh;
          body.grounded = true;
          body.landingVy = body.vy;
        }
        body.vy = 0;
      }
    }

    // A body can rest exactly on a surface with vy already zeroed by a previous
    // step, so `grounded` must also be a proximity test, not only a collision one.
    if (!body.grounded && body.vy <= 0) body.grounded = this.groundedProbe(body, 0.02);

    return body;
  }

  /** Is there a solid within `skin` metres directly below the body? */
  groundedProbe(body, skin = 0.02) {
    const hw = body.w / 2;
    const hh = body.h / 2;
    const footY = body.y - hh;
    for (const s of this.solids) {
      if (body.x + hw <= s.left + EPS || body.x - hw >= s.right - EPS) continue;
      if (footY >= s.top - skin && footY <= s.top + skin) return true;
    }
    return false;
  }

  /** Is there a wall within `skin` metres on the given side (+1 right, -1 left)? */
  wallProbe(body, dir, skin = 0.05) {
    const hw = body.w / 2;
    const hh = body.h / 2;
    const edge = body.x + dir * hw;
    for (const s of this.solids) {
      if (body.y + hh <= s.bottom + EPS || body.y - hh >= s.top - EPS) continue;
      if (dir > 0 && edge >= s.left - skin && edge <= s.left + skin) return true;
      if (dir < 0 && edge <= s.right + skin && edge >= s.right - skin) return true;
    }
    return false;
  }

  /** First hazard overlapping the body, or null. */
  hazardAt(body) {
    const hw = body.w / 2;
    const hh = body.h / 2;
    for (const z of this.hazards) {
      if (body.x + hw <= z.left || body.x - hw >= z.right) continue;
      if (body.y + hh <= z.bottom || body.y - hh >= z.top) continue;
      return z;
    }
    return null;
  }

  /** Do two `{x,y,w,h}` centre-boxes overlap? */
  static overlaps(a, b) {
    return (
      a.x - a.w / 2 < b.x + b.w / 2 &&
      a.x + a.w / 2 > b.x - b.w / 2 &&
      a.y - a.h / 2 < b.y + b.h / 2 &&
      a.y + a.h / 2 > b.y - b.h / 2
    );
  }

  /** Downward ray from (x, y). Returns the surface height, or -Infinity. */
  groundHeight(x, y) {
    let best = -Infinity;
    for (const s of this.solids) {
      if (x <= s.left || x >= s.right) continue;
      if (s.top <= y && s.top > best) best = s.top;
    }
    return best;
  }

  /** Is the horizontal segment at height `y` clear between two x positions? */
  clearSpan(x0, x1, y, h = 0.9) {
    const lo = Math.min(x0, x1);
    const hi = Math.max(x0, x1);
    for (const s of this.solids) {
      if (hi <= s.left || lo >= s.right) continue;
      if (y + h / 2 <= s.bottom || y - h / 2 >= s.top) continue;
      return false;
    }
    return true;
  }
}
