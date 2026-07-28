import { TUNING } from './tuning.js';
import { buildClawde, poseClawde } from './rig.js';
import { SPAWNS } from '../world/level.js';

/**
 * Clawde: the movement state machine.
 *
 * All of it runs in fixedUpdate at 120 Hz and reads input only through edges
 * latched for the current step. `update()` does nothing but pose the rig.
 *
 * The three things that make platformer movement feel good, and where they are:
 *   - asymmetric gravity (rise slower than you fall, float near the apex) — `_gravity`
 *   - forgiveness windows (coyote time, jump buffer, wall stick) — `_jump`
 *   - momentum you can cancel (turn boost, jump cut, dash bleed) — `_horizontal`
 * Removing any one of them is felt immediately and shows up in FEEL_TARGETS.
 */
export class PlayerSystem {
  static id = 'player';
  static deps = ['physics', 'materials', 'render', 'combat'];

  /** Combat arbiter contract. */
  team = 'player';

  async init(ctx) {
    this.ctx = ctx;
    this.physics = ctx.get('physics');
    this.body = this.physics.createBody({ w: TUNING.width, h: TUNING.height });

    this.rig = buildClawde(ctx.get('materials'));
    ctx.scene.add(this.rig.root);

    ctx.get('combat').register('player', this);

    this.reset(ctx);
    this._offCheckpoint = ctx.events.on('checkpoint:activate', ({ x, y }) => {
      this.respawnPoint = [x, y];
      this.checkpointActive = true;
    });
  }

  /** Called by the combat arbiter when an enemy strike connects. */
  takeDamage(amount, dirX) {
    return this.damage(amount, dirX, this.ctx);
  }

  reset(ctx, spawn = null) {
    const [sx, sy] = spawn ?? SPAWNS.start;
    this.respawnPoint = [sx, sy];
    this.checkpointActive = false;
    const b = this.body;
    b.x = sx;
    b.y = sy;
    b.vx = 0;
    b.vy = 0;
    b.grounded = false;
    b.wasGrounded = false;
    b.ceiling = false;
    b.wallLeft = false;
    b.wallRight = false;

    this.state = 'fall';
    this.facing = 1;
    this.hp = TUNING.maxHp;
    this.dead = false;

    this.coyote = 0;
    this.jumpBuffer = 0;
    this.wallCoyote = 0;
    this.lastWallDir = 0;
    this.inputLock = 0;

    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.iframes = 0;

    this.attackTimer = 0;
    this.attackDir = 'side';
    this.attackHit = false;
    this.attackPhaseNow = -1;
    this.swingId = 0;

    this.gaitPhase = 0;
    this.landImpact = 0;
    this.landRecovery = 0;
    this.deathRespawnTimer = 0;
    this.deaths = 0;
    this.hitsTaken = 0;

    this._prevX = b.x;
    this._prevY = b.y;
  }

  teleport(x, y) {
    const b = this.body;
    b.x = x;
    b.y = y;
    b.vx = 0;
    b.vy = 0;
    this._prevX = x;
    this._prevY = y;
    this.state = 'idle';
    this.dashTimer = 0;
    // Teleports are a development staging boundary: make the staged pose ready
    // to accept an immediate scripted attack instead of inheriting spawn cooldown.
    this.attackTimer = -TUNING.attackCooldownSteps;
    this.inputLock = 0;
  }

  // ------------------------------------------------------------------ simulation

  fixedUpdate(h, ctx) {
    const T = TUNING;
    const b = this.body;
    const inp = ctx.input;

    this._prevX = b.x;
    this._prevY = b.y;

    if (this.iframes > 0) this.iframes--;
    if (this.dashCooldown > 0) this.dashCooldown--;
    if (this.inputLock > 0) this.inputLock--;
    if (this.landImpact > 0) this.landImpact--;
    if (this.landRecovery > 0) this.landRecovery--;

    if (this.dead) {
      this.deathRespawnTimer--;
      if (this.deathRespawnTimer <= 0) {
        const deaths = this.deaths;
        const hitsTaken = this.hitsTaken;
        const respawnPoint = this.respawnPoint;
        const checkpointActive = this.checkpointActive;
        this.reset(ctx, respawnPoint);
        this.checkpointActive = checkpointActive;
        this.deaths = deaths;
        this.hitsTaken = hitsTaken;
        ctx.events.emit('player:respawn', { x: this.body.x, y: this.body.y });
        return;
      }
      this._gravity(h);
      this.physics.move(b, b.vx * h, b.vy * h);
      return;
    }

    this._attack(h, ctx);
    this._dash(h, ctx);

    if (this.dashTimer > 0) {
      b.vx = this.facing * T.dashSpeed;
      b.vy = 0;
      this.state = 'dash';
      this.dashTimer--;
      if (this.dashTimer === 0) b.vx *= T.dashEndVxMult;
    } else {
      this._wall(ctx);
      this._jump(ctx);
      this._horizontal(h, ctx);
      this._gravity(h);
    }

    this.physics.move(b, b.vx * h, b.vy * h);

    if (b.grounded && !b.wasGrounded) {
      const impact = Math.abs(b.landingVy);
      if (impact > 3) {
        this.landImpact = Math.min(20, Math.round(impact));
        ctx.events.emit('player:land', { x: b.x, y: b.y - b.h / 2, speed: impact });
      }
      if (impact >= T.hardLandSpeed) {
        this.landRecovery = T.hardLandSteps;
        b.vx = 0;
      }
    }

    this._hazards(ctx);
    this._resolveState();

    this.gaitPhase += Math.abs(b.vx) * h * 5.2;
    if (b.vx > 0.05) this.facing = 1;
    else if (b.vx < -0.05) this.facing = -1;
  }

  _attack(h, ctx) {
    const T = TUNING;
    const inp = ctx.input;
    const total = T.attackStartupSteps + T.attackActiveSteps + T.attackRecoverySteps;

    if (inp.pressed('attack') && this.attackTimer <= -T.attackCooldownSteps && this.dashTimer <= 0 && this.landRecovery <= 0) {
      this.attackTimer = total;
      this.attackHit = false;
      this.swingId++;
      this.attackDir = inp.held('up') ? 'up' : inp.held('down') && !this.body.grounded ? 'down' : 'side';
    }

    const activeStart = T.attackStartupSteps;
    const activeEnd = activeStart + T.attackActiveSteps;

    if (this.attackTimer > 0) {
      const elapsed = total - this.attackTimer;
      // Recorded before the timer is decremented, so a trace row reports the
      // phase that was actually in effect during this step. Reading it after
      // the decrement is an off-by-one, and it is the kind that makes a nail
      // feel one step laggier than the tuning says it is.
      this.attackPhaseNow = elapsed < activeStart ? 0 : elapsed < activeEnd ? 1 : 2;
      if (elapsed >= activeStart && elapsed < activeEnd) {
        ctx.peek('combat')?.strike({
          owner: 'player',
          team: 'player',
          swing: this.swingId,
          dir: this.attackDir,
          facing: this.facing,
          x: this.body.x,
          y: this.body.y,
          reach: T.nailReach,
          width: T.nailWidth,
          damage: T.nailDamage,
        });
      }
    } else {
      this.attackPhaseNow = -1;
    }
    this.attackTimer--;
    // Clamp so the cooldown counter cannot run away over a long session.
    if (this.attackTimer < -T.attackCooldownSteps) this.attackTimer = -T.attackCooldownSteps;
  }

  _dash(h, ctx) {
    const T = TUNING;
    if (!ctx.input.pressed('dash')) return;
    if (this.landRecovery > 0) return;
    if (!ctx.get('world').hasAbility('dash')) return;
    if (this.dashCooldown > 0 || this.dashTimer > 0 || this.inputLock > 0) return;
    this.dashTimer = T.dashSteps;
    this.dashCooldown = T.dashCooldownSteps + T.dashSteps;
    this.iframes = Math.max(this.iframes, T.dashIframeSteps);
    this.body.vy = 0;
    ctx.events.emit('player:dash', { x: this.body.x, y: this.body.y, facing: this.facing });
  }

  _wall(ctx) {
    const T = TUNING;
    const b = this.body;
    let dir = 0;
    if (this.physics.wallProbe(b, 1)) dir = 1;
    else if (this.physics.wallProbe(b, -1)) dir = -1;

    const pushing = ctx.input.axisX === dir && dir !== 0;
    this.wallSliding = !b.grounded && b.vy < 0 && pushing;

    if (dir !== 0) {
      this.lastWallDir = dir;
      this.wallCoyote = T.wallStickSteps;
    } else if (this.wallCoyote > 0) {
      this.wallCoyote--;
    }
  }

  _jump(ctx) {
    const T = TUNING;
    const b = this.body;
    const inp = ctx.input;

    if (b.grounded) this.coyote = T.coyoteSteps;
    else if (this.coyote > 0) this.coyote--;

    if (inp.pressed('jump')) this.jumpBuffer = T.jumpBufferSteps;

    // Preserve a landing-time press through the short commitment instead of
    // consuming it invisibly; it fires on the first actionable grounded step.
    if (this.landRecovery > 0) return;

    if (this.jumpBuffer > 0) {
      if (this.coyote > 0) {
        b.vy = T.jumpVelocity;
        this.coyote = 0;
        this.jumpBuffer = 0;
        b.grounded = false;
        ctx.events.emit('player:jump', { x: b.x, y: b.y, kind: 'ground' });
      } else if (this.wallCoyote > 0 && this.lastWallDir !== 0) {
        b.vy = T.wallJumpVy;
        b.vx = -this.lastWallDir * T.wallJumpVx;
        this.facing = -this.lastWallDir;
        this.inputLock = T.wallJumpLockSteps;
        this.wallCoyote = 0;
        this.jumpBuffer = 0;
        ctx.events.emit('player:jump', { x: b.x, y: b.y, kind: 'wall' });
      }
    }
    if (this.jumpBuffer > 0) this.jumpBuffer--;

    // Variable jump height: releasing while rising cuts the remaining velocity.
    if (inp.released('jump') && b.vy > 0) b.vy *= T.jumpCutMult;
  }

  _horizontal(h, ctx) {
    const T = TUNING;
    const b = this.body;
    const ax = this.inputLock > 0 || this.landRecovery > 0 ? 0 : ctx.input.axisX;
    const target = ax * T.runSpeed;

    if (b.grounded) {
      if (ax === 0) {
        const d = T.runDecel * h;
        b.vx = Math.abs(b.vx) <= d ? 0 : b.vx - Math.sign(b.vx) * d;
      } else {
        // Reversing gets a boost, so a direction change is felt as a snap rather
        // than a slide through zero.
        const reversing = Math.sign(b.vx) !== 0 && Math.sign(b.vx) !== Math.sign(target);
        const a = T.runAccel * (reversing ? T.turnBoost : 1) * h;
        b.vx = Math.abs(target - b.vx) <= a ? target : b.vx + Math.sign(target - b.vx) * a;
      }
    } else if (ax !== 0) {
      const a = T.airAccel * h;
      b.vx = Math.abs(target - b.vx) <= a ? target : b.vx + Math.sign(target - b.vx) * a;
    } else {
      const d = T.airDrag * h;
      b.vx = Math.abs(b.vx) <= d ? 0 : b.vx - Math.sign(b.vx) * d;
    }
  }

  _gravity(h) {
    const T = TUNING;
    const b = this.body;
    let g = T.gravity;
    if (b.vy < 0) g *= T.fallGravityMult;
    else if (Math.abs(b.vy) < T.apexVyThreshold) g *= T.apexGravityMult;
    b.vy -= g * h;
    if (b.vy < -T.maxFallSpeed) b.vy = -T.maxFallSpeed;
    if (this.wallSliding && b.vy < -T.wallSlideSpeed) b.vy = -T.wallSlideSpeed;
  }

  _hazards(ctx) {
    const z = this.physics.hazardAt(this.body);
    if (z) this.damage(z.damage ?? 1, this.body.x < z.x ? -1 : 1, ctx);
  }

  _resolveState() {
    const b = this.body;
    if (this.dead) this.state = 'dead';
    else if (this.dashTimer > 0) this.state = 'dash';
    else if (this.wallSliding) this.state = 'wallSlide';
    else if (!b.grounded) this.state = b.vy > 0 ? 'rise' : 'fall';
    else if (this.landRecovery > 0) this.state = 'land';
    else if (Math.abs(b.vx) > 0.3) this.state = 'run';
    else this.state = 'idle';
  }

  // ------------------------------------------------------------------ combat hooks

  /** Called by combat when Clawde's nail connects. */
  onNailHit({ dir, targetX }) {
    const T = TUNING;
    this.attackHit = true;
    this.ctx.engine.hitstop(T.hitstopSteps);
    if (dir === 'down') {
      // Pogo. Refreshing the dash on a pogo is what turns the down-attack from
      // a move into a traversal mechanic.
      this.body.vy = T.pogoVy;
      this.dashCooldown = 0;
    } else if (dir === 'side') {
      this.body.vx = -this.facing * T.attackRecoilVx;
    }
  }

  damage(amount, fromDir, ctx = this.ctx) {
    if (this.iframes > 0 || this.dead) return false;
    const T = TUNING;
    this.hp -= amount;
    this.hitsTaken++;
    this.iframes = T.hurtIframeSteps;
    this.inputLock = T.hurtLockSteps;
    this.body.vx = fromDir * T.hurtKnockbackVx;
    this.body.vy = T.hurtKnockbackVy;
    ctx.engine.hitstop(Math.round(T.hitstopSteps * 1.4));
    ctx.events.emit('player:damaged', { hp: this.hp, x: this.body.x, y: this.body.y });
    if (this.hp <= 0) {
      this.hp = 0;
      this.dead = true;
      this.deathRespawnTimer = T.deathRespawnSteps;
      this.deaths++;
      ctx.events.emit('player:death', { x: this.body.x, y: this.body.y });
    }
    return true;
  }

  /** Hurtbox for the combat arbiter. */
  hurtbox() {
    return { x: this.body.x, y: this.body.y, w: this.body.w, h: this.body.h };
  }

  get invulnerable() {
    return this.iframes > 0 || this.dead;
  }

  // ------------------------------------------------------------------ presentation

  update(dt, ctx) {
    const b = this.body;
    const a = ctx.time.alpha;
    const T = TUNING;
    const total = T.attackStartupSteps + T.attackActiveSteps + T.attackRecoverySteps;
    const elapsed = total - this.attackTimer;
    const activeStart = T.attackStartupSteps;
    const activeEnd = activeStart + T.attackActiveSteps;

    poseClawde(this.rig, {
      x: this._prevX + (b.x - this._prevX) * a,
      y: this._prevY + (b.y - this._prevY) * a,
      vx: b.vx,
      vy: b.vy,
      grounded: b.grounded,
      facing: this.facing,
      state: this.state,
      gaitPhase: this.gaitPhase,
      landImpact: this.landImpact,
      iframes: this.iframes,
      attackDir: this.attackDir,
      attackPhase: this.attackTimer > 0 ? elapsed / total : 0,
      attackActive: this.attackTimer > 0 && elapsed >= activeStart && elapsed < activeEnd
        ? 1 - (elapsed - activeStart) / T.attackActiveSteps
        : 0,
      t: ctx.time.elapsed,
    });
  }

  // ------------------------------------------------------------------ probes

  /** Flat numeric row for the per-step trace the feel gate reads. */
  trace() {
    const b = this.body;
    return {
      /** Which part of the swing this step was in: -1 idle, 0 startup, 1 active,
       *  2 recovery. Set inside _attack, so the gate measures the state machine
       *  rather than reading the constants back out of TUNING. */
      atkPhase: this.attackPhaseNow,
      x: b.x,
      y: b.y,
      vx: b.vx,
      vy: b.vy,
      grounded: b.grounded ? 1 : 0,
      state: this.state,
      facing: this.facing,
      hp: this.hp,
      dash: this.dashTimer,
      dashCd: this.dashCooldown,
      attack: this.attackTimer,
      attackDir: this.attackDir,
      iframes: this.iframes,
      wall: this.wallSliding ? 1 : 0,
    };
  }

  snapshot() {
    const b = this.body;
    return {
      x: b.x,
      y: b.y,
      vx: b.vx,
      vy: b.vy,
      grounded: b.grounded,
      state: this.state,
      facing: this.facing,
      hp: this.hp,
      deaths: this.deaths,
      hitsTaken: this.hitsTaken,
      dash: this.dashTimer,
      dashCd: this.dashCooldown,
      attack: this.attackTimer,
      iframes: this.iframes,
      ...(this.deathRespawnTimer > 0 ? { respawn: this.deathRespawnTimer } : {}),
      ...(this.checkpointActive ? { checkpoint: this.respawnPoint } : {}),
      landRecovery: this.landRecovery,
    };
  }

  dispose() {
    this._offCheckpoint?.();
    for (const g of this.rig?._geos ?? []) g.dispose();
    for (const m of this.rig?._materials ?? []) m.dispose();
    this.rig?.root.removeFromParent();
  }
}
