# CLAUDE KNIGHT — engine contract

**Read this before writing code. It is the only coordination mechanism between
agents working in parallel.**

Target: a 2.5D metroidvania in the register of Hollow Knight, starring **Clawde**,
the orange Claude crab. WebGL2 + Three.js r180. **No external art assets** — every
texture, mesh, animation and sound is generated procedurally at load time, so the
game runs fully offline from a clean clone.

2.5D means: gameplay is strictly 2D on the plane `z = 0` (`PLANE_Z` in
`src/core/config.js`), rendered with a perspective camera so the parallax stack
behind it reads as real depth. **Nothing that affects gameplay may depend on `z`.**

## Hard rules

1. **You own your directory. Never edit files outside it.** Another agent owns
   every other directory; your edit will be clobbered or will break them.
2. **Never import another subsystem's module.** Reach it at runtime:
   `const fx = ctx.get('fx')`. This is what makes parallel work safe. The only
   shared imports are `src/core/*`, `src/materials/palette.js` and
   `src/player/tuning.js`, which are data, not behaviour.
3. **No new npm dependencies.** `three` only, and `playwright`/`pngjs`/`vite` for
   tooling. No CDN fetches, no external images, models or audio.
4. **No `Math.random()`, no `Date.now()`, no wall-clock anywhere in gameplay or
   visuals.** Use `ctx.rng` or a `ctx.rng.fork()` you keep. Determinism is not a
   nice-to-have here: `tools/replay.mjs` and `tools/baseline.mjs` both fail the
   moment it breaks, and they are the gates that make every other claim checkable.
   This includes CSS transitions in the HUD — they run on the wall clock.
5. **Gameplay runs in `fixedUpdate` at 120 Hz, never in `update`.** `update` is
   for presentation only: interpolation, animation, camera smoothing, particles.
   A gameplay decision made in `update` is frame-rate dependent and will desync
   the replay gate.
6. **Allocate nothing per frame.** Preallocate vectors, arrays and geometry in
   `init()` and reuse. A `new THREE.Vector3()` inside `update()` is a bug.
7. **Dispose what you create.** Geometries, materials, textures and render
   targets get freed in `dispose()`.
8. **`npm run verify` must pass before you call anything done.** If you break the
   boot, nobody else can work.

## Subsystem interface

```js
export class MySystem {
  static id = 'mysystem';       // unique; how others reach you
  static deps = ['render'];     // ids that must init before you

  async init(ctx) {}            // build resources; may await
  fixedUpdate(h, ctx) {}        // optional, 120 Hz, deterministic gameplay
  update(dt, ctx) {}            // optional, once per rendered frame
  lateUpdate(dt, ctx) {}        // optional, after all update()
  resize(w, h, ctx) {}          // optional
  snapshot() {}                 // optional, see "Determinism" below
  reset() {}                    // optional, restore to spawn state
  dispose() {}                  // optional
}
```

`ctx` provides: `scene`, `camera`, `canvas`, `config`, `events`, `input`, `time`,
`rng`, `get(id)`, `peek(id)`, `has(id)`.

- `time` — `{ elapsed, raw, dt, fixed, alpha, scale, frame, step, frozen }`.
  - `elapsed` is `step * FIXED_DT`: exact simulated seconds, never drifts.
  - `step` is the authoritative gameplay clock. `frame` is presentation only.
  - `alpha` interpolates rendered transforms between the last two fixed steps.
  - `frozen` counts steps swallowed by hitstop — real time passed, the
    simulation did not.
- `config.q` — the active quality preset. Respect `q.shadowMapSize`,
  `q.particleBudget`, `q.bloom`, `q.renderScale`. Never exceed a budget.
- `h` in `fixedUpdate` is always `FIXED_DT` (1/120). It is passed rather than read
  so the signature reads honestly, not so you can vary it. Do not vary it.

## Ownership map

| id | directory | owns |
|---|---|---|
| `render` | `src/render/` | WebGLRenderer, lights, shadows, bloom, colour grade, the final composite |
| `materials` | `src/materials/` | procedural texture baking, the shared material library, **the palette** |
| `world` | `src/world/` | level geometry, parallax stack, foreground occluders, props, lanterns, motes |
| `physics` | `src/physics/` | swept AABB collision, ground/wall probes, hazard queries |
| `player` | `src/player/` | Clawde's state machine, movement, the nail, **and `tuning.js`** |
| `combat` | `src/combat/` | the hit arbiter: hitboxes, hurtboxes, per-swing dedup, damage routing |
| `enemies` | `src/enemies/` | husk AI, enemy rigs, spawning and cleanup |
| `camera` | `src/camera/` | follow, lookahead, deadzone, shake, manual shot framing |
| `fx` | `src/fx/` | the single particle pool and every burst preset |
| `ui` | `src/ui/` | the DOM HUD |
| `audio` | `src/audio/` | Web Audio synthesis. Silent in deterministic mode |
| — | `src/core/` | engine, registry, config, input, rng, prewarm. **Shared: change with care** |
| — | `src/dev/` | shots, tapes, probe, autopilot. The in-page half of the harness |

Two files are read by nearly everyone and are the correct place for cross-cutting
change:

- `src/materials/palette.js` — every colour in the game. Art direction happens here.
- `src/player/tuning.js` — every movement constant **and** `FEEL_TARGETS`, the
  numeric definition of what the game is supposed to feel like.

## Cross-subsystem events

Systems talk through `ctx.events`, never by importing each other.

| event | emitted by | payload |
|---|---|---|
| `player:jump` | player | `{ x, y, kind: 'ground' \| 'wall' \| 'coyote' }` |
| `player:land` | player | `{ x, y, vy }` |
| `player:dash` | player | `{ x, y, dir }` |
| `player:damaged` | player | `{ hp, x, y }` |
| `player:death` | player | `{ x, y }` |
| `combat:hit` | combat | `{ x, y, dir, target, damage }` |
| `enemy:death` | enemies | `{ x, y, type }` |

Emitting is cheap and one-way. If you need a *value* back, use `ctx.get(id)` and
call a method — but prefer events, because an event has no dependency edge.

## Determinism

The whole verification stack rests on one property: **the same inputs produce the
same simulation, bit for bit, on every run and every machine.**

To keep it, a system that holds gameplay state implements:

- `snapshot()` — a plain object of that state. Collected by `worldSnapshot()` in
  `src/dev/probe.js`, hashed with FNV-1a, and compared by `tools/replay.mjs`.
  Include everything that affects future simulation. Exclude anything cosmetic,
  or the hash will churn on changes that do not matter.
- `reset()` — restore to spawn state. Called between tapes. A leaked field here
  makes tape N's result depend on tape N-1, which is the hardest class of bug
  this harness can produce.

Floats are fine. IEEE 754 is deterministic. What is not deterministic is
iteration order over a `Set`/`Map` keyed by object identity, `Math.random`, the
wall clock, and anything derived from frame count rather than step count.

## The frozen chamber

`src/world/level.js` defines a **chamber** far off to the right of the playable
level (x ≈ 100–130): flat floors, a clean wall, a ceiling, and two inert dummies.
Nothing in it is decorative and nothing reaches it during play.

It exists because `tools/feel.mjs` measures jump height, dash distance and nail
timing to four decimal places. If those measurements happened in the real level,
every level-design change would move the numbers and the feel gate would be
measuring the level instead of the character.

**Treat the chamber as frozen.** Adding a lane is fine. Moving an existing floor,
wall or dummy invalidates every blessed measurement and must be a deliberate,
announced change.
