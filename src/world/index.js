import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LEVEL, isChamber } from './level.js';
import { PALETTE } from '../materials/palette.js';

/**
 * The cavern: collision geometry, the parallax stack, practicals, and props.
 *
 * Depth in this game is made of exactly three things, in order of importance:
 *   1. the parallax stack — each plane cooler, hazier and lower contrast,
 *   2. fog, whose colour must equal the furthest plane's colour,
 *   3. a sparse near-black foreground that occludes.
 * More lights do not add depth. More planes do.
 */
export class WorldSystem {
  static id = 'world';
  static deps = ['render', 'materials'];

  constructor() {
    this.solids = [];
    this.hazards = [];
    this.dashUnlocked = false;
    this.shortcutOpen = false;
    this.completed = false;
    this.checkpointActive = false;
    this.checkpointNoticeSteps = 0;
    this._disposables = [];
    this._stage = 'none';
  }

  async init(ctx) {
    this.ctx = ctx;
    const mats = ctx.get('materials');
    const root = new THREE.Group();
    root.name = 'world';
    this.root = root;
    ctx.scene.add(root);

    this.solids = LEVEL.solids.map((s) => ({ ...s, left: s.x - s.w / 2, right: s.x + s.w / 2, bottom: s.y - s.h / 2, top: s.y + s.h / 2 }));
    this.hazards = LEVEL.hazards.map((h) => ({ ...h, left: h.x - h.w / 2, right: h.x + h.w / 2, bottom: h.y - h.h / 2, top: h.y + h.h / 2 }));
    const bridge = LEVEL.progression.bridge;
    this._bridgeSolid = {
      ...bridge,
      left: bridge.x - bridge.w / 2,
      right: bridge.x + bridge.w / 2,
      bottom: bridge.y - bridge.h / 2,
      top: bridge.y + bridge.h / 2,
    };

    this._buildTerrain(ctx, mats);
    this._buildLedgeRoots(mats);
    this._buildOpeningWaystation(mats);
    this._buildHazards(ctx, mats);
    this._buildParallax(ctx, mats);
    this._buildMidgroundCavern();
    this._buildRoomArches(mats);
    this._buildCombatFossil(mats);
    this._buildForeground(ctx, mats);
    this._buildBenchWaystation(mats);
    this._buildProps(ctx, mats);
    this._buildProgression(mats);
    this._buildLanterns(ctx);
    this._buildMotes(ctx);
  }

  // ------------------------------------------------------------------ geometry

  _buildTerrain(ctx, mats) {
    // Play-space collision, extruded toward the camera so it has a lit face and
    // a visible depth edge rather than reading as a flat quad.
    const geos = [];
    for (let solidIndex = 0; solidIndex < LEVEL.solids.length; solidIndex++) {
      const s = LEVEL.solids[solidIndex];
      if (isChamber(s.x)) continue;
      let g = s.w > s.h
        ? this._terrainProfileGeometry(s, solidIndex)
        : new THREE.BoxGeometry(s.w, s.h, 2.4).translate(s.x, s.y, -0.4);
      // ExtrudeGeometry is non-indexed while BoxGeometry is indexed, and the
      // merge utility deliberately rejects a mixed batch. Normalise both here
      // before assigning world-space UVs and combining the terrain draw call.
      if (g.index) {
        const indexed = g;
        g = indexed.toNonIndexed();
        indexed.dispose();
      }
      this._worldUv(g, 0.45);
      geos.push(g);
    }
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    const mat = mats.clone('rock');
    mat.map.repeat.set(1, 1);
    // The rock texture supplies detail, not value hierarchy. Darker structural
    // faces let light pools and Clawde read against the playfield instead of
    // making every side of every slab the same bright green-grey.
    mat.color.setHex(0xc8cec8);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    this.root.add(mesh);
    this._disposables.push(merged);

    // A shallow textured crown preserves the exact collision top while giving
    // every standable plane a distinct reflectance. It is geometry rather than
    // a screen-space decal, so lanterns and the cool key light model it normally.
    const crownGeos = [];
    for (const s of this.solids) {
      if (isChamber(s.x)) continue;
      const shallow = s.h < 1.25;
      const crown = new THREE.PlaneGeometry(s.w, shallow ? 3.4 : 2.42);
      crown.rotateX(-Math.PI / 2);
      if (shallow) {
        const position = crown.attributes.position;
        for (let i = 0; i < position.count; i++) {
          // Pivot around world z=0 (local z=0.4 before translation), where
          // gameplay happens, so the authored collision height stays truthful.
          position.setY(
            i,
            position.getY(i) - (position.getZ(i) - 0.4) * 0.12
          );
        }
        position.needsUpdate = true;
        crown.computeVertexNormals();
      }
      crown.translate(s.x, s.top + 0.016, -0.4);
      if (crown.index) {
        const indexed = crown;
        const unindexed = indexed.toNonIndexed();
        indexed.dispose();
        this._worldUv(unindexed, 0.45);
        crownGeos.push(unindexed);
      } else {
        this._worldUv(crown, 0.45);
        crownGeos.push(crown);
      }
    }
    const crownMerged = mergeGeometries(crownGeos, false);
    for (const geo of crownGeos) geo.dispose();
    const crownMat = mats.clone('rock');
    crownMat.map.repeat.set(1, 1);
    crownMat.color.setHex(0xe4e8e1);
    crownMat.roughness = 0.78;
    const crownMesh = new THREE.Mesh(crownMerged, crownMat);
    crownMesh.name = 'terrainCrowns';
    crownMesh.receiveShadow = true;
    this.root.add(crownMesh);
    this._disposables.push(crownMerged);

    // The crown's physical top/side value change is the collision-edge cue.
    // A second bright or dark strip here reads as applied trim at wide scale,
    // regardless of whether it is segmented, chipped or continuous.

    // There is deliberately NO backdrop plane here. An earlier version put one
    // at z=-6.5 to stop fog showing through gaps in the floor; it sat in front
    // of every parallax layer and hid the entire depth stack, which is most of
    // the art direction. Depth behind the play plane is the parallax stack's
    // job, and fog's — see _buildParallax.
  }

  /**
   * Extruded visual profile for a horizontal collision box. The top edge and
   * upper corners remain exact so the art never lies about where feet or wall
   * probes land; only the non-gameplay underside gains an irregular silhouette.
   */
  _terrainProfileGeometry(s, solidIndex) {
    const left = s.x - s.w / 2;
    const right = s.x + s.w / 2;
    const top = s.y + s.h / 2;
    const bottom = s.y - s.h / 2;
    const shoulder = Math.min(0.18, s.h * 0.24);
    const insetLeft = 0.05 + ((solidIndex * 37 + 3) % 9) * 0.012;
    const insetRight = 0.05 + ((solidIndex * 19 + 5) % 9) * 0.012;
    const overhang = s.h < 1.25 ? 0.34 : 0.18;
    const segments = Math.max(2, Math.ceil(s.w / 1.5));

    const shape = new THREE.Shape();
    shape.moveTo(left, top);
    shape.lineTo(right, top);
    shape.lineTo(right - insetRight, top - shoulder);
    shape.lineTo(right - insetRight * 0.45, bottom + shoulder * 0.35);
    for (let i = segments; i >= 0; i--) {
      const t = i / segments;
      const waveA = ((solidIndex * 31 + i * 17 + 7) % 13) / 12;
      const waveB = ((solidIndex * 11 + i * 29 + 2) % 9) / 8;
      const x = left + t * s.w + (waveA - 0.5) * Math.min(0.14, s.w / segments * 0.16);
      const y = bottom - overhang * (0.25 + waveB * 0.75);
      shape.lineTo(x, y);
    }
    shape.lineTo(left + insetLeft * 0.45, bottom + shoulder * 0.35);
    shape.lineTo(left + insetLeft, top - shoulder);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 2.4,
      bevelEnabled: false,
      curveSegments: 1,
      steps: 1,
    });
    geo.translate(0, 0, -1.6);
    return geo;
  }

  _buildLedgeRoots(mats) {
    // Wide views get a second, recessed silhouette beneath raised shelves.
    // Keeping it separate from the collision mesh lets close character studies
    // hide the roots instead of turning nearby ceilings into black wedges.
    const profiles = [
      [0.34, 0.46, 0.39, 0.58, 0.48, 0.92, 0.55, 0.63, 0.31],
      [0.53, 0.35, 0.62, 0.43, 0.84, 0.5, 0.38, 0.69, 0.29],
      [0.32, 0.59, 0.42, 0.88, 0.46, 0.65, 0.36, 0.51, 0.44],
      [0.47, 0.3, 0.7, 0.45, 0.35, 0.57, 0.9, 0.49, 0.33],
    ];
    const geos = [];
    for (let solidIndex = 0; solidIndex < LEVEL.solids.length; solidIndex++) {
      const s = LEVEL.solids[solidIndex];
      if (isChamber(s.x) || s.h >= 1.25 || s.y >= 8) continue;
      const left = s.x - s.w / 2 - 0.08;
      const right = s.x + s.w / 2 + 0.12;
      const anchorY = s.y - s.h / 2 + 0.1;
      const profile = profiles[solidIndex % profiles.length];
      const depth = Math.min(1.08, 0.72 + s.w * 0.1);
      const shape = new THREE.Shape();
      shape.moveTo(left, anchorY);
      shape.lineTo(right, anchorY);
      for (let i = profile.length - 1; i >= 0; i--) {
        const t = i / (profile.length - 1);
        shape.lineTo(left + t * (right - left), anchorY - depth * profile[i]);
      }
      shape.closePath();
      const geo = new THREE.ShapeGeometry(shape);
      geo.translate(0, 0, -1.68);
      geos.push(geo);
    }
    const merged = mergeGeometries(geos, false);
    for (const geo of geos) geo.dispose();
    if (!merged) return;
    const material = mats.solid('ledgeRoots', {
      color: 0x4b6259,
      emissive: 0x30453e,
      emissiveIntensity: 0.42,
      roughness: 0.94,
    });
    const roots = new THREE.Mesh(merged, material);
    roots.name = 'ledgeRoots';
    roots.receiveShadow = true;
    this.root.add(roots);
    this._ledgeRoots = roots;
    this._disposables.push(merged);
  }

  _buildHazards(ctx, mats) {
    const geos = [];
    // this.hazards, not LEVEL.hazards: the level data holds centres and sizes,
    // and the derived edges (bottom/top/left/right) are added when it is loaded.
    for (const h of this.hazards) {
      if (isChamber(h.x)) continue;
      const n = Math.max(2, Math.round(h.w / 0.42));
      for (let i = 0; i < n; i++) {
        const g = new THREE.ConeGeometry(0.19, h.h * 1.5, 4);
        g.translate(h.x - h.w / 2 + (i + 0.5) * (h.w / n), h.bottom + h.h * 0.75, -0.4);
        geos.push(g);
      }
    }
    if (!geos.length) return;
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    const mesh = new THREE.Mesh(merged, mats.get('hazard'));
    mesh.castShadow = true;
    mesh.name = 'hazards';
    this.root.add(mesh);
    this._disposables.push(merged);
  }

  _buildOpeningWaystation(mats) {
    // The opening shelf is a surviving piece of the old road's timberwork.
    // It stays behind the gameplay plane and keys directly into the shelf's
    // underside, explaining one elevation without stamping scaffolds everywhere.
    const beamGeos = [];
    const jointGeos = [];
    const addBeam = (x1, y1, x2, y2, thickness = 0.16) => {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const length = Math.hypot(dx, dy);
      const geo = new THREE.BoxGeometry(length, thickness, 0.52);
      geo.rotateZ(Math.atan2(dy, dx));
      geo.translate((x1 + x2) / 2, (y1 + y2) / 2, -1.55);
      beamGeos.push(geo);
    };
    const addJoint = (x, y, radius = 0.075) => {
      const indexed = new THREE.CylinderGeometry(radius, radius, 0.58, 8);
      const geo = indexed.toNonIndexed();
      indexed.dispose();
      geo.rotateX(Math.PI / 2);
      geo.translate(x, y, -1.22);
      jointGeos.push(geo);
    };

    // Posts sit beneath the collision shelf's actual edges. One diagonal carries
    // lateral load; the missing opposite brace makes the ruin asymmetrical.
    addBeam(14.02, 2.62, 14.18, 5.18, 0.16);
    addBeam(16.92, 2.62, 16.78, 5.18, 0.15);
    addBeam(13.88, 5.08, 17.12, 5.08, 0.17);
    addBeam(14.12, 2.82, 16.72, 4.94, 0.12);
    addBeam(16.82, 4.18, 16.18, 5.02, 0.1);

    for (const [x, y] of [
      [14.16, 5.08],
      [16.8, 5.08],
      [16.76, 4.22],
    ]) addJoint(x, y);

    // Rough stone shoes visibly anchor the posts to the floor.
    for (const [x, scaleX] of [[14.04, 1.0], [16.9, 0.86]]) {
      const footing = new THREE.DodecahedronGeometry(0.24, 0);
      footing.scale(scaleX, 0.62, 1.25);
      footing.rotateZ(x < 15 ? -0.08 : 0.11);
      footing.translate(x, 2.62, -1.42);
      jointGeos.push(footing);
    }

    const beamMerged = mergeGeometries(beamGeos, false);
    const jointMerged = mergeGeometries(jointGeos, false);
    for (const geo of [...beamGeos, ...jointGeos]) geo.dispose();
    const timberMat = mats.solid('waystationTimber', {
      color: 0x72543e,
      emissive: 0x72543e,
      emissiveIntensity: 0.7,
      roughness: 0.88,
    });
    const jointMat = mats.solid('waystationJoints', {
      color: 0x778079,
      roughness: 0.68,
      metalness: 0.35,
    });
    const beams = new THREE.Mesh(beamMerged, timberMat);
    beams.name = 'openingWaystationTimber';
    beams.receiveShadow = true;
    const joints = new THREE.Mesh(jointMerged, jointMat);
    joints.name = 'openingWaystationJoints';
    joints.castShadow = true;
    const waystation = new THREE.Group();
    waystation.name = 'openingWaystation';
    waystation.add(beams, joints);
    this.root.add(waystation);
    this._openingWaystation = waystation;
    this._disposables.push(beamMerged, jointMerged);
  }

  _buildParallax(ctx, mats) {
    const layers = ctx.config.q.parallaxLayers;
    const rng = ctx.rng.fork();
    this.parallax = [];

    for (let i = 0; i < layers; i++) {
      const t = i / Math.max(1, layers - 1);
      // Keep every authored plane inside the renderer's 68 m fog interval.
      // The previous exponential spacing put the back half beyond full fog,
      // where those layers were mathematically indistinguishable from clear.
      const z = -7 - i * 7.5;
      const scale = 1 + t * 0.55;
      const geos = [];
      const facetGeos = [];
      const span = LEVEL.bounds.maxX - LEVEL.bounds.minX + 60;
      // Slightly wider spacing leaves legible windows through to the deeper
      // planes. The old 12–16 clusters filled every view with similarly
      // vertical teeth even though each individual outline was irregular.
      const clusterCount = 10 + Math.round(t * 3);

      for (let cluster = 0; cluster < clusterCount; cluster++) {
        const centre = LEVEL.bounds.minX - 30 + ((cluster + rng.range(0.18, 0.82)) / clusterCount) * span;
        const members = 2 + Math.floor(rng.float() * 3);
        const clusterWidth = rng.range(4.5, 8.5) * scale;
        for (let n = 0; n < members; n++) {
          const x = centre + rng.range(-0.5, 0.5) * clusterWidth;
          // Alternate floor and ceiling growth, but give each profile a
          // coherent bend and a small rotation. Fog preserves that large-scale
          // gesture where small edge jitter disappears.
          const up = rng.float() > 0.42;
          const angle = rng.range(-0.2, 0.2);
          const w = rng.range(1.7, 4.0) * scale;
          const h = rng.range(4.8, 12.5) * scale;
          const g = this._caveSpireGeometry(w, h, rng);
          if (!up) g.rotateZ(Math.PI);
          g.rotateZ(up ? angle : -angle);
          g.translate(x, up ? -3 : 24, 0);
          geos.push(g);
          if (i === 0) {
            const facet = this._caveFacetGeometry(
              w,
              h,
              (cluster + n) % 2 === 0 ? -1 : 1,
              ((cluster * 3 + n * 5) % 7) / 6
            );
            if (!up) facet.rotateZ(Math.PI);
            facet.rotateZ(up ? angle : -angle);
            facet.translate(x, up ? -3 : 24, 0);
            facetGeos.push(facet);
          }
        }
      }

      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      const mesh = new THREE.Mesh(merged, mats.get(`bg${Math.min(i, PALETTE.bg.length - 1)}`));
      mesh.position.z = z;
      mesh.renderOrder = -100 + i;
      mesh.name = `parallax${i}`;
      this.root.add(mesh);
      this._disposables.push(merged);
      this.parallax.push(mesh);

      if (facetGeos.length) {
        const facetMerged = mergeGeometries(facetGeos, false);
        for (const g of facetGeos) g.dispose();
        const facetMat = new THREE.MeshBasicMaterial({
          color: 0x60737a,
          fog: true,
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
        });
        const facets = new THREE.Mesh(facetMerged, facetMat);
        facets.position.z = z + 0.06;
        facets.renderOrder = -99;
        facets.name = 'parallaxNearFacets';
        this.root.add(facets);
        this._disposables.push(facetMerged, facetMat);
      }
    }
  }

  /** Flat irregular silhouette for one distant cave column. */
  _caveSpireGeometry(width, height, rng) {
    const steps = 6 + Math.floor(rng.float() * 4);
    const centres = new Float32Array(steps + 1);
    const halfWidths = new Float32Array(steps + 1);
    centres[0] = rng.range(-0.08, 0.08) * width;
    halfWidths[0] = width * rng.range(0.42, 0.56);
    const bend = rng.range(-0.3, 0.3) * width;

    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const curvedLean = bend * (t * t * (3 - 2 * t));
      centres[i] = curvedLean + rng.range(-0.075, 0.075) * width;
      const taper = 1 - t * rng.range(0.5, 0.76);
      const shoulder = rng.range(0.72, 1.12);
      halfWidths[i] = Math.max(width * 0.1, width * 0.5 * taper * shoulder);
    }
    centres[steps] = bend + rng.range(-0.04, 0.04) * width;
    halfWidths[steps] = 0;

    const shape = new THREE.Shape();
    shape.moveTo(centres[0] - halfWidths[0], 0);
    for (let i = 1; i <= steps; i++) {
      shape.lineTo(centres[i] - halfWidths[i], (i / steps) * height);
    }
    for (let i = steps - 1; i >= 0; i--) {
      shape.lineTo(centres[i] + halfWidths[i], (i / steps) * height);
    }
    shape.closePath();
    return new THREE.ShapeGeometry(shape);
  }

  /** Broad deterministic side plane embedded in a near spire to imply volume. */
  _caveFacetGeometry(width, height, side, variant) {
    const shape = new THREE.Shape();
    shape.moveTo(-side * width * 0.015, 0);
    shape.lineTo(side * width * (0.38 + variant * 0.035), 0);
    shape.lineTo(side * width * (0.28 + variant * 0.035), height * 0.43);
    shape.lineTo(side * width * (0.08 + variant * 0.02), height * (0.76 + variant * 0.08));
    shape.lineTo(0, height * (0.86 + variant * 0.05));
    shape.lineTo(side * width * 0.015, height * 0.42);
    shape.closePath();
    return new THREE.ShapeGeometry(shape);
  }

  _buildMidgroundCavern() {
    // Sparse recessed masses bridge gameplay rock at z=0 and the first distant
    // silhouettes at z=-7. Offset ceilings and narrow buttresses overlap into
    // room frames without closing the view into a repeated arch stencil.
    const geos = [];
    const addMass = (points) => {
      const shape = new THREE.Shape();
      shape.moveTo(points[0][0], points[0][1]);
      for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
      shape.closePath();
      const geo = new THREE.ShapeGeometry(shape);
      geo.translate(0, 0, -4.6);
      geos.push(geo);
    };
    const ceilings = [
      [-7, 13, [11.8, 12.9, 11.4, 12.2, 10.8, 11.6]],
      [52, 76, [11.9, 13.0, 11.7, 12.4, 10.7, 11.5]],
    ];
    for (const [left, right, contour] of ceilings) {
      const points = [[left, 18], [right, 18]];
      for (let i = contour.length - 1; i >= 0; i--) {
        const t = i / (contour.length - 1);
        points.push([left + t * (right - left), contour[i]]);
      }
      addMass(points);
    }
    const buttresses = [
      [[79.2, -4.5], [82.6, -4.5], [82.1, 6.4], [81.4, 8.3], [80.5, 7.2], [79.7, 9.5]],
    ];
    for (const points of buttresses) addMass(points);

    // The central traversal reads as one eroded chamber rather than three
    // unrelated polygons. A connected wall mass surrounds a deliberately
    // asymmetric opening: broad shoulders at either side carry a sagging,
    // fractured crown, while the buried lower strip disappears behind the
    // gameplay floor. Deeper parallax remains visible through the mouth.
    const chamber = new THREE.Shape();
    chamber.moveTo(16.8, -4.5);
    chamber.lineTo(50.5, -4.5);
    chamber.lineTo(50.5, 18);
    chamber.lineTo(16.8, 18);
    chamber.closePath();
    const mouth = new THREE.Path();
    mouth.moveTo(21.2, -4.0);
    mouth.lineTo(21.45, 3.8);
    mouth.quadraticCurveTo(21.7, 8.1, 25.2, 10.5);
    mouth.quadraticCurveTo(29.2, 13.35, 34.0, 12.05);
    mouth.quadraticCurveTo(39.3, 13.85, 43.5, 10.65);
    mouth.quadraticCurveTo(47.0, 8.0, 47.45, 3.55);
    mouth.lineTo(47.8, -4.0);
    mouth.closePath();
    chamber.holes.push(mouth);
    const chamberGeo = new THREE.ShapeGeometry(chamber, 14);
    chamberGeo.translate(0, 0, -4.6);
    geos.push(chamberGeo);

    const geometry = mergeGeometries(geos, false);
    for (const geo of geos) geo.dispose();
    const material = new THREE.MeshBasicMaterial({
      color: 0x24424a,
      fog: true,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'midgroundCavern';
    mesh.renderOrder = -20;
    this.root.add(mesh);
    this._disposables.push(geometry, material);
  }

  _buildRoomArches(mats) {
    // One broken midground arch gives the central traversal room a medium-scale
    // envelope between its props and distant spires. The open centre preserves
    // negative space and recession without stamping the motif across the level.
    const arches = [
      { x: 31.0, spring: 3.35, rx: 3.25, ry: 2.4, missing: new Set([5]) },
    ];
    const geos = [];
    const wedgeCount = 7;
    for (let archIndex = 0; archIndex < arches.length; archIndex++) {
      const arch = arches[archIndex];
      for (let i = 0; i < wedgeCount; i++) {
        if (arch.missing.has(i)) continue;
        const t0 = i / wedgeCount;
        const t1 = (i + 1) / wedgeCount;
        const a0 = Math.PI - t0 * Math.PI;
        const a1 = Math.PI - t1 * Math.PI;
        const inner = 0.84;
        const shape = new THREE.Shape();
        shape.moveTo(arch.x + Math.cos(a0) * arch.rx, arch.spring + Math.sin(a0) * arch.ry);
        shape.lineTo(arch.x + Math.cos(a1) * arch.rx, arch.spring + Math.sin(a1) * arch.ry);
        shape.lineTo(arch.x + Math.cos(a1) * arch.rx * inner, arch.spring + Math.sin(a1) * arch.ry * inner);
        shape.lineTo(arch.x + Math.cos(a0) * arch.rx * inner, arch.spring + Math.sin(a0) * arch.ry * inner);
        shape.closePath();
        const wedge = new THREE.ShapeGeometry(shape);
        wedge.translate(0, 0, -3.8 - archIndex * 0.08);
        this._worldUv(wedge, 0.38);
        geos.push(wedge);
      }

      for (const side of [-1, 1]) {
        if ((archIndex === 1 && side > 0) || (archIndex === 2 && side < 0)) continue;
        const outerX = arch.x + side * arch.rx;
        const innerX = arch.x + side * arch.rx * 0.86;
        const footY = -1.8 + archIndex * 0.25;
        const pier = new THREE.Shape();
        pier.moveTo(outerX, arch.spring + 0.04);
        pier.lineTo(innerX, arch.spring - 0.02);
        pier.lineTo(innerX - side * 0.18, footY);
        pier.lineTo(outerX + side * 0.32, footY - 0.18);
        pier.closePath();
        const pierGeo = new THREE.ShapeGeometry(pier);
        pierGeo.translate(0, 0, -3.8 - archIndex * 0.08);
        this._worldUv(pierGeo, 0.38);
        geos.push(pierGeo);
      }
    }
    const geometry = mergeGeometries(geos, false);
    for (const geo of geos) geo.dispose();
    const material = mats.clone('rock');
    material.map.repeat.set(1, 1);
    material.color.setHex(0x59645f);
    material.emissive.setHex(0x1d3438);
    material.emissiveIntensity = 0.18;
    material.roughness = 0.96;
    material.side = THREE.DoubleSide;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'roomArches';
    mesh.renderOrder = -16;
    this.root.add(mesh);
    this._disposables.push(geometry, material);
  }

  _buildCombatFossil(mats) {
    // The central combat floor crosses an ancient shell bed. One large,
    // recessed fossil gives the room a specific history and a warmer mineral
    // family without adding collision or another bright gameplay affordance.
    const ribGeos = [];
    const fossilRibs = [
      [[40.72, 6.72], [40.58, 6.12], [40.72, 5.58], [41.08, 5.42]],
      [[41.24, 6.8], [41.18, 6.03], [41.42, 5.38], [41.88, 5.12]],
      [[41.88, 6.76], [41.92, 5.88], [42.3, 5.22], [42.86, 5.0]],
      [[42.58, 6.84], [42.7, 6.02], [43.12, 5.42], [43.52, 5.28]],
      [[43.18, 6.74], [43.4, 6.12], [43.72, 5.62]],
      [[43.82, 6.78], [44.02, 6.2], [44.26, 5.78], [44.38, 5.34]],
    ];
    for (let i = 0; i < fossilRibs.length; i++) {
      const points = fossilRibs[i].map(
        ([x, y]) => new THREE.Vector3(x, y - 2.0, -2.32 + (i % 3) * 0.025)
      );
      const curve = new THREE.CatmullRomCurve3(points);
      ribGeos.push(new THREE.TubeGeometry(
        curve,
        14,
        0.045 + [0.008, 0, 0.012, 0.004, -0.006, 0.006][i],
        6,
        false
      ));
    }
    // Unequal vertebrae expose the buried attachment line. Thick socket heads
    // at each rib root establish anatomy and stop the curves reading as roots
    // or suspended bars.
    for (let i = 0; i < fossilRibs.length; i++) {
      const [rootX, rootY] = fossilRibs[i][0];
      const vertebra = new THREE.DodecahedronGeometry(0.22 + (i % 2) * 0.025, 0);
      vertebra.scale(1.35 + (i % 3) * 0.12, 0.62, 0.72);
      vertebra.rotateZ([-0.12, 0.07, -0.04, 0.11, -0.08, 0.05][i]);
      vertebra.translate(rootX, rootY - 2.02, -2.27 + (i % 2) * 0.025);
      ribGeos.push(vertebra);

      const socket = new THREE.DodecahedronGeometry(0.13 + (i % 3) * 0.012, 0);
      socket.scale(1.0, 1.18, 0.8);
      socket.translate(rootX, rootY - 2.12, -2.2);
      ribGeos.push(socket);
    }
    const ribMergeGeos = ribGeos.map((geo) => {
      if (!geo.index) return geo;
      const unindexed = geo.toNonIndexed();
      geo.dispose();
      return unindexed;
    });
    const ribGeo = mergeGeometries(ribMergeGeos, false);
    for (const geo of ribMergeGeos) geo.dispose();
    const ribMat = mats.solid('combatFossilRibs', {
      color: 0x9ba59c,
      emissive: 0x52615b,
      emissiveIntensity: 0.42,
      roughness: 0.92,
    });
    const ribs = new THREE.Mesh(ribGeo, ribMat);
    ribs.name = 'combatFossilRibs';
    ribs.castShadow = true;
    ribs.receiveShadow = true;

    const fossil = new THREE.Group();
    fossil.name = 'combatShellFossil';
    fossil.add(ribs);
    this.root.add(fossil);
    this._combatFossil = fossil;
    this._disposables.push(ribGeo, ribMat);
  }

  _buildForeground(ctx, _mats) {
    // Near-camera rock at the sides and upper corners keeps the level from
    // reading as platforms floating in blue space. Camera-relative anchors make
    // the frame dependable without extending a crude continuous border across
    // the composition.
    //
    // The opening remains generous around the playable band. Presentation may
    // overlap empty sky and platform undersides, never Clawde or a standable rim.
    const foregroundMat = new THREE.MeshBasicMaterial({ color: 0x111c2a, fog: false });

    // Two narrow near-plane curtains provide a dependable side-depth cue.
    // They follow only the presentation camera, never participate in gameplay,
    // and are hidden for the close character studies where any foreground would
    // cover Clawde.
    const edgeShape = new THREE.Shape();
    const edgeProfile = [
      [0.08, LEVEL.bounds.minY - 5],
      [-0.1, -0.5],
      [0.16, 3.0],
      [-0.06, 6.5],
      [0.18, 10.5],
      [-0.12, 15.0],
      [0.1, LEVEL.bounds.maxY + 5],
    ];
    edgeShape.moveTo(-1.45, LEVEL.bounds.minY - 5);
    for (const [x, y] of edgeProfile) edgeShape.lineTo(x, y);
    edgeShape.lineTo(-1.45, LEVEL.bounds.maxY + 5);
    edgeShape.closePath();
    const leftGeo = new THREE.ShapeGeometry(edgeShape);
    const rightGeo = leftGeo.clone();
    const left = new THREE.Mesh(leftGeo, foregroundMat);
    const right = new THREE.Mesh(rightGeo, foregroundMat);
    left.position.z = right.position.z = 5.8;
    right.scale.x = -1;
    left.renderOrder = right.renderOrder = 101;
    left.name = 'foregroundLeftEdge';
    right.name = 'foregroundRightEdge';
    const rimPoints = edgeProfile.map(([x, y]) => new THREE.Vector3(x, y, 0.01));
    const leftRimGeo = new THREE.BufferGeometry().setFromPoints(rimPoints);
    const rightRimGeo = leftRimGeo.clone();
    const rimMat = new THREE.LineBasicMaterial({
      color: PALETTE.foregroundRim,
      transparent: true,
      opacity: 0.38,
      fog: false,
    });
    const leftRim = new THREE.Line(leftRimGeo, rimMat);
    const rightRim = new THREE.Line(rightRimGeo, rimMat);
    left.add(leftRim);
    right.add(rightRim);
    this.root.add(left, right);
    this._foregroundEdges = [left, right];

    // Thin, unequal root clusters enter from the upper corners. Each limb is a
    // tapered jointed strip rather than a filled shelf: the hooked tips imply a
    // ceiling just beyond the lens while leaving a broad, uninterrupted opening
    // over the play space. Merge each cluster so this remains two draw calls.
    const branchGeometry = (points, widths) => {
      const leftEdge = [];
      const rightEdge = [];
      for (let i = 0; i < points.length; i++) {
        const before = points[Math.max(0, i - 1)];
        const after = points[Math.min(points.length - 1, i + 1)];
        const dx = after[0] - before[0];
        const dy = after[1] - before[1];
        const inverseLength = 1 / Math.max(0.001, Math.hypot(dx, dy));
        const nx = -dy * inverseLength;
        const ny = dx * inverseLength;
        leftEdge.push([points[i][0] + nx * widths[i], points[i][1] + ny * widths[i]]);
        rightEdge.push([points[i][0] - nx * widths[i], points[i][1] - ny * widths[i]]);
      }
      const shape = new THREE.Shape();
      shape.moveTo(leftEdge[0][0], leftEdge[0][1]);
      for (let i = 1; i < leftEdge.length; i++) shape.lineTo(leftEdge[i][0], leftEdge[i][1]);
      for (let i = rightEdge.length - 1; i >= 0; i--) shape.lineTo(rightEdge[i][0], rightEdge[i][1]);
      shape.closePath();
      return new THREE.ShapeGeometry(shape);
    };
    const mergeBranches = (branches) => {
      const geos = branches.map(({ points, widths }) => branchGeometry(points, widths));
      const merged = mergeGeometries(geos, false);
      for (const geo of geos) geo.dispose();
      return merged;
    };
    const leftCornerGeo = mergeBranches([
      {
        points: [[-0.5, 3.28], [0.35, 3.04], [1.22, 2.58], [1.96, 1.96], [2.44, 1.18], [2.24, 0.7]],
        widths: [0.42, 0.34, 0.27, 0.2, 0.13, 0.025],
      },
      {
        points: [[-0.42, 3.18], [0.5, 2.86], [1.46, 2.86], [2.32, 2.54], [3.08, 2.0], [3.24, 1.5], [3.0, 1.24]],
        widths: [0.34, 0.29, 0.23, 0.17, 0.12, 0.075, 0.02],
      },
      {
        points: [[-0.28, 3.1], [0.38, 2.7], [0.86, 2.08], [1.0, 1.5]],
        widths: [0.27, 0.2, 0.11, 0.018],
      },
    ]);
    const rightCornerGeo = mergeBranches([
      {
        points: [[-0.5, 3.26], [0.42, 3.0], [1.34, 2.5], [2.08, 1.86], [2.72, 1.42], [3.18, 1.34], [3.38, 1.64]],
        widths: [0.4, 0.32, 0.24, 0.17, 0.11, 0.06, 0.02],
      },
      {
        points: [[-0.34, 3.16], [0.44, 2.74], [1.1, 2.14], [1.38, 1.5], [1.28, 1.08]],
        widths: [0.3, 0.23, 0.15, 0.08, 0.018],
      },
    ]);
    const leftCorner = new THREE.Mesh(leftCornerGeo, foregroundMat);
    const rightCorner = new THREE.Mesh(rightCornerGeo, foregroundMat);
    leftCorner.position.z = rightCorner.position.z = 5.7;
    leftCorner.scale.set(0.62, 0.72, 1);
    rightCorner.scale.set(-0.56, 0.72, 1);
    leftCorner.renderOrder = rightCorner.renderOrder = 102;
    leftCorner.name = 'foregroundLeftCorner';
    rightCorner.name = 'foregroundRightCorner';
    this.root.add(leftCorner, rightCorner);
    this._foregroundCorners = [leftCorner, rightCorner];

    // One fixed near-lens outcrop under the central route creates genuine
    // parallax as the camera crosses the chasm. Its silhouette never reaches a
    // collision top: it may occlude deep slab faces, but cannot hide Clawde or
    // imply a false standable edge.
    const outcropShape = new THREE.Shape();
    outcropShape.moveTo(-2.15, -5.0);
    outcropShape.lineTo(2.1, -5.0);
    outcropShape.lineTo(1.92, -1.15);
    outcropShape.quadraticCurveTo(1.68, -0.45, 1.22, -0.18);
    outcropShape.quadraticCurveTo(0.76, 0.08, 0.3, -0.12);
    outcropShape.quadraticCurveTo(-0.08, 1.05, -0.56, 0.62);
    outcropShape.quadraticCurveTo(-0.92, 1.28, -1.26, 0.52);
    outcropShape.quadraticCurveTo(-1.52, 0.05, -1.88, -0.18);
    outcropShape.closePath();
    const outcropGeo = new THREE.ShapeGeometry(outcropShape, 10);
    const outcrop = new THREE.Mesh(outcropGeo, foregroundMat);
    outcrop.position.set(47.4, 0, 4.75);
    outcrop.renderOrder = 100;
    outcrop.name = 'foregroundCentralOutcrop';
    const outcropRimGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(1.92, -1.15, 0.01),
      new THREE.Vector3(1.68, -0.45, 0.01),
      new THREE.Vector3(1.22, -0.18, 0.01),
      new THREE.Vector3(0.76, 0.08, 0.01),
      new THREE.Vector3(0.3, -0.12, 0.01),
      new THREE.Vector3(-0.08, 1.05, 0.01),
      new THREE.Vector3(-0.56, 0.62, 0.01),
      new THREE.Vector3(-0.92, 1.28, 0.01),
      new THREE.Vector3(-1.26, 0.52, 0.01),
      new THREE.Vector3(-1.88, -0.18, 0.01),
    ]);
    const outcropRim = new THREE.Line(outcropRimGeo, rimMat);
    outcropRim.name = 'foregroundCentralOutcropRim';
    outcrop.add(outcropRim);
    this.root.add(outcrop);
    this._disposables.push(
      leftGeo,
      rightGeo,
      leftRimGeo,
      rightRimGeo,
      leftCornerGeo,
      rightCornerGeo,
      outcropGeo,
      outcropRimGeo,
      foregroundMat,
      rimMat
    );
  }

  _buildBenchWaystation(mats) {
    // The checkpoint occupies a surviving roadside alcove, not another empty
    // stretch of cave. A recessed broken wall keys the floating shelf into the
    // floor and gives this one calm room a distinct silhouette without adding
    // collision or enclosing the player in a repeated arch motif.
    const b = LEVEL.bench;
    const group = new THREE.Group();
    group.name = 'benchWaystation';

    const backingShape = new THREE.Shape();
    backingShape.moveTo(-2.28, 0);
    backingShape.lineTo(-2.2, 2.25);
    backingShape.lineTo(-1.82, 2.82);
    backingShape.lineTo(-1.1, 3.12);
    backingShape.lineTo(-0.35, 2.94);
    backingShape.lineTo(0.28, 3.18);
    backingShape.lineTo(1.02, 2.98);
    backingShape.lineTo(1.58, 2.63);
    backingShape.lineTo(1.88, 2.05);
    backingShape.lineTo(1.82, 0);
    backingShape.closePath();
    const backingGeo = new THREE.ShapeGeometry(backingShape);
    const backingMat = mats.solid('benchWaystationBacking', {
      color: 0x324943,
      emissive: 0x233a35,
      emissiveIntensity: 0.34,
      roughness: 0.96,
    });
    const backing = new THREE.Mesh(backingGeo, backingMat);
    backing.position.set(b.x - 0.08, b.y + 0.02, -1.86);
    backing.receiveShadow = true;
    group.add(backing);

    // Unequal masonry shoulders bond the alcove into both the floor and the
    // underside of the raised shelf. The open right edge leaves the lantern's
    // falloff and the onward route visible.
    const stoneGeos = [];
    const addStone = (x, y, radius, sx, sy, angle) => {
      const stone = new THREE.DodecahedronGeometry(radius, 0);
      stone.scale(sx, sy, 0.72);
      stone.rotateZ(angle);
      stone.translate(b.x + x, b.y + y, -1.56);
      stoneGeos.push(stone);
    };
    for (const [x, y, radius, sx, sy, angle] of [
      [-2.08, 0.22, 0.34, 0.9, 0.68, -0.08],
      [-2.12, 0.78, 0.39, 0.72, 1.02, 0.04],
      [-1.98, 1.42, 0.38, 0.78, 1.05, -0.06],
      [-1.72, 2.08, 0.35, 0.96, 0.76, 0.16],
      [-1.18, 2.48, 0.34, 1.08, 0.62, 0.12],
      [-0.48, 2.66, 0.32, 1.12, 0.58, -0.04],
      [0.22, 2.7, 0.34, 1.08, 0.6, 0.05],
      [0.9, 2.58, 0.35, 1.02, 0.62, -0.12],
      [1.45, 2.28, 0.33, 0.9, 0.7, -0.18],
      [1.78, 1.84, 0.3, 0.72, 0.82, -0.12],
      [1.82, 0.24, 0.31, 0.88, 0.62, 0.09],
    ]) addStone(x, y, radius, sx, sy, angle);
    const mergeStones = stoneGeos.map((geo) => {
      if (!geo.index) return geo;
      const unindexed = geo.toNonIndexed();
      geo.dispose();
      return unindexed;
    });
    const stoneGeo = mergeGeometries(mergeStones, false);
    for (const geo of mergeStones) geo.dispose();
    this._worldUv(stoneGeo, 0.72);
    const stoneMat = mats.clone('rock');
    stoneMat.map.repeat.set(1, 1);
    stoneMat.color.setHex(0x7f9188);
    stoneMat.emissive.setHex(0x293c36);
    stoneMat.emissiveIntensity = 0.28;
    const stones = new THREE.Mesh(stoneGeo, stoneMat);
    stones.name = 'benchWaystationMasonry';
    stones.castShadow = true;
    stones.receiveShadow = true;
    group.add(stones);

    // A shallow shell fan is the old road's rest mark. Its low-contrast ribs
    // make the place specific while staying behind the orange player silhouette.
    const markMat = mats.solid('benchWaystationMark', {
      color: 0x8b694d,
      emissive: 0x5b3523,
      emissiveIntensity: 0.32,
      roughness: 0.9,
    });
    const markGeos = [];
    for (let i = 0; i < 5; i++) {
      const angle = -0.7 + i * 0.35;
      const rib = new THREE.CapsuleGeometry(0.035, 0.74, 3, 6);
      rib.rotateZ(angle);
      rib.translate(
        b.x + Math.sin(angle) * 0.2,
        b.y + 1.12 + Math.cos(angle) * 0.17,
        -1.42
      );
      markGeos.push(rib);
    }
    const markGeo = mergeGeometries(markGeos, false);
    for (const geo of markGeos) geo.dispose();
    const mark = new THREE.Mesh(markGeo, markMat);
    mark.name = 'benchWaystationRestMark';
    group.add(mark);

    this.root.add(group);
    this._benchWaystation = group;
    this._disposables.push(backingGeo, backingMat, stoneGeo, stoneMat, markGeo, markMat);
  }

  _buildProps(ctx, mats) {
    // Bench: the one warm, safe silhouette in the level.
    const b = LEVEL.bench;
    const bench = new THREE.Group();
    const benchWood = mats.solid('bench', { color: 0x76523a, roughness: 0.82 });
    const benchFrame = mats.solid('benchFrame', { color: 0x352d29, roughness: 0.9 });
    const benchGeos = [];
    const addBenchPart = (geometry, material, position, rotationZ = 0) => {
      const part = new THREE.Mesh(geometry, material);
      part.position.set(...position);
      part.rotation.z = rotationZ;
      part.castShadow = true;
      part.receiveShadow = true;
      bench.add(part);
      benchGeos.push(geometry);
      return part;
    };
    for (let i = 0; i < 3; i++) {
      addBenchPart(
        new THREE.BoxGeometry(2.05, 0.11, 0.18),
        benchWood,
        [0, 0.58, -0.25 + i * 0.25]
      );
    }
    for (let i = 0; i < 3; i++) {
      addBenchPart(
        new THREE.BoxGeometry(1.82 - i * 0.1, 0.16, 0.11),
        benchWood,
        [0, 0.91 + i * 0.25, -0.31]
      );
    }
    for (const side of [-1, 1]) {
      addBenchPart(
        new THREE.CapsuleGeometry(0.085, 0.86, 4, 8),
        benchFrame,
        [side * 0.98, 1.04, -0.3],
        -side * 0.08
      );
      addBenchPart(
        new THREE.CapsuleGeometry(0.075, 0.52, 4, 8),
        benchFrame,
        [side * 0.72, 0.31, side * 0.02],
        side * 0.22
      );
    }
    // Keep the prop behind the player plane. Its front seat slat otherwise
    // bisects Clawde's shell exactly when the checkpoint activates.
    bench.position.set(b.x, b.y, -0.8);
    this.root.add(bench);
    this._disposables.push(...benchGeos, benchWood, benchFrame);
    this._benchWood = benchWood;

    // Goal marker: the old road ends at a damaged stone threshold rather than
    // a luminous rectangle floating beside the boundary wall. This is visual
    // only; the grounded goal test remains the authority for completion.
    const g = LEVEL.goal;
    const gateShape = new THREE.Shape();
    gateShape.moveTo(-0.72, -1.55);
    gateShape.lineTo(0.72, -1.55);
    gateShape.lineTo(0.7, 0.92);
    gateShape.lineTo(0.44, 1.34);
    gateShape.lineTo(0, 1.6);
    gateShape.lineTo(-0.48, 1.3);
    gateShape.lineTo(-0.68, 0.86);
    gateShape.closePath();
    const gateMat = mats.clone('glow');
    gateMat.color.setHex(0x91c2cf);
    gateMat.opacity = 0.58;
    const gate = new THREE.Mesh(new THREE.ShapeGeometry(gateShape), gateMat);
    gate.position.set(g.x, g.y + 0.8, -0.5);
    gate.name = 'goal';
    this.root.add(gate);
    this._disposables.push(gate.geometry, gateMat);
    this.goalMesh = gate;

    const thresholdGeos = [];
    const addThresholdStone = (x, y, radius, sx, sy, angle) => {
      const stone = new THREE.DodecahedronGeometry(radius, 0);
      stone.scale(sx, sy, 0.9);
      stone.rotateZ(angle);
      stone.translate(x, y, -0.76);
      thresholdGeos.push(stone);
    };
    const floorY = 2.5;
    for (let i = 0; i < 5; i++) {
      addThresholdStone(
        g.x - 0.96 + (i % 2) * 0.035,
        floorY + 0.34 + i * 0.67,
        0.39,
        0.72 + (i % 2) * 0.08,
        1.05,
        -0.035 + i * 0.018
      );
    }
    for (let i = 0; i < 4; i++) {
      addThresholdStone(
        g.x + 1.25 + (i % 2) * 0.28,
        floorY + 0.38 + i * 0.78,
        0.46,
        1.05,
        0.96,
        0.035 - i * 0.018
      );
    }
    // Unequal crown blocks lean toward a central shell-like keystone. Their
    // broken rhythm distinguishes this destination from the collapsed shrine.
    for (const [x, y, angle, scale, radius] of [
      [g.x - 0.72, floorY + 3.58, 0.18, 1.05, 0.46],
      [g.x - 0.18, floorY + 3.82, 0.08, 0.92, 0.39],
      [g.x + 0.42, floorY + 3.75, -0.14, 0.96, 0.39],
    ]) {
      addThresholdStone(x, y, radius, scale, 0.72, angle);
    }
    addThresholdStone(g.x - 0.02, floorY + 3.98, 0.28, 0.9, 1.18, 0.08);

    const thresholdMergeGeos = thresholdGeos.map((geo) => {
      if (!geo.index) return geo;
      const unindexed = geo.toNonIndexed();
      geo.dispose();
      return unindexed;
    });
    const thresholdMerged = mergeGeometries(thresholdMergeGeos, false);
    for (const geo of thresholdMergeGeos) geo.dispose();
    this._worldUv(thresholdMerged, 0.7);
    const thresholdMat = mats.clone('rock');
    thresholdMat.map.repeat.set(1, 1);
    thresholdMat.color.setHex(0xa7b1aa);
    thresholdMat.emissive.setHex(0x20343a);
    thresholdMat.emissiveIntensity = 0.28;
    const threshold = new THREE.Mesh(thresholdMerged, thresholdMat);
    threshold.name = 'goalThreshold';
    threshold.castShadow = true;
    threshold.receiveShadow = true;
    this.root.add(threshold);
    this._disposables.push(thresholdMerged, thresholdMat);

    // The opening is a light source, not a luminous decal. A short physical
    // falloff binds it to the jamb, floor, end wall, and Clawde at the threshold
    // without washing cyan back through the approach corridor.
    const goalLight = new THREE.PointLight(0x91c2cf, 7, 5.4, 2);
    goalLight.position.set(g.x, g.y + 0.7, 1.15);
    ctx.get('render').addLight(goalLight);
    this._goalLight = goalLight;
  }

  _buildProgression(mats) {
    const progression = LEVEL.progression;

    const pickup = new THREE.Group();
    pickup.name = 'dashPickup';
    const dashMat = mats.solid('dashProgression', {
      color: 0x9fc9d8,
      emissive: 0x9fc9d8,
      emissiveIntensity: 0.72,
      roughness: 0.3,
    });
    // Give the ability room a singular landmark instead of leaving the pickup
    // floating against the same cavern wallpaper as the corridor. The broken
    // horseshoe sits behind the play plane and frames the shard without
    // adding collision or competing with Clawde's silhouette.
    const shrine = new THREE.Group();
    shrine.name = 'dashShrine';
    const shrineX = progression.dashPickup.x;
    const shrineFloor = progression.dashPickup.y - 0.58;
    const shrineSpring = shrineFloor + 0.92;

    const shrineStone = mats.clone('rock');
    shrineStone.color.setHex(0x87968f);
    // This room has no practical light. A restrained cool ambient response
    // keeps the individual masonry blocks legible without making the ruin glow
    // or pulling it forward into the gameplay-value range.
    shrineStone.emissive.setHex(0x1b3032);
    shrineStone.emissiveIntensity = 0.38;
    const shrineJointStone = shrineStone.clone();
    shrineJointStone.color.setHex(0x96a39b);
    shrineJointStone.emissive.setHex(0x22383a);
    shrineJointStone.emissiveIntensity = 0.43;
    const shrineGeos = [];
    const shrineJointGeos = [];
    // Only the left half of the old head survives. Separate tapered voussoirs
    // expose radial joints, so the remnant reads as assembled masonry rather
    // than one bent branch silhouette.
    const archRadiusX = 1.22;
    const archRadiusY = 0.64;
    const archAngles = [2.98, 2.68, 2.38, 2.08, 1.78];
    for (let i = 0; i < archAngles.length; i++) {
      const theta = archAngles[i];
      // The centres are 0.30 radians apart. Leave only a hairline joint;
      // wider gaps turn the surviving arch into a floating staircase.
      const halfAngle = 0.17;
      const outerScale = 1;
      const innerScale = 0.72;
      const wedge = new THREE.Shape();
      wedge.moveTo(
        Math.cos(theta - halfAngle) * archRadiusX * outerScale,
        Math.sin(theta - halfAngle) * archRadiusY * outerScale
      );
      wedge.lineTo(
        Math.cos(theta) * archRadiusX * (outerScale + 0.035),
        Math.sin(theta) * archRadiusY * (outerScale + 0.035)
      );
      wedge.lineTo(
        Math.cos(theta + halfAngle) * archRadiusX * outerScale,
        Math.sin(theta + halfAngle) * archRadiusY * outerScale
      );
      wedge.lineTo(
        Math.cos(theta + halfAngle) * archRadiusX * innerScale,
        Math.sin(theta + halfAngle) * archRadiusY * innerScale
      );
      wedge.lineTo(
        Math.cos(theta - halfAngle) * archRadiusX * innerScale,
        Math.sin(theta - halfAngle) * archRadiusY * innerScale
      );
      wedge.closePath();
      const voussoir = new THREE.ExtrudeGeometry(wedge, {
        depth: 0.36 + (i % 3) * 0.035,
        bevelEnabled: false,
        curveSegments: 1,
        steps: 1,
      });
      voussoir.rotateZ([0.012, -0.018, 0.02, -0.012, 0.016][i]);
      voussoir.translate(
        shrineX + (i === archAngles.length - 1 ? 0.07 : 0),
        shrineSpring - (i === archAngles.length - 1 ? 0.11 : 0),
        -1.72 + [0.02, -0.04, 0.03, -0.02, 0.01][i]
      );
      (i === 1 || i === 3 ? shrineJointGeos : shrineGeos).push(voussoir);
    }
    for (const side of [-1, 1]) {
      const uprightHeight = side < 0 ? 0.96 : 0.5;
      const upright = new THREE.BoxGeometry(0.3, uprightHeight, 0.42);
      upright.rotateZ(side * 0.045);
      upright.translate(
        shrineX + side * (side < 0 ? archRadiusX : 1.12),
        shrineFloor + uprightHeight / 2,
        -1.52
      );
      shrineGeos.push(upright);
      const foot = new THREE.DodecahedronGeometry(side < 0 ? 0.34 : 0.29, 0);
      foot.scale(1.15, 0.55, 0.85);
      foot.rotateZ(side * 0.12);
      foot.translate(shrineX + side * 1.18, shrineFloor + 0.08, -1.5);
      shrineGeos.push(foot);
    }
    // The fallen right-hand block explains the truncated pier and turns the
    // missing half into visible damage rather than a floating mesh gap.
    const scar = new THREE.DodecahedronGeometry(0.22, 0);
    scar.scale(1.25, 0.62, 0.72);
    scar.rotateZ(-0.34);
    scar.translate(shrineX + 0.77, shrineFloor + 0.13, -1.47);
    shrineGeos.push(scar);
    const mergeShrineBatch = (geos) => {
      const mergeGeos = geos.map((geo) => {
        if (!geo.index) return geo;
        const unindexed = geo.toNonIndexed();
        geo.dispose();
        return unindexed;
      });
      const merged = mergeGeometries(mergeGeos, false);
      for (const geo of mergeGeos) geo.dispose();
      return merged;
    };
    const shrineMerged = mergeShrineBatch(shrineGeos);
    const shrineJointMerged = mergeShrineBatch(shrineJointGeos);
    const shrineMesh = new THREE.Mesh(shrineMerged, shrineStone);
    shrineMesh.castShadow = true;
    shrineMesh.receiveShadow = true;
    const shrineJointMesh = new THREE.Mesh(shrineJointMerged, shrineJointStone);
    shrineJointMesh.castShadow = true;
    shrineJointMesh.receiveShadow = true;
    shrine.add(shrineMesh, shrineJointMesh);
    this.root.add(shrine);
    this._disposables.push(
      shrineMerged,
      shrineJointMerged,
      shrineStone,
      shrineJointStone
    );

    const pickupCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.29, 0),
      dashMat
    );
    pickupCore.scale.set(0.72, 1.45, 0.72);
    pickupCore.rotation.z = -0.12;
    const dashShape = new THREE.Shape();
    dashShape.moveTo(-0.13, 0);
    dashShape.lineTo(0, 0.1);
    dashShape.lineTo(0.13, 0);
    dashShape.lineTo(0, -0.1);
    dashShape.closePath();
    const dashShardGeo = new THREE.ShapeGeometry(dashShape);
    pickup.add(pickupCore);
    for (let i = 0; i < 3; i++) {
      const shard = new THREE.Mesh(dashShardGeo, dashMat);
      const side = i === 0 ? -1 : 1;
      shard.position.set(side * (0.34 + i * 0.035), i === 2 ? 0.12 : -0.2 + i * 0.08, -0.02);
      shard.scale.setScalar(1 - i * 0.18);
      shard.rotation.z = side * 0.35;
      pickup.add(shard);
    }
    pickup.position.set(progression.dashPickup.x, progression.dashPickup.y + 0.35, 0.45);
    this.root.add(pickup);
    this._disposables.push(pickupCore.geometry, dashShardGeo);
    this._pickupMesh = pickup;

    const trigger = new THREE.Group();
    trigger.name = 'shortcutTrigger';
    const triggerPost = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.16, 1.5, 6),
      mats.solid('shortcutPost', { color: 0x526862, roughness: 0.82 })
    );
    const triggerCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), dashMat);
    triggerCore.scale.x = 1.3;
    triggerCore.position.y = 0.58;
    trigger.add(triggerPost, triggerCore);
    for (const side of [-1, 1]) {
      const shard = new THREE.Mesh(dashShardGeo, dashMat);
      shard.position.set(side * 0.08, 0.58 + side * 0.17, 0);
      shard.scale.set(0.62, 0.8, 1);
      if (side > 0) shard.rotation.z = Math.PI;
      trigger.add(shard);
    }
    trigger.position.set(progression.shortcutTrigger.x, progression.shortcutTrigger.y - 0.2, 0.35);
    this.root.add(trigger);
    this._disposables.push(triggerPost.geometry, triggerCore.geometry);
    this._triggerMesh = trigger;

    const bridge = progression.bridge;
    const bridgeMat = mats.clone('rock');
    bridgeMat.map.repeat.set(1, 1);
    const bridgeRimMat = mats.solid('shortcutBridgeRim', { color: 0x7e9188, roughness: 0.86 });
    const bridgeGroup = new THREE.Group();
    const segmentCount = 6;
    const segmentWidth = bridge.w / segmentCount;
    const offsets = [-0.03, 0.02, -0.055, 0.01, -0.04, 0];
    for (let i = 0; i < segmentCount; i++) {
      const width = segmentWidth - 0.035;
      const blockGeo = new THREE.BoxGeometry(width, bridge.h, 2.4);
      this._worldUv(blockGeo, 0.45);
      const block = new THREE.Mesh(blockGeo, bridgeMat);
      block.position.set(-bridge.w / 2 + segmentWidth * (i + 0.5), offsets[i], 0);
      block.rotation.z = (i % 2 === 0 ? -1 : 1) * 0.006;
      block.castShadow = true;
      block.receiveShadow = true;
      const rimGeo = new THREE.BoxGeometry(width - 0.06, 0.09, 2.46);
      const rim = new THREE.Mesh(rimGeo, bridgeRimMat);
      rim.position.set(block.position.x, bridge.h / 2 + offsets[i] + 0.02, 0.03);
      bridgeGroup.add(block, rim);
      this._disposables.push(blockGeo, rimGeo);
    }
    bridgeGroup.position.set(bridge.x, bridge.y, -0.4);
    bridgeGroup.name = 'shortcutBridge';
    bridgeGroup.visible = false;
    this.root.add(bridgeGroup);
    this._disposables.push(bridgeMat);
    this._bridgeMesh = bridgeGroup;

    this._syncProgressionPresentation();
  }

  _buildLanterns(ctx) {
    const render = ctx.get('render');
    const materials = ctx.get('materials');
    const fixtureMat = materials.solid('lanternFixture', {
      color: 0x3b433f,
      roughness: 0.82,
      metalness: 0.45,
    });
    const cageRingGeo = new THREE.TorusGeometry(0.18, 0.022, 5, 12);
    const cageBarGeo = new THREE.CapsuleGeometry(0.018, 0.24, 2, 5);
    const capGeo = new THREE.ConeGeometry(0.17, 0.13, 8);
    const hookGeo = new THREE.TorusGeometry(0.375, 0.022, 5, 14, Math.PI);
    const fixtureGeos = [];
    this.lanterns = [];
    for (const l of LEVEL.lanterns) {
      if (isChamber(l.x)) continue;
      const restsOverBench = Math.abs(l.x - LEVEL.bench.x) < 0.25;
      const displayX = l.x + (restsOverBench ? 0.72 : 0);
      const groundY = this.solids
        .filter((solid) => solid.left <= displayX && solid.right >= displayX && solid.top < l.y)
        .reduce((highest, solid) => Math.max(highest, solid.top), LEVEL.bounds.minY);
      const ceiling = this.solids
        .filter((solid) => solid.left <= displayX && solid.right >= displayX && solid.bottom > l.y)
        .reduce(
          (nearest, solid) => (!nearest || solid.bottom < nearest.bottom ? solid : nearest),
          null
        );
      // These are physical point lights: the old single-digit intensities made
      // the bulb emissive but left nearby stone and props almost unchanged.
      // Raise candela while shortening reach so each fixture organizes a local
      // pool instead of warming the whole corridor.
      const light = new THREE.PointLight(
        PALETTE.lantern,
        l.intensity * 7.5,
        l.radius * 0.72,
        1.8
      );
      light.position.set(displayX, l.y, 1.2);
      render.addLight(light);
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(restsOverBench ? 0.095 : 0.16, 12, 10),
        materials.solid('lanternBulb', {
          color: PALETTE.lantern,
          emissive: PALETTE.lantern,
          emissiveIntensity: restsOverBench ? 1.6 : 4,
          roughness: 0.3,
        })
      );
      bulb.position.copy(light.position);
      this.root.add(bulb);
      const addFixturePart = (source, x, y, z = 0) => {
        const geo = source.clone();
        geo.translate(displayX + x, l.y + y, 1.2 + z);
        fixtureGeos.push(geo);
      };
      for (const y of [-0.13, 0.13]) {
        addFixturePart(cageRingGeo, 0, y);
      }
      for (const x of [-0.145, 0.145]) {
        addFixturePart(cageBarGeo, x, 0, 0.01);
      }
      addFixturePart(capGeo, 0, 0.25);
      if (ceiling) {
        const chainLength = ceiling.bottom - l.y - 0.31;
        const chainGeo = new THREE.CapsuleGeometry(0.018, chainLength, 2, 5);
        chainGeo.translate(displayX, l.y + 0.31 + chainLength / 2, 1.2);
        fixtureGeos.push(chainGeo);
      } else {
        const chainGeo = new THREE.CapsuleGeometry(0.018, 0.46, 2, 5);
        chainGeo.translate(displayX, l.y + 0.57, 1.2);
        fixtureGeos.push(chainGeo);
        addFixturePart(hookGeo, -0.375, 0.78);
        const groundRelative = groundY - l.y;
        const poleLength = 0.78 - groundRelative;
        const poleGeo = new THREE.CapsuleGeometry(0.024, poleLength, 2, 5);
        poleGeo.translate(displayX - 0.75, l.y + (0.78 + groundRelative) / 2, 1.2);
        fixtureGeos.push(poleGeo);
      }
      this._disposables.push(bulb.geometry);
      this.lanterns.push({
        light,
        bulb,
        base: light.intensity,
        originalBase: light.intensity,
        restsOverBench,
      });
    }
    const fixtureMerged = mergeGeometries(fixtureGeos, false);
    for (const geo of fixtureGeos) geo.dispose();
    cageRingGeo.dispose();
    cageBarGeo.dispose();
    capGeo.dispose();
    hookGeo.dispose();
    if (fixtureMerged) {
      const fixtureMesh = new THREE.Mesh(fixtureMerged, fixtureMat);
      fixtureMesh.name = 'lanternFixtures';
      fixtureMesh.castShadow = true;
      this.root.add(fixtureMesh);
      this._disposables.push(fixtureMerged);
    }
  }

  _buildMotes(ctx) {
    const n = ctx.config.q.motes;
    const rng = ctx.rng.fork();
    const pos = new Float32Array(n * 3);
    this._motePhase = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = LEVEL.bounds.minX + rng.float() * (LEVEL.bounds.maxX - LEVEL.bounds.minX);
      pos[i * 3 + 1] = rng.range(LEVEL.bounds.minY, LEVEL.bounds.maxY);
      pos[i * 3 + 2] = rng.range(-16, 3);
      this._motePhase[i * 2] = rng.range(0, Math.PI * 2);
      this._motePhase[i * 2 + 1] = rng.range(0.15, 0.7);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: PALETTE.soul,
      size: 0.055,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: true,
    });
    this.motes = new THREE.Points(geo, mat);
    this.motes.name = 'motes';
    this.motes.frustumCulled = false;
    this.root.add(this.motes);
    this._disposables.push(geo, mat);
    this._moteBase = pos.slice();
  }

  /** Project box UVs into world space so texel density is uniform everywhere. */
  _worldUv(geo, scale) {
    const pos = geo.attributes.position;
    const nor = geo.attributes.normal;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const nx = Math.abs(nor.getX(i));
      const ny = Math.abs(nor.getY(i));
      const nz = Math.abs(nor.getZ(i));
      let u, v;
      if (nz >= nx && nz >= ny) {
        u = pos.getX(i);
        v = pos.getY(i);
      } else if (nx >= ny) {
        u = pos.getZ(i);
        v = pos.getY(i);
      } else {
        u = pos.getX(i);
        v = pos.getZ(i);
      }
      uv[i * 2] = u * scale;
      uv[i * 2 + 1] = v * scale;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }

  // ------------------------------------------------------------------ runtime

  fixedUpdate(_h, ctx) {
    const player = ctx.get('player');
    const body = player.body;
    const progression = LEVEL.progression;

    if (this.checkpointNoticeSteps > 0 && --this.checkpointNoticeSteps === 0) {
      ctx.events.emit('checkpoint:clear');
    }

    // Falling below the authored world is lethal. Without a kill plane an
    // enemy could knock a living Clawde past every solid, leaving the camera
    // clamped above while his body fell forever off-screen.
    if (!player.dead && body.y < LEVEL.bounds.minY - 2) {
      player.damage(Math.max(1, player.hp), 0, ctx);
    }

    const bench = LEVEL.bench;
    if (
      !this.checkpointActive &&
      body.grounded &&
      Math.abs(body.x - bench.x) < 1.25 &&
      Math.abs(body.y - (bench.y + body.h / 2)) < 1
    ) {
      this._setCheckpointActive(true);
      this.checkpointNoticeSteps = 180;
      ctx.events.emit('checkpoint:activate', { x: body.x, y: body.y });
    }

    if (!this.dashUnlocked && this._within(body, progression.dashPickup)) {
      this.dashUnlocked = true;
      this._syncProgressionPresentation();
    }
    if (this.dashUnlocked && !this.shortcutOpen && body.x >= progression.shortcutTrigger.x) {
      this._setShortcutOpen(true);
    }
    const goal = LEVEL.goal;
    if (
      !this.completed &&
      this.shortcutOpen &&
      body.grounded &&
      Math.abs(body.x - goal.x) < 1.2 &&
      Math.abs(body.y - goal.y) < 2.5
    ) {
      this.completed = true;
      ctx.events.emit('level:complete', { x: body.x, y: body.y });
    }
  }

  _within(body, target) {
    const dx = body.x - target.x;
    const dy = body.y - target.y;
    return dx * dx + dy * dy <= target.radius * target.radius;
  }

  hasAbility(name) {
    if (name !== 'dash') return false;
    const player = this.ctx?.peek('player');
    return this.dashUnlocked || (player?.body.x ?? 0) > 90;
  }

  _setShortcutOpen(open) {
    if (this.shortcutOpen === open) return;
    this.shortcutOpen = open;
    const bridgeIndex = this.solids.indexOf(this._bridgeSolid);
    if (open && bridgeIndex < 0) this.solids.push(this._bridgeSolid);
    if (!open && bridgeIndex >= 0) this.solids.splice(bridgeIndex, 1);
    this._syncProgressionPresentation();
  }

  _setCheckpointActive(active) {
    this.checkpointActive = active;
    if (!this._benchWood) return;
    this._benchWood.emissive.setHex(active ? 0x4a2715 : 0x000000);
    this._benchWood.emissiveIntensity = active ? 0.42 : 0;
    const benchLantern = this.lanterns?.find((lantern) => lantern.restsOverBench);
    if (benchLantern) {
      benchLantern.base = active
        ? benchLantern.originalBase * 1.15
        : benchLantern.originalBase;
    }
  }

  _syncProgressionPresentation() {
    if (this._pickupMesh) this._pickupMesh.visible = !this.dashUnlocked;
    if (this._triggerMesh) this._triggerMesh.visible = this.dashUnlocked;
    if (this._bridgeMesh) this._bridgeMesh.visible = this.shortcutOpen;
  }

  /** Presentation only — motes and lantern flicker never touch gameplay. */
  update(dt, ctx) {
    const t = ctx.time.elapsed;
    if (this._foregroundEdges) {
      const camera = ctx.camera;
      const distance = camera.position.z - this._foregroundEdges[0].position.z;
      const visible = distance > 6;
      if (this._openingWaystation) this._openingWaystation.visible = visible;
      if (this._ledgeRoots) this._ledgeRoots.visible = visible;
      const halfHeight = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * distance;
      const halfWidth = halfHeight * camera.aspect;
      this._foregroundEdges[0].visible = visible;
      this._foregroundEdges[1].visible = visible;
      this._foregroundEdges[0].position.x = camera.position.x - halfWidth * 0.985;
      this._foregroundEdges[1].position.x = camera.position.x + halfWidth * 0.985;
      if (this._foregroundCorners) {
        const cornerY = camera.position.y + halfHeight - 3.2 * 0.68;
        this._foregroundCorners[0].visible = visible;
        this._foregroundCorners[1].visible = visible;
        this._foregroundCorners[0].position.set(camera.position.x - halfWidth, cornerY, 5.7);
        this._foregroundCorners[1].position.set(camera.position.x + halfWidth, cornerY, 5.7);
      }
    }
    if (this.motes) {
      const p = this.motes.geometry.attributes.position;
      const base = this._moteBase;
      for (let i = 0; i < p.count; i++) {
        const ph = this._motePhase[i * 2];
        const sp = this._motePhase[i * 2 + 1];
        p.array[i * 3] = base[i * 3] + Math.sin(t * sp + ph) * 0.5;
        p.array[i * 3 + 1] = base[i * 3 + 1] + Math.sin(t * sp * 0.6 + ph * 1.7) * 0.35 + ((t * sp * 0.1) % 1) * 0.4;
      }
      p.needsUpdate = true;
    }
    for (let i = 0; i < (this.lanterns?.length ?? 0); i++) {
      const l = this.lanterns[i];
      // Flicker never reaches zero: a point light whose visible count changes is
      // a shader permutation key change, which costs a full recompile stall.
      l.light.intensity = l.base * (0.88 + 0.12 * Math.sin(t * 5.3 + i * 2.1) * Math.sin(t * 2.7 + i));
    }
  }

  /** Static queries used by physics and enemies. */
  solidsInRange(minX, maxX) {
    return this.solids.filter((s) => s.right >= minX && s.left <= maxX);
  }

  debugStage(name) {
    this._stage = name;
    if (name === 'none') {
      this.dashUnlocked = false;
      this._setShortcutOpen(false);
      this._syncProgressionPresentation();
    } else if (name === 'dash') {
      this.dashUnlocked = true;
      this._syncProgressionPresentation();
    } else if (name === 'shortcut') {
      this.dashUnlocked = true;
      this._setShortcutOpen(true);
    }
  }

  snapshot() {
    return {
      stage: this._stage,
      dashUnlocked: this.dashUnlocked,
      shortcutOpen: this.shortcutOpen,
      ...(this.completed ? { completed: true } : {}),
      ...(this.checkpointActive ? { checkpointActive: true } : {}),
    };
  }

  reset() {
    this._stage = 'none';
    this.dashUnlocked = false;
    this.completed = false;
    this._setCheckpointActive(false);
    this.checkpointNoticeSteps = 0;
    this._setShortcutOpen(false);
    this._syncProgressionPresentation();
  }

  dispose() {
    for (const d of this._disposables) d.dispose?.();
    this._disposables.length = 0;
    this.root?.removeFromParent();
  }
}
