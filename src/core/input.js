/**
 * Action-based input, sampled per FIXED STEP.
 *
 * Gameplay never sees a key code — it sees an action ('jump', 'attack', ...).
 * That indirection is what makes input tapes possible: a tape is a list of
 * (fixedStepIndex, '+action' | '-action') pairs, and replaying one produces
 * exactly the same edges the live player produced. See src/dev/tapes.js.
 *
 * Edges (`pressed` / `released`) are valid for the duration of ONE fixed step.
 * Read them from fixedUpdate, never from update — update runs a variable number
 * of times per simulation step and would double-consume or miss them.
 */

export const ACTIONS = ['left', 'right', 'up', 'down', 'jump', 'attack', 'dash', 'focus'];

export const DEFAULT_BINDINGS = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  Space: 'jump',
  KeyZ: 'jump',
  KeyX: 'attack',
  KeyJ: 'attack',
  KeyC: 'dash',
  ShiftLeft: 'dash',
  KeyF: 'focus',
};

export class Input {
  constructor(canvas, config, bindings = DEFAULT_BINDINGS) {
    this.canvas = canvas;
    this.config = config;
    this.bindings = bindings;

    /** Actions currently held. */
    this.down = new Set();
    this._pressed = new Set();
    this._released = new Set();
    /** DOM events land here and are applied at the next fixed step boundary. */
    this._queue = [];

    this.enabled = true;
    /** Active input tape, or null for live input. */
    this.tape = null;
    this._recording = null;

    this._onKeyDown = (e) => this._key(e, true);
    this._onKeyUp = (e) => this._key(e, false);
    this._onBlur = () => this.releaseAll();
    this._attached = false;
  }

  attach() {
    if (this._attached) return;
    addEventListener('keydown', this._onKeyDown);
    addEventListener('keyup', this._onKeyUp);
    addEventListener('blur', this._onBlur);
    this._attached = true;
  }

  detach() {
    if (!this._attached) return;
    removeEventListener('keydown', this._onKeyDown);
    removeEventListener('keyup', this._onKeyUp);
    removeEventListener('blur', this._onBlur);
    this._attached = false;
  }

  _key(e, isDown) {
    const action = this.bindings[e.code];
    if (!action) return;
    e.preventDefault();
    if (isDown && e.repeat) return;
    if (!this.enabled || this.tape) return;
    this._queue.push([action, isDown]);
  }

  /** Inject an action change programmatically (harness, touch controls, tapes). */
  set(action, isDown) {
    this._queue.push([action, isDown]);
  }

  releaseAll() {
    for (const a of this.down) this._queue.push([a, false]);
  }

  /**
   * Called by the engine immediately before each fixed step. Applies everything
   * queued since the last step and computes this step's edges.
   */
  beginStep(step) {
    this._pressed.clear();
    this._released.clear();

    if (this.tape) this.tape.emit(step, this);

    for (const [action, isDown] of this._queue) {
      if (isDown) {
        if (!this.down.has(action)) {
          this.down.add(action);
          this._pressed.add(action);
          this._recording?.push([step, `+${action}`]);
        }
      } else if (this.down.has(action)) {
        this.down.delete(action);
        this._released.add(action);
        this._recording?.push([step, `-${action}`]);
      }
    }
    this._queue.length = 0;
  }

  held(a) {
    return this.down.has(a);
  }
  pressed(a) {
    return this._pressed.has(a);
  }
  released(a) {
    return this._released.has(a);
  }

  /** Horizontal stick: -1, 0 or +1. Opposing keys cancel. */
  get axisX() {
    return (this.down.has('right') ? 1 : 0) - (this.down.has('left') ? 1 : 0);
  }

  get axisY() {
    return (this.down.has('up') ? 1 : 0) - (this.down.has('down') ? 1 : 0);
  }

  startRecording() {
    this._recording = [];
  }

  /** Stop recording and return a tape object ready to hand to src/dev/tapes.js. */
  stopRecording(name = 'recorded', steps = 0) {
    const events = this._recording ?? [];
    this._recording = null;
    return { name, steps, events };
  }
}
