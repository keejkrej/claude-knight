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
  alertSteps: 42,
  staggerSteps: 22,
  knockback: 6.5,
  deathSteps: 45,
  leapRange: 7.5,
  leapChargeSteps: 48,
  leapCooldownSteps: 110,
  leapVx: 7.2,
  leapVy: 10.8,
};

function buildHusk(materials, type = 'husk') {
  const leaper = type === 'leaper';
  const g = new THREE.Group();
  const darkMat = materials.solid('huskDark', { color: PALETTE.huskDark, roughness: 0.85 });
  const carapaceMat = materials.solid(leaper ? 'leaperCarapace' : 'huskCarapace', {
    color: leaper ? 0x63736b : 0x8b8f84,
    roughness: 0.9,
  });
  const maskMat = materials.solid('huskMask', { color: 0xe8e2d2, roughness: 0.68 });
  const leaperEyeMat = leaper
    ? materials.solid('leaperEye', {
        color: 0xd99045,
        emissive: 0xd99045,
        emissiveIntensity: 1.1,
        roughness: 0.35,
      })
    : darkMat;
  const geos = [];

  // Low, hunched thorax: broad shoulders and a rear-heavy outline make this a
  // creature with a facing direction, rather than an upright collision capsule.
  const bodyGeo = new THREE.IcosahedronGeometry(0.38, 1);
  bodyGeo.scale(leaper ? 1.08 : 0.86, leaper ? 0.68 : 0.72, 0.68);
  const body = new THREE.Mesh(bodyGeo, carapaceMat);
  body.position.set(-0.015, -0.01, 0);
  body.rotation.z = -0.16;
  body.castShadow = true;

  const carapaceGeo = new THREE.DodecahedronGeometry(0.23, 0);
  carapaceGeo.scale(1.12, 0.9, 0.76);
  const carapace = new THREE.Mesh(carapaceGeo, carapaceMat);
  carapace.position.set(-0.17, 0.16, -0.015);
  carapace.rotation.z = -0.2;
  carapace.castShadow = true;

  // Overlapping rear plates break the single-ball silhouette into an insect
  // abdomen. Keep them inside the hurtbox's visual tolerance: anatomy may make
  // facing clearer, but must not imply a whole extra body length to hit.
  const abdomen = new THREE.Group();
  for (let i = 0; i < 2; i++) {
    const segmentGeo = new THREE.DodecahedronGeometry(0.225 - i * 0.04, 0);
    segmentGeo.scale(1.16, 0.78, 0.72);
    const segment = new THREE.Mesh(segmentGeo, carapaceMat);
    segment.position.set(-0.29 - i * 0.18, 0.075 - i * 0.065, -0.015);
    segment.rotation.z = -0.16 + i * 0.1;
    segment.castShadow = true;
    abdomen.add(segment);
    geos.push(segmentGeo);
  }

  // The pale faceted mask and forward beak are the high-contrast directional
  // read. Their asymmetry survives when the whole enemy is only a few pixels.
  const maskGeo = new THREE.DodecahedronGeometry(0.22, 0);
  maskGeo.scale(leaper ? 1.0 : 1.2, leaper ? 0.82 : 1.0, 0.58);
  const mask = new THREE.Mesh(maskGeo, maskMat);
  mask.position.set(0.22, 0.22, 0.035);
  mask.rotation.z = -0.28;
  mask.castShadow = true;

  const beakGeo = new THREE.ConeGeometry(0.075, 0.34, 5);
  beakGeo.rotateZ(-Math.PI / 2);
  const beak = new THREE.Mesh(beakGeo, maskMat);
  beak.position.set(0.43, 0.17, 0.035);
  beak.castShadow = true;

  // One tall brow plate separates the head from the similarly sized abdomen
  // even when the legs and surface contact disappear into a wide shot.
  const browGeo = new THREE.ConeGeometry(0.095, 0.34, 5);
  const brow = new THREE.Mesh(browGeo, maskMat);
  brow.position.set(0.29, 0.46, 0.025);
  brow.rotation.z = -0.16;
  brow.castShadow = true;

  // A forked pair of mask mandibles gives the tiny side-on read a clear face
  // and attack direction. The old single cone collapsed into the pale mask at
  // gameplay distance, leaving the whole creature looking like a rounded prop.
  const mandibles = new THREE.Group();
  for (const side of [-1, 1]) {
    const mandibleGeo = new THREE.ConeGeometry(0.072, 0.46, 5);
    mandibleGeo.rotateZ(-Math.PI / 2);
    const mandible = new THREE.Mesh(mandibleGeo, maskMat);
    mandible.position.set(0.57, 0.17 + side * 0.12, 0.025);
    mandible.rotation.z = side * 0.42;
    mandible.castShadow = true;
    mandibles.add(mandible);
    geos.push(mandibleGeo);
  }

  // A single broad socket survives the gameplay camera as a face-sized value
  // break. Paired bead eyes collapsed below a pixel and left the pale mask
  // reading as an inanimate capsule; the restrained near-side eye now sits
  // inside one unmistakable dark facial plane.
  const eyes = new THREE.Group();
  const socketGeo = new THREE.DodecahedronGeometry(0.12, 0);
  socketGeo.scale(1.3, 0.72, 0.24);
  const socket = new THREE.Mesh(socketGeo, darkMat);
  socket.position.set(leaper ? 0.36 : 0.33, leaper ? 0.25 : 0.28, 0.125);
  eyes.add(socket);
  geos.push(socketGeo);

  const eyeGeo = new THREE.SphereGeometry(leaper ? 0.036 : 0.027, 8, 6);
  const eye = new THREE.Mesh(eyeGeo, leaper ? leaperEyeMat : maskMat);
  eye.position.set(leaper ? 0.385 : 0.355, leaper ? 0.26 : 0.29, 0.16);
  eyes.add(eye);
  geos.push(eyeGeo);

  let jaw = null;
  if (leaper) {
    const jawGeo = new THREE.ConeGeometry(0.085, 0.3, 5);
    jawGeo.rotateZ(-Math.PI / 2);
    jaw = new THREE.Mesh(jawGeo, darkMat);
    jaw.position.set(0.48, 0.03, 0.03);
    jaw.rotation.z = -0.12;
    jaw.castShadow = true;
    g.add(jaw);
    geos.push(jawGeo);
  }

  const spines = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const spineGeo = new THREE.ConeGeometry(0.055 + i * 0.008, 0.22 + i * 0.035, 5);
    spineGeo.rotateZ(0.28 - i * 0.08);
    const spine = new THREE.Mesh(spineGeo, darkMat);
    spine.position.set(-0.28 + i * 0.11, 0.43 - i * 0.015, -0.02);
    spine.castShadow = true;
    spines.add(spine);
    geos.push(spineGeo);
  }

  const legs = [];
  for (let pair = 0; pair < 2; pair++) {
    for (const side of [-1, 1]) {
      // The camera sees the leaper side-on. A duplicated far-side pair merged
      // into a black knot, so the near pair alone carries the readable outline.
      if (leaper && side < 0) continue;
      if (leaper) {
        const leg = new THREE.Group();
        leg.position.set(-0.17 + pair * 0.34, -0.18, side * 0.15);
        leg.rotation.z = pair === 0 ? -0.42 : 0.36;
        leg.rotation.x = side * 0.28;
        // One bold folded rear pair stores the jump; the short front pair props
        // up the head. Fewer masses survive at gameplay scale better than four
        // equally thin crossed sticks.
        const upperGeo = new THREE.CapsuleGeometry(pair === 0 ? 0.09 : 0.065, pair === 0 ? 0.42 : 0.24, 3, 6);
        upperGeo.translate(0, pair === 0 ? -0.23 : -0.14, 0);
        const upper = new THREE.Mesh(upperGeo, darkMat);
        upper.rotation.z = pair === 0 ? -0.48 : 0.4;
        upper.castShadow = true;
        leg.add(upper);
        geos.push(upperGeo);
        if (pair === 0) {
          const shinGeo = new THREE.CapsuleGeometry(0.082, 0.48, 3, 6);
          shinGeo.translate(0, -0.25, 0);
          const shin = new THREE.Mesh(shinGeo, darkMat);
          shin.position.set(-0.19, -0.38, 0);
          shin.rotation.z = 0.82;
          shin.castShadow = true;
          leg.add(shin);
          geos.push(shinGeo);
        }
        g.add(leg);
        legs.push(leg);
      } else {
        // One bold near-side pair survives the ledge value at wide scale.
        // Four hairline legs previously overlapped into the platform and made
        // the walker read as an oval prop regardless of its authored mask.
        if (side < 0) continue;
        const legGeo = new THREE.CapsuleGeometry(0.072, 0.34, 3, 6);
        legGeo.translate(0, -(0.34 / 2 + 0.01), 0);
        const leg = new THREE.Mesh(legGeo, darkMat);
        leg.position.set(-0.17 + pair * 0.35, -0.18, side * 0.18);
        leg.rotation.z = pair === 0 ? -0.5 : 0.44;
        leg.rotation.x = side * 0.28;
        leg.castShadow = true;
        g.add(leg);
        legs.push(leg);
        geos.push(legGeo);
      }
    }
  }

  geos.push(bodyGeo, carapaceGeo, maskGeo, beakGeo, browGeo);
  g.add(body, abdomen, carapace, mask, beak, brow, mandibles, eyes, spines);

  // A back-face outline makes a connected nail unmistakable without bleaching
  // away the mask, carapace and dark limbs that explain what was hit. The
  // slightly enlarged clone shares geometry and only exposes its outward rim;
  // the authored creature remains visible through the held hitstop frame.
  const flashMat = new THREE.MeshBasicMaterial({
    color: PALETTE.damage,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    fog: false,
    side: THREE.BackSide,
  });
  const hitFlash = g.clone(true);
  hitFlash.name = 'hitFlash';
  hitFlash.scale.setScalar(1.04);
  hitFlash.visible = false;
  hitFlash.traverse((part) => {
    if (!part.isMesh) return;
    part.material = flashMat;
    part.castShadow = false;
    part.receiveShadow = false;
    part.renderOrder = 12;
  });
  g.add(hitFlash);

  return { root: g, body, mask, spines, legs, hitFlash, _geos: geos, _materials: [flashMat] };
}

class Husk {
  constructor(id, def, ctx, physics, materials) {
    this.id = id;
    this.team = 'enemy';
    this.def = def;
    this.ctx = ctx;
    this.physics = physics;
    this.body = physics.createBody({ x: def.x, y: def.y, w: HUSK.width, h: HUSK.height });
    this.rig = buildHusk(materials, def.type);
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
    this.alert = 0;
    this.leapCharge = 0;
    this.leapCooldown = 0;
    this.facing = -1;
    this.state = 'patrol';
    this.gait = 0;
    this.aggro = false;
    this._prevX = b.x;
    this._prevY = b.y;
    this.rig.root.visible = true;
    this.rig.hitFlash.visible = false;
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
    } else if (this.def.type === 'leaper') {
      const dx = player.body.x - b.x;
      const dist = Math.abs(dx);
      const dy = Math.abs(player.body.y - b.y);
      if (this.leapCooldown > 0) this.leapCooldown--;

      if (!b.grounded) {
        this.state = 'leap';
      } else if (this.leapCharge > 0) {
        this.leapCharge--;
        this.state = 'crouch';
        this.facing = Math.sign(dx) || this.facing;
        b.vx *= 0.62;
        if (this.leapCharge === 0) {
          b.vx = this.facing * HUSK.leapVx;
          b.vy = HUSK.leapVy;
          this.leapCooldown = HUSK.leapCooldownSteps;
          this.state = 'leap';
        }
      } else if (dist < HUSK.leapRange && dy < 3 && this.leapCooldown === 0 && !player.dead) {
        this.leapCharge = HUSK.leapChargeSteps;
        this.state = 'crouch';
        this.facing = Math.sign(dx) || this.facing;
        b.vx = 0;
      } else {
        this.state = 'watch';
        this.facing = Math.sign(dx) || this.facing;
        b.vx = 0;
      }
    } else {
      const dx = player.body.x - b.x;
      const dist = Math.abs(dx);
      const dy = Math.abs(player.body.y - b.y);

      if (!this.aggro && dist < HUSK.aggroRange && dy < 3) {
        this.aggro = true;
        this.alert = HUSK.alertSteps;
      }
      else if (this.aggro && dist > HUSK.loseRange) this.aggro = false;

      if (this.alert > 0) {
        this.alert--;
        this.state = 'alert';
        this.facing = Math.sign(dx) || this.facing;
        b.vx *= 0.72;
      } else if (this.aggro && !player.dead) {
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
    const canContact = this.def.type === 'leaper' ? this.state === 'leap' : this.state !== 'alert';
    if (canContact) {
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
  }

  pose(alpha, t) {
    const r = this.rig.root;
    const b = this.body;
    r.position.set(this._prevX + (b.x - this._prevX) * alpha, this._prevY + (b.y - this._prevY) * alpha, 0);
    r.scale.x = this.facing;

    if (this.deathTimer > 0) {
      this.rig.hitFlash.visible = false;
      const k = this.deathTimer / HUSK.deathSteps;
      r.rotation.z = (1 - k) * 1.6;
      r.scale.setScalar(Math.max(0.01, k));
      r.scale.x *= this.facing;
      return;
    }
    r.scale.setScalar(1);
    r.scale.x = this.facing;
    this.rig.mask.rotation.z = -0.28;
    this.rig.mask.position.y = 0.22;
    this.rig.spines.scale.setScalar(1);
    this.rig.hitFlash.visible = this.stagger > HUSK.staggerSteps - 10;
    if (this.def.type === 'leaper') this.rig.spines.scale.y = 1.25;
    if (this.state === 'stagger') {
      // Hold a readable recoil silhouette even while hitstop freezes simulation.
      r.rotation.z = -Math.sign(b.vx || this.facing) * 0.24;
      r.scale.y = 0.84;
    } else if (this.state === 'alert') {
      const k = 1 - this.alert / HUSK.alertSteps;
      const flare = Math.sin(k * Math.PI);
      r.rotation.z = -this.facing * (0.2 + flare * 0.16);
      r.scale.x = this.facing * (1.12 - k * 0.12);
      r.scale.y = 0.7 + k * 0.3;
      this.rig.mask.rotation.z = -0.28 + flare * 0.5;
      this.rig.mask.position.y = 0.22 + flare * 0.2;
      this.rig.spines.scale.y = 1 + flare * 0.85;
    } else if (this.state === 'crouch') {
      const k = this.leapCharge / HUSK.leapChargeSteps;
      r.position.y -= 0.18;
      r.rotation.z = this.facing * 0.28;
      r.scale.x = this.facing * (1.18 - k * 0.08);
      r.scale.y = 0.76;
      this.rig.spines.scale.y = 1.5;
      this.rig.mask.position.y = 0.08;
    } else if (this.state === 'leap') {
      r.rotation.z = -this.facing * 0.3;
      r.scale.x = this.facing * 0.86;
      r.scale.y = 1.18;
      this.rig.mask.position.y = 0.3;
    } else {
      r.rotation.z = Math.sin(this.gait) * 0.07;
    }
    const bob = Math.abs(Math.sin(this.gait)) * 0.06;
    this.rig.body.position.y = 0.06 + bob;
    for (let i = 0; i < this.rig.legs.length; i++) {
      this.rig.legs[i].rotation.z = Math.sin(this.gait + i * Math.PI) * 0.5;
    }
    if (this.state === 'crouch') {
      const folds = [-1.12, 1.12, -0.82, 0.82];
      for (let i = 0; i < this.rig.legs.length; i++) this.rig.legs[i].rotation.z = folds[i];
    } else if (this.state === 'leap') {
      for (let i = 0; i < this.rig.legs.length; i++) {
        this.rig.legs[i].rotation.z = (i % 2 === 0 ? -1 : 1) * 1.28;
      }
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
      for (const other of this.entities) other.reset();
      const e = this.entities[0];
      if (!e) return;
      for (let i = 1; i < this.entities.length; i++) {
        this.entities[i].dead = true;
        this.entities[i].rig.root.visible = false;
      }
      e.body.x = this.player.body.x + 1.5;
      e.body.y = this.player.body.y;
      e.aggro = true;
      e.facing = -1;
    } else if (name === 'leaper') {
      for (const other of this.entities) other.reset();
      const e = this.entities.find((other) => other.def.type === 'leaper');
      if (!e) return;
      for (const other of this.entities) {
        if (other === e) continue;
        other.dead = true;
        other.rig.root.visible = false;
      }
      e.body.x = this.player.body.x + 3.2;
      e.body.y = this.player.body.y;
      e.facing = -1;
      e.leapCharge = Math.round(HUSK.leapChargeSteps * 0.72);
      e.state = 'crouch';
    } else if (name === 'husk') {
      for (const other of this.entities) other.reset();
      const e = this.entities.find((other) => other.def.type === 'husk' && !other.def.inert);
      if (!e) return;
      for (const other of this.entities) {
        if (other === e) continue;
        other.dead = true;
        other.rig.root.visible = false;
      }
      // Hold one production husk in a readable patrol stance beside Clawde.
      // Inert routes it through normal gravity/grounding without allowing the
      // screenshot's settle frames to trigger aggro, contact damage, or drift.
      e.body.x = this.player.body.x + 2.15;
      e.body.y = this.player.body.y;
      e.body.vx = 0;
      e.body.vy = 0;
      e._prevX = e.body.x;
      e._prevY = e.body.y;
      e.inert = true;
      e.aggro = false;
      e.alert = 0;
      e.stagger = 0;
      e.facing = -1;
      e.state = 'inert';
      e.gait = 0.65;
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
      for (const material of e.rig._materials) material.dispose();
      e.rig.root.removeFromParent();
    }
    this.entities.length = 0;
  }
}
