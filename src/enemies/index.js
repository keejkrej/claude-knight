import * as THREE from 'three';
import { LEVEL } from '../world/level.js';
import { PALETTE } from '../materials/palette.js';

/**
 * Husks — the baseline enemy.
 *
 * Their entire job in a game like this is to be *legible*: the player must be
 * able to see, from the silhouette and the walk cycle alone, which way it is
 * facing, whether it has noticed them, and whether it is about to be in range.
 * A husk that is hard to read is a bad enemy no matter how good its AI is, so
 * the behaviour is deliberately simple and the telegraphing is not.
 */

const HUSK = {
  width: 0.66,
  height: 0.92,
  hp: 3,
  patrolSpeed: 2.0,
  chaseSpeed: 3.4,
  aggroRange: 6.5,
  loseRange: 10.0,
  contactDamage: 1,
  staggerSteps: 22,
  knockback: 6.5,
  deathSteps: 45,
};

function buildHusk(materials) {
  const g = new THREE.Group();
  const shellMat = materials.get('husk');
  const darkMat = materials.solid('huskDark', { color: PALETTE.huskDark, roughness: 0.85 });

  const bodyGeo = new THREE.CapsuleGeometry(0.26, 0.32, 4, 12);
  bodyGeo.scale(1.0, 1.0, 0.8);
  const body = new THREE.Mesh(bodyGeo, shellMat);
  body.position.y = 0.06;
  body.castShadow = true;

  // A pale mask face — the one high-contrast feature, so the eye finds the
  // facing direction instantly.
  const maskGeo = new THREE.SphereGeometry(0.19, 14, 12);
  maskGeo.scale(0.85, 1.15, 0.6);
  const mask = new THREE.Mesh(maskGeo, materials.solid('huskMask', { color: 0xe8e2d2, roughness: 0.6 }));
  mask.position.set(0.1, 0.3, 0.16);
  mask.castShadow = true;

  const eyes = new THREE.Group();
  for (const s of [-1, 1]) {
    const eGeo = new THREE.SphereGeometry(0.038, 8, 6);
    const e = new THREE.Mesh(eGeo, darkMat);
    e.position.set(0.16, 0.33, s * 0.07);
    eyes.add(e);
  }

  const horns = new THREE.Group();
  for (const s of [-1, 1]) {
    const hGeo = new THREE.ConeGeometry(0.05, 0.28, 5);
    hGeo.rotateZ(-0.5);
    const hm = new THREE.Mesh(hGeo, shellMat);
    hm.position.set(-0.02, 0.46, s * 0.1);
    hm.castShadow = true;
    horns.add(hm);
  }

  const legs = [];
  for (const s of [-1, 1]) {
    const lGeo = new THREE.CapsuleGeometry(0.038, 0.24, 3, 6);
    lGeo.translate(0, -0.14, 0);
    const l = new THREE.Mesh(lGeo, darkMat);
    l.position.set(0, -0.2, s * 0.11);
    l.castShadow = true;
    g.add(l);
    legs.push(l);
  }

  g.add(body, mask, eyes, horns);
  return { root: g, body, mask, legs, _geos: [bodyGeo, maskGeo] };
}

class Husk {
  constructor(id, def, ctx, physics, materials) {
    this.id = id;
    this.team = 'enemy';
    this.def = def;
    this.ctx = ctx;
    this.physics = physics;
    this.body = physics.createBody({ x: def.x, y: def.y, w: HUSK.width, h: HUSK.height });
    this.rig = buildHusk(materials);
    ctx.scene.add(this.rig.root);
    this.swingId = 0;
    this.reset();
  }

  reset() {
    const b = this.body;
    b.x = this.def.x;
    b.y = this.def.y;
    b.vx = 0;
    b.vy = 0;
    this.hp = this.def.hp ?? HUSK.hp;
    this.inert = !!this.def.inert;
    this.dead = false;
    this.deathTimer = 0;
    this.stagger = 0;
    this.facing = -1;
    this.state = 'patrol';
    this.gait = 0;
    this.aggro = false;
    this._prevX = b.x;
    this._prevY = b.y;
    this.rig.root.visible = true;
  }

  get invulnerable() {
    return this.dead || this.deathTimer > 0;
  }

  hurtbox() {
    return { x: this.body.x, y: this.body.y, w: HUSK.width, h: HUSK.height };
  }

  takeDamage(amount, dirX) {
    if (this.invulnerable) return false;
    this.hp -= amount;
    this.stagger = HUSK.staggerSteps;
    if (!this.inert) {
      this.body.vx = dirX * HUSK.knockback;
      this.body.vy = 3.2;
      this.aggro = true;
    }
    if (this.hp <= 0) {
      this.dead = true;
      this.deathTimer = HUSK.deathSteps;
      this.ctx.events.emit('enemy:death', { id: this.id, x: this.body.x, y: this.body.y });
    }
    return true;
  }

  fixedUpdate(h, ctx, player) {
    const b = this.body;
    this._prevX = b.x;
    this._prevY = b.y;

    if (this.deathTimer > 0) {
      this.deathTimer--;
      b.vy -= 42 * h;
      this.physics.move(b, b.vx * h, b.vy * h);
      b.vx *= 0.9;
      if (this.deathTimer === 0) this.rig.root.visible = false;
      return;
    }
    if (this.dead) return;

    if (this.inert) {
      // A test fixture, not an enemy: it holds still, never aggros and never
      // deals contact damage, so a measurement of the nail measures the nail.
      this.state = this.stagger > 0 ? 'stagger' : 'inert';
      if (this.stagger > 0) this.stagger--;
      b.vx *= 0.82;
      b.vy -= 42 * h;
      this.physics.move(b, b.vx * h, b.vy * h);
      return;
    }

    if (this.stagger > 0) {
      this.stagger--;
      this.state = 'stagger';
    } else {
      const dx = player.body.x - b.x;
      const dist = Math.abs(dx);
      const dy = Math.abs(player.body.y - b.y);

      if (!this.aggro && dist < HUSK.aggroRange && dy < 3) this.aggro = true;
      else if (this.aggro && dist > HUSK.loseRange) this.aggro = false;

      if (this.aggro && !player.dead) {
        this.state = 'chase';
        this.facing = Math.sign(dx) || this.facing;
        b.vx = this.facing * HUSK.chaseSpeed;
      } else {
        this.state = 'patrol';
        const [lo, hi] = this.def.patrol ?? [b.x - 3, b.x + 3];
        if (b.x <= lo) this.facing = 1;
        else if (b.x >= hi) this.facing = -1;
        b.vx = this.facing * HUSK.patrolSpeed;
      }

      // Turn at a wall or at the edge of the surface, so a husk never walks off
      // a platform. Nothing reads as broken faster than an enemy falling into a pit.
      if (b.wallLeft) this.facing = 1;
      if (b.wallRight) this.facing = -1;
      if (b.grounded) {
        const probeX = b.x + this.facing * (HUSK.width / 2 + 0.25);
        if (this.physics.groundHeight(probeX, b.y) < b.y - HUSK.height / 2 - 0.4) {
          this.facing *= -1;
          b.vx = this.facing * Math.abs(b.vx);
        }
      }
    }

    b.vy -= 42 * h;
    if (b.vy < -26) b.vy = -26;
    this.physics.move(b, b.vx * h, b.vy * h);
    this.gait += Math.abs(b.vx) * h * 6;

    // Contact damage, routed through the arbiter so it dedups and emits like
    // every other hit.
    this.swingId++;
    ctx.peek('combat')?.strike({
      owner: this.id,
      team: 'enemy',
      swing: this.swingId,
      dir: 'side',
      facing: this.facing,
      x: b.x,
      y: b.y,
      reach: HUSK.width,
      width: HUSK.height,
      damage: HUSK.contactDamage,
    });
  }

  pose(alpha, t) {
    const r = this.rig.root;
    const b = this.body;
    r.position.set(this._prevX + (b.x - this._prevX) * alpha, this._prevY + (b.y - this._prevY) * alpha, 0);
    r.scale.x = this.facing;

    if (this.deathTimer > 0) {
      const k = this.deathTimer / HUSK.deathSteps;
      r.rotation.z = (1 - k) * 1.6;
      r.scale.setScalar(Math.max(0.01, k));
      r.scale.x *= this.facing;
      return;
    }
    r.rotation.z = this.state === 'stagger' ? Math.sin(t * 40) * 0.16 : Math.sin(this.gait) * 0.07;
    r.scale.setScalar(1);
    r.scale.x = this.facing;
    const bob = Math.abs(Math.sin(this.gait)) * 0.06;
    this.rig.body.position.y = 0.06 + bob;
    for (let i = 0; i < this.rig.legs.length; i++) {
      this.rig.legs[i].rotation.z = Math.sin(this.gait + i * Math.PI) * 0.5;
    }
  }

  snapshot() {
    return {
      x: this.body.x,
      y: this.body.y,
      vx: this.body.vx,
      vy: this.body.vy,
      hp: this.hp,
      state: this.state,
      facing: this.facing,
      dead: this.dead,
    };
  }
}

export class EnemySystem {
  static id = 'enemies';
  static deps = ['physics', 'combat', 'player', 'materials'];

  constructor() {
    this.entities = [];
    this._stage = 'none';
  }

  async init(ctx) {
    this.ctx = ctx;
    const physics = ctx.get('physics');
    const materials = ctx.get('materials');
    const combat = ctx.get('combat');
    this.player = ctx.get('player');

    LEVEL.enemies.forEach((def, i) => {
      const e = new Husk(`husk${i}`, def, ctx, physics, materials);
      this.entities.push(e);
      combat.register(e.id, e);
    });
  }

  fixedUpdate(h, ctx) {
    for (const e of this.entities) e.fixedUpdate(h, ctx, this.player);
  }

  update(dt, ctx) {
    for (const e of this.entities) e.pose(ctx.time.alpha, ctx.time.elapsed);
  }

  /** Stage a scripted encounter for a shot. */
  debugStage(name) {
    this._stage = name;
    if (name === 'duel') {
      const e = this.entities[0];
      if (!e) return;
      e.reset();
      e.body.x = this.player.body.x + 1.5;
      e.body.y = this.player.body.y;
      e.aggro = true;
      e.facing = -1;
    } else if (name === 'none') {
      for (const e of this.entities) e.reset();
    }
  }

  snapshot() {
    return { stage: this._stage, list: this.entities.map((e) => e.snapshot()) };
  }

  reset() {
    this._stage = 'none';
    for (const e of this.entities) e.reset();
  }

  dispose() {
    for (const e of this.entities) {
      for (const g of e.rig._geos) g.dispose();
      e.rig.root.removeFromParent();
    }
    this.entities.length = 0;
  }
}
