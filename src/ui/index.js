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
    this.completed = false;
    this.dashDemonstrated = false;
    this.dashGuideActive = false;
    this.dashWasUnlocked = false;
    this.unsubscribers = [];

    const host = document.getElementById('hud');
    if (!host) throw new Error('ui: #hud element missing from index.html');
    this.host = host;
    host.innerHTML = '';

    const style = document.createElement('style');
    style.textContent = `
      .ck-hud { position:absolute; top:22px; left:26px; display:flex; flex-direction:column;
                font:500 13px/1.3 ui-monospace, "SF Mono", Menlo, monospace; letter-spacing:.14em;
                color:${hex(PALETTE.soul)}; text-transform:uppercase; }
      .ck-masks { display:flex; gap:7px; padding:8px 9px 7px;
                  background:linear-gradient(180deg, rgba(34,25,19,.92), rgba(12,12,13,.88));
                  border:1px solid rgba(201,151,89,.48);
                  clip-path:polygon(0 5px, 5px 0, calc(100% - 9px) 0, 100% 7px,
                                    calc(100% - 3px) 100%, 4px 100%, 0 calc(100% - 5px));
                  box-shadow:0 2px 8px rgba(0,0,0,.62), inset 0 1px rgba(255,205,137,.12); }
      .ck-mask { position:relative; width:26px; height:22px; box-sizing:border-box;
                 border-radius:55% 55% 43% 43% / 64% 64% 38% 38%;
                 border:1px solid rgba(205,235,246,.68);
                 background:radial-gradient(circle at 34% 30%, ${hex(PALETTE.soul)}, #7fa7bd 62%, #26485e 100%);
                 box-shadow:0 0 3px rgba(190,230,255,.26), inset 0 0 3px rgba(255,255,255,.48);
                 transition:opacity .16s ease, transform .16s ease; }
      .ck-mask::before { content:""; position:absolute; width:4px; height:4px; left:5px; top:-4px;
                         border-radius:50%; background:#d9f1fb;
                         box-shadow:12px 0 0 #d9f1fb, 0 0 3px rgba(190,230,255,.5),
                                    12px 0 3px rgba(190,230,255,.5); }
      .ck-mask::after { content:""; position:absolute; width:6px; height:3px; left:9px; bottom:-1px;
                        border-radius:50% 50% 0 0; background:#0a1219; }
      .ck-mask.spent { opacity:1; transform:none;
                       border-color:rgba(157,193,207,.92);
                       box-shadow:inset 0 0 0 1px rgba(102,139,155,.6), inset 0 0 6px rgba(0,0,0,.8);
                       background:radial-gradient(circle at 40% 35%, #314b58, #101d24 74%); }
      .ck-mask.spent::before { background:#83a4b2;
                               box-shadow:12px 0 0 #83a4b2; }
      .ck-flash { position:absolute; inset:0; background:${hex(PALETTE.damage)}; opacity:0;
                  transition:opacity .09s ease-out; mix-blend-mode:screen; }
      .ck-complete { position:absolute; inset:0; display:none;
                     background:radial-gradient(ellipse at 72% 50%, transparent 0%,
                                rgba(5,12,18,.04) 36%, rgba(5,12,18,.32) 100%);
                     color:${hex(PALETTE.soul)}; text-align:center; text-transform:uppercase; }
      .ck-complete.shown { display:block; }
      .ck-complete-panel { position:absolute; left:7vw; top:43%; transform:translateY(-50%);
                           min-width:min(440px, 46vw); padding:22px 30px 20px;
                           filter:drop-shadow(0 5px 12px rgba(0,0,0,.82)); }
      .ck-complete-panel::before, .ck-complete-panel::after {
                           content:""; position:absolute; left:13%; right:13%; height:1px;
                           background:linear-gradient(90deg, transparent,
                                      rgba(190,230,255,.72) 23%, rgba(210,238,248,.94) 50%,
                                      rgba(190,230,255,.72) 77%, transparent); }
      .ck-complete-panel::before { top:8px; }
      .ck-complete-panel::after { bottom:7px; }
      .ck-complete-title { font:500 clamp(22px, 2.7vw, 34px)/1 ui-serif, Georgia, serif;
                           letter-spacing:.22em; text-indent:.22em;
                           text-shadow:0 0 18px rgba(190,230,255,.48),
                                       0 3px 5px rgba(0,0,0,.98), 0 0 9px rgba(0,0,0,.96); }
      .ck-complete-subline { margin-top:11px;
                             font:500 12px/1.4 ui-monospace, "SF Mono", Menlo, monospace;
                             letter-spacing:.22em; text-indent:.22em;
                             color:rgba(200,235,250,.84); }
      .ck-checkpoint { position:absolute; left:50%; top:18%; display:none; transform:translateX(-50%);
                       padding:7px 18px 6px; color:${hex(PALETTE.lantern)};
                       background:linear-gradient(90deg, transparent, rgba(18,12,9,.78), transparent);
                       font:500 11px/1.2 ui-monospace, "SF Mono", Menlo, monospace;
                       letter-spacing:.24em; text-indent:.24em; text-transform:uppercase;
                       text-shadow:0 0 12px rgba(255,176,102,.58); }
      .ck-checkpoint.shown { display:block; }
      .ck-dash-guide { position:absolute; left:50%; top:17%; display:none; transform:translateX(-50%);
                       min-width:min(430px, 64vw); padding:10px 28px 9px; text-align:center;
                       color:#f7c47f; text-transform:uppercase;
                       background:linear-gradient(90deg, transparent, rgba(20,13,8,.86) 18%,
                                  rgba(20,13,8,.86) 82%, transparent);
                       border-top:1px solid rgba(255,176,102,.3);
                       border-bottom:1px solid rgba(255,176,102,.3);
                       font:700 18px/1.3 ui-monospace, "SF Mono", Menlo, monospace;
                       letter-spacing:.09em; text-indent:.09em;
                       text-shadow:0 0 13px rgba(255,176,102,.52), 0 2px 5px rgba(0,0,0,.95); }
      .ck-dash-guide.shown { display:block; }
      .ck-dash-guide strong { display:block; margin-bottom:3px;
                              font:600 11px/1.2 ui-serif, Georgia, serif;
                              letter-spacing:.25em; color:rgba(255,213,158,.78); }
      .ck-intro { position:absolute; left:26px; top:82px; display:none;
                  width:min(356px, 38vw); padding:10px 17px 11px; text-align:left;
                  color:rgba(198,224,236,.86); text-transform:uppercase;
                  background:
                    linear-gradient(90deg, rgba(201,151,89,.42), rgba(201,151,89,.08) 72%, transparent)
                      left top / 88% 1px no-repeat,
                    linear-gradient(90deg, rgba(201,151,89,.32), rgba(201,151,89,.06) 66%, transparent)
                      left bottom / 76% 1px no-repeat,
                    linear-gradient(100deg, rgba(13,16,17,.8),
                      rgba(12,18,20,.56) 72%, rgba(12,18,20,.08) 94%);
                  clip-path:polygon(0 5px, 5px 0, 91% 0, 100% 12px,
                                    94% 100%, 3px 100%, 0 calc(100% - 4px));
                  box-shadow:inset 2px 0 rgba(201,151,89,.48);
                  text-shadow:0 2px 5px rgba(0,0,0,.96); }
      .ck-intro.shown { display:block; }
      .ck-intro-goal { font:650 15px/1.2 ui-serif, Georgia, serif;
                       letter-spacing:.12em; color:rgba(222,239,246,.94); }
      .ck-intro-controls { display:grid; gap:3px; margin-top:7px; }
      .ck-intro-control { display:grid; grid-template-columns:66px 1fr; align-items:baseline; }
      .ck-intro-action { font:700 12px/1.25 ui-serif, Georgia, serif;
                         letter-spacing:.08em; color:rgba(239,190,126,.94); }
      .ck-intro-keys { font:650 14px/1.25 ui-monospace, "SF Mono", Menlo, monospace;
                       letter-spacing:.01em; color:rgba(218,238,246,.96); white-space:nowrap; }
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

    this.completeEl = document.createElement('div');
    this.completeEl.className = 'ck-complete';
    this.completeEl.setAttribute('role', 'status');
    this.completeEl.setAttribute('aria-live', 'polite');
    this.completeEl.setAttribute('aria-hidden', 'true');
    const completePanel = document.createElement('div');
    completePanel.className = 'ck-complete-panel';
    const completeTitle = document.createElement('div');
    completeTitle.className = 'ck-complete-title';
    completeTitle.textContent = 'Cavern Crossed';
    const completeSubline = document.createElement('div');
    completeSubline.className = 'ck-complete-subline';
    completeSubline.textContent = 'The old road lies open';
    completePanel.append(completeTitle, completeSubline);
    this.completeEl.appendChild(completePanel);
    host.appendChild(this.completeEl);

    this.checkpointEl = document.createElement('div');
    this.checkpointEl.className = 'ck-checkpoint';
    this.checkpointEl.textContent = 'Rest Restored';
    this.checkpointEl.setAttribute('role', 'status');
    host.appendChild(this.checkpointEl);

    this.dashGuideEl = document.createElement('div');
    this.dashGuideEl.className = 'ck-dash-guide';
    this.dashGuideEl.setAttribute('role', 'status');
    this.dashGuideEl.setAttribute('aria-live', 'polite');
    this.dashGuideEl.innerHTML = '<strong>Amber dash awakened</strong>Dash&nbsp; Shift / C';
    host.appendChild(this.dashGuideEl);

    this.introEl = document.createElement('div');
    this.introEl.className = 'ck-intro shown';
    const introGoal = document.createElement('div');
    introGoal.className = 'ck-intro-goal';
    introGoal.textContent = 'Find the amber shard · Go right →';
    const introControls = document.createElement('div');
    introControls.className = 'ck-intro-controls';
    for (const [action, keys] of [
      ['Move', 'A D  /  ← →'],
      ['Jump', 'Space  /  Z'],
      ['Strike', 'X  /  J'],
    ]) {
      const control = document.createElement('div');
      control.className = 'ck-intro-control';
      const actionEl = document.createElement('span');
      actionEl.className = 'ck-intro-action';
      actionEl.textContent = action;
      const keysEl = document.createElement('span');
      keysEl.className = 'ck-intro-keys';
      keysEl.textContent = keys;
      control.append(actionEl, keysEl);
      introControls.appendChild(control);
    }
    this.introEl.append(introGoal, introControls);
    host.appendChild(this.introEl);

    this.unsubscribers.push(ctx.events.on('player:damaged', (e) => {
      this.setHp(e.hp);
      this.flash();
    }));
    this.unsubscribers.push(ctx.events.on('player:death', () => this.setHp(0)));
    this.unsubscribers.push(ctx.events.on('level:complete', () => this.showCompletion()));
    this.unsubscribers.push(ctx.events.on('checkpoint:activate', () => this.checkpointEl.classList.add('shown')));
    this.unsubscribers.push(ctx.events.on('checkpoint:clear', () => this.checkpointEl.classList.remove('shown')));
    this.unsubscribers.push(ctx.events.on('player:dash', () => {
      this.dashDemonstrated = true;
      this.dashGuideActive = false;
      this.dashGuideEl.classList.remove('shown');
    }));

    this.setHp(this.hp);
    this.hideCompletion();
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

  showCompletion() {
    if (this.completed) return;
    this.completed = true;
    this.completeEl.classList.add('shown');
    this.completeEl.setAttribute('aria-hidden', 'false');
  }

  hideCompletion() {
    this.completed = false;
    this.completeEl.classList.remove('shown');
    this.completeEl.setAttribute('aria-hidden', 'true');
  }

  /** Force a HUD state for a shot. */
  debugState(name) {
    this._state = name;
    if (name === 'damaged') this.setHp(2);
    else if (name === 'clean') this.setHp(TUNING.maxHp);
    else if (name === 'critical') this.setHp(1);
    else if (name === 'dash-guide') {
      this.dashGuideActive = true;
      this.dashWasUnlocked = true;
    }
  }

  update(dt, ctx) {
    const p = ctx.peek('player');
    const world = ctx.peek('world');
    if (p && this._state === 'clean' && p.hp !== this.hp) this.setHp(p.hp);
    this.introEl.classList.toggle('shown', !!p && p.body.x < 9 && !this.completed);
    const dashUnlocked = !!world?.dashUnlocked;
    if (
      !ctx.config.deterministic &&
      dashUnlocked &&
      !this.dashWasUnlocked &&
      p?.body.x < 30
    ) {
      this.dashGuideActive = true;
    }
    this.dashWasUnlocked = dashUnlocked;
    this.dashGuideEl.classList.toggle('shown', this.dashGuideActive && !this.completed);
  }

  snapshot() {
    return { hp: this.hp, state: this._state };
  }

  reset() {
    this._state = 'clean';
    this.dashDemonstrated = false;
    this.dashGuideActive = false;
    this.dashWasUnlocked = false;
    this.setHp(TUNING.maxHp);
    this.hideCompletion();
    this.checkpointEl.classList.remove('shown');
    this.dashGuideEl.classList.remove('shown');
    this.introEl.classList.add('shown');
  }

  dispose() {
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers.length = 0;
    this.host && (this.host.innerHTML = '');
  }
}
