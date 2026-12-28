// Image pipeline: ambient occlusion, motion blur, bloom, ACES, grade, SMAA.

import {
  BlendFunction, BloomEffect, Effect, EffectAttribute, EffectComposer, EffectPass, RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { HalfFloatType, Matrix4, Uniform, Vector3, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
import { LOOK } from './look.ts';

/**
 * Motion blur from depth: every pixel is traced back to where it was one frame
 * ago. Pixels inside the car's box move with the car, so in the chase view the
 * road streaks past while the car stays sharp.
 */
class MotionBlur extends Effect {
  constructor(samples: number) {
    super('MotionBlur', /* glsl */`
      uniform mat4 uInv; uniform mat4 uPrev; uniform mat4 uCarInv; uniform mat4 uCarPrev; uniform vec3 uHalf; uniform vec3 uCentre; uniform float uAmount;
      void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
        vec4 w = uInv * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
        w /= w.w;
        vec4 local = uCarInv * w;
        vec4 before = w;
        vec3 o = abs(local.xyz - uCentre) - uHalf;
        if (max(o.x, max(o.y, o.z)) < 0.0) before = uCarPrev * local;
        vec4 p = uPrev * before;
        vec2 last = p.xy / p.w * 0.5 + 0.5;
        vec2 v = (uv - last) * uAmount;
        float l = length(v * vec2(resolution.x / resolution.y, 1.0));
        v *= min(1.0, 0.055 / max(l, 1e-5));
        if (p.w <= 0.0 || l < 0.0006) { outputColor = inputColor; return; }
        float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
        vec3 sum = vec3(0.0);
        for (int i = 0; i < SAMPLES; i++) {
          vec2 q = uv + v * ((float(i) + 0.5 + j) / float(SAMPLES) - 0.5);
          sum += min(texture2D(inputBuffer, clamp(q, vec2(0.001), vec2(0.999))).rgb, vec3(40.0));
        }
        outputColor = vec4(sum / float(SAMPLES), inputColor.a);
      }`, {
      attributes: EffectAttribute.DEPTH, blendFunction: BlendFunction.SRC,
      defines: new Map([['SAMPLES', String(samples)]]),
      uniforms: new Map<string, Uniform>([
        ['uInv', new Uniform(new Matrix4())], ['uPrev', new Uniform(new Matrix4())], ['uCarInv', new Uniform(new Matrix4())], ['uCarPrev', new Uniform(new Matrix4())],
        ['uHalf', new Uniform(new Vector3())], ['uCentre', new Uniform(new Vector3(0, 0.7, 0.1))], ['uAmount', new Uniform(0.5)],
      ]),
    });
  }
}

/** One broken pixel would spread over the whole picture through the bloom. */
class Clean extends Effect {
  constructor() {
    super('Clean', /* glsl */`
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        bool ok = all(greaterThanEqual(inputColor.rgb, vec3(0.0))) && all(lessThan(inputColor.rgb, vec3(60000.0)));
        outputColor = ok ? inputColor : vec4(0.0, 0.0, 0.0, 1.0);
      }`, { blendFunction: BlendFunction.SRC });
  }
}

/** Warm highlights, slightly cool shadows, soft vignette, fine grain. */
class Grade extends Effect {
  constructor() {
    super('Grade', /* glsl */`
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec3 c = inputColor.rgb;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, 1.1) * vec3(1.025, 1.0, 0.965);
        c += vec3(0.012, 0.002, -0.016) * smoothstep(0.35, 1.0, l) + vec3(-0.004, 0.0, 0.009) * (1.0 - smoothstep(0.0, 0.35, l));
        vec2 d = (uv - 0.5) * vec2(1.0, 0.86);
        c *= 1.0 - 0.42 * smoothstep(0.28, 0.86, length(d));
        float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        c += n * 0.011;
        outputColor = vec4(c, inputColor.a);
      }`, { blendFunction: BlendFunction.NORMAL });
  }
}

export interface PostOptions { ao: boolean; aoHalf: boolean; motionBlur: number; bloom: boolean }

export class Post {
  readonly composer: EffectComposer;
  private readonly blur: MotionBlur | null = null;
  private readonly prev = new Matrix4();
  private readonly carPrev = new Matrix4();
  private readonly now = new Matrix4();
  private readonly camera: PerspectiveCamera;
  private first = true;

  constructor(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, width: number, height: number, opts: PostOptions) {
    this.camera = camera;
    renderer.toneMappingExposure = LOOK.exposure;
    this.composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType });
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(new EffectPass(camera, new Clean()));
    if (opts.ao) {
      const ao = new N8AOPostPass(scene, camera, width, height);
      Object.assign(ao.configuration, { aoRadius: 1.1, distanceFalloff: 0.6, intensity: 2.6, aoSamples: 12, denoiseSamples: 6, denoiseRadius: 10, halfRes: opts.aoHalf, gammaCorrection: false });
      this.composer.addPass(ao);
    }
    const hdr: Effect[] = [];
    if (opts.motionBlur > 0) { this.blur = new MotionBlur(opts.motionBlur); hdr.push(this.blur); }
    if (opts.bloom) hdr.push(new BloomEffect({ mipmapBlur: true, luminanceThreshold: 3.2, luminanceSmoothing: 1.2, intensity: 0.34, radius: 0.72 }));
    if (hdr.length) this.composer.addPass(new EffectPass(camera, ...hdr));
    this.composer.addPass(new EffectPass(camera, new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }), new Grade()));
    this.composer.addPass(new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.MEDIUM })));
    this.composer.setSize(width, height);
  }

  /** `shutter` = share of the frame the shutter is open, scaled to 60 fps. */
  render(car: Matrix4, half: Vector3, shutter: number): void {
    this.camera.updateMatrixWorld();
    this.now.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    if (this.blur) {
      const u = this.blur.uniforms;
      if (this.first) { this.prev.copy(this.now); this.carPrev.copy(car); }
      (u.get('uInv')!.value as Matrix4).copy(this.now).invert();
      (u.get('uPrev')!.value as Matrix4).copy(this.prev);
      (u.get('uCarInv')!.value as Matrix4).copy(car).invert();
      (u.get('uCarPrev')!.value as Matrix4).copy(this.carPrev);
      (u.get('uHalf')!.value as Vector3).copy(half);
      u.get('uAmount')!.value = shutter;
    }
    this.composer.render();
    this.remember(car);
  }

  /** Stores the pose of this frame as "one frame ago" for the next one. */
  remember(car: Matrix4): void {
    this.camera.updateMatrixWorld();
    this.prev.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.carPrev.copy(car);
    this.first = false;
  }

  /** After a camera cut there is no motion to blur. */
  cut(): void {
    this.first = true;
  }

  setSize(w: number, h: number): void {
    this.composer.setSize(w, h);
  }

  dispose(): void {
    this.composer.dispose();
  }
}
