---
name: perf
description: Profile Claude Knight's frame time, hitches, shader stalls and resource leaks. Use when the game feels slow or stuttery, after adding rendering work or particles, or when the profile gate fails.
---

# Perf

```bash
npm run profile                        # 900 frames at DPR 2
node tools/profile.mjs --selftest      # prove the timer works first
node tools/profile.mjs --warmup=0      # include boot: shows the COLD stalls
node tools/profile.mjs --frames=1800 --dpr=1
```

## Always run `--selftest` when you doubt a number

The profiler quadruples the pixel count and asserts the frame cost rises with
it. If it does not, frames are not being waited on and every number is noise.

This is not hypothetical. Headless Chromium runs with vsync and the frame-rate
limiter off, so a plain rAF loop measures JS dispatch and nothing else — it
reported a 0.3 ms median with 80 ms spikes, which reads as "fast game with
terrible hitches" and was entirely an artefact of GL command-buffer
backpressure. `gl.finish()` did not fix it; under ANGLE it returned without
waiting, giving an identical median at 1.4 and 5.8 megapixels. Frames are now
driven explicitly in lockstep and closed with a 1×1 `readPixels`.

**If you change how a frame is closed, re-run `--selftest`.**

## Reading the output

- `frameTimeMs` — p1/p50/p90/p95/p99/max. The **distribution** is the point. A
  median hides exactly the thing that makes a game feel broken: a stutter four
  frames out of nine hundred never moves the median.
- `hitchCount` / `worstHitches` — each hitch is attributed:
  - `progDelta > 0` — a shader compiled mid-frame. The classic Three.js stall,
    and the reason `src/core/prewarm.js` exists. Add the material to the prewarm.
  - `geoDelta > 0` — geometry uploaded mid-frame.
  - `texDelta > 0` — a texture uploaded mid-frame.
  - all zero — CPU work, or GPU cost that frame. Look at `calls` and `tris`.
- `resources.geosLeaked` / `texLeaked` — growth in the **second half** of the run.
  Compared against the midpoint rather than the start on purpose:
  `renderer.info.memory.geometries` counts geometries Three has *registered*, and
  registration happens on an object's first render, so the count climbs during
  early play as level geometry enters the frustum with nothing being allocated.
  Growth that never stops is a leak; growth that saturates is normal.
- `drawCalls`, `triangles` — min/max across the run.

## Fixing

| symptom | cause | fix |
|---|---|---|
| hitch with `progDelta > 0` | lazy shader compile | register the material in `src/core/prewarm.js` |
| steadily rising p50 | per-frame allocation | preallocate in `init()`; check `heapMb.growth` |
| `geosLeaked > 0` | geometry created and not disposed | dispose in `dispose()`, or pool it |
| high p50, flat distribution | fill rate | check `renderScale`, bloom resolution, overdraw from transparent layers |
| high draw calls | no batching | merge static geometry; the world builder already does this per material |

## Budget

60 fps at DPR 2 with no hitches and no shader compiles during play. Thresholds
are `--maxP99=33` and `--maxWorst=120`, both overridable, neither to be relaxed
to clear a red.

The profiler skips its frame-time thresholds automatically on a software
renderer and says so in `note` — those numbers say nothing about real
performance, so do not act on them.
