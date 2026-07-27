# GOAL

Build a 2.5D metroidvania that stands next to Hollow Knight — in movement feel
first, art direction second, content third — starring Clawde, the orange Claude
crab. Browser, Three.js, no external art assets.

The interesting constraint is not the game. It is that **the agent building it
has to be able to tell whether it is getting better**, without a human in the
loop. Every mechanism in this repo exists to make some claim checkable that
would otherwise be a matter of opinion.

## Definition of done

Not "the gates are green". Green is the floor, and reaching it takes 20 seconds.
Done is:

1. `npm run verify:full` passes, and every gate in it can still fail — verified
   by breaking each one on purpose at least once.
2. A first-time player can complete the level without instruction, and
   `npm run solvable` agrees.
3. `shots/latest/sheet.png` survives [CRITIC.md](CRITIC.md) read harshly, and
   specifically survives being put side by side with a real Hollow Knight
   screenshot.
4. `npm run profile -- --selftest` holds 60 fps at DPR 2 with no hitches and no
   shader compiles during play.
5. Clawde is recognisably *Claude's crab*, in silhouette, in motion.

## Current state

The harness is complete and green: 8 gates, ~20 seconds, covering build, boot,
21 movement measurements, 10 deterministic replay tapes, level solvability, 13
reproducible screenshots diffed per pixel, and a validated frame profiler.

The game underneath it is a working playable slice — run, jump, variable jump
height, coyote time, input buffering, dash, wall slide, wall jump, a three-way
nail with pogo, husks, hazards, a HUD — set in one level a bot can complete in
nine seconds.

The art direction is the weak part, and [CRITIC.md](CRITIC.md) lists exactly
what is wrong with it.

## Backlog, in priority order

### 1. Art direction

The single biggest gap between this and the target. Work through the known
problems in [CRITIC.md](CRITIC.md). The first three are worth more than
everything else in this list combined:

- Break the monochrome. Value and hue separation between playfield, background
  and foreground.
- Make the parallax stack actually recede.
- Give standable surfaces an edge that reads at a glance.

### 2. Enemies worth fighting

Husks are a placeholder. They need silhouettes that read as creatures, telegraphs
you can respond to, and at least one enemy that is not a patroller — something
that changes what you do rather than how many times you press attack.

### 3. A level with shape

One corridor is a test fixture, not a level. Metroidvania structure: a locked
route, an ability that opens it, a shortcut back. The autopilot in
`src/dev/autopilot.js` will need to grow to keep the solvability gate honest —
a greedy right-walker cannot validate a level with backtracking, and a
solvability gate that cannot fail is worse than none.

### 4. Depth of feel

Nail arts, a downward slam, air control tuning, hard-landing recovery. Every one
of these gets a `FEEL_TARGETS` entry and a tape before it is called done.

### 5. Sound

Currently synthesised placeholders. Audio is muted in every gate, so nothing
here is verified — treat that as a known hole in the harness rather than as a
low priority.

## How to work on it

See [AGENTS.md](AGENTS.md) for the loop. The short version: pick one thing,
`npm run verify` before and after, look at the contact sheet with your own eyes,
and bless deliberately or not at all.

Two failure modes to watch for in yourself:

- **Declaring victory from a green suite.** The gates catch regression. They do
  not catch "this is boring" or "this is ugly", and those are the actual risks.
- **Making the gates agree with you** instead of making the game better. Widening
  a range, blessing a baseline to clear a red, or adding a check that cannot fail
  all feel like progress and all destroy the thing that makes this repo work.
