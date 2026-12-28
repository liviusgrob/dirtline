// Image pipeline: ambient occlusion, motion blur, bloom, ACES, grade, SMAA.

import {
  BlendFunction, BloomEffect, Effect, EffectAttribute, EffectComposer, EffectPass, RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { HalfFloatType, Matrix4, Uniform, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
import type { CarView } from './fleet.ts';
import { LOOK } from './look.ts';

/** Most cars that can be told apart in the blur. */
const CARS = 8;

/**
 * Motion blur from depth: every pixel is traced back to where it was one frame
 * ago. The alpha channel says which car a pixel belongs to (world = 1), so each
 * car moves with its own matrix, and in the chase view the road streaks past
 * while the car stays sharp. Pixels of a car and of the road never mix.
 */
class MotionBlur extends Effect {
  constructor(samples: number) {
    super('MotionBlur', /* glsl */`
      uniform mat4 uBack[CARS + 1]; uniform float uAmount;
      int owner(float a) { return a > 0.97 ? 0 : clamp(int(a * 16.0 + 0.5), 0, CARS); }
      void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
        int mine = owner(inputColor.a);
        vec4 p = uBack[mine] * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
        vec2 last = p.xy / p.w * 0.5 + 0.5;
        vec2 v = (uv - last) * uAmount;
        float l = length(v * vec2(resolution.x / resolution.y, 1.0));
        v *= min(1.0, 0.055 / max(l, 1e-5));
        if (p.w <= 0.0 || l < 0.0006) { outputColor = vec4(inputColor.rgb, 1.0); return; }
        float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
        vec4 sum = vec4(min(inputColor.rgb, vec3(40.0)), 1.0) * 0.01;
        for (int i = 0; i < SAMPLES; i++) {
          vec2 q = uv + v * ((float(i) + 0.5 + j) / float(SAMPLES) - 0.5);
          vec4 t = texture2D(inputBuffer, clamp(q, vec2(0.001), vec2(0.999)));
          if (owner(t.a) == mine) sum += vec4(min(t.rgb, vec3(40.0)), 1.0);
        }
        outputColor = vec4(sum.rgb / sum.a, 1.0);
      }`, {
      attributes: EffectAttribute.DEPTH, blendFunction: BlendFunction.SRC,
      defines: new Map([['SAMPLES', String(samples)], ['CARS', String(CARS)]]),
      uniforms: new Map<string, Uniform>([['uBack', new Uniform(Array.from({ length: CARS + 1 }, () => new Matrix4()))], ['uAmount', new Uniform(0.5)]]),
    });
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

export interface PostOptions { ao: boolean; aoHalf: boolean; aoSamples: number; motionBlur: number; bloom: boolean; smaa: SMAAPreset }

export class Post {
  readonly composer: EffectComposer;
  private readonly blur: MotionBlur | null = null;
  private readonly prev = new Matrix4();
  private readonly now = new Matrix4();
  private readonly inverse = new Matrix4();
  private readonly step = new Matrix4();
  private readonly camera: PerspectiveCamera;
  private first = true;

  constructor(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, width: number, height: number, opts: PostOptions) {
    this.camera = camera;
    renderer.toneMappingExposure = LOOK.exposure;
    this.composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType });
    this.composer.addPass(new RenderPass(scene, camera));
    if (opts.ao) {
      const ao = new N8AOPostPass(scene, camera, width, height);
      Object.assign(ao.configuration, { aoRadius: 1.1, distanceFalloff: 0.6, intensity: 2.6, aoSamples: opts.aoSamples, denoiseSamples: opts.aoHalf ? 4 : 6, denoiseRadius: 10, halfRes: opts.aoHalf, depthAwareUpsampling: true, gammaCorrection: false });
      // Its search for transparent things would draw dust and glass two more times.
      ao.configuration.transparencyAware = true;
      ao.configuration.transparencyAware = false;
      this.composer.addPass(ao);
    }
    const hdr: Effect[] = [];
    if (opts.motionBlur > 0) { this.blur = new MotionBlur(opts.motionBlur); hdr.push(this.blur); }
    if (opts.bloom) hdr.push(new BloomEffect({ mipmapBlur: true, luminanceThreshold: 3.2, luminanceSmoothing: 1.2, intensity: 0.34, radius: 0.72 }));
    // One pass for all of it: every further pass over the whole picture costs time.
    this.composer.addPass(new EffectPass(camera, ...hdr, new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }), new Grade()));
    this.composer.addPass(new EffectPass(camera, new SMAAEffect({ preset: opts.smaa })));
    this.composer.setSize(width, height);
  }

  /** `shutter` = share of the frame the shutter is open, scaled to 60 fps. */
  render(cars: CarView[], shutter: number): void {
    this.camera.updateMatrixWorld();
    this.now.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    if (this.blur) {
      const u = this.blur.uniforms;
      const back = u.get('uBack')!.value as Matrix4[];
      if (this.first) this.prev.copy(this.now);
      this.inverse.copy(this.now).invert();
      back[0]!.multiplyMatrices(this.prev, this.inverse);
      for (const c of cars) {
        if (this.first) c.before.copy(c.root.matrixWorld);
        // From the picture into the car, and out again where the car was.
        this.step.copy(c.root.matrixWorld).invert().multiply(this.inverse).premultiply(c.before);
        back[c.index + 1]!.multiplyMatrices(this.prev, this.step);
      }
      u.get('uAmount')!.value = shutter;
    }
    this.composer.render();
    this.remember(cars);
  }

  /** Stores the pose of this frame as "one frame ago" for the next one. */
  remember(cars: CarView[]): void {
    this.camera.updateMatrixWorld();
    this.prev.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    for (const c of cars) c.before.copy(c.root.matrixWorld);
    this.first = false;
  }

  /** After a camera cut there is no motion to blur. */
  cut(): void {
    this.first = true;
  }

  setSize(w: number, h: number): void {
    this.composer.setSize(w, h, false);
  }

  dispose(): void {
    this.composer.dispose();
  }
}
