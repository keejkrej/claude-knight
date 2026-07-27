/**
 * Simulation state capture — how the gameplay gates see the game.
 *
 * Any subsystem holding gameplay state implements `snapshot()` and returns a
 * plain, JSON-able object. Everything else here is generic, so a new subsystem
 * joins the determinism gate the moment it grows a snapshot() method.
 *
 * QUANTIZATION: hashes are taken over values rounded to 1e-4. Pure IEEE-754
 * arithmetic is bit-reproducible across machines, but `Math.sin`, `Math.cos`,
 * `Math.pow` and friends are explicitly implementation-defined and DO differ
 * between V8 versions and CPU architectures. Rounding to 0.1 mm of world space
 * keeps the hash stable across machines while still catching every change that
 * a player could feel.
 */

const QUANT = 1e4;

function canon(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return `NaN:${value}`;
    // -0 and 0 must hash the same.
    const q = Math.round(value * QUANT) / QUANT;
    return q === 0 ? '0' : String(q);
  }
  if (Array.isArray(value)) return `[${value.map(canon).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${k}:${canon(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** FNV-1a, 32-bit, hex. */
export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function hashSnapshot(snapshot) {
  return hashString(canon(snapshot));
}

/**
 * Hash the whole TRAJECTORY, not just where it ended up.
 *
 * A final-state hash is far weaker than it looks. Drop Clawde's jump velocity
 * from 16.14 to 13.0 — a change anyone would feel instantly — and the `jump-full`
 * tape still ends with him stood on the same floor tile at rest, so the snapshot
 * hash is identical and the gate reports "deterministic and unchanged". Seven of
 * ten tapes missed exactly that change before this existed.
 *
 * Hashing every step closes the hole: two runs match only if they took the same
 * path, which is what "the simulation is unchanged" was always supposed to mean.
 */
export function hashTrace(rows) {
  let h = 0x811c9dc5;
  for (const r of rows) {
    const s = canon(r);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
  return h.toString(16).padStart(8, '0');
}

/** Collect a full simulation snapshot from every subsystem that offers one. */
export function worldSnapshot(engine) {
  const out = { step: engine.time.step };
  for (const sys of engine.registry.ordered) {
    if (typeof sys.snapshot !== 'function') continue;
    out[sys.constructor.id] = sys.snapshot();
  }
  return out;
}

/**
 * Per-step trace of a subset of state, for the feel gate. Kept deliberately
 * narrow and flat: the tool in Node reads it as a table of numbers.
 */
export class Tracer {
  constructor(engine, { cap = 40000 } = {}) {
    this.engine = engine;
    this.cap = cap;
    this.rows = [];
    this._hook = (step) => this.sample(step);
  }

  start() {
    this.rows.length = 0;
    if (!this.engine.stepHooks.includes(this._hook)) this.engine.stepHooks.push(this._hook);
    return this;
  }

  stop() {
    const i = this.engine.stepHooks.indexOf(this._hook);
    if (i >= 0) this.engine.stepHooks.splice(i, 1);
    return this.rows;
  }

  sample(step) {
    if (this.rows.length >= this.cap) return;
    const player = this.engine.registry.peek('player');
    const p = player?.trace?.();
    if (!p) return;
    this.rows.push({
      step,
      /** 1 on a step the simulation was frozen by hitstop. Real time passed; the
       *  gameplay clock did not. Consecutive 1s are the hitstop duration. */
      frozen: this.engine._frozen ? 1 : 0,
      hits: this.engine.registry.peek('combat')?.hitsThisRun ?? 0,
      ...p,
    });
  }
}
