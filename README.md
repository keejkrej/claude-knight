# Claude Knight

A 2.5D metroidvania in the register of Hollow Knight, starring **Clawde**, the
orange Claude crab. Runs in the browser on Three.js. **No art assets** — every
texture, mesh, animation and sound is generated procedurally at load time.

```bash
npm install
npm run dev        # 127.0.0.1:5173
```

Move with arrows or WASD. `Z`/`J` jump, `X`/`K` nail, `C`/`L` dash.

## What this repository is actually about

The game is the excuse. The point is the **verification harness**: an attempt to
give an autonomous agent enough instrumentation that it can tell whether its own
work is getting better, without a human looking at it.

Most of what an agent wants to claim about a game is unfalsifiable as stated.
"The jump feels good." "I didn't change the visuals." "It runs fine." Each of
those is a real question with a real answer, and each one here has a command
that produces it.

```bash
npm run verify     # every gate, ~20 seconds
```

| gate | question it answers |
|---|---|
| `build` | does it compile |
| `playtest` | does it boot, accept input, move, and render without console errors |
| `feel` | do 21 measured movement properties still match their targets |
| `replay` | is the simulation still deterministic, and still producing the same result |
| `solvable` | can a bot still finish the level |
| `shots` | do all 13 review frames still capture |
| `pixels` | is every one of them bit-identical to the blessed baseline |
| `profile` | frame time distribution, hitches, shader stalls, resource leaks |

## How the interesting ones work

**`feel`** runs recorded input tapes through the real simulation in a headless
browser and measures the resulting trajectory — jump apex, time to apex, dash
distance, wall slide speed, nail startup and active frames, hitstop duration. It
never reads the tuning constants back out, so it tests the behaviour rather than
restating the configuration. Coyote time and input buffering are found by
sweeping the press timing until the input stops registering.

All of it happens in a **frozen chamber**: an isolated part of the level with
flat floors, a clean wall and two inert dummies, so that level design changes
cannot move the numbers.

**`replay`** plays ten input tapes, hashes the complete simulation state
afterwards, and compares against a blessed hash. It runs each tape twice in the
same process to catch state leaking between runs, and the hashes are committed so
a change in behaviour on any machine shows up as a diff. This is what makes
"I refactored the player system and changed no behaviour" a checkable statement.

**`pixels`** captures 13 framings in lockstep — the engine never schedules a
frame of its own, so the shutter lands on an exact simulation step every time —
and diffs them per channel against a committed baseline. It fails on a single
moved pixel, because a visual diff that tolerates drift silently accumulates it.

**`profile`** drives frames explicitly and closes each one with a 1×1 `readPixels`
so the timer covers the GPU work. `gl.finish()` was tried first and returned
without waiting, reporting an identical 0.3 ms median at 1.4 and 5.8 megapixels;
`--selftest` now quadruples the pixel count and fails the profiler if the cost
does not rise, because a performance number that does not respond to load is not
a performance number.

## Layout

```
src/core/      engine, registry, config, input, deterministic RNG
src/dev/       shots, input tapes, state probe, level-solving bot
src/render/    renderer, lights, bloom, colour grade
src/materials/ procedural textures and the palette
src/world/     level geometry, parallax, props
src/physics/   swept AABB, ground and wall probes
src/player/    Clawde: state machine, rig, and the tuning + feel targets
src/combat/    hit arbitration
src/enemies/   husks
src/camera/    follow, lookahead, shake
src/fx/        one particle pool
src/ui/        DOM HUD
src/audio/     Web Audio synthesis
tools/         the gates
```

## Docs

- [ARCHITECTURE.md](ARCHITECTURE.md) — the engine contract. Binding.
- [AGENTS.md](AGENTS.md) — how to work here, and the loop.
- [FEEL.md](FEEL.md) — the movement spec, as numbers, with rationale.
- [CRITIC.md](CRITIC.md) — how to look at it, and what is currently wrong.
- [GOAL.md](GOAL.md) — where this is going.
- [prompt.md](prompt.md) — the prompt that starts an autonomous session.

## Prior art

The harness design is lifted from
[Claude-of-Duty](https://github.com/anthropics/claude-of-duty) and adapted from a
first-person shooter to a platformer, where the hard part is not pixels but
*feel* — so the visual gates are joined by deterministic replay, quantified
movement measurement, and a solvability bot.
