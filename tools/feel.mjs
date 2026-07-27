#!/usr/bin/env node
/**
 * FEEL GATE — turns "does the movement feel right?" into numbers.
 *
 * Runs input tapes through a headless simulation in the frozen chamber, reads
 * the per-step trace, and measures what a player would actually perceive: how
 * tall the jump is, how long it hangs, how far a dash carries, how forgiving
 * the coyote window is. Each measurement is compared against FEEL_TARGETS in
 * src/player/tuning.js.
 *
 * Why not just assert on the constants? Because the constants are the cause and
 * the feel is the effect, and the interesting bugs live between them: an
 * integration-order change that shortens every jump by 4 cm, an apex multiplier
 * that quietly doubles hang time, a dash that ends one step early. None of
 * those change a constant. All of them change a number here.
 *
 * Everything runs as pure simulation — no rendering, no rAF, no wall clock — so
 * the whole suite takes about a second and the answers are exact.
 *
 *   node tools/feel.mjs
 *   node tools/feel.mjs --verbose        # include the raw measurements
 *   node tools/feel.mjs --only=jump      # measurements whose key starts with
 */
import { parseArgs, ensureServer, launchBrowser, openGame, errorLogs, report } from './lib/harness.mjs';
import { FEEL_TARGETS, STEPS_PER_SECOND as HZ } from '../src/player/tuning.js';

const args = parseArgs();
const PORT = Number(args.port ?? 5173);
const only = args.only ? String(args.only) : null;

// ---------------------------------------------------------------- trace helpers

/** Steps where the simulation actually advanced. Frozen rows are hitstop. */
const live = (rows) => rows.filter((r) => !r.frozen);
const at = (rows, step) => rows.find((r) => r.step >= step);
const maxBy = (rows, f) => rows.reduce((a, r) => (f(r) > f(a) ? r : a), rows[0]);
const firstWhere = (rows, f, from = 0) => rows.find((r, i) => i >= from && f(r));
const indexWhere = (rows, f, from = 0) => rows.findIndex((r, i) => i >= from && f(r));
const secs = (n) => n / HZ;

/** Longest run of consecutive rows satisfying `f`. Returns [startIdx, length]. */
function longestRun(rows, f) {
  let best = [-1, 0];
  let start = -1;
  for (let i = 0; i <= rows.length; i++) {
    if (i < rows.length && f(rows[i])) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      if (i - start > best[1]) best = [start, i - start];
      start = -1;
    }
  }
  return best;
}

// ---------------------------------------------------------------- measurements

function measureJump(rows, label) {
  const l = live(rows);
  const ground = l.filter((r) => r.grounded && r.step < 30);
  const y0 = ground.length ? ground[ground.length - 1].y : l[0].y;

  const jumpIdx = indexWhere(l, (r) => r.vy > 1);
  if (jumpIdx < 0) return { error: `${label}: no jump detected — vy never exceeded 1 m/s` };

  const apexIdx = indexWhere(l, (r) => r.vy <= 0, jumpIdx);
  const landIdx = indexWhere(l, (r) => r.grounded, jumpIdx + 2);
  const peak = maxBy(l.slice(jumpIdx, landIdx > 0 ? landIdx : undefined), (r) => r.y);

  return {
    height: peak.y - y0,
    timeToApex: apexIdx > 0 ? secs(l[apexIdx].step - l[jumpIdx].step) : null,
    airtime: landIdx > 0 ? secs(l[landIdx].step - l[jumpIdx].step) : null,
    jumpStep: l[jumpIdx].step,
    landStep: landIdx > 0 ? l[landIdx].step : null,
  };
}

function measureRun(rows) {
  const l = live(rows);
  const top = Math.max(...l.map((r) => Math.abs(r.vx)));
  const startIdx = indexWhere(l, (r) => Math.abs(r.vx) > 0.01);
  const topIdx = indexWhere(l, (r) => Math.abs(r.vx) >= top * 0.99, startIdx);

  // The release is the last step at full speed; everything after it is friction.
  let lastTop = -1;
  for (let i = 0; i < l.length; i++) if (Math.abs(l[i].vx) >= top * 0.999) lastTop = i;
  const stopIdx = indexWhere(l, (r) => r.vx === 0, lastTop + 1);

  return {
    topSpeed: top,
    timeToTopSpeed: startIdx >= 0 && topIdx >= 0 ? secs(l[topIdx].step - l[startIdx].step) : null,
    stopDistance: stopIdx > 0 ? Math.abs(l[stopIdx].x - l[lastTop].x) : null,
  };
}

function measureLanding(rows) {
  const l = live(rows);
  const [start, len] = longestRun(l, (r) => r.state === 'land');
  if (start < 0) return { error: 'hard drop never entered landing recovery' };
  return { recovery: secs(len) };
}

function measureDash(rows) {
  const l = live(rows);
  const [start, len] = longestRun(l, (r) => r.state === 'dash');
  if (start < 0) return { error: 'no dash state was ever entered' };
  const before = l[Math.max(0, start - 1)];
  const end = l[start + len - 1];
  const cdIdx = indexWhere(l, (r) => r.dashCd === 0, start + len);
  return {
    distance: Math.abs(end.x - before.x),
    duration: secs(len),
    cooldown: cdIdx > 0 ? secs(l[cdIdx].step - end.step) : null,
  };
}

function measureWall(rows) {
  const l = live(rows);
  // Airborne only: the wall probe also reads true when Clawde is stood on the
  // floor with his shell against the wall, and those rows are not a slide.
  const clinging = l.filter((r) => r.wall && !r.grounded && r.state === 'wallSlide');
  if (!clinging.length) return { error: 'never entered wallSlide — check the wall probe or the tape' };
  const slideSpeed = -Math.min(...clinging.map((r) => r.vy));

  // A wall jump is a launch out of a slide: the previous step was sliding, this
  // one is moving up hard. Anchoring on the last cling instead would miss it
  // whenever the tape leaves Clawde back on the wall afterwards, which a tape
  // that holds a direction into the wall always does.
  const jumpIdx = l.findIndex((r, i) => i > 0 && r.vy > 10 && l[i - 1].wall && !l[i - 1].grounded && l[i - 1].vy < 0);
  if (jumpIdx < 0) return { slideSpeed, error: 'clung to the wall but never wall-jumped' };

  const landIdx = indexWhere(l, (r) => r.grounded, jumpIdx + 2);
  const arc = l.slice(jumpIdx, landIdx > 0 ? landIdx : undefined);
  const apex = maxBy(arc, (r) => r.y);
  return {
    slideSpeed,
    jumpPeak: apex.y - l[jumpIdx].y,
    jumpPushoff: Math.abs(apex.x - l[jumpIdx].x),
  };
}

function measureNail(rows) {
  const l = live(rows);
  const [sIdx, sLen] = longestRun(l, (r) => r.atkPhase === 0);
  const firstStartup = indexWhere(l, (r) => r.atkPhase === 0);
  if (firstStartup < 0) return { error: 'no attack was ever started' };

  // Measure the FIRST swing, not the longest — later swings can be interrupted.
  let i = firstStartup;
  let startup = 0;
  while (i < l.length && l[i].atkPhase === 0) (startup++, i++);
  let active = 0;
  while (i < l.length && l[i].atkPhase === 1) (active++, i++);

  // Hitstop is the run of frozen rows; the sim clock does not advance through it.
  const [, freezeLen] = longestRun(rows, (r) => r.frozen === 1);
  const connected = Math.max(...rows.map((r) => r.hits ?? 0)) > 0;

  return {
    startup: secs(startup),
    active: secs(active),
    hitstop: secs(freezeLen),
    connects: connected,
    hits: Math.max(...rows.map((r) => r.hits ?? 0)),
  };
}

function measurePogo(rows) {
  const l = live(rows);
  // The pogo is the only thing that sends vy sharply positive while airborne
  // with a down-attack in flight.
  const idx = indexWhere(l, (r) => r.vy > 12 && r.attackDir === 'down');
  if (idx < 0) return { error: 'down-attack never bounced off the dummy' };
  const after = l.slice(idx);
  const apex = maxBy(after.slice(0, 200), (r) => r.y);
  return { pogoHeight: apex.y - l[idx].y };
}

// ---------------------------------------------------------------- sweeps

/**
 * Binary-search-free linear sweep: run the same setup with the jump press moved
 * one step later each time, and report the largest delay that still produced a
 * jump. That is the forgiveness window as the player experiences it, which is
 * not necessarily the constant in TUNING — a bug in the ordering of the coyote
 * decrement changes one and not the other.
 */
async function sweepCoyote(page) {
  const probe = await page.evaluate(() =>
    window.__RUN_TAPE__({ steps: 200, events: [[5, '+right']] }, { spawn: 'chamberLedge' })
  );
  const l = live(probe.trace);
  const leaveIdx = indexWhere(l, (r) => !r.grounded, 10);
  if (leaveIdx < 0) return { error: 'never left the chamber ledge — is lane A intact?' };
  const leaveStep = l[leaveIdx].step;

  let best = -1;
  for (let d = 0; d <= 24; d++) {
    const res = await page.evaluate(
      ({ jumpAt }) =>
        window.__RUN_TAPE__(
          { steps: 160, events: [[5, '+right'], [jumpAt, '+jump'], [jumpAt + 30, '-jump']] },
          { spawn: 'chamberLedge' }
        ),
      { jumpAt: leaveStep + d }
    );
    const rows = live(res.trace);
    const jumped = rows.some((r) => r.step >= leaveStep + d && r.vy > 10);
    if (jumped) best = d;
    else break;
  }
  return { leaveStep, coyoteWindow: best < 0 ? 0 : secs(best + 1), maxDelaySteps: best };
}

/**
 * The buffer window is the largest lead time a jump press can have before
 * landing and still fire on touchdown.
 *
 * The subtlety that makes this easy to measure wrongly: `pressed` is an EDGE.
 * The setup jump must be fully released before the buffered press, or the
 * second '+jump' is a no-op on an already-held key and the sweep reports a
 * window of zero for a buffer that works perfectly.
 */
async function sweepBuffer(page) {
  const RELEASE = 88; // after the apex, so the setup jump is never cut short
  const setup = [
    [20, '+jump'],
    [RELEASE, '-jump'],
  ];
  const probe = await page.evaluate((setup) => window.__RUN_TAPE__({ steps: 300, events: setup }, { spawn: 'chamber' }), setup);
  const l = live(probe.trace);
  const jumpIdx = indexWhere(l, (r) => r.vy > 10);
  const landIdx = indexWhere(l, (r) => r.grounded, jumpIdx + 4);
  if (landIdx < 0) return { error: 'the probe jump never landed' };
  const landStep = l[landIdx].step;

  let best = -1;
  for (let d = 1; d <= 24; d++) {
    const pressAt = landStep - d;
    if (pressAt <= RELEASE + 1) break; // would collide with the setup press
    const res = await page.evaluate(
      ({ pressAt, landStep, setup }) =>
        window.__RUN_TAPE__(
          { steps: landStep + 140, events: [...setup, [pressAt, '+jump'], [pressAt + 40, '-jump']] },
          { spawn: 'chamber' }
        ),
      { pressAt, landStep, setup }
    );
    const rows = live(res.trace);
    // A buffered jump fires within a step or two of touching down.
    const relaunched = rows.some((r) => r.step >= landStep && r.step <= landStep + 3 && r.vy > 10);
    if (relaunched) best = d;
    else if (best >= 0) break;
  }
  return { landStep, bufferWindow: best < 0 ? 0 : secs(best), maxLeadSteps: best };
}

// ---------------------------------------------------------------- main

const server = await ensureServer(PORT);
const { browser, backend, renderer } = await launchBrowser();
const out = { ok: true, gate: 'feel', backend, renderer, measurements: {}, checks: [], errors: [] };

try {
  const page = await openGame(browser, { port: PORT, w: 480, h: 270, query: 'capture=1&lockstep=1' });
  const runTape = (name, opts = {}) => page.evaluate(({ n, o }) => window.__RUN_TAPE__(n, o), { n: name, o: opts });

  const full = measureJump((await runTape('jump-full')).trace, 'jump-full');
  const tap = measureJump((await runTape('jump-tap')).trace, 'jump-tap');
  const run = measureRun((await runTape('run-stop')).trace);
  const landing = measureLanding((await runTape('hard-land')).trace);
  const dash = measureDash((await runTape('dash')).trace);
  const wall = measureWall((await runTape('wall-jump')).trace);
  const nail = measureNail((await runTape('attack')).trace);
  const pogo = measurePogo(
    (
      await page.evaluate(() =>
        window.__RUN_TAPE__(
          {
            steps: 300,
            // Hold down and swing repeatedly on the way past the dummy, so the
            // measurement does not depend on landing one frame-perfect input.
            events: [
              [2, '+down'],
              [10, '+attack'],
              [14, '-attack'],
              [40, '+attack'],
              [44, '-attack'],
              [70, '+attack'],
              [74, '-attack'],
              [100, '+attack'],
              [104, '-attack'],
            ],
          },
          { spawn: 'chamberPogo' }
        )
      )
    ).trace
  );
  const coyote = await sweepCoyote(page);
  const buffer = await sweepBuffer(page);

  const m = {
    'jump.height.full': full.height,
    'jump.height.tap': tap.height,
    'jump.tapRatio': full.height ? tap.height / full.height : null,
    'jump.timeToApex': full.timeToApex,
    'jump.airtime': full.airtime,
    'jump.coyoteWindow': coyote.coyoteWindow,
    'jump.bufferWindow': buffer.bufferWindow,
    'run.topSpeed': run.topSpeed,
    'run.timeToTopSpeed': run.timeToTopSpeed,
    'run.stopDistance': run.stopDistance,
    'landing.recovery': landing.recovery,
    'dash.distance': dash.distance,
    'dash.duration': dash.duration,
    'dash.cooldown': dash.cooldown,
    'wall.slideSpeed': wall.slideSpeed,
    'wall.jumpPeak': wall.jumpPeak,
    'wall.jumpPushoff': wall.jumpPushoff,
    'nail.startup': nail.startup,
    'nail.active': nail.active,
    'nail.hitstop': nail.hitstop,
    'nail.pogoHeight': pogo.pogoHeight,
  };

  for (const [key, target] of Object.entries(FEEL_TARGETS)) {
    if (only && !key.startsWith(only)) continue;
    const value = m[key];
    const [lo, hi] = target.range;
    const measured = typeof value === 'number' && Number.isFinite(value);
    const pass = measured && value >= lo && value <= hi;
    if (!pass) out.ok = false;
    out.checks.push({
      key,
      pass,
      value: measured ? +value.toFixed(4) : null,
      range: target.range,
      unit: target.unit,
      ...(pass ? {} : { doc: target.doc, drift: measured ? +(value < lo ? value - lo : value - hi).toFixed(4) : null }),
    });
  }

  // The nail must actually connect, or every timing above is measuring a swing
  // at empty air and would happily pass while combat is completely broken.
  const connects = { key: 'nail.connects', pass: !!nail.connects, value: nail.hits ?? 0, range: '>0', unit: 'hits' };
  if (!connects.pass) {
    out.ok = false;
    connects.doc = 'A side attack against the inert chamber dummy landed no hits. Combat resolution is broken.';
  }
  out.checks.push(connects);

  if (args.verbose) out.measurements = { full, tap, run, landing, dash, wall, nail, pogo, coyote, buffer };
  else out.measurements = m;

  const errs = [full, tap, run, landing, dash, wall, nail, pogo, coyote, buffer].map((x) => x?.error).filter(Boolean);
  if (errs.length) {
    out.ok = false;
    out.measurementErrors = errs;
  }

  out.errors = errorLogs(page.logs);
  if (out.errors.length) out.ok = false;

  const failed = out.checks.filter((c) => !c.pass);
  out.summary = failed.length
    ? `${failed.length}/${out.checks.length} feel checks FAILED: ${failed.map((f) => f.key).join(', ')}`
    : `all ${out.checks.length} feel checks pass`;
} catch (e) {
  out.ok = false;
  out.fatal = e.message;
} finally {
  await browser.close();
  server?.kill();
}

report(out);
