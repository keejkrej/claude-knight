---
name: feel
description: Measure and tune Clawde's movement in Claude Knight using the feel gate and input tapes. Use when changing jump, run, dash, wall mechanics or the nail, when a feel target fails, or when adding a new movement measurement.
---

# Feel

Movement is the game. `tools/feel.mjs` turns "does it feel right" into 21
measurements against ranges. Read [FEEL.md](../../../FEEL.md) for what each
target means and why.

```bash
npm run feel                      # all targets, pass/fail each
node tools/feel.mjs --only=jump
node tools/feel.mjs --verbose     # raw measurements too
```

## Tuning a constant

1. **Measure first.** `npm run feel` prints every number. Reading them costs a
   second and beats reasoning about what a constant should do.
2. Change `TUNING` in `src/player/tuning.js`.
3. `npm run feel` again. Aim for the **middle** of each range — a value on the
   boundary makes the gate flap.
4. `npm run replay` will now fail: you changed behaviour. That is correct. Bless
   once you are happy.

`TUNING` and `FEEL_TARGETS` live in the same file deliberately. `TUNING` is the
implementation; `FEEL_TARGETS` is the design. The gate measures the simulation's
actual trajectory and never reads `TUNING` back out, so it survives a rewrite of
the player system.

## Adding a measurement

Something is a good target when a player would notice it and cannot name it —
hitstop, coyote time, the tap-to-full jump ratio.

1. Add a tape to `src/dev/tapes.js` that provokes it **in the frozen chamber**,
   or build the input inline in `feel.mjs` if it needs a sweep.
2. Extract the number from the trace in `tools/feel.mjs`. Rows come from
   `player.trace()` — add a field there if the state you need is not exposed.
3. Add the target and a one-line rationale to `FEEL_TARGETS`.
4. **Prove it fails.** Change the relevant constant, watch the new check go red,
   put it back.

## Writing a tape

`src/dev/tapes.js`. Events are `[step, '+action' | '-action']`; `hold(action,
start, duration)` is the helper. Every tape names a `spawn` from `SPAWNS` in
`src/world/level.js`, and every spawn used for measurement is in the frozen
chamber so level design cannot move the numbers.

Four mistakes that have already cost time here:

- **`pressed()` is an edge.** Pressing an already-held key does nothing. Release
  first. This silently reported a buffer window of zero for a working buffer.
- **Give the tape enough steps** for the thing to finish, plus margin.
- **Hold direction into a wall and Clawde re-clings after the wall jump.** Anchor
  measurements on the *transition* into a state, not the last time it occurred.
- **Neutral input for arc measurements.** A wall-jump pushoff measured while
  holding into the wall reports steering, not the launch.

## Debugging a measurement

When a number looks wrong, suspect the measurement before the game. Dump a
trace directly:

```js
// node script, using tools/lib/harness.mjs
const page = await openGame(browser, { query: 'deterministic=1' });
const r = await page.evaluate(() => window.__RUN_TAPE__('wall-jump'));
console.log(r.trace.filter((x) => x.step > 190 && x.step < 300));
```

Trace rows carry `step, frozen, x, y, vx, vy, grounded, state, facing, wall,
atkPhase, hits, iframes`. `frozen: 1` marks a hitstop step — real time passed,
the simulation did not. `live(rows)` in `feel.mjs` filters those out; measure
trajectory on live rows and hitstop duration on raw rows.

## Never

Widen a range to clear a red. If a number drifted out, either the change was
wrong or the target was wrong — decide which, out loud, and say so.
