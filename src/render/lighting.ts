// Sun with cascaded shadows, sky, reflections and the haze between them.

import {
  BackSide, Color, DataTexture, EquirectangularReflectionMapping, Frustum, LinearFilter, Mesh, PMREMGenerator, RepeatWrapping, ShaderChunk, ShaderMaterial,
  SphereGeometry, SRGBColorSpace, Texture, Vector3, type Material, type PerspectiveCamera, type Scene, type WebGLProgramParametersWithUniforms, type WebGLRenderer,
} from 'three';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import { LOOK, skyShift, sunDirection, type SkyInfo } from './look.ts';

const f = (n: number): string => n.toFixed(5);
const vec = (v: Vector3 | Color): string => (v instanceof Color ? `vec3(${f(v.r)},${f(v.g)},${f(v.b)})` : `vec3(${f(v.x)},${f(v.y)},${f(v.z)})`);

export interface ShaderPatch {
  key: string;
  apply: (shader: WebGLProgramParametersWithUniforms) => void;
}

/** Way of the light from the top of the tallest tree to the ground: nothing further off throws a shadow into the picture. */
const SHADOW_REACH = 72;

/** One shadow map. Tier 0 is the ground around the lens, tier 2 the distance. */
export interface ShadowView { tier: number; frustum: Frustum }

export class Lighting {
  readonly shadows: ShadowView[] = [];
  readonly sun: Vector3;
  readonly csm: CSM;
  readonly sunColor: Color;
  readonly sky: Mesh;
  /** 1 = nothing but sky down to the horizon: the hills of the photograph give way to clouds. */
  readonly open = { value: 0 };
  private lastFov = 0;
  private lastAspect = 0;

  constructor(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, info: SkyInfo, skyImage: Texture, env: DataTexture, shadowSize: number, cascades: number) {
    this.sun = sunDirection(info);
    const [r, g, b] = info.sunIrradiance;
    this.sunColor = new Color(r, g, b).multiplyScalar(LOOK.sunBoost);
    installHaze(this.sun);

    const strength = Math.max(this.sunColor.r, this.sunColor.g, this.sunColor.b);
    this.csm = new CSM({
      camera, parent: scene, cascades, maxFar: LOOK.shadowFar, mode: 'custom',
      // Tight first cascade: the shadow under the car decides whether it stands on the ground.
      customSplitsCallback: (n: number, _near: number, _far: number, out: number[]) => out.push(...(n === 3 ? [0.085, 0.32, 1] : [0.18, 1])),
      shadowMapSize: shadowSize, lightDirection: this.sun.clone().negate(), lightIntensity: strength, lightNear: 1, lightFar: 420, lightMargin: SHADOW_REACH,
    });
    this.csm.fade = true;
    oneSun();
    this.csm.lights.forEach((l, i) => {
      l.color.copy(this.sunColor).multiplyScalar(1 / strength);
      l.shadow.normalBias = [0.02, 0.05, 0.14][i] ?? 0.1;
      l.shadow.radius = [2.2, 1.6, 1.2][i] ?? 1;
      // Every map has its own layer, so each distance can use its own, simpler casters.
      const tier = i + 3 - cascades;
      l.shadow.camera.layers.set(1 + tier);
      this.shadows.push({ tier, frustum: l.shadow.getFrustum() });
    });

    const shift = skyShift(info);
    scene.environment = this.buildEnvironment(renderer, env, shift);
    scene.environmentIntensity = LOOK.skyBoost;

    skyImage.wrapS = RepeatWrapping;
    skyImage.minFilter = LinearFilter;
    skyImage.generateMipmaps = false;
    skyImage.colorSpace = 'srgb-linear';
    this.sky = new Mesh(new SphereGeometry(900, 48, 24), new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false,
      uniforms: { tSky: { value: skyImage }, uOpen: this.open },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w * 0.99999; }',
      fragmentShader: /* glsl */`
        uniform sampler2D tSky; uniform float uOpen; varying vec3 vDir;
        ${HAZE}
        // u in the photograph, up = degrees above the horizon.
        vec3 photo(float u, float up) { return pow(textureLod(tSky, vec2(u, 1.0 - min((90.0 - up) / 180.0 / ${f(info.rowsFromZenith)}, 0.999)), 0.0).rgb, vec3(2.2)); }
        /** The clouds of the photograph alone, moved somewhere else: what they are brighter or darker than the clear sky beside them. */
        vec3 clouds(float at, float up) {
          float k = fract(at), u = 0.335 + 0.165 * k;
          vec3 clear = mix(photo(0.322, up), photo(0.512, up), k);
          float thick = max(dot(photo(u, up) - 0.96 * clear, vec3(0.3, 0.5, 0.2)), 0.0);
          return thick * vec3(1.12, 1.0, 0.92) * smoothstep(0.0, 0.10, k) * (1.0 - smoothstep(0.86, 1.0, k)) * smoothstep(3.6, 5.0, up) * (1.0 - smoothstep(19.0, 22.0, up));
        }
        void main(){
          vec3 d = normalize(vDir);
          float u = atan(d.z, d.x) / 6.28318530718 + 0.5 - ${f(shift)};
          float v = acos(clamp(d.y, -1.0, 1.0)) / 3.14159265359 / ${f(info.rowsFromZenith)};
          // Explicit gradients: atan jumps at the seam.
          vec3 c = pow(texture2D(tSky, vec2(u, 1.0 - min(v, 0.999))).rgb, vec3(2.2)) * ${f(info.range)};
          if (uOpen > 0.5) {
            float w = fract(u), up = degrees(asin(clamp(d.y, 0.0, 1.0)));
            // Land in the photograph reaches up to here.
            float hills = max(1.0 - smoothstep(0.30, 0.335, w), smoothstep(0.69, 0.76, w));
            float land = mix(3.2 + 3.0 * smoothstep(0.30, 0.33, w) * (1.0 - smoothstep(0.40, 0.47, w)), 15.5, hills);
            vec3 sky = photo(w, up < 2.0 * land ? land + up * up / (4.0 * land) : up);
            float round = w > 0.5 ? w - 1.0 : w; // the photograph ends in the middle of the hills
            sky += hills * (1.25 * clouds(round * 2.6 + 0.18, up * 0.92 + 1.2) + 1.0 * clouds(0.4 - round * 4.7, up * 1.75 + 1.0) * (1.0 - smoothstep(8.0, 10.5, up)));
            c = max(sky, vec3(0.0)) * ${f(info.range)};
          }
          float s = dot(d, ${vec(this.sun)});
          c += ${vec(this.sunColor)} * 22.0 * smoothstep(0.99986, 0.99993, s);
          float low = exp(-max(d.y, 0.0) * 15.0);
          c = mix(c, hazeColor(d), low * 0.5);
          gl_FragColor = vec4(c, 1.0);
        }`,
    }));
    this.sky.frustumCulled = false;
    this.sky.renderOrder = 50; // last of the opaque things: only the pixels that stay free
    scene.add(this.sky);
    scene.fog = null;
  }

  private buildEnvironment(renderer: WebGLRenderer, env: DataTexture, shift: number): Texture {
    // Turn the pixels, so no rotation convention can go wrong.
    const { width: w, height: h, data } = env.image as { width: number; height: number; data: Uint16Array };
    const turned = new Uint16Array(data.length);
    const by = Math.round(shift * w);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const from = (y * w + x) * 4;
      const to = (y * w + ((((x + by) % w) + w) % w)) * 4;
      for (let k = 0; k < 4; k++) turned[to + k] = data[from + k]!;
    }
    env.image = { width: w, height: h, data: turned } as unknown as typeof env.image;
    env.mapping = EquirectangularReflectionMapping;
    env.needsUpdate = true;
    const pmrem = new PMREMGenerator(renderer);
    const target = pmrem.fromEquirectangular(env);
    pmrem.dispose();
    env.dispose();
    return target.texture;
  }

  /** Every lit material has to pass through here, or it gets no shadows. */
  /** `shade` = how much of `LOOK.shadeFill` it gets: more for black things, less for the ground they stand on. */
  setup<T extends Material>(material: T, patch?: ShaderPatch, shade = 1): T {
    this.csm.setupMaterial(material);
    const base = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      base.call(material, shader, renderer);
      addHaze(shader, shade);
      patch?.apply(shader);
    };
    material.customProgramCacheKey = () => `${patch?.key ?? 'plain'}-${shade}`;
    return material;
  }

  update(camera: PerspectiveCamera): void {
    if (Math.abs(camera.fov - this.lastFov) > 0.05 || Math.abs(camera.aspect - this.lastAspect) > 1e-4) {
      this.lastFov = camera.fov;
      this.lastAspect = camera.aspect;
      this.csm.updateFrustums();
      for (const l of this.csm.lights) {
        // Only as deep as needed: fewer casters and finer steps of depth.
        const c = l.shadow.camera;
        c.far = SHADOW_REACH + (c.right - c.left) * 1.05 + 4;
        c.updateProjectionMatrix();
        l.shadow.bias = -0.05 / c.far;
      }
    }
    camera.updateMatrixWorld();
    this.csm.update();
    for (const l of this.csm.lights) {
      l.updateMatrixWorld();
      l.target.updateMatrixWorld();
      l.shadow.updateMatrices(l);
    }
    this.sky.position.setFromMatrixPosition(camera.matrixWorld);
  }
}

/**
 * All cascades belong to one sun. The original computes its light once per
 * cascade and blends the results; this computes the shadow per cascade and the
 * light once. Same picture, a third of the code in every shader.
 */
function oneSun(): void {
  const chunk = ShaderChunk.lights_fragment_begin;
  if (chunk.includes('sunShadow')) return;
  const from = chunk.indexOf('#pragma unroll_loop_start', chunk.indexOf('float csmy;'));
  const to = chunk.indexOf('#pragma unroll_loop_end', from);
  if (from < 0 || to < 0) throw new Error('the cascade shader has changed');
  ShaderChunk.lights_fragment_begin = `${chunk.slice(0, from)}
    float sunShadow = 1.0;
    float part;
    bool shaded = false;
    #pragma unroll_loop_start
    for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
      cascade = CSM_cascades[ i ];
      cascadeCenter = ( cascade.x + cascade.y ) / 2.0;
      closestEdge = linearDepth < cascadeCenter ? cascade.x : cascade.y;
      margin = 0.25 * closestEdge * closestEdge;
      csmx = cascade.x - margin / 2.0;
      csmy = cascade.y + margin / 2.0;
      if ( receiveShadow && linearDepth >= csmx && linearDepth < csmy ) {
        directionalLightShadow = directionalLightShadows[ i ];
        part = getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] );
        if ( UNROLLED_LOOP_INDEX == CSM_CASCADES - 1 && linearDepth > cascadeCenter ) part = mix( 1.0, part, clamp( ( csmy - linearDepth ) / max( margin, 1e-5 ), 0.0, 1.0 ) );
        sunShadow = shaded ? mix( sunShadow, part, clamp( ( linearDepth - csmx ) / max( margin, 1e-5 ), 0.0, 1.0 ) ) : part;
        shaded = true;
      }
    }
    #pragma unroll_loop_end
    getDirectionalLightInfo( directionalLights[ 0 ], directLight );
    directLight.color *= sunShadow;
    RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    ${chunk.slice(to + '#pragma unroll_loop_end'.length)}`;
}

// ---- Haze: distance fog that glows around the sun. It replaces three's fog
// in every material, so ground, trees, car and dust sink into the same air.

let HAZE = '';

function installHaze(sun: Vector3): void {
  HAZE = /* glsl */`
    vec3 hazeColor(vec3 dir) {
      float s = max(dot(dir, ${vec(sun)}), 0.0);
      float glow = 0.16 * pow(s, 2.0) + 0.42 * pow(s, 9.0) + 0.55 * pow(s, 48.0);
      return ${vec(LOOK.fogColor)} * 0.62 + ${vec(LOOK.fogSunColor)} * glow;
    }
    float hazeAmount(float dist) { return 1.0 - exp(-dist * ${f(LOOK.fogDensity)} - dist * dist * 0.0000035); }
  `;
}

export const hazeGlsl = (): string => HAZE;

function addHaze(shader: WebGLProgramParametersWithUniforms, shade: number): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vHaze;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvHaze = transpose(mat3(viewMatrix)) * mvPosition.xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vHaze;\n${HAZE}`)
    .replace('#include <aomap_fragment>', /* glsl */`
    { // No shade out of doors is black. Only where the sun does not reach, so the picture keeps its contrast.
      vec3 fa = max(diffuseColor.rgb, vec3(0.02));
      float lit = dot(reflectedLight.directDiffuse / fa, vec3(0.33));
      reflectedLight.indirectDiffuse += fa * ${vec(LOOK.shadeFill)} * ${f(shade)} * (1.0 - smoothstep(0.05, 0.9, lit)); }
    #include <aomap_fragment>`)
    .replace('#include <opaque_fragment>', /* glsl */`#include <opaque_fragment>
    { float hd = length(vHaze); 
      /* The mirrored sun overflows half floats, and one broken pixel would spread through the bloom. */
      vec3 hc = gl_FragColor.rgb;
      hc = vec3(hc.r > 0.0 ? min(hc.r, 120.0) : 0.0, hc.g > 0.0 ? min(hc.g, 120.0) : 0.0, hc.b > 0.0 ? min(hc.b, 120.0) : 0.0);
      gl_FragColor.rgb = mix(hc, hazeColor(vHaze / hd), hazeAmount(hd)); }`);
}

export function useSrgb(t: Texture): Texture {
  t.colorSpace = SRGBColorSpace;
  return t;
}
