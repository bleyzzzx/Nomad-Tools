import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// Финальная цветокоррекция: яркость, гамма, насыщенность, виньетка, плёночное зерно.
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uBrightness: { value: 1 },
    uGamma: { value: 1 },
    uSaturation: { value: 1.05 },
    uVignette: { value: 0.85 },
    uGrain: { value: 0.05 },
    uTime: { value: 0 },
    uAspect: { value: 1 },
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
    uniform float uBrightness;
    uniform float uGamma;
    uniform float uSaturation;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uTime;
    uniform float uAspect;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 c = texel.rgb;

      // Насыщенность
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(luma), c, uSaturation);

      // Яркость и гамма (в линейном пространстве до тональной компрессии не трогаем)
      c *= uBrightness;
      c = pow(max(c, vec3(0.0)), vec3(1.0 / max(uGamma, 0.001)));

      // Виньетка по эллипсу
      vec2 d = (vUv - 0.5) * vec2(uAspect, 1.0);
      float vig = smoothstep(0.95, 0.25, length(d));
      c *= mix(1.0, vig, uVignette * 0.45);

      // Плёночное зерно
      float n = hash(vUv * vec2(1920.0, 1080.0) + uTime) - 0.5;
      c += n * uGrain;

      gl_FragColor = vec4(c, texel.a);
    }
  `,
};

// Постобработка: HDR-рендер, свечение emissive, цветокоррекция, ACES на выходе.
export class PostFX {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.composer = new EffectComposer(renderer);
    this.composer.setPixelRatio(renderer.getPixelRatio());

    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.55,
      0.72,
      0.82
    );
    this.composer.addPass(this.bloom);

    this.output = new OutputPass();
    this.composer.addPass(this.output);

    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);

    this.time = 0;
    this.bloomOn = true;
  }

  applyQuality(q) {
    this.bloomOn = q.bloomOn !== false;
    this.bloom.enabled = this.bloomOn;
    this.bloom.strength = q.bloom;
    this.grade.uniforms.uGrain.value = q.grain;
    this.grade.uniforms.uVignette.value = q.vignette;
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
  }

  setGrade({ brightness, gamma, saturation }) {
    if (brightness != null) this.grade.uniforms.uBrightness.value = brightness;
    if (gamma != null) this.grade.uniforms.uGamma.value = gamma;
    if (saturation != null) this.grade.uniforms.uSaturation.value = saturation;
  }

  setSize(width, height) {
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(width, height);
    this.bloom.setSize(width, height);
    this.grade.uniforms.uAspect.value = width / Math.max(1, height);
  }

  render(dt) {
    this.time += dt;
    this.grade.uniforms.uTime.value = this.time % 100;
    this.composer.render(dt);
  }

  dispose() {
    this.composer.dispose();
    this.bloom.dispose();
    this.grade.dispose();
  }
}
