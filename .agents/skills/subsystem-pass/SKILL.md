---
name: subsystem-pass
description: Make a focused quality pass over one Claude Knight subsystem while respecting the ownership and determinism contract. Use when improving render, materials, world, physics, player, combat, enemies, camera, fx, ui or audio, especially when several agents work in parallel.
---

# Subsystem pass

One agent, one directory, one pass. The ownership map in
[ARCHITECTURE.md](../../../ARCHITECTURE.md) is what makes parallel work safe —
read it before starting.

## Rules that make parallelism work

1. **Edit only your directory.** Another agent owns every other one.
2. **Never import another subsystem's module.** `ctx.get('fx')` at runtime. The
   only shared imports are `src/core/*`, `src/materials/palette.js` and
   `src/player/tuning.js` — data, not behaviour.
3. **Talk through `ctx.events`**, not through method calls, wherever a value is
   not needed back. An event creates no dependency edge.
4. `src/core/`, `src/materials/palette.js` and `src/player/tuning.js` are shared.
   Changing them affects everyone; announce it.

## Procedure

```bash
npm run verify        # the before. You need to know what you broke.
```

Then, in your directory:

1. **Read the whole subsystem first**, including the header comments. Several
   files document an approach that was tried and abandoned, with the evidence.
2. Make the change.
3. `npm run verify:fast` while iterating, `npm run verify` before calling it done.
4. `npm run sheet` and look, if the change is visible at all.

## The determinism contract

If your subsystem holds gameplay state:

- **Gameplay in `fixedUpdate` (120 Hz), never in `update`.** `update` is
  presentation only. A gameplay decision in `update` is frame-rate dependent and
  desyncs the replay gate.
- **`snapshot()`** returns a plain object of state that affects future
  simulation. It is hashed by the replay gate. Exclude cosmetics or the hash
  churns on changes that do not matter.
- **`reset()`** restores spawn state. A field you forget here makes tape N's
  result depend on tape N-1 — the hardest bug class this harness can produce,
  and it shows up as `stable: false`, not as a wrong number.
- No `Math.random()`, no `Date.now()`, no wall clock. `ctx.rng` or a
  `ctx.rng.fork()` you keep. This includes CSS transitions in the HUD.

## The performance contract

- Preallocate in `init()`. `new THREE.Vector3()` inside `update()` is a bug.
- Dispose geometries, materials, textures and render targets in `dispose()`.
- Respect `config.q` budgets: `shadowMapSize`, `particleBudget`, `bloom`,
  `renderScale`.

## Refactoring safely

The strongest claim available here is "I restructured this and changed nothing":

```bash
npm run verify        # green before
# ...refactor...
npm run verify        # replay hashes AND pixels must both be unchanged
```

If `replay` and `pixels` are both still green, the refactor is behaviour- and
pixel-identical, as a fact rather than as a claim. If either moved, you changed
something you did not intend to.

## Done means

- `npm run verify` green.
- If visible: the contact sheet looked at, judged against
  [CRITIC.md](../../../CRITIC.md).
- Any deliberate behaviour or visual change blessed, and named in the summary.
- No new file outside your directory.
