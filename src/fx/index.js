import * as THREE from 'three';
import { PALETTE, rgb } from '../materials/palette.js';

/**
 * Particles.
 *
 * Integration happens in fixedUpdate, not update. Particles are cosmetic, but
 * they are spawned by gameplay events, and if their positions advanced on a
 * wall clock then two captures of the same simulated step would show different
 * sparks and the per-pixel gate would never be usable.
 *
 * One pool, one draw call, oldest-recycled allocation. The budget comes from
 * the quality preset and is never exceeded — a particle system that can grow
 * without bound is a frame-time cliff waiting for the worst possible moment.
 */

const PRESETS = {
  dust: { count: 10, speed: 2.2, spread: 1.4, life: 34, size: 0.14, color: 0x8fa6bd, gravity: -6, drag: 0.9 },
  jump: { count: 6, speed: 1.6, spread: 1.2, life: 24, size: 0.11, color: 0x7d94ab, gravity: -4, drag: 0.9 },
  dash: { count: 14, speed: 3.4, spread: 0.7, life: 26, size: 0.13, color: 0xbfe0f5, gravity: 0, drag: 0.86 },
  spark: { count: 18, speed: 8.0, spread: 2.6, life: 22, size: 0.1, color: PALETTE.nail, gravity: -18, drag: 0.88 },
  blood: { count: 22, speed: 6.5, spread: 3.0, life: 40, size: 0.12, color: 0xd8cfb8, gravity: -22, drag: 0.9 },
  hurt: { count: 20, speed: 7.0, spread: 3.0, life: 34, size: 0.13, color: PALETTE.damage, gravity: -14, drag: 0.9 },
  soul: { count: 12, speed: 2.0, spread: 2.4, life: 70, size: 0.1, color: PALETTE.soul, gravity: 3.5, drag: 0.94 },
};

export class FxSystem {
  static id = 'fx';
  static deps = ['render', 'materials'];

  async init(ctx) {
    this.ctx = ctx;
    const cap = ctx.config.q.particleBudget;
    this.cap = cap;
    this.rng = ctx.rng.fork();

    this.px = new Float32Array(cap);
    this.py = new Float32Array(cap);
    this.pvx = new Float32Array(cap);
    this.pvy = new Float32Array(cap);
    this.plife = new Float32Array(cap);
    this.pmax = new Float32Array(cap);
    this.psize = new Float32Array(cap);
    this.pgrav = new Float32Array(cap);
    this.pdrag = new Float32Array(cap);
    this.pcol = new Float32Array(cap * 3);
    this.cursor = 0;
    this.alive = 0;

    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(new Float32Array(cap * 3), 3);
    this.aCol = new THREE.BufferAttribute(new Float32Array(cap * 3), 3);
    this.aSize = new THREE.BufferAttribute(new Float32Array(cap), 1);
    this.aAlpha = new THREE.BufferAttribute(new Float32Array(cap), 1);
    for (const a of [this.aPos, this.aCol, this.aSize, this.aAlpha]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('aColor', this.aCol);
    geo.setAttribute('aSize', this.aSize);
    geo.setAttribute('aAlpha', this.aAlpha);
    geo.setDrawRange(0, 0);

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uScale: { value: 600 } },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        uniform float uScale;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = max(1.0, aSize * uScale / -mv.z);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = dot(d, d);
          if (r > 0.25) discard;
          float falloff = 1.0 - smoothstep(0.0, 0.25, r);
          gl_FragColor = vec4(vColor, vAlpha * falloff);
        }
      `,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 50;
    this.points.name = 'fx';
    ctx.scene.add(this.points);
    this._geo = geo;
    this._mat = mat;

    // A directional contact burst on top of the particle spray. Particles alone
    // read as drifting dots in a still frame; uneven tapered shards preserve the
    // strike direction without resembling a targeting reticle. Everything is
    // preallocated here and reused, like the particle pool.
    const impactMat = new THREE.MeshBasicMaterial({
      color: PALETTE.nail,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
    });
    const shardShape = new THREE.Shape();
    shardShape.moveTo(-0.04, -0.025);
    shardShape.lineTo(0.3, 0);
    shardShape.lineTo(-0.04, 0.025);
    shardShape.closePath();
    const shardGeo = new THREE.ShapeGeometry(shardShape);
    const impact = new THREE.Group();
    const shardAngles = [-0.58, -0.18, 0.24, 0.66];
    const shardScales = [[0.72, 0.7], [1.15, 1], [0.88, 0.8], [0.56, 0.65]];
    for (let i = 0; i < shardAngles.length; i++) {
      const shard = new THREE.Mesh(shardGeo, impactMat);
      shard.rotation.z = shardAngles[i];
      shard.scale.set(shardScales[i][0], shardScales[i][1], 1);
      shard.position.set(0.02, (i - 1.5) * 0.025, 0);
      impact.add(shard);
    }
    impact.position.z = 0.5;
    impact.renderOrder = 60;
    impact.visible = false;
    impact.name = 'impact';
    ctx.scene.add(impact);
    this.impact = impact;
    this._impactMat = impactMat;
    this._shardGeo = shardGeo;
    this._impactLife = 0;
    this._impactMax = 14;

    ctx.events.on('player:land', (e) => e.speed > 4 && this.burst('dust', e.x, e.y, { dirY: 1, scale: Math.min(2, e.speed / 8) }));
    ctx.events.on('player:jump', (e) => this.burst('jump', e.x, e.y - 0.43, { dirY: 1 }));
    ctx.events.on('player:dash', (e) => this.burst('dash', e.x, e.y, { dirX: -e.facing }));
    ctx.events.on('player:damaged', (e) => this.burst('hurt', e.x, e.y));
    ctx.events.on('combat:hit', (e) => {
      this.burst('spark', e.x, e.y, { dirX: e.dirX });
      if (e.attacker !== 'player') return;
      this._impact(e.x, e.y, e.dirX);
      this.burst('blood', e.x, e.y, { dirX: e.dirX, scale: 0.7 });
    });
    ctx.events.on('enemy:death', (e) => {
      this.burst('blood', e.x, e.y, { scale: 1.4 });
      this.burst('soul', e.x, e.y);
    });
  }

  /** Emit a preset. All randomness comes from the forked deterministic stream. */
  burst(preset, x, y, { dirX = 0, dirY = 0, scale = 1 } = {}) {
    const p = PRESETS[preset];
    if (!p) return;
    const [cr, cg, cb] = rgb(p.color);
    const n = Math.round(p.count * scale);
    for (let i = 0; i < n; i++) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.cap;
      const a = this.rng.range(0, Math.PI * 2);
      const sp = p.speed * this.rng.range(0.35, 1) * scale;
      this.px[idx] = x + this.rng.signed() * 0.1;
      this.py[idx] = y + this.rng.signed() * 0.1;
      this.pvx[idx] = Math.cos(a) * sp * p.spread * 0.5 + dirX * sp;
      this.pvy[idx] = Math.sin(a) * sp * 0.5 + dirY * sp * 0.5;
      this.plife[idx] = p.life * this.rng.range(0.7, 1.25);
      this.pmax[idx] = this.plife[idx];
      this.psize[idx] = p.size * this.rng.range(0.6, 1.4) * scale;
      this.pgrav[idx] = p.gravity;
      this.pdrag[idx] = p.drag;
      this.pcol[idx * 3] = cr;
      this.pcol[idx * 3 + 1] = cg;
      this.pcol[idx * 3 + 2] = cb;
    }
  }

  _impact(x, y, dirX) {
    this._impactLife = this._impactMax;
    this.impact.position.x = x + dirX * 0.12;
    this.impact.position.y = y;
    this.impact.rotation.z = dirX < 0 ? Math.PI : 0;
    this.impact.visible = true;
  }

  fixedUpdate(h, ctx) {
    let alive = 0;
    for (let i = 0; i < this.cap; i++) {
      if (this.plife[i] <= 0) continue;
      this.plife[i] -= 1;
      this.pvy[i] += this.pgrav[i] * h;
      const d = Math.pow(this.pdrag[i], h * 120);
      this.pvx[i] *= d;
      this.pvy[i] *= d;
      this.px[i] += this.pvx[i] * h;
      this.py[i] += this.pvy[i] * h;
      alive++;
    }
    this.alive = alive;
    if (this._impactLife > 0) this._impactLife--;
  }

  update(dt, ctx) {
    const pos = this.aPos.array;
    const col = this.aCol.array;
    const size = this.aSize.array;
    const alpha = this.aAlpha.array;
    let n = 0;
    for (let i = 0; i < this.cap; i++) {
      if (this.plife[i] <= 0) continue;
      const k = this.plife[i] / this.pmax[i];
      pos[n * 3] = this.px[i];
      pos[n * 3 + 1] = this.py[i];
      pos[n * 3 + 2] = 0.3;
      col[n * 3] = this.pcol[i * 3];
      col[n * 3 + 1] = this.pcol[i * 3 + 1];
      col[n * 3 + 2] = this.pcol[i * 3 + 2];
      size[n] = this.psize[i] * (0.4 + k * 0.6);
      alpha[n] = Math.min(1, k * 1.8);
      n++;
    }
    this._geo.setDrawRange(0, n);
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = this.aAlpha.needsUpdate = true;

    if (this._impactLife > 0) {
      const k = this._impactLife / this._impactMax;
      const grow = 1 + (1 - k) * 0.4;
      this.impact.visible = true;
      this.impact.scale.set(grow, grow, 1);
      this._impactMat.opacity = Math.min(0.75, k * 1.2);
    } else {
      this.impact.visible = false;
      this._impactMat.opacity = 0;
    }
  }

  snapshot() {
    return { alive: this.alive };
  }

  reset() {
    this.plife.fill(0);
    this.cursor = 0;
    this.alive = 0;
    this.rng = this.ctx.rng.fork();
    this._impactLife = 0;
    this.impact.visible = false;
  }

  dispose() {
    this._geo?.dispose();
    this._mat?.dispose();
    this.points?.removeFromParent();
    this._shardGeo?.dispose();
    this._impactMat?.dispose();
    this.impact?.removeFromParent();
  }
}
