import { Engine } from './core/engine.js';
import { createConfig } from './core/config.js';

import { MaterialSystem } from './materials/index.js';
import { RenderSystem } from './render/index.js';
import { WorldSystem } from './world/index.js';
import { PhysicsSystem } from './physics/index.js';
import { CombatSystem } from './combat/index.js';
import { PlayerSystem } from './player/index.js';
import { CameraSystem } from './camera/index.js';
import { EnemySystem } from './enemies/index.js';
import { FxSystem } from './fx/index.js';
import { UiSystem } from './ui/index.js';
import { AudioSystem } from './audio/index.js';

import { installDevApi } from './dev/shots.js';
import { prewarm } from './core/prewarm.js';

const params = new URLSearchParams(location.search);
const capture = params.get('capture') === '1';
/**
 * Deterministic shutter. In lockstep the engine schedules no frames of its own;
 * the driver advances an exact number through __PUMP__. Opt-in, because tools
 * that measure real frame pacing need the loop to free-run.
 */
const lockstep = capture && params.get('lockstep') === '1';

const config = createConfig({
  quality: params.get('q') ?? 'ultra',
  deterministic: capture,
});

const canvas = document.getElementById('game');
const engine = new Engine({ canvas, config });

// Registration order does not matter — the registry topo-sorts on static deps.
engine
  .add(MaterialSystem)
  .add(RenderSystem)
  .add(WorldSystem)
  .add(PhysicsSystem)
  .add(CombatSystem)
  .add(PlayerSystem)
  .add(CameraSystem)
  .add(EnemySystem)
  .add(FxSystem)
  .add(UiSystem)
  .add(AudioSystem);

try {
  await engine.init();
} catch (err) {
  console.error('[boot] init failed', err);
  document.body.insertAdjacentHTML(
    'beforeend',
    `<pre style="position:fixed;inset:0;padding:2rem;color:#f66;background:#000;
       font:12px/1.5 ui-monospace,monospace;overflow:auto;z-index:9999;white-space:pre-wrap">
BOOT FAILURE\n\n${err.stack ?? err.message}</pre>`
  );
  window.__BOOT_ERROR__ = String(err.stack ?? err.message);
  throw err;
}

const dev = installDevApi(engine, { capture, lockstep });

const warmup = params.get('prewarm') === '0' ? { ok: false, reason: 'disabled by ?prewarm=0' } : await prewarm(engine);
window.__PREWARM__ = warmup;
console.info('[boot] prewarm', warmup);

engine.start();

/**
 * BOOT_STEPS is a step COUNT, not a rAF race. The shot is therefore always
 * applied at the same simulation step no matter how long boot took in wall-clock
 * terms — which is what makes pre-warm (a variable ~1 s of work) provably
 * pixel-neutral rather than merely probably.
 */
const BOOT_FRAMES = 3;
if (lockstep) {
  await dev.pump(BOOT_FRAMES);
  window.__READY__ = true;
} else {
  let warm = 0;
  const readyProbe = () => {
    if (++warm >= BOOT_FRAMES) {
      window.__READY__ = true;
      return;
    }
    requestAnimationFrame(readyProbe);
  };
  requestAnimationFrame(readyProbe);
}

if (import.meta.hot) import.meta.hot.dispose(() => engine.dispose());
