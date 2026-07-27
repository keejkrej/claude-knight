#!/usr/bin/env node
/**
 * Smoke test. The cheapest possible answer to "is the game fundamentally alive?"
 *
 * Runs the real page with the real frame loop and the real keyboard — not the
 * deterministic harness — because a game can pass every deterministic gate and
 * still be broken in a way only the live path shows: an input listener that
 * never attached, a renderer that throws on the second frame, a NaN that only
 * appears once dt stops being exactly 1/120.
 *
 *   node tools/playtest.mjs
 */
import { parseArgs, ensureServer, launchBrowser, openGame, errorLogs, report } from './lib/harness.mjs';

const args = parseArgs();
const PORT = Number(args.port ?? 5173);

const server = await ensureServer(PORT);
const { browser, backend, renderer } = await launchBrowser();
const out = { ok: true, gate: 'playtest', backend, renderer };

try {
  const page = await openGame(browser, { port: PORT, w: 1280, h: 720 });

  const snap = () =>
    page.evaluate(() => {
      const e = window.__ENGINE__;
      const p = e.registry.peek('player');
      return {
        x: +p.body.x.toFixed(3),
        y: +p.body.y.toFixed(3),
        state: p.state,
        hp: p.hp,
        dead: p.dead,
        deaths: p.deaths,
        step: e.time.step,
        frame: e.time.frame,
      };
    });

  /**
   * Wait on SIMULATION STEPS, not rendered frames. Chromium runs here with
   * `--disable-frame-rate-limit`, so it renders upwards of 3000 fps and "wait
   * 50 frames" is about 15 ms of game time — which looks exactly like an input
   * system that is not working.
   */
  const waitSteps = async (n) => {
    const from = await page.evaluate(() => window.__ENGINE__.time.step);
    await page.waitForFunction((target) => window.__ENGINE__.time.step >= target, from + n, {
      timeout: 15000,
      polling: 16,
    });
  };

  const start = await snap();
  const openingGuide = await page.evaluate(() => ({
    text: document.querySelector('.ck-intro')?.textContent ?? '',
    shown: document.querySelector('.ck-intro')?.classList.contains('shown') ?? false,
  }));

  await page.evaluate(() => {
    window.__ENGINE__.input.enabled = true;
  });
  await page.keyboard.down('d');
  await waitSteps(90); // 0.75 s of running
  const afterRun = await snap();
  const guideAfterRun = await page.evaluate(
    () => document.querySelector('.ck-intro')?.classList.contains('shown') ?? true
  );

  await page.keyboard.down('Space');
  await waitSteps(30);
  const afterJump = await snap();
  await page.keyboard.up('Space');
  await page.keyboard.up('d');
  await waitSteps(90);

  await page.keyboard.press('x');
  await waitSteps(12);
  const afterAttack = await snap();

  // The shard grants the move required by the next authored gap. Its control
  // must remain readable until the player demonstrates the move, rather than
  // disappearing during the collection burst.
  await page.evaluate(() => {
    window.__ENGINE__.registry.peek('player').teleport(12, 3);
  });
  await waitSteps(240);
  const dashGuideAfterAcquire = await page.evaluate(() => ({
    text: document.querySelector('.ck-dash-guide')?.textContent ?? '',
    shown: document.querySelector('.ck-dash-guide')?.classList.contains('shown') ?? false,
  }));
  await page.keyboard.press('Shift');
  await waitSteps(24);
  const dashGuideAfterDash = await page.evaluate(
    () => document.querySelector('.ck-dash-guide')?.classList.contains('shown') ?? false
  );

  await page.evaluate(() => {
    const e = window.__ENGINE__;
    e.registry.peek('player').damage(1, -1, e.ctx);
  });
  const hurtVisibility = [];
  for (let i = 0; i < 24; i++) {
    await waitSteps(1);
    hurtVisibility.push(
      await page.evaluate(() => window.__ENGINE__.registry.peek('player').rig.root.visible)
    );
  }
  await waitSteps(60);

  // A lethal hit used to leave Clawde permanently dead. Drive the public
  // damage seam and wait beyond the authored death hold so the live gate
  // proves that a player can actually retry.
  await page.evaluate(() => {
    const e = window.__ENGINE__;
    e.registry.peek('player').damage(999, -1, e.ctx);
  });
  await waitSteps(120);
  const afterRespawn = await snap();

  await page.evaluate(() => {
    window.__ENGINE__.registry.peek('player').teleport(20, -20);
  });
  await waitSteps(120);
  const afterVoidRespawn = await snap();

  await page.evaluate(() => {
    window.__ENGINE__.registry.peek('player').teleport(57, 3.2);
  });
  await waitSteps(12);
  await page.evaluate(() => {
    const e = window.__ENGINE__;
    e.registry.peek('player').damage(999, -1, e.ctx);
  });
  await waitSteps(120);
  const afterCheckpointRespawn = await snap();

  const health = await page.evaluate(() => {
    const e = window.__ENGINE__;
    let objects = 0;
    let nan = 0;
    e.scene.traverse((o) => {
      objects++;
      const v = o.position;
      if (!Number.isFinite(v.x + v.y + v.z)) nan++;
    });
    const p = e.registry.peek('player');
    return {
      objects,
      nanTransforms: nan,
      nanPlayer: !Number.isFinite(p.body.x + p.body.y + p.body.vx + p.body.vy),
      systems: e.registry.ids,
      prewarm: window.__PREWARM__,
      info: window.__RENDER_INFO__,
    };
  });

  Object.assign(out, {
    start,
    openingGuide,
    afterRun,
    guideAfterRun,
    afterJump,
    afterAttack,
    dashGuideAfterAcquire,
    dashGuideAfterDash,
    hurtVisibility,
    afterRespawn,
    afterVoidRespawn,
    afterCheckpointRespawn,
    metresMoved: +(afterRun.x - start.x).toFixed(2),
    heightGained: +(afterJump.y - afterRun.y).toFixed(2),
    stepsAdvanced: afterAttack.step - start.step,
    ...health,
    errors: errorLogs(page.logs),
  });

  const checks = [
    ['input reaches the player', out.metresMoved > 2],
    ['jump leaves the ground', out.heightGained > 0.5],
    ['simulation advances', out.stepsAdvanced > 100],
    ['opening explains objective and controls', openingGuide.shown && /amber shard/i.test(openingGuide.text) && /jump/i.test(openingGuide.text) && /strike/i.test(openingGuide.text)],
    ['opening guide clears after moving', !guideAfterRun],
    ['dash acquisition teaches its control durably', dashGuideAfterAcquire.shown && /dash/i.test(dashGuideAfterAcquire.text) && /(shift|c)/i.test(dashGuideAfterAcquire.text)],
    ['dash guide clears after a successful dash', !dashGuideAfterDash],
    ['Clawde stays visible while hurt', hurtVisibility.every(Boolean)],
    ['lethal damage respawns the player', !afterRespawn.dead && afterRespawn.hp === 5 && afterRespawn.deaths === 1],
    ['falling out of the world respawns the player', !afterVoidRespawn.dead && afterVoidRespawn.hp === 5 && afterVoidRespawn.y > 0 && afterVoidRespawn.deaths === 2],
    ['bench becomes the respawn checkpoint', !afterCheckpointRespawn.dead && afterCheckpointRespawn.hp === 5 && Math.abs(afterCheckpointRespawn.x - 57) < 2 && afterCheckpointRespawn.deaths === 3],
    ['no NaN transforms', out.nanTransforms === 0 && !out.nanPlayer],
    ['no console errors', out.errors.length === 0],
    ['shaders pre-warmed', !!out.prewarm?.ok],
  ];
  out.checks = checks.map(([name, pass]) => ({ name, pass }));
  out.ok = checks.every(([, pass]) => pass);
  const failed = out.checks.filter((c) => !c.pass).map((c) => c.name);
  out.summary = out.ok ? 'game boots, accepts input, moves and renders' : `FAILED: ${failed.join('; ')}`;
} catch (e) {
  out.ok = false;
  out.fatal = e.message;
} finally {
  await browser.close();
  server?.kill();
}

report(out);
