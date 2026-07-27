#!/usr/bin/env node
/**
 * PERFORMANCE GATE — frame time DISTRIBUTION, not an average.
 *
 * A median frame time hides exactly the thing that makes a game feel broken. A
 * static-camera benchmark will happily report 90 fps on a build that stutters
 * every time an enemy dies, because the stutter is four frames out of nine
 * hundred and the median never sees it.
 *
 * So this reports p50/p95/p99/max, counts every hitch, and attributes each one:
 *   progDelta > 0  a shader compiled mid-frame — the classic Three.js stall,
 *                  and the reason src/core/prewarm.js exists
 *   geoDelta > 0   geometry was allocated during play
 *   texDelta > 0   a texture was uploaded during play
 *
 * It also runs the live loop with real input at a real device pixel ratio,
 * because a profile taken with a frozen camera at DPR 1 measures a game nobody
 * is playing.
 *
 * WHAT A "FRAME TIME" MEANS HERE. Headless Chromium runs with the frame-rate
 * limiter and vsync off, so an unbounded rAF loop does NOT measure frames — GL
 * commands queue asynchronously and the callback returns in a few hundred
 * microseconds having waited for nothing. You get a fantasy p50 of 0.3 ms and
 * then an 80 ms spike every time the driver's command buffer fills and the main
 * thread blocks on a swap, which reads as a hitch in the game and is really
 * backpressure from the measurement itself.
 *
 * So frames are driven explicitly in lockstep and each one is closed with a 1x1
 * readPixels, which cannot return until the GPU has retired the frame. The
 * number reported is the wall-clock cost of fully producing one frame, CPU and
 * GPU, which is the thing that decides whether 60 Hz holds.
 *
 * gl.finish() is NOT enough here and was tried first: under ANGLE it returned
 * without waiting, and the profile reported an identical 0.3 ms median at 1.4
 * and 5.8 megapixels. Any change to how a frame is closed must be re-checked
 * the same way — `--selftest` does exactly that, and a profiler that fails it
 * is reporting numbers about nothing.
 *
 *   node tools/profile.mjs --dpr=2 --frames=900
 *   node tools/profile.mjs --warmup=0     # include boot: shows the COLD stalls
 */
import { parseArgs, ensureServer, launchBrowser, openGame, report } from './lib/harness.mjs';

const args = parseArgs();
const PORT = Number(args.port ?? 5173);
const W = Number(args.w ?? 1600);
const H = Number(args.h ?? 900);
const DPR = Number(args.dpr ?? 2);
const FRAMES = Number(args.frames ?? 900);
const WARMUP = Number(args.warmup ?? 60);
/** Gate thresholds. A frame over 33 ms is a visible stutter at 60 Hz. */
const MAX_P99_MS = Number(args.maxP99 ?? 33);
const MAX_WORST_MS = Number(args.maxWorst ?? 120);

/**
 * Drive `n` frames in lockstep and time each one end to end.
 *
 * Every frame is closed with a 1x1 readPixels so the timer covers the GPU work
 * as well as the JS. See the header for why gl.finish() is not sufficient.
 */
const sampleFrames = (page, n) =>
  page.evaluate(
    (FRAMES) =>
      new Promise((done) => {
        const e = window.__ENGINE__;
        const r = e.registry.peek('render');
        const gl = r.renderer.getContext();
        const inp = e.input;
        inp.enabled = true;
        const STEPS_PER_FRAME = Math.round(1 / 60 / e.time.fixed);
        const px = new Uint8Array(4);
        const rows = [];
        let i = 0;

        const tick = () => {
          // Drive real gameplay: run back and forth, jump, attack, dash. A
          // profile of a standing character measures nothing that matters.
          const phase = i % 480;
          inp.set('right', phase < 240);
          inp.set('left', phase >= 240);
          inp.set('jump', phase % 90 < 26);
          inp.set('attack', phase % 70 < 4);
          inp.set('dash', phase % 150 < 3);

          const t0 = performance.now();
          for (let s = 0; s < STEPS_PER_FRAME; s++) e.fixedStep();
          e.time.alpha = 0;
          e.present(1 / 60);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          const dt = performance.now() - t0;

          rows.push({
            i,
            dt,
            progs: r.renderer.info.programs?.length ?? 0,
            calls: r.renderer.info.render.calls,
            tris: r.renderer.info.render.triangles,
            geos: r.renderer.info.memory.geometries,
            texs: r.renderer.info.memory.textures,
            heap: performance.memory ? performance.memory.usedJSHeapSize >> 20 : 0,
          });

          if (++i >= FRAMES) return done(rows);
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    n
  );

const median = (rows) => {
  const d = rows.map((s) => s.dt).sort((a, b) => a - b);
  return d[d.length >> 1];
};

const server = await ensureServer(PORT);
const { browser, backend, renderer } = await launchBrowser(['--disable-gpu-vsync']);
const out = { ok: true, gate: 'profile', backend, renderer };

try {
  const t0 = Date.now();
  // lockstep, but NOT capture: capture disables live input, and the whole point
  // is to profile the game with a player driving it.
  const page = await openGame(browser, { port: PORT, w: W, h: H, dpr: DPR, query: args.query ?? 'lockstep=1' });
  out.bootMs = Date.now() - t0;

  out.internal = await page.evaluate(() => {
    const r = window.__ENGINE__.registry.peek('render');
    const gl = r.renderer.getContext();
    return {
      pixelRatio: r.renderer.getPixelRatio(),
      drawingBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      megapixels: +((gl.drawingBufferWidth * gl.drawingBufferHeight) / 1e6).toFixed(2),
      quality: window.__ENGINE__.config.quality,
      renderScale: window.__ENGINE__.config.q.renderScale,
    };
  });

  // --selftest: prove the timer is measuring the frame at all. Quadruple the
  // pixels and the cost must rise materially; if it does not, the frame is not
  // being waited on and every number below is noise. Runs first, on the same
  // page, so a broken profiler fails loudly instead of reporting 5000 fps.
  if (args.selftest) {
    const small = median(await sampleFrames(page, 120));
    await page.setViewportSize({ width: W * 2, height: H * 2 });
    await page.waitForTimeout(250);
    const big = median(await sampleFrames(page, 120));
    const ratio = +(big / small).toFixed(2);
    out.selftest = { smallMs: +small.toFixed(2), bigMs: +big.toFixed(2), ratio, pass: ratio >= 1.8 };
    await page.setViewportSize({ width: W, height: H });
    await page.waitForTimeout(250);
    if (!out.selftest.pass) {
      out.ok = false;
      out.summary = `SELFTEST FAILED: 4x the pixels cost ${ratio}x the time — frames are not being waited on, so no timing below is meaningful.`;
      report(out);
    }
  }

  const samples = await sampleFrames(page, FRAMES);

  // Discard the handover frames: control transfer and the first shadow fit are
  // one-time costs, not steady state. `--warmup=0` keeps them, which is how you
  // see the COLD first-load experience the pre-warm exists to remove.
  const warm = samples.slice(WARMUP);
  const dts = warm.map((s) => s.dt).sort((a, b) => a - b);
  const q = (p) => +dts[Math.min(dts.length - 1, Math.floor(dts.length * p))].toFixed(2);
  const med = q(0.5);

  const hitches = [];
  for (let n = 1; n < warm.length; n++) {
    const s = warm[n];
    if (s.dt <= Math.max(2 * med, med + 8)) continue;
    const prev = warm[n - 1];
    hitches.push({
      frame: s.i,
      ms: +s.dt.toFixed(1),
      progDelta: s.progs - prev.progs,
      geoDelta: s.geos - prev.geos,
      texDelta: s.texs - prev.texs,
    });
  }

  const first = warm[0];
  const last = warm[warm.length - 1];
  // renderer.info.memory.geometries counts geometries three has REGISTERED, and
  // registration happens on an object's first render, not on construction. So it
  // climbs during early play as level geometry enters the frustum for the first
  // time, with nothing being allocated at all — verified by patching
  // BufferGeometry and catching zero constructions across 900 frames.
  //
  // A leak is therefore growth that never stops. Compare the second half of the
  // run against its midpoint: by then everything has been on screen once, so any
  // further growth is real.
  const mid = warm[warm.length >> 1];

  Object.assign(out, {
    frames: warm.length,
    frameTimeMs: { p1: q(0.01), p50: med, p90: q(0.9), p95: q(0.95), p99: q(0.99), max: q(1) },
    fps: { p50: +(1000 / med).toFixed(0), p95: +(1000 / q(0.95)).toFixed(0), p99: +(1000 / q(0.99)).toFixed(0) },
    hitchCount: hitches.length,
    hitchPctOfFrames: +((hitches.length / warm.length) * 100).toFixed(2),
    worstHitches: hitches.sort((a, b) => b.ms - a.ms).slice(0, 12),
    programs: { start: first.progs, end: last.progs, compiledDuringPlay: last.progs - first.progs },
    resources: {
      geosStart: first.geos,
      geosMid: mid.geos,
      geosEnd: last.geos,
      geosLeaked: last.geos - mid.geos,
      texStart: first.texs,
      texMid: mid.texs,
      texEnd: last.texs,
      texLeaked: last.texs - mid.texs,
    },
    heapMb: { start: first.heap, end: last.heap, growth: last.heap - first.heap },
    drawCalls: { min: Math.min(...warm.map((s) => s.calls)), max: Math.max(...warm.map((s) => s.calls)) },
    triangles: { min: Math.min(...warm.map((s) => s.tris)), max: Math.max(...warm.map((s) => s.tris)) },
  });

  const software = /swiftshader|llvmpipe|software/i.test(renderer ?? '');
  const checks = [
    ['no shaders compile during play', out.programs.compiledDuringPlay === 0],
    [`p99 frame time under ${MAX_P99_MS} ms`, software || out.frameTimeMs.p99 <= MAX_P99_MS],
    [`worst frame under ${MAX_WORST_MS} ms`, software || out.frameTimeMs.max <= MAX_WORST_MS],
    ['no geometry leaked in steady state', out.resources.geosLeaked <= 0],
    ['no textures leaked in steady state', out.resources.texLeaked <= 0],
  ];
  out.checks = checks.map(([name, pass]) => ({ name, pass }));
  out.ok = checks.every(([, pass]) => pass);
  if (software) out.note = 'SOFTWARE RENDERER — frame-time thresholds skipped; these numbers say nothing about real performance.';
  const failed = out.checks.filter((c) => !c.pass).map((c) => c.name);
  out.summary = out.ok
    ? `p50 ${out.fps.p50} fps, p99 ${out.fps.p99} fps, ${out.hitchCount} hitches, ${out.programs.compiledDuringPlay} shaders compiled during play`
    : `FAILED: ${failed.join('; ')} (p99 ${out.frameTimeMs.p99} ms, worst ${out.frameTimeMs.max} ms)`;
} catch (e) {
  out.ok = false;
  out.fatal = e.message;
} finally {
  await browser.close();
  server?.kill();
}

report(out);
