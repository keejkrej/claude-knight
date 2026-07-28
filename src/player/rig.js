import * as THREE from 'three';
import { PALETTE } from '../materials/palette.js';

/**
 * Clawde — built from primitives, posed procedurally. No skeleton, no clips.
 *
 * Appeal in a character this small comes almost entirely from three things, in
 * this order: a readable silhouette, secondary motion that lags the body, and
 * squash/stretch that conserves volume. Detail on the shell is worth far less
 * than any of them, so the rig spends its complexity on joints, not geometry.
 *
 * Everything here is PRESENTATION. `pose()` is called from update(), reads the
 * simulation, and never writes to it. A rig that feeds back into gameplay would
 * make the replay hashes frame-rate dependent.
 */

const LEG_COUNT = 3; // per side

export function buildClawde(materials) {
  const root = new THREE.Group();
  root.name = 'clawde';

  const body = new THREE.Group();
  body.name = 'clawde.body';
  root.add(body);

  const shellMat = materials.get('shell');
  const darkMat = materials.solid('crabDark', { color: PALETTE.crabShellDark, roughness: 0.55 });
  const bellyMat = materials.solid('crabBelly', { color: PALETTE.crabBelly, roughness: 0.7 });
  const eyeMat = materials.solid('crabEye', { color: PALETTE.crabEye, roughness: 0.25, metalness: 0.1 });
  const glintMat = materials.solid('crabGlint', {
    color: PALETTE.crabEyeGlint,
    emissive: PALETTE.crabEyeGlint,
    emissiveIntensity: 2.2,
    roughness: 0.1,
  });

  // --- carapace ------------------------------------------------------------
  const shellGeo = new THREE.SphereGeometry(0.37, 24, 16);
  shellGeo.scale(1.0, 0.66, 0.82);
  const shell = new THREE.Mesh(shellGeo, shellMat);
  shell.castShadow = true;
  shell.receiveShadow = true;
  body.add(shell);

  // A darker rim band along the shell's lower edge. Reads as thickness and
  // stops the sphere from looking like a ball at silhouette distance.
  const rimGeo = new THREE.TorusGeometry(0.355, 0.045, 8, 28);
  rimGeo.rotateX(Math.PI / 2);
  rimGeo.scale(1.0, 1.0, 0.84);
  const rim = new THREE.Mesh(rimGeo, darkMat);
  rim.position.y = -0.06;
  rim.castShadow = true;
  body.add(rim);

  const bellyGeo = new THREE.SphereGeometry(0.26, 16, 12);
  bellyGeo.scale(1.0, 0.5, 0.6);
  const belly = new THREE.Mesh(bellyGeo, bellyMat);
  belly.position.set(0, -0.12, 0.24);
  body.add(belly);

  // --- eyes on stalks ------------------------------------------------------
  const eyes = [];
  for (const side of [-1, 1]) {
    const stalk = new THREE.Group();
    stalk.position.set(side * 0.14, 0.18, 0.16);
    const stemGeo = new THREE.CylinderGeometry(0.028, 0.035, 0.17, 7);
    stemGeo.translate(0, 0.085, 0);
    const stem = new THREE.Mesh(stemGeo, shellMat);
    stem.castShadow = true;
    const ballGeo = new THREE.SphereGeometry(0.062, 12, 10);
    ballGeo.translate(0, 0.2, 0);
    const ball = new THREE.Mesh(ballGeo, eyeMat);
    ball.castShadow = true;
    const glintGeo = new THREE.SphereGeometry(0.019, 8, 6);
    glintGeo.translate(0.026, 0.222, 0.045);
    const glint = new THREE.Mesh(glintGeo, glintMat);
    stalk.add(stem, ball, glint);
    body.add(stalk);
    eyes.push(stalk);
  }

  // --- claws ---------------------------------------------------------------
  // Deliberately asymmetric: crabs have one oversized crusher claw, and the
  // asymmetry is most of what makes the silhouette legible as "crab".
  const claws = [];
  for (const side of [-1, 1]) {
    const big = side === 1;
    const s = big ? 1.28 : 0.92;
    const arm = new THREE.Group();
    arm.position.set(side * 0.3, -0.03, 0.1);

    const upperGeo = new THREE.CapsuleGeometry(0.055 * s, 0.16 * s, 3, 8);
    upperGeo.rotateZ(Math.PI / 2);
    upperGeo.translate(side * 0.12 * s, 0, 0);
    const upper = new THREE.Mesh(upperGeo, shellMat);
    upper.castShadow = true;
    arm.add(upper);

    const pincer = new THREE.Group();
    pincer.position.set(side * 0.24 * s, 0, 0);

    const palmGeo = new THREE.SphereGeometry(0.1 * s, 12, 10);
    palmGeo.scale(1.25, 0.9, 0.7);
    const palm = new THREE.Mesh(palmGeo, shellMat);
    palm.castShadow = true;

    const fingerGeo = new THREE.ConeGeometry(0.045 * s, 0.2 * s, 6);
    fingerGeo.rotateZ(-side * Math.PI / 2);
    fingerGeo.translate(side * 0.13 * s, 0, 0);

    const top = new THREE.Mesh(fingerGeo, shellMat);
    const bottom = new THREE.Mesh(fingerGeo.clone(), darkMat);
    top.castShadow = bottom.castShadow = true;
    pincer.add(palm, top, bottom);
    arm.add(pincer);
    body.add(arm);
    claws.push({ arm, pincer, top, bottom, side, big });
  }

  // --- legs ----------------------------------------------------------------
  const legs = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < LEG_COUNT; i++) {
      const hip = new THREE.Group();
      hip.position.set(side * 0.22, -0.16, 0.08 - i * 0.13);

      const thighGeo = new THREE.CapsuleGeometry(0.026, 0.17, 3, 6);
      thighGeo.translate(0, -0.1, 0);
      const thigh = new THREE.Mesh(thighGeo, darkMat);
      thigh.castShadow = true;

      const knee = new THREE.Group();
      knee.position.y = -0.2;
      const shinGeo = new THREE.CapsuleGeometry(0.02, 0.16, 3, 6);
      shinGeo.translate(0, -0.09, 0);
      const shin = new THREE.Mesh(shinGeo, darkMat);
      shin.castShadow = true;
      knee.add(shin);
      hip.add(thigh, knee);
      body.add(hip);
      legs.push({ hip, knee, side, index: i, phase: (i / LEG_COUNT) * Math.PI * 2 + (side > 0 ? Math.PI : 0) });
    }
  }

  // --- dash afterimages ----------------------------------------------------
  // Two close shell smears hint at Clawde's previous positions without
  // duplicating his eyes, claws, or legs into anatomical clutter.
  const dashEchoes = [];
  const dashEchoMats = [];
  for (const opacity of [0.09, 0.035]) {
    const mat = new THREE.MeshBasicMaterial({
      color: PALETTE.crabShell,
      transparent: true,
      opacity,
      depthWrite: false,
      fog: false,
    });
    const echo = new THREE.Mesh(shellGeo, mat);
    echo.name = `clawde.dashEcho.${dashEchoes.length}`;
    echo.castShadow = false;
    echo.receiveShadow = false;
    echo.visible = false;
    root.add(echo);
    dashEchoMats.push(mat);
    dashEchoes.push(echo);
  }

  // --- nail arc ------------------------------------------------------------
  // The slash FX. A thin ring segment that scales and fades across the active
  // window, so the swing has a shape the eye can follow rather than a flash.
  const arcGeo = new THREE.RingGeometry(0.88, 1.18, 20, 1, -0.62, 1.24);
  const arcMat = new THREE.MeshBasicMaterial({
    color: PALETTE.nail,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const arc = new THREE.Mesh(arcGeo, arcMat);
  arc.position.z = 0.4;
  arc.visible = false;
  root.add(arc);

  return {
    root,
    body,
    shell,
    rim,
    belly,
    eyes,
    claws,
    legs,
    dashEchoes,
    arc,
    arcMat,
    _geos: [shellGeo, rimGeo, bellyGeo, arcGeo],
    _materials: dashEchoMats,
  };
}

/**
 * Pose the rig from simulation state.
 *
 * `s` is the object returned by PlayerSystem.trace() plus presentation extras:
 *   { x, y, vx, vy, grounded, facing, state, attackDir, attackPhase, iframes, t }
 */
export function poseClawde(rig, s) {
  const { root, body } = rig;
  const speed = Math.abs(s.vx);
  const speedN = Math.min(1, speed / 8.4);
  const t = s.t;

  root.position.set(s.x, s.y, 0);
  root.scale.x = s.facing;

  // --- squash and stretch, volume conserving -------------------------------
  let sy = 1;
  if (s.state === 'dash') sy = 0.72;
  else if (!s.grounded) sy = 1 + Math.max(-0.16, Math.min(0.2, s.vy * 0.012));
  else if (s.landImpact > 0) sy = 1 - Math.min(0.28, s.landImpact * 0.02);
  const sxz = 1 / Math.sqrt(sy);
  body.scale.set(sxz, sy, sxz);

  // Breathing while idle. Small, slow, and never stops — a character that goes
  // perfectly still reads as a prop.
  const breathe = s.grounded && speed < 0.4 ? Math.sin(t * 2.1) * 0.018 : 0;
  body.position.y = breathe + (s.grounded ? 0 : 0.02);

  // Lean into travel; lean back hard during a dash.
  const lean = s.state === 'dash' ? 0.2 : speedN * 0.2;
  body.rotation.z = -lean * Math.sign(s.vx || s.facing) * s.facing;

  // --- legs ----------------------------------------------------------------
  const cycle = s.grounded ? s.gaitPhase : 0;
  for (const leg of rig.legs) {
    let swing;
    let lift;
    if (s.state === 'dash') {
      swing = -0.55;
      lift = 0.65;
    } else if (s.grounded && speed > 0.3) {
      const p = cycle + leg.phase;
      swing = Math.sin(p) * 0.5 * speedN;
      lift = Math.max(0, Math.cos(p)) * 0.42 * speedN;
    } else if (!s.grounded) {
      // Tucked in the air, splayed slightly on the way down.
      swing = -0.35 + (s.vy < 0 ? 0.25 : 0);
      lift = 0.5;
    } else {
      swing = Math.sin(t * 1.6 + leg.phase) * 0.05;
      lift = 0.06;
    }
    leg.hip.rotation.x = swing * leg.side;
    leg.hip.rotation.z = s.state === 'dash' ? -0.9 : leg.side * (0.5 + lift * 0.4);
    leg.knee.rotation.z = s.state === 'dash' ? -0.35 : -leg.side * (0.7 + lift);
  }

  // --- claws ---------------------------------------------------------------
  const atk = s.attackPhase; // 0 when idle, 0..1 across startup+active+recovery
  for (const claw of rig.claws) {
    const lead = claw.side === 1;
    let armZ = -0.15 + Math.sin(t * 1.7 + (lead ? 0 : 1.4)) * 0.06;
    let armX = 0;
    let gape = 0.12 + Math.sin(t * 2.3 + (lead ? 0.5 : 2.0)) * 0.05;
    claw.arm.scale.setScalar(1);

    if (atk > 0 && lead) {
      // Anticipation back, then a fast arc through, then a slow settle.
      const wind = Math.min(1, atk / 0.22);
      const strike = Math.max(0, Math.min(1, (atk - 0.22) / 0.28));
      const settle = Math.max(0, (atk - 0.5) / 0.5);
      armZ = -0.15 - wind * 1.1 + strike * 2.4 - settle * 1.15;
      gape = 0.12 + wind * 0.7 - strike * 0.75;
      if (s.attackDir === 'up') armX = -strike * 1.2;
      if (s.attackDir === 'down') armX = strike * 1.2;
    } else if (s.state === 'dash') {
      armZ = lead ? 0.02 : 0.55;
      claw.arm.scale.setScalar(lead ? 1.2 : 0.65);
      gape = 0.05;
    } else if (!s.grounded) {
      armZ = -0.15 - 0.35;
    }

    claw.arm.rotation.z = armZ * (claw.side === 1 ? 1 : -1);
    claw.arm.rotation.x = armX;
    claw.pincer.rotation.z = 0;
    claw.top.rotation.z = gape;
    claw.bottom.rotation.z = -gape;
  }

  // --- eye stalks: lag behind the body, which is the secondary motion --------
  for (let i = 0; i < rig.eyes.length; i++) {
    const e = rig.eyes[i];
    const lag = -s.vx * 0.035 + Math.sin(t * 1.9 + i * 2.4) * 0.05;
    e.rotation.z = s.state === 'dash' ? 0.62 : Math.max(-0.7, Math.min(0.7, lag));
    e.rotation.x = Math.max(-0.5, Math.min(0.5, -s.vy * 0.012));
  }

  // --- dash afterimages ----------------------------------------------------
  for (let i = 0; i < rig.dashEchoes.length; i++) {
    const echo = rig.dashEchoes[i];
    echo.visible = s.state === 'dash';
    echo.position.copy(body.position);
    echo.position.x -= i === 0 ? 0.88 : 1.5;
    echo.rotation.copy(body.rotation);
    echo.scale.copy(body.scale).multiplyScalar(i === 0 ? 0.64 : 0.42);
  }

  // --- nail arc ------------------------------------------------------------
  if (s.attackActive > 0) {
    rig.arc.visible = true;
    const k = s.attackActive; // 1 at the first active step, 0 at the last
    rig.arcMat.opacity = k * 0.42;
    const sc = 0.7 + (1 - k) * 0.5;
    rig.arc.scale.setScalar(sc);
    rig.arc.rotation.z = s.attackDir === 'up' ? Math.PI / 2 : s.attackDir === 'down' ? -Math.PI / 2 : Math.PI;
  } else {
    rig.arc.visible = false;
  }

  // --- invulnerability flash -----------------------------------------------
  const flashing = s.iframes > 0 && Math.floor(s.iframes / 5) % 2 === 0;
  // Never remove Clawde from the frame: near a ledge, invisible knockback turns
  // a readable mistake into a blind fall. Pulse his silhouette instead, while
  // the damage overlay and hurt particles carry the colour flash.
  root.visible = true;
  root.scale.y = flashing ? 0.88 : 1;
  root.scale.z = flashing ? 1.06 : 1;
}
