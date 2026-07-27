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
      .ck-hud { position:absolute; top:22px; left:26px; display:flex; flex-direction:column;
                font:500 13px/1.3 ui-monospace, "SF Mono", Menlo, monospace; letter-spacing:.14em;
                color:${hex(PALETTE.soul)}; text-transform:uppercase; }
      .ck-masks { display:flex; gap:6px; padding:5px 7px;
                  background:linear-gradient(180deg, rgba(14,29,39,.82), rgba(5,12,18,.72));
                  border:1px solid rgba(127,167,189,.34); border-radius:13px 8px 13px 8px;
                  box-shadow:0 2px 8px rgba(0,0,0,.42), inset 0 1px rgba(210,238,248,.09); }
      .ck-mask { position:relative; width:20px; height:18px; box-sizing:border-box;
                 border-radius:55% 55% 43% 43% / 64% 64% 38% 38%;
                 border:1px solid rgba(210,238,248,.42);
                 background:radial-gradient(circle at 34% 30%, ${hex(PALETTE.soul)}, #7fa7bd 62%, #26485e 100%);
                 box-shadow:0 0 9px rgba(190,230,255,.45), inset 0 0 4px rgba(255,255,255,.6);
                 transition:opacity .16s ease, transform .16s ease; }
      .ck-mask::after { content:""; position:absolute; width:5px; height:3px; left:7px; bottom:-1px;
                        border-radius:50% 50% 0 0; background:#0a1219; }
      .ck-mask.spent { opacity:1; transform:none;
                       border-color:rgba(127,167,189,.78);
                       box-shadow:inset 0 0 0 2px rgba(80,111,128,.32), inset 0 0 6px rgba(0,0,0,.72);
                       background:radial-gradient(circle at 40% 35%, #3b5665, #152630 72%); }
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
    root.append(this.masksEl);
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
