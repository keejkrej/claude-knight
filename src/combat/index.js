import { PhysicsSystem } from '../physics/index.js';

/**
 * Combat arbiter.
 *
 * Nothing damages anything directly. An attacker calls `strike()` once per
 * active step, the arbiter resolves it against registered hurtboxes, and both
 * sides are told what happened. Centralising it buys three things that are
 * painful to retrofit: one place that enforces "one hit per target per swing",
 * one place that emits `combat:hit` for FX and audio to hang off, and one place
 * to read when asking why a hit did or did not land.
 */
export class CombatSystem {
  static id = 'combat';
  static deps = ['physics'];

  constructor() {
    this.targets = new Map();
    /** swingKey -> Set(targetId), cleared when the swing ends. */
    this._struck = new Map();
    this.hitsThisRun = 0;
  }

  async init(ctx) {
    this.ctx = ctx;
  }

  /**
   * `entity` must provide `team` ('player' | 'enemy'), `hurtbox()` returning
   * `{x,y,w,h}`, `takeDamage(amount, dirX)` and optionally `invulnerable`.
   */
  register(id, entity) {
    this.targets.set(id, entity);
    return () => this.targets.delete(id);
  }

  unregister(id) {
    this.targets.delete(id);
  }

  /**
   * Resolve one active step of an attack. Safe to call every step of the active
   * window — the per-swing dedup below is what stops an 8-step window from
   * dealing 8 hits.
   */
  strike({ owner, team = 'player', swing = 0, dir = 'side', facing = 1, x, y, reach, width, damage = 1 }) {
    const box = this._hitbox(dir, facing, x, y, reach, width);
    const key = `${owner}:${swing}`;
    let struck = this._struck.get(key);
    if (!struck) this._struck.set(key, (struck = new Set()));

    const hits = [];
    for (const [id, target] of this.targets) {
      if (target.team === team) continue;
      if (struck.has(id)) continue;
      if (target.invulnerable) continue;
      if (!PhysicsSystem.overlaps(box, target.hurtbox())) continue;

      struck.add(id);
      const t = target.hurtbox();
      const dirX = Math.sign(t.x - x) || facing;
      target.takeDamage(damage, dirX);
      this.hitsThisRun++;
      hits.push({ id, x: t.x, y: t.y, dirX });
      this.ctx.events.emit('combat:hit', {
        attacker: owner,
        target: id,
        dir,
        x: (box.x + t.x) / 2,
        y: (box.y + t.y) / 2,
        dirX,
        damage,
      });
    }

    if (hits.length && owner === 'player') {
      this.ctx.peek('player')?.onNailHit({ dir, targetX: hits[0].x });
    }
    return hits;
  }

  _hitbox(dir, facing, x, y, reach, width) {
    if (dir === 'up') return { x, y: y + reach / 2 + 0.1, w: width, h: reach };
    if (dir === 'down') return { x, y: y - reach / 2 - 0.1, w: width, h: reach };
    return { x: x + facing * (reach / 2 + 0.2), y, w: reach, h: width };
  }

  /** Forget swing bookkeeping for swings that have ended. */
  fixedUpdate(h, ctx) {
    if (this._struck.size > 16) this._struck.clear();
  }

  endSwing(owner, swing) {
    this._struck.delete(`${owner}:${swing}`);
  }

  snapshot() {
    return { hits: this.hitsThisRun, targets: this.targets.size };
  }

  reset() {
    this._struck.clear();
    this.hitsThisRun = 0;
  }
}
