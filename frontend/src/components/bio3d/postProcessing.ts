import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import type { StudioVisualSettings } from "./bloodKnowledge";

const BioStudioGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },

    // Basic Adjustments
    uBrightness: { value: 0.0 },
    uExposure: { value: 0.12 },
    uContrast: { value: 0.1 },
    uSaturation: { value: 0.04 },
    uVibrance: { value: 0.08 },
    uGamma: { value: 1.0 },

    // Colour & Tone
    uHueShift: { value: 0.0 },
    uTemperature: { value: 0.0 },
    uTint: { value: 0.0 },
    uColourBalance: { value: 0.0 },
    uWhiteBalance: { value: 0.0 },
    uPreserveComponentColours: { value: 1.0 },

    // Highlights & Shadows
    uHighlights: { value: 0.0 },
    uShadows: { value: 0.1 },
    uWhites: { value: 0.04 },
    uBlacks: { value: 0.0 },
    uBlackPoint: { value: 0.02 },
    uWhitePoint: { value: 0.98 },
    uShadowLift: { value: 0.12 },
    uHighlightRecovery: { value: 0.16 },

    // Detail & Sharpness
    uSharpness: { value: 0.28 },
    uClarity: { value: 0.16 },
    uEdgeDefinition: { value: 0.22 },
    uDepthBlur: { value: 0.1 },
    uChromaticAberration: { value: 0.0 },

    // Vignette
    uVignette: { value: 0.22 },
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
    uniform vec2 uResolution;

    uniform float uBrightness;
    uniform float uExposure;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVibrance;
    uniform float uGamma;

    uniform float uHueShift;
    uniform float uTemperature;
    uniform float uTint;
    uniform float uColourBalance;
    uniform float uWhiteBalance;
    uniform float uPreserveComponentColours;

    uniform float uHighlights;
    uniform float uShadows;
    uniform float uWhites;
    uniform float uBlacks;
    uniform float uBlackPoint;
    uniform float uWhitePoint;
    uniform float uShadowLift;
    uniform float uHighlightRecovery;

    uniform float uSharpness;
    uniform float uClarity;
    uniform float uEdgeDefinition;
    uniform float uDepthBlur;
    uniform float uChromaticAberration;

    uniform float uVignette;

    varying vec2 vUv;

    vec3 rgb2hsl(vec3 c) {
      float maxC = max(max(c.r, c.g), c.b);
      float minC = min(min(c.r, c.g), c.b);
      float l = (maxC + minC) * 0.5;
      float s = 0.0;
      float h = 0.0;
      if (maxC != minC) {
        float d = maxC - minC;
        s = l > 0.5 ? d / (2.0 - maxC - minC) : d / (maxC + minC);
        if (maxC == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
        else if (maxC == c.g) h = (c.b - c.r) / d + 2.0;
        else h = (c.r - c.g) / d + 4.0;
        h /= 6.0;
      }
      return vec3(h, s, l);
    }

    float hue2rgb(float p, float q, float t) {
      if (t < 0.0) t += 1.0;
      if (t > 1.0) t -= 1.0;
      if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
      if (t < 1.0 / 2.0) return q;
      if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
      return p;
    }

    vec3 hsl2rgb(vec3 hsl) {
      float h = hsl.x;
      float s = hsl.y;
      float l = hsl.z;
      if (s == 0.0) return vec3(l);
      float q = l < 0.5 ? l * (1.0 + s) : l + s - l * s;
      float p = 2.0 * l - q;
      return vec3(
        hue2rgb(p, q, h + 1.0 / 3.0),
        hue2rgb(p, q, h),
        hue2rgb(p, q, h - 1.0 / 3.0)
      );
    }

    void main() {
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));
      vec2 centered = vUv - 0.5;
      float dist = length(centered);

      // Chromatic aberration (radial R/B offset)
      vec3 col;
      if (uChromaticAberration > 0.001) {
        vec2 offset = centered * uChromaticAberration * 0.007;
        col.r = texture2D(tDiffuse, clamp(vUv + offset, 0.0, 1.0)).r;
        col.g = texture2D(tDiffuse, vUv).g;
        col.b = texture2D(tDiffuse, clamp(vUv - offset, 0.0, 1.0)).b;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      // 4-tap neighbor average for sharpness, clarity, edge definition & radial DoF blur
      vec3 nL = texture2D(tDiffuse, clamp(vUv - vec2(texel.x, 0.0), 0.0, 1.0)).rgb;
      vec3 nR = texture2D(tDiffuse, clamp(vUv + vec2(texel.x, 0.0), 0.0, 1.0)).rgb;
      vec3 nU = texture2D(tDiffuse, clamp(vUv + vec2(0.0, texel.y), 0.0, 1.0)).rgb;
      vec3 nD = texture2D(tDiffuse, clamp(vUv - vec2(0.0, texel.y), 0.0, 1.0)).rgb;
      vec3 blur4 = (nL + nR + nU + nD) * 0.25;

      // Optical Depth-of-Field peripheral falloff
      if (uDepthBlur > 0.001) {
        vec3 n2 = texture2D(tDiffuse, clamp(vUv + vec2(texel.x * 2.2, texel.y * 2.2), 0.0, 1.0)).rgb;
        vec3 n3 = texture2D(tDiffuse, clamp(vUv - vec2(texel.x * 2.2, texel.y * 2.2), 0.0, 1.0)).rgb;
        vec3 wideBlur = (blur4 * 4.0 + n2 + n3) / 6.0;
        float dofFactor = smoothstep(0.22, 0.72, dist) * uDepthBlur * 0.85;
        col = mix(col, wideBlur, clamp(dofFactor, 0.0, 0.85));
      }

      // Sharpness (unsharp mask) & Edge definition
      vec3 highPass = col - blur4;
      col += highPass * (uSharpness * 1.45);
      if (uEdgeDefinition > 0.001) {
        float edgeMag = length(nR - nL) + length(nU - nD);
        col += highPass * (uEdgeDefinition * 0.9 * (0.4 + edgeMag));
      }
      // Clarity (local midtone contrast)
      float lumaPre = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float midWeight = 1.0 - abs(lumaPre * 2.0 - 1.0);
      col += highPass * (uClarity * 0.75 * midWeight);

      // Exposure & Brightness
      col *= pow(2.0, uExposure);
      col += vec3(uBrightness * 0.35);

      // Black Point / White Point remapping
      float bp = clamp(uBlackPoint, 0.0, 0.45);
      float wp = max(bp + 0.2, uWhitePoint);
      col = (col - bp) / (wp - bp);

      // Highlights / Shadows / Whites / Blacks / Lift / Recovery
      float luma = clamp(dot(col, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.5);
      float shadowMask = pow(clamp(1.0 - luma, 0.0, 1.0), 1.6);
      float highlightMask = pow(clamp(luma, 0.0, 1.0), 1.6);

      col += vec3(uShadows * 0.25 * shadowMask);
      col += vec3(uShadowLift * 0.18 * shadowMask);
      col += vec3(uHighlights * 0.25 * highlightMask);
      col -= vec3(uHighlightRecovery * 0.22 * highlightMask);
      col += vec3(uWhites * 0.18 * smoothstep(0.65, 1.0, luma));
      col += vec3(uBlacks * 0.18 * (1.0 - smoothstep(0.0, 0.35, luma)));

      // Contrast
      float contrastFactor = 1.0 + uContrast * 0.75;
      col = (col - 0.5) * contrastFactor + 0.5;

      // Temperature, Tint, White Balance, Colour Balance (subtle when Component Colour Lock is ON)
      float colorLockScale = mix(1.0, 0.35, uPreserveComponentColours);
      float temp = (uTemperature + uWhiteBalance * 0.65) * 0.14 * colorLockScale;
      float tint = uTint * 0.12 * colorLockScale;
      float bal = uColourBalance * 0.10 * colorLockScale;
      col.r += temp + bal;
      col.g += tint;
      col.b -= temp + bal;

      // Hue Shift & Saturation / Vibrance
      col = max(col, vec3(0.0));
      vec3 hsl = rgb2hsl(clamp(col, 0.0, 1.0));
      if (uPreserveComponentColours < 0.5 && abs(uHueShift) > 0.001) {
        hsl.x = fract(hsl.x + uHueShift);
      }
      float satBoost = 1.0 + uSaturation * 0.85;
      float vibBoost = 1.0 + uVibrance * 0.65 * (1.0 - hsl.y);
      hsl.y = clamp(hsl.y * satBoost * vibBoost, 0.0, 1.0);
      col = hsl2rgb(hsl);

      // Gamma
      col = pow(max(col, vec3(0.0)), vec3(1.0 / max(uGamma, 0.3)));

      // Vignette
      if (uVignette > 0.001) {
        float vig = smoothstep(0.38, 0.92, dist) * uVignette * 0.75;
        col *= (1.0 - clamp(vig, 0.0, 0.85));
      }

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export interface BioPostProcessingController {
  composer: EffectComposer;
  bloomPass: UnrealBloomPass;
  gradePass: ShaderPass;
  updateUniforms: (s: StudioVisualSettings, width: number, height: number) => void;
  setSize: (width: number, height: number) => void;
  dispose: () => void;
}

export function createBioPostProcessing(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number
): BioPostProcessingController {
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, width), Math.max(1, height)),
    0.14,
    0.35,
    0.85
  );
  const gradePass = new ShaderPass(BioStudioGradeShader);
  const outputPass = new OutputPass();

  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(gradePass);
  composer.addPass(outputPass);

  const updateUniforms = (s: StudioVisualSettings, w: number, h: number) => {
    const u = gradePass.uniforms;
    u.uResolution.value.set(Math.max(1, w), Math.max(1, h));

    u.uBrightness.value = s.brightness / 100;
    u.uExposure.value = s.exposure;
    u.uContrast.value = s.contrast / 100;
    u.uSaturation.value = s.saturation / 100;
    u.uVibrance.value = s.vibrance / 100;
    u.uGamma.value = s.gamma;

    u.uHueShift.value = s.hueShift / 360;
    u.uTemperature.value = s.temperature / 100;
    u.uTint.value = s.tint / 100;
    u.uColourBalance.value = s.colourBalance / 100;
    u.uWhiteBalance.value = s.whiteBalance / 100;
    u.uPreserveComponentColours.value = s.preserveComponentColours ? 1.0 : 0.0;

    u.uHighlights.value = s.highlights / 100;
    u.uShadows.value = s.shadows / 100;
    u.uWhites.value = s.whites / 100;
    u.uBlacks.value = s.blacks / 100;
    u.uBlackPoint.value = s.blackPoint / 100;
    u.uWhitePoint.value = s.whitePoint / 100;
    u.uShadowLift.value = s.shadowLift / 100;
    u.uHighlightRecovery.value = s.highlightRecovery / 100;

    u.uSharpness.value = s.sharpness / 100;
    u.uClarity.value = s.clarity / 100;
    u.uEdgeDefinition.value = s.edgeDefinition / 100;
    u.uDepthBlur.value = s.depthOfField ? s.depthBlur / 100 : 0.0;
    u.uChromaticAberration.value = s.chromaticAberration / 100;

    u.uVignette.value = s.vignette / 100;

    // Bloom pass
    bloomPass.enabled = s.enableEnvEffects && s.bloomGlow > 0.5;
    bloomPass.strength = (s.bloomGlow / 100) * 0.72;
    bloomPass.radius = 0.38;
    bloomPass.threshold = 0.76;
  };

  const setSize = (w: number, h: number) => {
    const safeW = Math.max(1, w);
    const safeH = Math.max(1, h);
    composer.setSize(safeW, safeH);
    bloomPass.resolution.set(safeW, safeH);
    gradePass.uniforms.uResolution.value.set(safeW, safeH);
  };

  const dispose = () => {
    composer.dispose();
  };

  return { composer, bloomPass, gradePass, updateUniforms, setSize, dispose };
}
