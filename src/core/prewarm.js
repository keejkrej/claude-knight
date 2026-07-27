/**
 * Compile every shader permutation before the first frame.
 *
 * Without this, a material compiles lazily on the frame it first becomes
 * visible. In a side-scroller that means the stall lands exactly when the
 * player enters a new room or an enemy first dies on screen — the worst
 * possible moments. tools/profile.mjs reports `compiledDuringPlay`; the target
 * is zero, and any non-zero value is a real hitch a player will feel.
 *
 * The contract for a subsystem's `prewarmMaterials(ctx)`: build and compile
 * everything you can produce WITHOUT spawning gameplay objects, drawing a
 * gameplay frame, or touching the clock or the RNG. Anything that consumes RNG
 * here shifts every subsequent draw and changes the simulation.
 */
export async function prewarm(engine) {
  const t0 = performance.now();
  const done = [];
  for (const sys of engine.registry.ordered) {
    if (typeof sys.prewarmMaterials !== 'function') continue;
    const t = performance.now();
    const n = await sys.prewarmMaterials(engine.ctx);
    done.push({ system: sys.constructor.id, ms: +(performance.now() - t).toFixed(1), programs: n ?? null });
  }
  return { ok: true, ms: +(performance.now() - t0).toFixed(1), systems: done };
}
