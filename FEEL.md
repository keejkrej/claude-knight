# FEEL — the character, as numbers

Movement is the entire game. Everything else is set dressing on top of how it
feels to hold right and press jump. This document is the specification for that
feeling, and `tools/feel.mjs` is the test that it is still true.

## How it works

`src/player/tuning.js` holds two things:

- `TUNING` — the constants the player system actually runs on.
- `FEEL_TARGETS` — the **observable** consequences of those constants, as ranges,
  each with a one-line rationale.

These are deliberately separate. `TUNING.jumpVelocity = 16.14` is an
implementation detail; *"a full jump clears 3.1 m and takes 0.41 s to apex"* is
the design. `tools/feel.mjs` measures the second by running input tapes through
the real simulation in a headless browser and reading the resulting trajectory —
it never reads `TUNING` back out. That is what makes it a test rather than a
tautology: you can rewrite the jump implementation completely, and the gate still
knows whether the jump still feels the same.

Measurements run in the **frozen chamber** (see ARCHITECTURE.md) so that level
design changes cannot move them.

```bash
npm run feel                  # all targets, pass/fail each
node tools/feel.mjs --only=jump
node tools/feel.mjs --verbose # raw measurements too
```

## The targets

### Jump — the one that matters most

| target | range | why |
|---|---|---|
| `jump.height.full` | 2.95–3.25 m | Clears a 3 m ledge. The level is authored against this; changing it re-authors the level. |
| `jump.height.tap` | 0.5–1.45 m | Variable jump height must exist. A tap is a hop, not a jump. |
| `jump.tapRatio` | 0.14–0.48 | tap ÷ full. Approaching 1 means the jump cut is broken. |
| `jump.timeToApex` | 0.33–0.44 s | Under 0.3 s feels twitchy; over 0.5 s feels floaty and slow to control. |
| `jump.airtime` | 0.62–0.82 s | Total time off the ground. Sets the pace of every platforming sequence. |
| `jump.coyoteWindow` | 0.05–0.085 s | Jump still fires this long after walking off a ledge. |
| `jump.bufferWindow` | 0.065–0.1 s | A jump pressed this long before landing is remembered and fires on touchdown. |

Coyote time and input buffering are not polish. They are the difference between
"I missed" and "the game missed", and players do not experience them
consciously — which is exactly why they need a gate rather than a play session.
Both are measured by **sweeping**: the tool binary-walks the press timing until
the jump stops firing, and reports the widest lead that still works.

### Run

| target | range | why |
|---|---|---|
| `run.topSpeed` | 8.2–8.6 m/s | Steady ground speed. |
| `run.timeToTopSpeed` | 0.05–0.14 s | Fast enough to feel direct, slow enough to have weight. |
| `run.stopDistance` | 0.15–0.5 m | Slide after releasing the stick. Zero feels robotic; a metre feels like ice. |

### Landing

| target | range | why |
|---|---|---|
| `landing.recovery` | 0.09–0.11 s | A fall faster than 22 m/s has brief grounded commitment; ordinary jumps recover instantly. |

### Dash

| target | range | why |
|---|---|---|
| `dash.distance` | 3.5–4.3 m | Must clear a gap the jump cannot. |
| `dash.duration` | 0.13–0.17 s | Short enough to be a commitment, not a movement mode. |
| `dash.cooldown` | 0.35–0.45 s | Long enough that dashing is a decision. |

### Wall

| target | range | why |
|---|---|---|
| `wall.slideSpeed` | 4.6–5.4 m/s | Terminal descent while clinging — slower than a free fall, clearly. |
| `wall.jumpPeak` | 1.9–3.0 m | Lower than a ground jump: chaining wall jumps should climb, not teleport. |
| `wall.jumpPushoff` | 1.4–3.2 m | Horizontal distance at apex. Measured on **neutral input** after the launch. |

### Nail

| target | range | why |
|---|---|---|
| `nail.startup` | 0.02–0.045 s | Press to first active frame. Above 0.06 s the nail feels unresponsive. |
| `nail.active` | 0.055–0.085 s | How long the hitbox is live. |
| `nail.hitstop` | 0.045–0.075 s | Freeze on a connected hit. This is where impact comes from — not from the sound, not from the particles. |
| `nail.pogoHeight` | 2.3–3.3 m | Bounce from a down-attack on an enemy. Enough to chain. |
| `nail.connects` | > 0 | A side attack on the inert dummy lands. If this fails, combat resolution is broken and every other nail number is meaningless. |

## Changing a target

The ranges are a design position, not physics. They can be argued with. But:

1. **Change `FEEL_TARGETS` and `TUNING` in the same commit**, and say in the
   commit message what the game now feels like that it did not before.
2. **Aim for the middle of the range, not the edge.** A value that sits on its
   boundary makes the gate flap and trains everyone to ignore it.
3. **Never widen a range to make a failure go away.** If a number drifted out of
   range, either the change was wrong or the target was wrong; decide which, out
   loud. Widening is how a suite of 21 checks quietly becomes a suite of 21
   assertions that `true === true`.

## Adding a measurement

Something is a good feel target when a player would notice it and cannot name
it. Hitstop, coyote time, the ratio between a tap and a full jump — all of these
change how the game feels while being invisible in a description of it.

To add one:

1. Add a tape to `src/dev/tapes.js` that provokes it in the frozen chamber, or
   build the input inline in `feel.mjs` if it needs a sweep.
2. Extract the number from the trace in `tools/feel.mjs`. Trace rows come from
   `player.trace()`; add a field there if you need state the trace does not
   expose yet.
3. Add the target and its rationale to `FEEL_TARGETS`.
4. **Prove it fails.** Change the relevant `TUNING` constant, watch the new check
   go red, put it back. A check you have only seen pass is not a check.

## Gotchas that have already cost time

- **`pressed()` is an edge, not a level.** A tape that holds `jump` and presses
  it again does nothing at all. Release first. This silently reported a buffer
  window of zero for a buffer that worked perfectly.
- **Hitstop rows are not simulation steps.** `live(rows)` filters out frozen
  steps. Measure trajectory on live rows; measure hitstop duration on raw rows.
- **Anchor on the transition, not the last occurrence.** The wall-jump
  measurement originally searched from the *last* wall contact, and a tape that
  holds a direction into the wall re-clings after the jump — so the launch it
  was looking for was already in the past.
- **A dummy that fights back measures its own AI.** The chamber dummies are
  `inert`: no aggro, no movement, no contact damage.
