# Working in this repo

A 2.5D metroidvania in the register of Hollow Knight, starring **Clawde**, the
orange Claude crab. Three.js, no external art assets, everything procedural.

Read [ARCHITECTURE.md](ARCHITECTURE.md) before writing code. It is short and it
is binding.

## The one thing that makes this repo different

You are expected to **verify your own work and keep going until it is actually
good**, not until you have described it as good. Every claim you would want to
make has a command that either supports it or does not:

| claim | command |
|---|---|
| "it still builds and boots" | `npm run verify:fast` |
| "the movement still feels right" | `npm run feel` |
| "I changed nothing about behaviour" | `npm run replay` |
| "I changed nothing about the visuals" | `npm run verify` (the `pixels` gate) |
| "the level is still completable" | `npm run solvable` |
| "it still runs fast" | `npm run profile` |
| "it looks good" | `npm run sheet`, then **look at the image** |

`npm run verify` runs all of it. It takes about 20 seconds. There is no reason
to guess.

## The loop

1. **Pick one thing.** A subsystem, a defect, one item from [GOAL.md](GOAL.md).
2. **Establish the before.** `npm run verify` — you need to know that what breaks
   next was broken by you.
3. **Change it.**
4. **Verify.** `npm run verify`. Fix what you broke. Repeat until green.
5. **Look at it.** `npm run sheet` and open `shots/latest/sheet.png`. Gates prove
   nothing regressed; only your eyes decide whether it got better. Judge it
   against [CRITIC.md](CRITIC.md), harshly.
6. **Bless deliberately.** If a gate fails because you *meant* to change the
   thing it guards, `npm run bless` and say in your summary what moved and why.
   Blessing to make red go away is the one unrecoverable mistake in this repo:
   it converts a tripwire into a rubber stamp, permanently and silently.

## Which gates are known to work

A gate is only worth the time it takes if it can fail. Each of these was checked
by breaking the thing it guards on purpose and confirming it went red:

| gate | broken on purpose | result |
|---|---|---|
| `feel` | `jumpVelocity` 16.14 → 13.0 | 3 of 21 checks red |
| `replay` | same | 6 of 10 tapes red |
| `pixels` | `rockMid` recoloured | 32% of pixels moved on one shot |
| `solvable` | floor segment widened into a 13 m gap | UNSOLVABLE, with the fall location |
| `profile` | `--selftest` quadruples the pixel count | frame cost must rise, or the gate fails itself |

**`playtest` and the profiler's hitch attribution have not been falsified this
way.** If you rely on either, break it first and find out.

Two of those five only started working *because* of this exercise, and both had
looked green for their entire existence:

- `replay` hashed only the final world state, so a jump-velocity change that
  anyone would feel left seven of ten tapes reporting "unchanged" — Clawde ends
  the tape stood on the same tile either way. It now also hashes the trajectory.
- `solvable` tested only the bot's `x` against the goal's `x`. A level with an
  unjumpable 13 m gap passed, because the bot fell into the void and drifted
  past the goal's column on the way down — *faster* than completing the intact
  level. It now requires being grounded at the goal, and reports falling out of
  the world as its own failure.

## Rules that the gates cannot catch

- **A gate that cannot fail is worse than no gate.** If you write or widen a
  check, prove it fails when the thing it guards is broken. Deliberately break
  it, watch it go red, put it back. An assertion you have only ever seen pass is
  an assertion about nothing.
- **Measure before you tune.** `npm run feel` prints every number. Reading them
  costs a second and beats reasoning about what the constant "should" do.
- **When a measurement disagrees with your expectation, suspect the
  measurement.** Most of the failures found while building this harness were in
  the harness, not the game — a tape that pressed a held key, a profiler timing
  the wrong thing, a check anchored on the wrong event.
- **Do not tune to the edge of a range.** A value sitting on its boundary makes
  the gate flap and teaches everyone to ignore it. Move the design to the middle
  of the range, or argue for a different range in [FEEL.md](FEEL.md).

## Skills

Workflows for the recurring jobs, in `.agents/skills/`. Read the one that matches
what you are about to do.

| skill | for |
|---|---|
| [`verify`](.agents/skills/verify/SKILL.md) | running the gates and interpreting a failure |
| [`feel`](.agents/skills/feel/SKILL.md) | measuring and tuning movement, writing input tapes |
| [`critic`](.agents/skills/critic/SKILL.md) | judging how it looks, harshly |
| [`subsystem-pass`](.agents/skills/subsystem-pass/SKILL.md) | a focused pass on one subsystem, safely in parallel |
| [`perf`](.agents/skills/perf/SKILL.md) | frame time, hitches, leaks |

## Layout

```
src/core/      engine, registry, config, input, rng     shared — change with care
src/dev/       shots, tapes, probe, autopilot           the in-page half of the harness
src/<system>/  one directory per subsystem              you own exactly one at a time
tools/         the gates, all Node + Playwright         see the header of each file
shots/base/    blessed pixels                           regenerate only via npm run bless
tools/golden/  blessed simulation hashes                same
```

Every tool has a long header comment explaining what it measures, why it
measures it that way, and what a failure means. Read the header before using or
changing one; several of them document a wrong approach that was tried first and
the evidence that killed it.

## Quick reference

```bash
npm run dev            # play it yourself at 127.0.0.1:5173
npm run verify         # all gates, ~20s
npm run verify:fast    # build, playtest, feel, replay — ~6s, use while iterating
npm run verify:full    # adds the profiler
npm run sheet          # capture 13 shots + tile them into shots/latest/sheet.png
npm run shot -- --shot=hero    # one named shot
npm run feel           # every movement measurement, with pass/fail per target
npm run replay         # simulation determinism + regression
npm run solvable       # can a bot finish the level
npm run profile -- --selftest  # perf, with a proof the timer works
npm run bless          # re-bless simulation hashes and pixels. Deliberate act.
```
