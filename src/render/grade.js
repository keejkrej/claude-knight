import * as THREE from 'three';
import { PALETTE, rgb } from '../materials/palette.js';

/**
 * Final grade pass: vignette, cool-shadow / warm-highlight split tone, subtle
 * edge chromatic aberration and film grain.
 *
 * `uTime` is fed from `engine.time.elapsed`, which is `step * FIXED_DT` — an
 * exact number, not a wall clock. That is what keeps grain from flapping the
 * per-pixel gate between runs.
 */
export const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.62 },
    uGrain: { value: 0.012 },
    uAberration: { value: 0.0016 },
    uShadowTint: { value: new THREE.Vector3(...rgb(PALETTE.fill)) },
    uHighlightTint: { value: new THREE.Vector3(...rgb(PALETTE.key)) },
    // Dark atmospheric planes need neutral value after the cool split. The
    // previous saturation boost amplified blue after contrast clipped the red
    // channel, collapsing every depth value into the same saturated navy.
    uSplit: { value: 0.16 },
    uContrast: { value: 1.06 },
    uSaturation: { value: 0.88 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uVignette, uGrain, uAberration, uSplit, uContrast, uSaturation;
    uniform vec3 uShadowTint, uHighlightTint;
    varying vec2 vUv;

    float hash(vec2 p) {
      p = fract(p * vec2(443.897, 441.423));
      p += dot(p, p.yx + 19.19);
      return fract((p.x + p.y) * p.x);
    }

    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);

      // Lateral chromatic aberration, zero at centre, quadratic to the corners.
      vec2 off = c * r2 * uAberration;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;

      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));

      // Split tone: push shadows cool and highlights toward the key light.
      vec3 tint = mix(uShadowTint, uHighlightTint, smoothstep(0.15, 0.75, l));
      col = mix(col, col * tint * 2.0, uSplit);

      col = (col - 0.5) * uContrast + 0.5;
      col = mix(vec3(l), col, uSaturation);

      // Vignette. Generous, because the frame edge is where the eye leaks out
      // of a side-scroller and the composition needs it pushed back in.
      float vig = smoothstep(0.85, 0.15, r2 * uVignette * 2.0);
      col *= mix(0.55, 1.0, vig);

      float g = hash(vUv * 1024.0 + fract(uTime) * 91.7) - 0.5;
      col += g * uGrain * (1.0 - l * 0.6);

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};
