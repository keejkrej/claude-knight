/**
 * HUD. DOM and CSS, not canvas — text rendered by the browser is sharper than
 * anything drawn into a WebGL texture, and the HUD is the one place in the game
 * where legibility beats stylisation.
 *
 * The design constraint: the HUD must never occupy space the player needs to
 * read. It lives in the top-left corner, uses the palette's soul colour so it
 * reads as part of the world, and animates only when something changed.
 */
import { PALETTE } from '../materials/palette.js';
import { TUNING } from '../player/tuning.js';

const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

export class UiSystem {
  static id = 'ui';
  static deps = [];

  async init(ctx) {
    this.ctx = ctx;
    this.hp = TUNING.maxHp;
    this._state = 'clean';

    const host = document.getElementById('hud');
    if (!host) throw new Error('ui: #hud element missing from index.html');
    this.host = host;
    host.innerHTML = '';

    const style = document.createElement('style');
    style.textContent = `
      .ck-hud { position:absolute; top:22px; left:26px; display:flex; flex-direction:column; gap:10px;
                font:500 13px/1.3 ui-monospace, "SF Mono", Menlo, monospace; letter-spacing:.14em;
                color:${hex(PALETTE.soul)}; text-transform:uppercase; }
      .ck-masks { display:flex; gap:7px; }
      .ck-mask { width:19px; height:19px; border-radius:50%;
                 background:radial-gradient(circle at 34% 30%, ${hex(PALETTE.soul)}, #7fa7bd 62%, #26485e 100%);
                 box-shadow:0 0 9px rgba(190,230,255,.45), inset 0 0 4px rgba(255,255,255,.6);
                 transition:opacity .16s ease, transform .16s ease; }
      .ck-mask.spent { opacity:.16; transform:scale(.72); box-shadow:none; background:#22323f; }
      .ck-label { opacity:.42; font-size:10px; }
      .ck-flash { position:absolute; inset:0; background:${hex(PALETTE.damage)}; opacity:0;
                  transition:opacity .09s ease-out; mix-blend-mode:screen; }
    `;
    // CSS transitions advance on the wall clock, which lockstep does not control.
    // The shutter lands on an exact simulation step but at an arbitrary point on
    // a 160 ms easing curve, so the HUD came out a shade different every run —
    // 0.04% of pixels off by 1-2, enough to make the per-pixel gate useless as a
    // statement about anything. Snap to the end state when capturing.
    if (ctx.config.deterministic || window.__LOCKSTEP__) {
      style.textContent += `\n      .ck-mask, .ck-flash { transition:none !important; }\n`;
    }
    host.appendChild(style);

    const root = document.createElement('div');
    root.className = 'ck-hud';
    this.masksEl = document.createElement('div');
    this.masksEl.className = 'ck-masks';
    this.maskEls = [];
    for (let i = 0; i < TUNING.maxHp; i++) {
      const m = document.createElement('div');
      m.className = 'ck-mask';
      this.masksEl.appendChild(m);
      this.maskEls.push(m);
    }
    this.labelEl = document.createElement('div');
    this.labelEl.className = 'ck-label';
    this.labelEl.textContent = 'clawde';
    root.append(this.masksEl, this.labelEl);
    host.appendChild(root);

    this.flashEl = document.createElement('div');
    this.flashEl.className = 'ck-flash';
    host.appendChild(this.flashEl);

    ctx.events.on('player:damaged', (e) => {
      this.setHp(e.hp);
      this.flash();
    });
    ctx.events.on('player:death', () => this.setHp(0));

    this.setHp(this.hp);
  }

  setHp(hp) {
    this.hp = hp;
    for (let i = 0; i < this.maskEls.length; i++) this.maskEls[i].classList.toggle('spent', i >= hp);
  }

  flash() {
    this.flashEl.style.opacity = '0.26';
    // A single rAF is enough: the transition runs on the style change, and a
    // timer here would be wall-clock dependent and show up in captures.
    requestAnimationFrame(() => requestAnimationFrame(() => (this.flashEl.style.opacity = '0')));
  }

  /** Force a HUD state for a shot. */
  debugState(name) {
    this._state = name;
    if (name === 'damaged') this.setHp(2);
    else if (name === 'clean') this.setHp(TUNING.maxHp);
    else if (name === 'critical') this.setHp(1);
  }

  update(dt, ctx) {
    const p = ctx.peek('player');
    if (p && this._state === 'clean' && p.hp !== this.hp) this.setHp(p.hp);
  }

  snapshot() {
    return { hp: this.hp, state: this._state };
  }

  reset() {
    this._state = 'clean';
    this.setHp(TUNING.maxHp);
  }

  dispose() {
    this.host && (this.host.innerHTML = '');
  }
}
