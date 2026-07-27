/**
 * Input tapes — the unit of reproducible gameplay.
 *
 * A tape is a list of `[fixedStepIndex, '+action' | '-action']` pairs. Replaying
 * one through src/core/input.js reproduces, exactly, the edges a human produced.
 * Because the simulation is a pure function of (seed, tape, step count), a tape
 * plus a state hash is a gameplay regression test — the gameplay equivalent of
 * the per-pixel screenshot gate.
 *
 * Author tapes by hand (they are readable), or record one in the browser:
 *   __REC__()               // start
 *   ...play...
 *   copy(JSON.stringify(__REC_STOP__('my-tape')))
 */

export class Tape {
  constructor({ name = 'anon', steps = 600, events = [] }) {
    this.name = name;
    this.steps = steps;
    this.events = events;
    /** step -> [[action, isDown], ...] */
    this.byStep = new Map();
    for (const [step, token] of events) {
      const isDown = token[0] === '+';
      const action = token.slice(1);
      let list = this.byStep.get(step);
      if (!list) this.byStep.set(step, (list = []));
      list.push([action, isDown]);
    }
  }

  emit(step, input) {
    const list = this.byStep.get(step);
    if (!list) return;
    for (const [action, isDown] of list) input.set(action, isDown);
  }
}

/** Hold `action` from `from` for `len` steps. Returns event pairs. */
export const hold = (action, from, len) => [
  [from, `+${action}`],
  [from + len, `-${action}`],
];

/**
 * Committed tapes.
 *
 * Every one of them spawns in the FROZEN CHAMBER (see src/world/level.js), not
 * in the level. That is deliberate: a tape that runs through the level would
 * change its hash every time someone moved a platform, so the determinism gate
 * would spend its life crying wolf and would be blessed reflexively until it
 * meant nothing. Level integrity is checked by tools/solvable.mjs instead.
 *
 * `spawn` names a key in SPAWNS. Changing the gameplay meaning of a tape is a
 * deliberate act that requires re-recording its golden hash:
 *   node tools/replay.mjs --bless
 */
export const TAPES = {
  /** Nothing at all. Catches drift in an idle simulation — a timer that never
   *  settles, gravity accumulating on a grounded body, animation feeding back. */
  idle: { name: 'idle', spawn: 'chamber', steps: 600, events: [] },

  /** Run the length of lane A, jump the pit at x=130, land and keep going. */
  traverse: {
    name: 'traverse',
    spawn: 'chamber',
    steps: 900,
    events: [...hold('right', 10, 500), ...hold('jump', 330, 34), ...hold('right', 520, 300)],
  },

  /** Full-height jump: held long past the apex, so nothing cuts it. */
  'jump-full': { name: 'jump-full', spawn: 'chamber', steps: 420, events: [...hold('jump', 30, 90)] },

  /** Minimum-height jump: a one-step tap. Variable jump height must make these differ. */
  'jump-tap': { name: 'jump-tap', spawn: 'chamber', steps: 420, events: [...hold('jump', 30, 1)] },

  /** Fall far enough to trigger committed hard-landing recovery. */
  'hard-land': { name: 'hard-land', spawn: 'chamberDrop', steps: 240, events: [] },

  /** Accelerate from rest to top speed, then release and coast to a stop. */
  'run-stop': { name: 'run-stop', spawn: 'chamber', steps: 600, events: [...hold('right', 30, 300)] },

  /** Standing dash. */
  dash: { name: 'dash', spawn: 'chamber', steps: 360, events: [...hold('dash', 30, 4)] },

  /**
   * Run into the lane-B wall, ground-jump beside it, cling on the way down,
   * then wall-jump. The second press is the point: `pressed` is an edge, so
   * holding jump through the cling does nothing at all.
   */
  'wall-jump': {
    name: 'wall-jump',
    spawn: 'chamberWall',
    steps: 600,
    // 'right' is released two steps after the wall jump: the pushoff arc has to
    // be measured on neutral input, or it reports how hard Clawde can steer back
    // into the wall rather than how far the wall throws him.
    events: [...hold('right', 10, 255), ...hold('jump', 200, 24), ...hold('jump', 262, 40)],
  },

  /** Nail the inert dummy: two side slashes, an up-slash, then an aerial down-slash. */
  attack: {
    name: 'attack',
    spawn: 'chamberDummy',
    steps: 600,
    events: [
      ...hold('attack', 20, 4),
      ...hold('attack', 70, 4),
      ...hold('up', 120, 30),
      ...hold('attack', 125, 4),
      ...hold('jump', 200, 40),
      ...hold('down', 240, 60),
      ...hold('attack', 250, 4),
    ],
  },

  /** Kill the pogo dummy's neighbour outright — the death sequence and cleanup. */
  kill: {
    name: 'kill',
    spawn: 'chamberDummy',
    steps: 700,
    events: [
      ...hold('right', 10, 120),
      ...hold('attack', 160, 4),
      ...hold('attack', 200, 4),
      ...hold('attack', 240, 4),
      ...hold('attack', 280, 4),
      ...hold('attack', 320, 4),
    ],
  },

  /** The broadest determinism surface: movement, combat and FX interleaved. */
  gauntlet: {
    name: 'gauntlet',
    spawn: 'chamberDummy',
    steps: 1500,
    events: [
      ...hold('right', 20, 180),
      ...hold('jump', 120, 30),
      ...hold('attack', 170, 4),
      ...hold('dash', 240, 4),
      ...hold('attack', 300, 4),
      ...hold('left', 360, 140),
      ...hold('jump', 420, 34),
      ...hold('attack', 460, 4),
      ...hold('right', 560, 220),
      ...hold('attack', 640, 4),
      ...hold('jump', 720, 30),
      ...hold('down', 760, 60),
      ...hold('attack', 775, 4),
      ...hold('dash', 900, 4),
      ...hold('left', 960, 200),
      ...hold('attack', 1040, 4),
      ...hold('jump', 1120, 30),
      ...hold('attack', 1200, 4),
      ...hold('right', 1280, 180),
      ...hold('attack', 1360, 4),
    ],
  },
};

/** Tapes whose hashes are gated by tools/replay.mjs. */
export const REPLAY_TAPES = [
  'idle',
  'traverse',
  'jump-full',
  'jump-tap',
  'run-stop',
  'dash',
  'wall-jump',
  'attack',
  'kill',
  'gauntlet',
];
