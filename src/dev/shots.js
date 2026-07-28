import { Tape, TAPES } from './tapes.js';
import { Tracer, worldSnapshot, hashSnapshot, hashTrace } from './probe.js';
import { autopilot } from './autopilot.js';
import { SPAWNS } from '../world/level.js';

/**
 * Named shots the screenshot harness can request, plus the whole in-page dev API.
 *
 * A shot is:
 *   player  [x, y]        teleport Clawde here before framing
 *   cam     [x, y, z]     explicit camera pose; omit to use the follow camera snapped
 *   look    [x, y]        look target on the gameplay plane
 *   fov     number        override vertical FOV
 *   apply   (engine)      force gameplay state (enemy staged, lantern lit, ...)
 *   press   ['attack']    actions to press on the first simulated step
 *   settle  number        FRAMES to pump after applying, before the shutter
 *   doc     string        what a critic should be judging in this frame
 *
 * `settle` is per-shot on purpose. A muzzle-flash-style transient (nail impact
 * spark, dash afterimage) lives for a handful of steps, so the shot declares
 * exactly which frame after the input the shutter fires on, rather than the
 * harness guessing a global number and the critic reviewing an empty swing.
 */
export const SHOTS = {
  // ---- art direction / environment ----
  hero: {
    player: [6, 3],
    cam: [14, 6.5, 22],
    look: [14, 5],
    settle: 40,
    doc: 'Wide establishing view of the cavern. Reads overall art direction: silhouette hierarchy, palette discipline, depth via parallax and fog.',
  },
  depth: {
    player: [30, 3],
    cam: [34, 5.5, 26],
    look: [34, 5],
    settle: 40,
    doc: 'Deep background stack. Are there 5+ distinguishable parallax planes, each further one cooler, hazier and lower contrast?',
  },
  silhouette: {
    player: [46, 3.4],
    cam: [46.5, 4.2, 9],
    look: [46.5, 4.0],
    settle: 40,
    doc: 'Backlit rim-light shot. Hollow Knight signature: a near-black foreground shape against a glowing background, read purely by outline.',
  },
  lantern: {
    player: [21, 3],
    cam: [21.5, 4.4, 11],
    look: [21.5, 4.2],
    settle: 40,
    doc: 'Practical light source. Falloff, warm/cool separation, bloom restraint, contact shadow under the crab.',
  },
  bench: {
    player: [57, 3.2],
    cam: [57, 4.4, 12],
    look: [57, 4.1],
    settle: 60,
    doc: 'Rest point. The one calm, safe-feeling frame in the game — composition, warmth, stillness.',
  },

  // ---- the character ----
  crab: {
    player: [12, 3],
    cam: [12.3, 3.7, 5.2],
    look: [12.3, 3.5],
    fov: 30,
    settle: 40,
    doc: 'Clawde idle, close. Is he appealing? Read the shell curvature, claw asymmetry, eye stalks, leg contact with the ground, subtle idle breathing.',
  },
  'crab-run': {
    player: [12, 3],
    cam: [12.8, 3.7, 5.6],
    look: [12.8, 3.5],
    fov: 32,
    press: ['right'],
    settle: 26,
    doc: 'Mid-run. Leg cycle, body lean into the direction of travel, shell squash, trailing dust.',
  },
  'crab-jump': {
    player: [12, 3],
    cam: [12.6, 4.6, 6.4],
    look: [12.6, 4.4],
    fov: 34,
    press: ['jump'],
    settle: 14,
    doc: 'Mid-rise. Stretch on the way up, legs tucked, claws raised. Should not look like a static model translated upward.',
  },
  'crab-attack': {
    player: [12, 3],
    cam: [13.0, 3.8, 6.0],
    look: [13.0, 3.6],
    fov: 34,
    press: ['attack'],
    settle: 5,
    doc: 'Nail swing, active frames. Claw arc, slash FX shape, anticipation pose. Captured 5 frames after the press — if the arc is not visible, the timing or the FX is wrong.',
  },
  'crab-dash': {
    player: [12, 3],
    cam: [13.4, 3.7, 6.6],
    look: [13.4, 3.5],
    fov: 34,
    apply: (e) => e.ctx.peek('world')?.debugStage?.('dash'),
    press: ['dash'],
    settle: 8,
    doc: 'Dash. Afterimage trail, motion streak, stretched silhouette.',
  },

  // ---- combat ----
  combat: {
    player: [38.4, 3],
    cam: [39.4, 4.0, 8.5],
    look: [39.4, 3.8],
    apply: (e) => e.ctx.peek('enemies')?.debugStage?.('duel'),
    press: ['attack'],
    settle: 6,
    doc: 'Nail connecting with a husk. Impact spark, hitstop pose, knockback, damage read. Every hit must have visible weight.',
  },
  husk: {
    player: [38.4, 3],
    cam: [39.5, 3.9, 7.0],
    look: [39.5, 3.7],
    fov: 32,
    apply: (e) => e.ctx.peek('enemies')?.debugStage?.('husk'),
    settle: 20,
    doc: 'Regular husk beside Clawde at gameplay-readable scale. Judge its creature silhouette, clear facing, facial plane, grounded foot contact, and distinction from both the long-legged leaper and a generic gray capsule.',
  },
  leaper: {
    player: [38.4, 3],
    cam: [40.0, 4.0, 8.5],
    look: [40.0, 3.8],
    apply: (e) => e.ctx.peek('enemies')?.debugStage?.('leaper'),
    settle: 12,
    doc: 'Leaper anticipation. Its long-legged crouch and raised spines must advertise an imminent committed jump before it becomes dangerous.',
  },
  hazard: {
    player: [50, 3],
    cam: [51, 4.2, 10],
    look: [51, 4.0],
    apply: (e) => e.ctx.peek('world')?.debugStage?.('hazard'),
    settle: 40,
    doc: 'Spike pit / hazard readability. Danger must be legible in one glance without a tutorial.',
  },
  shortcut: {
    player: [59.5, 3],
    cam: [52.2, 5.0, 18],
    look: [52.2, 3.5],
    apply: (e) => e.ctx.peek('world')?.debugStage?.('shortcut'),
    settle: 5,
    doc: 'Opened return shortcut. The new bridge must read as traversable across the formerly locked spike chasm.',
  },

  // ---- interface ----
  hud: {
    player: [6, 3],
    cam: [10, 5.5, 18],
    look: [10, 4.6],
    apply: (e) => e.ctx.peek('ui')?.debugState?.('damaged'),
    settle: 40,
    doc: 'HUD at 2 of 5 masks. Diegetic, restrained, readable, never covering the play space.',
  },
  'dash-guide': {
    player: [12, 3],
    cam: [15, 5.0, 14],
    look: [15, 4.2],
    apply: (e) => e.ctx.peek('ui')?.debugState?.('dash-guide'),
    settle: 20,
    doc: 'Dash acquisition tutorial. The new input must be immediately readable, visually tied to the amber shard, and leave the route unobscured.',
  },
  completion: {
    player: [78, 3.4],
    cam: [74.8, 5.2, 18],
    look: [74.8, 4.4],
    apply: (e) => e.ctx.peek('world')?.debugStage?.('shortcut'),
    settle: 20,
    doc: 'Level completion. The destination must be unmistakable, feel earned, and preserve Clawde plus the final platform behind its presentation.',
  },
};

export function installDevApi(engine, { capture = false, lockstep = false } = {}) {
  window.__ENGINE__ = engine;
  window.__SHOTS__ = SHOTS;
  window.__LOCKSTEP__ = !!lockstep;

  const render = () => engine.registry.peek('render');
  const snapInfo = () => {
    const r = render();
    window.__RENDER_INFO__ = {
      frame: engine.time.frame,
      step: engine.time.step,
      calls: r?.renderer?.info.render.calls ?? 0,
      tris: r?.renderer?.info.render.triangles ?? 0,
      programs: r?.renderer?.info.programs?.length ?? 0,
      textures: r?.renderer?.info.memory.textures ?? 0,
      geometries: r?.renderer?.info.memory.geometries ?? 0,
    };
  };
  window.__RENDER_INFO__ = null;

  // ---------------------------------------------------------------- stepping

  /**
   * LOCKSTEP (`?capture=1&lockstep=1`) — the determinism fix.
   *
   * The engine's own rAF loop keeps stepping while the driver does round trips
   * (waitForFunction, evaluate, the screenshot RPC itself). How many frames fit
   * inside those round trips is wall-clock dependent, so the step index at the
   * shutter drifts run to run and everything phase-locked to it — animation,
   * particle age, camera smoothing — resolves differently every time.
   *
   * In lockstep the engine NEVER schedules a frame. Frames happen only inside
   * __PUMP__, which advances an exact number, so the step index at the shutter
   * is a constant on every run and every machine.
   */
  const FRAME_DT = 1 / 60;
  const STEPS_PER_FRAME = Math.round(FRAME_DT / engine.time.fixed);

  if (lockstep) {
    engine.start = function () {
      this._running = true;
    };
  }

  /** Advance exactly `n` rendered frames, each an exact number of fixed steps. */
  window.__PUMP__ = (n = 1) =>
    new Promise((resolve) => {
      let i = 0;
      const tick = () => {
        if (lockstep) {
          for (let s = 0; s < STEPS_PER_FRAME; s++) engine.fixedStep();
          engine.time.alpha = 0;
          engine.present(FRAME_DT);
        }
        snapInfo();
        if (++i >= n) resolve({ frame: engine.time.frame, step: engine.time.step });
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

  /** Yield `n` rAFs WITHOUT advancing anything, so the compositor has certainly
   *  picked up the last rendered frame before the shutter. */
  window.__PRESENT__ = (n = 2) =>
    new Promise((resolve) => {
      let i = 0;
      const tick = () => (++i >= n ? resolve(engine.time.step) : requestAnimationFrame(tick));
      requestAnimationFrame(tick);
    });

  /** Pure simulation: no rendering, no rAF, no wall clock. Returns immediately. */
  window.__SIM__ = (n) => engine.simulate(n);

  if (!lockstep) {
    const info = () => {
      snapInfo();
      requestAnimationFrame(info);
    };
    requestAnimationFrame(info);
  }

  // ---------------------------------------------------------------- shots

  window.__APPLY_SHOT__ = (name, opts = {}) => {
    const shot = SHOTS[name];
    if (!shot) return { error: `unknown shot "${name}"`, available: Object.keys(SHOTS) };

    engine.input.enabled = false;
    engine.input.releaseAll();
    engine.input.tape = null;

    const player = engine.registry.peek('player');
    if (shot.player) player?.teleport?.(shot.player[0], shot.player[1]);

    // Clear the previous shot's scripted state. Shots run back to back in one
    // page for the review set, and a staged duel left running will still be
    // swinging through the next three frames otherwise.
    engine.registry.peek('enemies')?.debugStage?.('none');
    engine.registry.peek('world')?.debugStage?.('none');
    engine.registry.peek('ui')?.debugState?.('clean');

    shot.apply?.(engine);

    const cam = engine.registry.peek('camera');
    if (shot.cam) cam?.setManual?.(shot.cam, shot.look ?? [shot.cam[0], shot.cam[1]]);
    else cam?.follow?.();
    if (shot.fov !== undefined) {
      engine.camera.fov = shot.fov;
      engine.camera.updateProjectionMatrix();
    }
    cam?.snap?.();

    for (const a of shot.press ?? []) engine.input.set(a, true);

    engine.events.emit('shot:applied', { name });
    return { applied: name, settle: opts.settle ?? shot.settle ?? 40, doc: shot.doc };
  };

  // ---------------------------------------------------------------- tapes

  /**
   * Run an input tape as pure simulation and return a per-step trace.
   * `tape` is a name from src/dev/tapes.js or an inline `{steps, events}`.
   */
  window.__RUN_TAPE__ = (tape, { reset = true, trace = true, extraSteps = 0, spawn = null } = {}) => {
    const def = typeof tape === 'string' ? TAPES[tape] : tape;
    if (!def) return { error: `unknown tape "${tape}"`, available: Object.keys(TAPES) };

    const spawnName = spawn ?? def.spawn ?? 'chamber';
    const spawnPos = Array.isArray(spawnName) ? spawnName : SPAWNS[spawnName];
    if (!spawnPos) return { error: `unknown spawn "${spawnName}"`, available: Object.keys(SPAWNS) };

    if (reset) window.__RESET__(spawnPos);
    engine.input.enabled = false;
    engine.input.releaseAll();
    engine.input.tape = new Tape(def);

    const tracer = trace ? new Tracer(engine).start() : null;
    const steps = (def.steps ?? 600) + extraSteps;
    engine.simulate(steps);
    const rows = tracer ? tracer.stop() : [];

    engine.input.tape = null;
    engine.input.releaseAll();

    const snap = worldSnapshot(engine);
    return {
      tape: def.name ?? 'inline',
      spawn: spawnName,
      steps,
      hash: hashSnapshot(snap),
      /** The trajectory, not just the destination. See hashTrace in probe.js —
       *  a final-state hash misses any change that ends where it started. */
      pathHash: rows.length ? hashTrace(rows) : null,
      snapshot: snap,
      trace: rows,
    };
  };

  /** Restart the simulation from a clean, seeded state without reloading. */
  window.__RESET__ = (spawn = null) => {
    engine.time.step = 0;
    engine.time.elapsed = 0;
    engine.time.scale = 1;
    engine._hitstopSteps = 0;
    engine._accum = 0;
    engine.rng.seed(engine.seed);
    engine.input.tape = null;
    engine.input.releaseAll();
    engine.input.beginStep(0);
    for (const sys of engine.registry.ordered) sys.reset?.(engine.ctx, spawn);
    return true;
  };

  /** Run the level-integrity bot as pure simulation. See src/dev/autopilot.js. */
  window.__AUTOPILOT__ = (opts = {}) => {
    window.__RESET__(SPAWNS.start);
    return autopilot(engine, opts);
  };

  window.__SNAPSHOT__ = () => worldSnapshot(engine);
  window.__HASH__ = () => hashSnapshot(worldSnapshot(engine));
  window.__TAPES__ = () => Object.keys(TAPES);

  window.__REC__ = () => {
    engine.input.enabled = true;
    engine.input.startRecording();
    return 'recording — call __REC_STOP__("name")';
  };
  window.__REC_STOP__ = (name = 'recorded') => engine.input.stopRecording(name, engine.time.step);

  if (capture) engine.input.enabled = false;

  return { pump: window.__PUMP__, present: window.__PRESENT__, lockstep };
}
