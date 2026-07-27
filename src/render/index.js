import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GradeShader } from './grade.js';
import { PALETTE } from '../materials/palette.js';

/**
 * Renderer, lighting rig and post chain.
 *
 * The lighting model for a 2.5D cavern is deliberately simple and physical:
 * one cool directional key from the upper left, a hemisphere fill that encodes
 * "sky above, rock below", and a small number of warm practicals registered by
 * the world. Everything else — the sense of depth — comes from fog plus the
 * parallax stack, not from more lights.
 */
export class RenderSystem {
  static id = 'render';
  static deps = [];

  constructor() {
    this.lights = [];
    this._size = { width: 1, height: 1 };
  }

  async init(ctx) {
    this.ctx = ctx;
    const { canvas, config, scene } = ctx;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      // Required for screenshots: without it the drawing buffer may be cleared
      // before Playwright reads it back and captures land black.
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = config.exposure;
    this.renderer.shadowMap.enabled = config.q.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // The composer calls renderer.render() once per pass, and info resets on
    // every one of those by default — so `info.render.calls` would report the
    // cost of the final fullscreen quad instead of the frame. Reset once per
    // frame ourselves and the numbers mean what the profiler assumes they mean.
    this.renderer.info.autoReset = false;

    // The palette's far-plane colour is intentionally light enough to remain
    // useful as albedo. The actual air in the cavern is darker: fogging every
    // successive parallax plane toward this neutral blue creates recession
    // instead of lifting the whole background into one bright paper layer.
    this.cavernFog = new THREE.Color(0x35464f);
    scene.background = this.cavernFog;
    // Near plane deliberately close to the play plane's camera distance: the
    // parallax stack must start dissolving immediately, or the far layers read
    // as flat cut-outs at the same depth as the ones in front of them.
    scene.fog = new THREE.Fog(this.cavernFog, 17, 68);

    // --- lights -------------------------------------------------------------
    // Intensities are in three's physical units (r155+). A moonlit cavern wants
    // a bright key and a genuinely present ambient — dial the final darkness in
    // with exposure and the grade, not by starving the lights, or every surface
    // loses its shading gradient before it loses its brightness.
    this.hemi = new THREE.HemisphereLight(PALETTE.ambientSky, PALETTE.ambientGround, 1.15);
    scene.add(this.hemi);

    this.key = new THREE.DirectionalLight(PALETTE.key, 2.6);
    this.key.position.set(-8, 14, 12);
    this.key.target.position.set(0, 0, 0);
    scene.add(this.key, this.key.target);

    if (config.q.shadows) {
      this.key.castShadow = true;
      const s = config.q.shadowMapSize;
      this.key.shadow.mapSize.set(s, s);
      const cam = this.key.shadow.camera;
      cam.left = -22;
      cam.right = 22;
      cam.top = 18;
      cam.bottom = -12;
      cam.near = 1;
      cam.far = 60;
      this.key.shadow.bias = -0.0006;
      this.key.shadow.normalBias = 0.03;
      cam.updateProjectionMatrix();
    }

    // A dim rim from behind the play plane. This is what gives the foreground
    // its Hollow Knight edge-glow instead of reading as a flat black cutout.
    this.rim = new THREE.DirectionalLight(PALETTE.ambientSky, 1.4);
    this.rim.position.set(6, 4, -14);
    scene.add(this.rim);

    // A restrained moving pool reserves local value contrast for Clawde and
    // the surface under him. It casts no shadow and affects only presentation;
    // the player's deterministic body remains the authoritative position.
    this.playerCavity = new THREE.PointLight(0x9fb8c1, 2.35, 9.5, 1.8);
    this.playerCavity.position.set(0, 2.2, 3.8);
    scene.add(this.playerCavity);

    // --- post ---------------------------------------------------------------
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(scene, ctx.camera));

    if (config.q.bloom) {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.62, 0.78);
      this.composer.addPass(this.bloom);
    }

    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());

    this.resize(canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight, ctx);
  }

  /** Register a punctual light so it participates in the budget and the shadow fit. */
  addLight(light) {
    this.lights.push(light);
    this.ctx.scene.add(light);
    return light;
  }

  get screenSize() {
    return this._size;
  }

  resize(w, h, ctx) {
    const scale = ctx.config.q.renderScale;
    this._size = { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(this._size.width, this._size.height);
    this.bloom?.setSize(this._size.width, this._size.height);
  }

  /**
   * Keep the shadow frustum centred on the camera target. A fixed world-space
   * shadow camera would either cover the whole 150 m level at useless resolution
   * or clip the moment Clawde walks out of it.
   */
  lateUpdate(dt, ctx) {
    const c = ctx.camera;
    this.key.target.position.set(c.position.x, Math.max(2, c.position.y - 1), 0);
    this.key.position.set(c.position.x - 8, this.key.target.position.y + 14, 12);
    this.key.target.updateMatrixWorld();
    this.rim.position.set(c.position.x + 6, c.position.y + 4, -14);
    const player = ctx.peek('player');
    if (player?.body) {
      this.playerCavity.position.set(player.body.x, player.body.y + 1.25, 3.8);
    }
    if (this.grade) this.grade.uniforms.uTime.value = ctx.time.elapsed;
  }

  render(ctx) {
    this.renderer.info.reset();
    this.composer.render();
  }

  /**
   * Compile every program the renderer can need before the first frame. Without
   * this, materials compile lazily on the frame they first become visible, which
   * in a side-scroller means a stall exactly when the player enters a new room.
   */
  async prewarmMaterials(ctx) {
    await this.renderer.compileAsync(ctx.scene, ctx.camera);
    return this.renderer.info.programs?.length ?? 0;
  }

  dispose() {
    this.composer?.dispose();
    this.renderer?.dispose();
  }
}
