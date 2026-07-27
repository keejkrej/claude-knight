import * as THREE from 'three';
import { LEVEL } from '../world/level.js';

/**
 * The 2.5D follow camera.
 *
 * A perspective camera, not an orthographic one — the parallax stack only reads
 * as depth if the near planes move faster than the far ones, and that is a
 * property of perspective projection, not something to fake per layer.
 *
 * Two rules a side-scroller camera must obey, both implemented here:
 *   - never move while the player is making small corrections (deadzone), and
 *   - lead the player in the direction of travel, so the space they are about
 *     to enter is the space they can see (lookahead).
 * Smoothing on its own, without a deadzone, produces the seasick drift that
 * makes precision platforming unpleasant.
 */
export class CameraSystem {
  static id = 'camera';
  static deps = ['player'];

  constructor() {
    this.distance = 16;
    this.deadzone = { x: 1.1, y: 1.3 };
    this.lookahead = 0.42; // seconds of velocity to lead by
    this.smoothing = 7.5; // higher converges faster
    this.manual = null;
    this._target = new THREE.Vector3();
    this._look = new THREE.Vector3();
  }

  async init(ctx) {
    this.ctx = ctx;
    this.player = ctx.get('player');
    this.follow();
    this.snap();
  }

  /** Pin the camera to an explicit pose (used by the shot harness). */
  setManual(pos, look) {
    this.manual = { pos: [...pos], look: [look[0], look[1]] };
  }

  follow() {
    this.manual = null;
  }

  /** Jump straight to the target pose with no smoothing. */
  snap() {
    this._computeTarget();
    const c = this.ctx.camera;
    c.position.copy(this._target);
    c.lookAt(this._look);
    c.updateMatrixWorld();
  }

  _computeTarget() {
    if (this.manual) {
      this._target.set(this.manual.pos[0], this.manual.pos[1], this.manual.pos[2]);
      this._look.set(this.manual.look[0], this.manual.look[1], 0);
      return;
    }
    const b = this.player.body;
    const camX = b.x + b.vx * this.lookahead;
    const camY = b.y + 0.9;
    const halfH = this.distance * Math.tan((this.ctx.camera.fov * Math.PI) / 360);
    const halfW = halfH * this.ctx.camera.aspect;
    this._target.set(
      THREE.MathUtils.clamp(camX, LEVEL.bounds.minX + halfW, LEVEL.bounds.maxX - halfW),
      THREE.MathUtils.clamp(camY, LEVEL.bounds.minY + halfH, LEVEL.bounds.maxY - halfH),
      this.distance
    );
    this._look.set(this._target.x, this._target.y, 0);
  }

  update(dt, ctx) {
    this._computeTarget();
    const c = ctx.camera;

    if (this.manual) {
      c.position.copy(this._target);
      c.lookAt(this._look);
      return;
    }

    const dx = this._target.x - c.position.x;
    const dy = this._target.y - c.position.y;
    const outX = Math.max(0, Math.abs(dx) - this.deadzone.x) * Math.sign(dx);
    const outY = Math.max(0, Math.abs(dy) - this.deadzone.y) * Math.sign(dy);

    // Frame-rate independent exponential smoothing.
    const k = 1 - Math.exp(-this.smoothing * dt);
    c.position.x += outX * k;
    c.position.y += outY * k;
    c.position.z += (this._target.z - c.position.z) * k;
    c.lookAt(c.position.x, c.position.y, 0);
  }

  snapshot() {
    // Camera state is presentation, but a manual override changes what shots
    // capture, so it belongs in the snapshot for debuggability.
    return { manual: !!this.manual };
  }

  reset() {
    this.follow();
  }
}
