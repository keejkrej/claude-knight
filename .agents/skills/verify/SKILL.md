---
name: verify
description: Run the Claude Knight gate suite and interpret failures. Use after any change to the game, when a gate goes red, when deciding whether to bless a baseline, or when the user asks whether the game still works.
---

# Verify

The oracle is `npm run verify`. All eight gates, about 20 seconds. Run it before
you change anything so you know which failures are yours.

```bash
npm run verify:fast    # build, playtest, feel, replay — ~6s, use while iterating
npm run verify         # everything except the profiler — ~20s
npm run verify:full    # adds the profiler
node tools/verify.mjs --only=feel,replay
```

Every tool prints JSON with `ok`, a `summary`, and per-check detail. Every tool
also has a long header comment explaining what it measures and why. Read the
header before changing a tool.

## Reading a failure

Gates run cheapest-and-most-diagnostic first, and the suite aborts after `build`
or `playtest` fails because later output would only restate the same cause.

| gate | what a failure means | first move |
|---|---|---|
| `build` | syntax or import error | read the error, fix, rerun |
| `playtest` | boots but errors, or does not move/render | check `newLogs` in the output for the page error |
| `feel` | a movement property drifted out of its target range | `npm run feel` for all 21 numbers; see below |
| `replay` | simulation behaviour changed, or is no longer deterministic | see below — these are two very different failures |
| `solvable` | the bot can no longer finish the level | read the `events` trace for where it died or got stuck |
| `shots` | a framing failed to capture | usually a page error; check the per-shot logs |
| `pixels` | the game looks different than the blessed baseline | intended or not? see below |
| `profile` | hitches, shader compiles during play, or a resource leak | `npm run profile -- --selftest` first |

## The three failures worth thinking about

**`replay` — `stable: false` vs `matches: false`.** These are not the same thing.

- `stable: false` means the *same tape ran twice in the same process gave
  different hashes*. That is nondeterminism: `Math.random`, wall-clock, or state
  leaking between runs because a system's `reset()` misses a field. Never bless
  this. Find it.
- `matches: false` with `stable: true` means the simulation is deterministic but
  behaves differently than the blessed hash. That is a behaviour change. If you
  intended it, bless. If you did not, you have an unintended gameplay regression.

**`feel` — a number moved.** Run `npm run feel` and read the whole table, not
just the failing line. Decide explicitly whether the change was wrong or the
target was wrong, and see [FEEL.md](../../../FEEL.md) before touching a range.
Never widen a range to clear a red.

**`pixels` — something looks different.** Expected for any visual work; the gate
fails on a single moved pixel by design.

```bash
node tools/imagediff.mjs --a=shots/base --b=shots/verify --write-diff
```

Open the `.diff.png` files, confirm the change is what you meant, then bless.
If pixels moved on a change that was supposed to be behaviour-only, you have
found something.

## Blessing

```bash
npm run bless     # re-blesses simulation hashes AND pixels
```

Blessing is a claim that you looked at what changed and it is correct. It is the
one action in this repo that cannot be undone by a later gate, because it moves
the thing the gates compare against. Say in your summary what moved and why.

Do not bless to make red go away.

## Adding or changing a gate

Prove it can fail. Break the thing it guards on purpose, watch it go red, put it
back. A check that has only ever passed is a check about nothing — and this
harness has already shipped three of them (a tape that pressed an already-held
key, a profiler timing the wrong thing, a measurement anchored on the wrong
event), each of which looked green while measuring nothing.
