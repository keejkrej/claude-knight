/**
 * Synthesised audio. No sound files.
 *
 * Everything is oscillators and filtered noise built at trigger time. The
 * budget for a hit is deliberately tiny — a nail impact is a 6 ms noise
 * transient plus a short pitched body, and that is what makes it read as
 * "sharp" rather than as a sample playing.
 *
 * Audio is OFF whenever the harness is driving (`config.deterministic`). An
 * AudioContext cannot be created before a user gesture in headless Chromium,
 * and its clock is a wall clock, which has no place in a deterministic run.
 */
export class AudioSystem {
  static id = 'audio';
  static deps = [];

  async init(ctx) {
    this.ctx = ctx;
    this.enabled = !ctx.config.deterministic;
    if (!this.enabled) return;

    this.ac = null;
    const unlock = () => {
      if (this.ac) return;
      this.ac = new (window.AudioContext ?? window.webkitAudioContext)();
      this.master = this.ac.createGain();
      this.master.gain.value = ctx.config.volume;
      this.master.connect(this.ac.destination);
      this.noise = this._noiseBuffer();
    };
    addEventListener('pointerdown', unlock, { once: true });
    addEventListener('keydown', unlock, { once: true });

    ctx.events.on('player:jump', () => this._blip(340, 0.07, 'triangle', 0.18));
    ctx.events.on('player:land', (e) => this._thud(Math.min(1, e.speed / 14)));
    ctx.events.on('player:dash', () => this._sweep(900, 180, 0.16, 0.14));
    ctx.events.on('player:damaged', () => this._sweep(300, 70, 0.3, 0.32));
    ctx.events.on('enemy:death', () => this._sweep(420, 90, 0.42, 0.24));
    ctx.events.on('combat:hit', (e) => this._nail(e.attacker === 'player'));
  }

  _noiseBuffer() {
    const len = this.ac.sampleRate * 0.4;
    const buf = this.ac.createBuffer(1, len, this.ac.sampleRate);
    const d = buf.getChannelData(0);
    let s = 1;
    for (let i = 0; i < len; i++) {
      // Deterministic noise so the same event never sounds subtly different.
      s = (Math.imul(s, 1103515245) + 12345) | 0;
      d[i] = (s / 2147483648) * 0.9;
    }
    return buf;
  }

  _env(node, gain, attack, decay) {
    const g = this.ac.createGain();
    const t = this.ac.currentTime;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    node.connect(g);
    g.connect(this.master);
    return g;
  }

  _blip(freq, dur, type = 'sine', gain = 0.2) {
    if (!this.ac) return;
    const o = this.ac.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    this._env(o, gain, 0.004, dur);
    o.start();
    o.stop(this.ac.currentTime + dur + 0.05);
  }

  _sweep(from, to, dur, gain) {
    if (!this.ac) return;
    const o = this.ac.createOscillator();
    o.type = 'sawtooth';
    const t = this.ac.currentTime;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    const f = this.ac.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 2200;
    o.connect(f);
    this._env(f, gain, 0.005, dur);
    o.start();
    o.stop(t + dur + 0.05);
  }

  _thud(strength) {
    if (!this.ac) return;
    const src = this.ac.createBufferSource();
    src.buffer = this.noise;
    const f = this.ac.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 180 + strength * 320;
    src.connect(f);
    this._env(f, 0.14 + strength * 0.2, 0.002, 0.12 + strength * 0.1);
    src.start();
    src.stop(this.ac.currentTime + 0.3);
  }

  /** Transient + short pitched body. The transient is what sells the impact. */
  _nail(byPlayer) {
    if (!this.ac) return;
    const src = this.ac.createBufferSource();
    src.buffer = this.noise;
    const hp = this.ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = byPlayer ? 2600 : 1400;
    src.connect(hp);
    this._env(hp, 0.22, 0.001, 0.045);
    src.start();
    src.stop(this.ac.currentTime + 0.2);
    this._blip(byPlayer ? 620 : 240, 0.09, 'square', 0.11);
  }

  dispose() {
    this.ac?.close?.();
  }
}
