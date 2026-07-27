import { LEVEL, SPAWNS } from '../world/level.js';

/**
 * A greedy platformer bot, run as pure simulation inside the page.
 *
 * Its job is not to play well. Its job is to answer one question after every
 * level edit: **is the level still completable, and did anything become a
 * softlock?** That question is not answerable by a hash (the level is supposed
 * to change) or by a screenshot (a frame looks fine either side of an
 * unjumpable gap), so it needs an actor.
 *
 * It runs in-page rather than being driven step-by-step from Node because a
 * round trip per simulation step would make a 20 000-step run take minutes
 * instead of milliseconds.
 *
 * The bot deliberately has no memory and no search. If a level needs planning
 * to traverse, the bot will report it as unreachable — which is a useful signal
 * in itself: raise `--maxSteps`, or add the hint that a human player would need.
 */
export function autopilot(engine, {
  maxSteps = 24000,
  goalX = LEVEL.goal.x,
  goalY = LEVEL.goal.y,
  spawn = SPAWNS.start,
  /** Below this the bot has left the level. Well under the pit floor at y=-1.6. */
  voidY = -30,
  verbose = false,
} = {}) {
  const player = engine.registry.peek('player');
  const physics = engine.registry.peek('physics');
  const enemies = engine.registry.peek('enemies');
  const world = engine.registry.peek('world');
  const input = engine.input;
  if (!player || !physics) return { ok: false, error: 'player or physics subsystem missing' };
  const lockLeft = LEVEL.progression.bridge.x - LEVEL.progression.bridge.w / 2;
  const lockRight = LEVEL.progression.bridge.x + LEVEL.progression.bridge.w / 2;

  input.tape = null;
  input.enabled = false;
  input.releaseAll();

  const b = player.body;
  let bestX = b.x;
  let bestStep = 0;
  let deaths = 0;
  let jumpHold = 0;
  let attackHold = 0;
  let dashHold = 0;
  let sinceJump = 0;
  let sinceAttack = 0;
  let phase = 'outbound';
  let phaseBest = b.x;
  const milestones = [];
  const log = [];

  const hold = (action, want) => input.set(action, !!want);
  const mark = (name, step) => {
    if (!milestones.some((m) => m.name === name)) milestones.push({ name, step });
  };

  for (let i = 0; i < maxSteps; i++) {
    if (world?.hasAbility('dash')) mark('dash-acquired', i);
    if (b.x > lockRight + b.w / 2 && b.grounded) {
      if (!world?.hasAbility('dash')) {
        return { ok: false, reached: false, reason: 'lock crossed before dash', steps: i, maxX: +bestX.toFixed(2), goalX, deaths, milestones, log };
      }
      mark('lock-crossed', i);
    }
    if (world?.shortcutOpen) mark('shortcut-opened', i);
    if (world?.shortcutOpen && phase === 'outbound' && b.grounded && b.x > lockRight + 1) {
      phase = 'return';
      phaseBest = b.x;
      bestStep = i;
    }
    if (phase === 'return' && b.grounded && b.x > lockLeft + b.w / 2 && b.x < lockRight - b.w / 2) {
      mark('bridge-traversed', i);
    }
    if (phase === 'return' && b.x < lockLeft - 1.2 && b.grounded) {
      mark('shortcut-returned', i);
      phase = 'goal';
      phaseBest = b.x;
      bestStep = i;
    }

    const targetX = phase === 'return' ? lockLeft - 2 : goalX;
    const dir = Math.sign(targetX - b.x) || (phase === 'return' ? -1 : 1);
    // Standing at the goal, not merely passing through its x. Testing x alone
    // called it a win when the bot fell into a void and drifted past the goal's
    // column on the way down — a level with a 13 m unjumpable gap in it reported
    // "goal reached", faster than the intact level did.
    const reachedGoal = phase === 'goal' && Math.abs(b.x - goalX) < 1.2 && Math.abs(b.y - goalY) < 2.5 && b.grounded;
    if (reachedGoal) {
      return {
        ok: true,
        reached: true,
        steps: i,
        seconds: +(i / 120).toFixed(2),
        maxX: +bestX.toFixed(2),
        goalX,
        deaths,
        hp: player.hp,
        milestones,
        log: verbose ? log : log.slice(-12),
      };
    }

    if (b.y < voidY) {
      log.push({ step: i, event: 'void', x: +b.x.toFixed(2), y: +b.y.toFixed(2) });
      return {
        ok: false,
        reached: false,
        reason: 'fell out of the level',
        fellAt: { x: +b.x.toFixed(2), y: +b.y.toFixed(2) },
        steps: i,
        maxX: +bestX.toFixed(2),
        goalX,
        deaths,
        milestones,
        log: verbose ? log : log.slice(-12),
      };
    }

    if (player.dead) {
      deaths++;
      log.push({ step: i, event: 'death', x: +b.x.toFixed(2), y: +b.y.toFixed(2) });
      // A death is a failure of the level, not of the bot: report where.
      return {
        ok: false,
        reached: false,
        reason: 'died',
        diedAt: { x: +b.x.toFixed(2), y: +b.y.toFixed(2) },
        steps: i,
        maxX: +bestX.toFixed(2),
        goalX,
        deaths,
        milestones,
        log: verbose ? log : log.slice(-12),
      };
    }

    hold('right', dir > 0);
    hold('left', dir < 0);

    // --- decide whether to jump ------------------------------------------
    const foot = b.y - b.h / 2;
    const probeNear = b.x + dir * 0.9;
    const probeFar = b.x + dir * 2.4;
    const groundNear = physics.groundHeight(probeNear, b.y + 0.1);
    const groundFar = physics.groundHeight(probeFar, b.y + 0.1);
    const gapNear = groundNear < foot - 0.6;
    const gapFar = groundFar < foot - 0.6;
    const blocked = dir > 0 ? b.wallRight : b.wallLeft;
    const stalled = i - bestStep > 240;

    // Something to climb: a surface ahead that is higher than our feet.
    const stepUp = groundNear > foot + 0.25 && groundNear < foot + 3.0;

    const wantJump = b.grounded && sinceJump > 6 && (gapNear || gapFar || blocked || stepUp || stalled);
    if (wantJump) {
      jumpHold = 34; // long enough for full height; the arc clears a 3 m gap
      sinceJump = 0;
      log.push({ step: i, event: 'jump', x: +b.x.toFixed(2), why: gapNear || gapFar ? 'gap' : blocked ? 'wall' : stepUp ? 'ledge' : 'stalled' });
    }
    // Airborne over a long gap: a dash extends the reach.
    if (world?.hasAbility('dash') && !b.grounded && gapFar && player.dashCooldown === 0 && dashHold === 0 && b.vy < 2) {
      dashHold = 3;
      log.push({ step: i, event: 'dash', x: +b.x.toFixed(2) });
    }

    hold('jump', jumpHold > 0);
    if (jumpHold > 0) jumpHold--;
    hold('dash', dashHold > 0);
    if (dashHold > 0) dashHold--;

    // --- swing at anything in the way -------------------------------------
    let threat = null;
    for (const e of enemies?.entities ?? []) {
      if (e.dead || e.inert) continue;
      const dx = e.body.x - b.x;
      if (Math.sign(dx) !== dir) continue;
      if (Math.abs(dx) < 1.7 && Math.abs(e.body.y - b.y) < 1.2) threat = e;
    }
    if (threat && sinceAttack > 26 && attackHold === 0) {
      attackHold = 3;
      sinceAttack = 0;
      log.push({ step: i, event: 'attack', x: +b.x.toFixed(2), target: threat.id });
    }
    hold('attack', attackHold > 0);
    if (attackHold > 0) attackHold--;

    engine.fixedStep();
    sinceJump++;
    sinceAttack++;

    bestX = Math.max(bestX, b.x);
    if ((dir > 0 && b.x > phaseBest) || (dir < 0 && b.x < phaseBest)) {
      phaseBest = b.x;
      bestStep = i;
    }

    // No forward progress for 8 seconds: wedged.
    if (i - bestStep > 960) {
      return {
        ok: false,
        reached: false,
        reason: 'stuck',
        stuckAt: { x: +b.x.toFixed(2), y: +b.y.toFixed(2), grounded: b.grounded, state: player.state },
        steps: i,
        maxX: +bestX.toFixed(2),
        goalX,
        deaths,
        milestones,
        log: verbose ? log : log.slice(-12),
      };
    }
  }

  return {
    ok: false,
    reached: false,
    reason: 'timeout',
    steps: maxSteps,
    maxX: +bestX.toFixed(2),
    goalX,
    deaths,
    milestones,
    lastPos: { x: +b.x.toFixed(2), y: +b.y.toFixed(2) },
    log: verbose ? log : log.slice(-12),
  };
}
