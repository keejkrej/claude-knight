import * as THREE from 'three';
import { Registry, EventBus } from './registry.js';
import { FIXED_DT, MAX_SUBSTEPS } from './config.js';
import { Input } from './input.js';
import { Rng } from './rng.js';

/**
 * The Engine owns the clock and sequences subsystems. It knows nothing about
 * what any of them do.
 *
 * The central invariant: **simulation is a pure function of (seed, input tape,
 * step count)**. Rendering observes it and never feeds back into it. Concretely:
 *
 *   fixedUpdate  — 120 Hz, deterministic, the ONLY place gameplay state changes.
 *   update       — once per rendered frame, presentation only: interpolation,
 *                  camera smoothing, particles, animation phase. If you mutate
 *                  gameplay state here, the replay gate will start flapping and
 *                  the feel numbers stop meaning anything.
 *
 * That split is what lets `engine.simulate(n)` run the game with no renderer,
 * no browser frame loop and no wall clock at all — which is how the feel and
 * replay gates get exact, fast answers (tools/feel.mjs, tools/replay.mjs).
 *
 * Frame order:
 *   1. fixedStep() xN  — input.beginStep, then every fixedUpdate
 *   2. update(dt)
 *   3. lateUpdate(dt)
 *   4. render subsystem draws
 */
export class Engine {
  constructor({ canvas, config }) {
    this.canvas = canvas;
    this.config = config;
    this.registry = new Registry();
    this.events = new EventBus();
    this.input = new Input(canvas, config);
    this.seed = config.deterministic ? 0x0c1a4bde : (Math.random() * 2 ** 32) >>> 0;
    this.rng = new Rng(this.seed);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(config.fov, 16 / 9, 0.1, 400);

    this.time = {
      /** Simulated seconds — step * FIXED_DT. Exact, never drifts. */ elapsed: 0,
      /** Unscaled wall-clock seconds since start. Presentation only. */ raw: 0,
      /** Last rendered frame's delta in seconds. Presentation only. */ dt: 0,
      fixed: FIXED_DT,
      /** Interpolation factor between the last two fixed steps, 0..1. */ alpha: 0,
      /** Time scale. Hitstop sets this to 0 without stopping rendering. */ scale: 1,
      /** Rendered frames since boot. */ frame: 0,
      /** Fixed simulation steps since boot. The authoritative gameplay clock. */ step: 0,
      /** Steps swallowed by hitstop. Not part of `step` — the sim did not advance. */ frozen: 0,
    };

    this.ctx = {
      engine: this,
      scene: this.scene,
      camera: this.camera,
      canvas,
      config,
      events: this.events,
      input: this.input,
      time: this.time,
      rng: this.rng,
      get: (id) => this.registry.get(id),
      peek: (id) => this.registry.peek(id),
      has: (id) => this.registry.has(id),
    };

    /** Called after every fixed step with (step, ctx). Used by dev probes. */
    this.stepHooks = [];

    /**
     * Hitstop: freeze the simulation for N fixed steps while rendering keeps
     * running. Combat impact is mostly this. Requested via `engine.hitstop(n)`.
     */
    this._hitstopSteps = 0;

    this._accum = 0;
    this._last = 0;
    this._running = false;
    this._onResize = () => this.resize();
  }

  add(SystemClass, opts) {
    this.registry.add(new SystemClass(opts));
    return this;
  }

  async init() {
    const order = this.registry.resolve();
    for (const sys of order) {
      const t0 = performance.now();
      await sys.init?.(this.ctx);
      const ms = performance.now() - t0;
      if (ms > 40) console.info(`[engine] ${sys.constructor.id} init ${ms.toFixed(0)}ms`);
    }
    this.input.attach();
    addEventListener('resize', this._onResize);
    this.resize();
    return this;
  }

  resize() {
    const w = Math.max(1, this.canvas.clientWidth || innerWidth);
    const h = Math.max(1, this.canvas.clientHeight || innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    for (const sys of this.registry.with('resize')) sys.resize(w, h, this.ctx);
    this.events.emit('resize', { width: w, height: h });
  }

  /** Freeze the simulation for `steps` fixed steps. Rendering continues. */
  hitstop(steps) {
    this._hitstopSteps = Math.max(this._hitstopSteps, steps | 0);
  }

  /**
   * Advance the simulation by exactly one fixed step. Deterministic: touches no
   * wall clock, no Math.random, and no renderer.
   */
  fixedStep() {
    if (this._hitstopSteps > 0) {
      this._hitstopSteps--;
      this.time.frozen++;
      // Input edges still need to be consumed during hitstop, otherwise a press
      // that lands inside the freeze is silently swallowed.
      this.input.beginStep(this.time.step);
      // Hooks still fire, flagged, so a trace shows the freeze as real elapsed
      // time. Without this, hitstop is invisible to the feel gate — it would
      // measure the game's clock rather than the player's.
      this._frozen = true;
      for (const h of this.stepHooks) h(this.time.step, this.ctx);
      this._frozen = false;
      return false;
    }
    const t = this.time;
    this.input.beginStep(t.step);
    for (const sys of this.registry.with('fixedUpdate')) sys.fixedUpdate(FIXED_DT, this.ctx);
    t.step++;
    t.elapsed = t.step * FIXED_DT;
    for (const h of this.stepHooks) h(t.step, this.ctx);
    return true;
  }

  /**
   * Run `n` fixed steps with no rendering and no frame loop. This is the entry
   * point the gameplay gates use — it is orders of magnitude faster than pumping
   * rAF and cannot be perturbed by anything the renderer does.
   */
  simulate(n) {
    for (let i = 0; i < n; i++) this.fixedStep();
    return this.time.step;
  }

  /** Presentation-only pass: interpolation, cameras, particles, draw. */
  present(dt) {
    const t = this.time;
    t.dt = dt;
    t.frame++;
    for (const sys of this.registry.with('update')) sys.update(dt, this.ctx);
    for (const sys of this.registry.with('lateUpdate')) sys.lateUpdate(dt, this.ctx);
    const render = this.registry.peek('render');
    render?.render?.(this.ctx);
  }

  start() {
    if (this._running) return;
    this._running = true;
    this._last = performance.now();
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  stop() {
    this._running = false;
  }

  _loop(now) {
    if (!this._running) return;
    requestAnimationFrame(this._loop);
    this.step(now);
  }

  /** Advance one rendered frame. Exposed so the harness can pump frames by hand. */
  step(now = performance.now()) {
    const t = this.time;
    // Clamp so a tab switch or a breakpoint cannot teleport the simulation.
    const rawDt = Math.min(0.1, Math.max(0, (now - this._last) / 1000));
    this._last = now;
    t.raw += rawDt;

    this._accum += rawDt * t.scale;
    let steps = 0;
    while (this._accum >= FIXED_DT && steps < MAX_SUBSTEPS) {
      this.fixedStep();
      this._accum -= FIXED_DT;
      steps++;
    }
    if (steps === MAX_SUBSTEPS) this._accum = 0; // shed the backlog, don't spiral
    t.alpha = this._accum / FIXED_DT;

    this.present(rawDt);
  }

  dispose() {
    this.stop();
    removeEventListener('resize', this._onResize);
    this.input.detach();
    for (const sys of [...this.registry.ordered].reverse()) sys.dispose?.();
    this.events.clear();
    this.stepHooks.length = 0;
  }
}
