// All cars of a race. Every car is an instance of one of two models, so eight
// cars cost about as many draw calls as two: body, wheels, glass and shadows,
// each in up to three levels of detail. Colour and surface of the parts are
// stored in the corners of the mesh (tools/build-cars.mjs), the paint comes
// from one array texture.

import {
  BoxGeometry, BufferAttribute, CanvasTexture, CapsuleGeometry, Color, CustomBlending, CylinderGeometry, DoubleSide, DynamicDrawUsage, Euler, Group, InstancedBufferAttribute, InstancedMesh, LatheGeometry,
  Matrix4, Mesh, MeshDepthMaterial, MeshPhysicalMaterial, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Quaternion, ShaderMaterial, Sphere, SphereGeometry, SrcAlphaFactor, SRGBColorSpace, TorusGeometry, Vector2, Vector3, Vector4, ZeroFactor,
  type BufferGeometry, type Frustum, type Material, type PerspectiveCamera, type Texture, type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CarState, Damage } from '../sim/car.ts';
import { CARS, CAR_IDS, type CarId, type CarSpec } from '../cars/index.ts';
import type { Track } from '../sim/track.ts';
import { castIn } from './field.ts';
import { LAYER, Paints } from './livery.ts';
import type { Lighting, ShaderPatch, ShadowView } from './lighting.ts';
import { LOOK } from './look.ts';
import { plain } from './plants.ts';

/** What a part is made of. The shader reads the number. */
const KIND = { trim: 0, paint: 1, inside: 2, brake: 3, lamp: 4, tyre: 5, driver: 6, still: 7 } as const;
type Kind = keyof typeof KIND;
interface Finish { color: number; rough: number; metal?: number; kind?: Kind }

const TRIM: Finish = { color: 0x0c0d0e, rough: 0.62 };

/** Leaves the alpha channel alone: it holds the number of the car for the motion blur. */
export function keepId(m: Material): void {
  m.blending = CustomBlending;
  m.blendSrc = SrcAlphaFactor;
  m.blendDst = OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = ZeroFactor;
  m.blendDstAlpha = OneFactor;
}

/** Name and index range of each part of a merged mesh, for the free-view check. */
export interface Parts { geometry: BufferGeometry; matrix: Matrix4; names: { name: string; start: number; count: number }[] }

function finish(g: BufferGeometry, f: Finish): BufferGeometry {
  const n = g.getAttribute('position').count;
  const color = new Float32Array(n * 3);
  const surf = new Float32Array(n * 3);
  const c = new Color(f.color);
  for (let i = 0; i < n; i++) { c.toArray(color, i * 3); surf.set([f.rough, f.metal ?? 0, KIND[f.kind ?? 'trim']], i * 3); }
  g.setAttribute('aTint', new BufferAttribute(color, 3));
  g.setAttribute('aSurf', new BufferAttribute(surf, 3));
  g.deleteAttribute('uv');
  if (!g.index) g.setIndex(Array.from({ length: n }, (_, i) => i));
  return g;
}

/** A mesh of the file with the look its corners carry. */
function take(gltf: GLTF, name: string): BufferGeometry {
  const from = gltf.scene.getObjectByName(name) as Mesh | undefined;
  if (!from?.isMesh) throw new Error(`car part missing: ${name}`);
  from.updateMatrix();
  const src = from.geometry;
  const g = plain(src).applyMatrix4(from.matrix);
  const n = src.getAttribute('position').count;
  const color = src.getAttribute('color'), surf = src.getAttribute('_surf');
  const tint = new Float32Array(n * 3), look = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) tint[i * 3 + k] = color.getComponent(i, k) ** 2;
    look.set([surf.getX(i), surf.getY(i), Math.round(surf.getZ(i) * 8)], i * 3);
  }
  g.setAttribute('aTint', new BufferAttribute(tint, 3));
  g.setAttribute('aSurf', new BufferAttribute(look, 3));
  g.deleteAttribute('uv');
  return g;
}

/** Per car: where it is, what it does, and where its cameras sit. */
export class CarView {
  readonly root = new Group();
  readonly wheels: Matrix4[] = [0, 1, 2, 3].map(() => new Matrix4());
  readonly spin = [0, 0, 0, 0];
  readonly blur = [0, 0, 0, 0];
  /** Seats of the cameras, checked by `npm run check:view`. */
  readonly mounts: { hood: Vector3; cockpit: Vector3 };
  readonly index: number;
  dirt = 0.62;
  braking = false;
  steer = 0;
  state: CarState | null = null;
  /** Dents: front, rear, left, right. */
  readonly hurt = [0, 0, 0, 0];
  /** Taken off the track. */
  gone = false;
  readonly contact = new Matrix4();
  contactDark = 0;
  /** Where the car was one frame ago, for the motion blur. */
  readonly before = new Matrix4();
  spec: CarSpec;

  constructor(index: number, spec: CarSpec) {
    this.index = index;
    this.spec = spec;
    this.mounts = { hood: new Vector3(...spec.cameras.hood), cockpit: new Vector3(...spec.cameras.cockpit) };
    this.root.matrixAutoUpdate = false;
  }

  /** Another model for the same driver and paint. */
  become(spec: CarSpec): void {
    this.spec = spec;
    this.mounts.hood.set(...spec.cameras.hood);
    this.mounts.cockpit.set(...spec.cameras.cockpit);
  }

  /** `state` is already interpolated. */
  update(state: CarState, hardPointY: number, track: Track, damage: Damage): void {
    this.hurt[0] = damage.front; this.hurt[1] = damage.rear; this.hurt[2] = damage.left; this.hurt[3] = damage.right;
    this.state = state;
    const { position: at, rotation: turn } = state;
    const root = this.root;
    root.position.set(at.x, at.y, at.z);
    root.quaternion.set(turn.x, turn.y, turn.z, turn.w);
    root.updateMatrix();
    root.matrixWorld.copy(root.matrix);
    up.set(0, 1, 0).applyQuaternion(root.quaternion);
    for (let i = 0; i < 4; i++) {
      const w = state.wheels[i]!;
      const x = (i % 2 === 0 ? 1 : -1) * this.spec.halfTrack;
      const z = i < 2 ? this.spec.frontZ : this.spec.rearZ;
      let y = hardPointY - w.suspension;
      if (w.contact) {
        // Stand the tyre on the drawn ground: into the ruts, onto the ripples.
        p.set(x, y, z).applyMatrix4(root.matrixWorld);
        y += Math.max(-0.05, Math.min(0.03, track.detail(p.x, p.z, track.locate(p.x, p.z)))) * up.y;
      }
      // A flat tyre: the rim sinks towards the ground.
      if (damage.tyres[i]! > 0) y -= 0.05;
      const left = i % 2 === 0;
      this.wheels[i]!.makeRotationY(w.steer + (left ? 0 : Math.PI)).setPosition(x, y, z).premultiply(root.matrixWorld);
      this.spin[i] = left ? w.spin : -w.spin;
      this.blur[i] = Math.min(1, Math.max(0, (Math.abs(w.omega) - 14) / 40));
    }
    this.steer = state.steer;
    this.braking = state.brake > 0.05 || state.handbrake;

    // Contact shadow lies on the ground, not on the car.
    const g = track.height(at.x, at.z);
    const e = 1.2;
    n.set(track.height(at.x - e, at.z) - track.height(at.x + e, at.z), 2 * e, track.height(at.x, at.z - e) - track.height(at.x, at.z + e)).normalize();
    fwd.set(0, 0, 1).applyQuaternion(root.quaternion);
    fwd.addScaledVector(n, -fwd.dot(n)).normalize();
    side.crossVectors(fwd, n);
    this.contact.makeBasis(side, fwd, n).setPosition(at.x, g + 0.035, at.z);
    this.contactDark = 0.8 * Math.exp(-Math.max(0, at.y - g - 0.05) * 3.2);
  }
}
const p = new Vector3(), up = new Vector3(), n = new Vector3(), fwd = new Vector3(), side = new Vector3();

/** One instanced mesh; `state` carries four numbers per instance into the shader. */
class Batch {
  readonly mesh: InstancedMesh;
  private readonly state: InstancedBufferAttribute;
  private readonly hurt: InstancedBufferAttribute;

  constructor(name: string, geometry: BufferGeometry, material: Material, capacity: number) {
    const g = geometry.clone();
    this.state = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute('aState', this.state);
    this.hurt = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute('aHurt', this.hurt);
    this.mesh = new InstancedMesh(g, material, capacity);
    this.mesh.name = name;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
  }

  begin(): void { this.mesh.count = 0; }

  add(m: Matrix4, a = 0, b = 0, c = 0, d = 0, hurt: readonly number[] = WHOLE): void {
    const i = this.mesh.count++;
    m.toArray(this.mesh.instanceMatrix.array, i * 16);
    this.state.setXYZW(i, a, b, c, d);
    this.hurt.setXYZW(i, hurt[0]!, hurt[1]!, hurt[2]!, hurt[3]!);
  }

  end(): void {
    this.mesh.visible = this.mesh.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.state.needsUpdate = true;
    this.hurt.needsUpdate = true;
  }
}

const WHOLE = [0, 0, 0, 0] as const;

/** Pushes the sheet metal in: h = front, rear, left, right. The windows stay. */
const crumpleGlsl = /* glsl */`
  attribute vec4 aHurt; uniform vec4 uBody;
  float dent;
  vec3 crumple(vec3 p, vec4 h) {
    float n = sin(p.x * 9.0 + p.y * 7.0) * 0.55 + sin(p.y * 17.0 - p.x * 5.0 + p.z * 6.0) * 0.45;
    float front = h.x * smoothstep(uBody.x - 0.85, uBody.x, p.z);
    float rear = h.y * (1.0 - smoothstep(uBody.y, uBody.y + 0.8, p.z));
    float low = (1.0 - smoothstep(uBody.w - 0.16, uBody.w, p.y)) * (1.0 - smoothstep(0.6, 1.2, abs(p.z + 0.05)));
    float left = h.z * low * smoothstep(0.6, 0.78, p.x), right = h.w * low * smoothstep(0.6, 0.78, -p.x);
    dent = max(max(front, rear), max(left, right));
    p.z += rear * (0.2 + 0.11 * n) - front * (0.26 + 0.13 * n);
    p.y -= (front + rear) * 0.06 * (1.0 + n);
    p.x += (right - left) * (0.08 + 0.05 * n) + (front - rear) * 0.05 * n;
    return p;
  }`;

const dirtGlsl = /* glsl */`
  float dirtMask(vec3 p, float amount) {
    vec2 a = p.zy * 0.55 + p.x * 0.13;
    float n = texture2D(tNoise, a * 0.11).r * 0.5 + texture2D(tNoise, a * 0.33).g * 0.3 + texture2D(tNoise, a * 1.3).b * 0.2;
    float low = 1.0 - smoothstep(0.12, 0.78, p.y);
    // Wheels throw the dirt at the sills behind them and at the tail.
    float front = exp(-pow((p.z - uAxle.x + 0.62) / 0.5, 2.0));
    float rear = 1.0 - smoothstep(uBody.y, uBody.y + 0.75, p.z);
    float m = low * 0.85 + front * low * 0.7 + rear * 0.55 + 0.10;
    return smoothstep(0.42, 0.98, m * amount * 1.25 + (n - 0.5) * 0.85) ;
  }`;

/** Body: aState = car, brake light, dirt, camera inside. Wheel: car, spin angle, dirt, 0. */
function carPatch(noise: Texture, livery: Texture, wheel: boolean, spec: CarSpec): ShaderPatch {
  const px = (v: number): string => (v / LAYER.height).toFixed(5);
  return {
    key: wheel ? 'fleet-wheel' : 'fleet-body',
    apply(shader) {
      Object.assign(shader.uniforms, { tNoise: { value: noise }, tLivery: { value: livery }, uDust: { value: LOOK.dustColor }, uFill: { value: LOOK.carFill }, uBody: { value: new Vector4(...spec.body) }, uAxle: { value: new Vector2(spec.frontZ, spec.rearZ) } });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', /* glsl */`#include <common>
          attribute vec4 aState; attribute vec3 aTint; attribute vec3 aSurf;
          varying vec3 vCar; varying vec3 vCarN; varying vec3 vTint; varying vec3 vSurf; varying vec4 vState; varying float vDent;\n${wheel ? '' : crumpleGlsl}`)
        .replace('#include <beginnormal_vertex>', /* glsl */`#include <beginnormal_vertex>
          ${wheel ? /* glsl */`float turnBy = aSurf.z == 7.0 ? 0.0 : aState.y;
          mat2 spin = mat2(cos(turnBy), sin(turnBy), -sin(turnBy), cos(turnBy));
          objectNormal.yz = spin * objectNormal.yz;` : ''}`)
        .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
          vCar = position; vCarN = normal; vTint = aTint; vSurf = aSurf; vState = aState; vDent = 0.0;
          ${wheel ? 'transformed.yz = spin * transformed.yz;' : '// The onboard camera sits where the driver has the head.\nif (aSurf.z == 6.0 && aState.w > 0.5) transformed = vec3(0.0); else if (aSurf.z != 2.0 && aSurf.z != 6.0) { transformed = crumple(transformed, aHurt); vDent = dent; }'}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vCar; varying vec3 vCarN; varying vec3 vTint; varying vec3 vSurf; varying vec4 vState; varying float vDent;
          uniform sampler2D tNoise; uniform mediump sampler2DArray tLivery; uniform vec3 uDust; uniform vec3 uFill; uniform vec4 uBody; uniform vec2 uAxle; float gDirt; float gPaint;\n${dirtGlsl}`)
        .replace('#include <map_fragment>', /* glsl */`
          diffuseColor.rgb = vTint;
          gPaint = 0.0;
          ${wheel ? '' : /* glsl */`if (vSurf.z > 0.5 && vSurf.z < 1.5) {
            // Livery projected from the side and from above. Both sides read forwards.
            gPaint = 1.0;
            float along = clamp(0.5 + (vCar.z - (uBody.x + uBody.y) * 0.5) / ((uBody.x - uBody.y) * 1.04), 0.002, 0.998);
            float high = clamp((vCar.y - 0.08) / 1.3, 0.004, 0.996);
            float over = clamp(0.5 - vCar.x / (uBody.z * 2.15), 0.004, 0.996);
            float layer = floor(vState.x + 0.5);
            vec3 cs = vCarN.x < 0.0 ? texture(tLivery, vec3(along, (1.0 - high) * ${px(LAYER.side)}, layer)).rgb : texture(tLivery, vec3(1.0 - along, ${px(LAYER.side)} + (1.0 - high) * ${px(LAYER.side)}, layer)).rgb;
            vec3 ct = texture(tLivery, vec3(along, ${px(LAYER.side * 2)} + over * ${px(LAYER.top)}, layer)).rgb;
            diffuseColor.rgb = mix(ct, cs, smoothstep(0.42, 0.52, abs(vCarN.x)));
          }`}
          // Where the metal gave way the paint is scraped down to primer and steel.
          float scrape = vDent <= 0.01 ? 0.0 : smoothstep(0.5, 0.62, texture2D(tNoise, vCar.zy * vec2(0.05, 0.34) + vCar.x * 0.21).r * 0.55 + texture2D(tNoise, vCar.zy * vec2(0.21, 1.1)).g * 0.3 + vDent * 0.42) * min(1.0, vDent * 2.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.11, 0.105, 0.10), scrape * 0.85 * gPaint);
          gPaint *= 1.0 - scrape;
          gDirt = vSurf.z > 1.5 && vSurf.z < 4.5 || vSurf.z == 6.0 ? 0.0 : dirtMask(vCar, vState.z);
          diffuseColor.rgb = mix(diffuseColor.rgb, uDust * 0.62, gDirt * mix(0.6, 0.86, gPaint));`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(vSurf.x, 0.92, gDirt);')
        .replace('#include <metalnessmap_fragment>', wheel ? 'float metalnessFactor = vSurf.z > 4.5 && vSurf.z < 5.5 ? 0.0 : vSurf.y * (1.0 - gDirt);' : 'float metalnessFactor = vSurf.y * (1.0 - gDirt);')
        .replace('#include <emissivemap_fragment>', /* glsl */`
          ${wheel ? '' : `if (vSurf.z > 2.5 && vSurf.z < 3.5) totalEmissiveRadiance = vTint * mix(0.5, 9.0, vState.y);
          if (vSurf.z > 3.5 && vSurf.z < 4.5) totalEmissiveRadiance = vTint * 7.0;
          // Light that bounces around in the cabin and that no shadow map knows.
          if (vSurf.z > 1.5 && vSurf.z < 2.5) totalEmissiveRadiance = vTint * vState.w * (0.35 + 0.5 * clamp(vCarN.y, 0.0, 1.0));`}`)
        .replace('#include <normal_fragment_begin>', wheel ? '#include <normal_fragment_begin>' : '#include <normal_fragment_begin>\nif (vDent > 0.02) { vec3 flatN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); if (dot(flatN, normal) < 0.0) flatN = -flatN; normal = normalize(mix(normal, flatN, min(0.8, vDent * 1.6))); }')
        .replace('#include <normal_fragment_maps>', wheel ? /* glsl */`
          if (vSurf.z > 4.5 && vSurf.z < 5.5) {
            // Tread blocks: three rows around the tyre, shoulders in between.
            // Rubber carries its own measures: aSurf.x across, aSurf.y along the radius.
            float r = vSurf.y;
            float round = atan(vCar.y, vCar.z) * 5.0929582; // 32 blocks
            float row = abs(vSurf.x);
            float shift = row < 0.36 ? 0.5 : 0.0;
            float cut = smoothstep(0.02, 0.09, abs(fract(round + shift) - 0.5) - 0.0) ;
            float gap = 1.0 - smoothstep(0.03, 0.06, abs(row - 0.36));
            float groove = max(1.0 - cut, gap) * smoothstep(0.90, 0.955, r) * (1.0 - smoothstep(6.0, 16.0, length(vViewPosition)));
            diffuseColor.rgb *= 1.0 - 0.75 * groove;
            roughnessFactor = 0.96;
          }` : '')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= gPaint * (1.0 - gDirt);\n#endif')
        .replace('#include <aomap_fragment>', /* glsl */`#include <aomap_fragment>
          {
            // Against the sun and under a gantry the near side would be black: the bright ground lights it.
            // Brighter towards the lens and from below, so edges and wheel arches keep their depth.
            vec3 albedo = max(diffuseColor.rgb, vec3(0.012));
            float lit = dot(reflectedLight.directDiffuse / albedo, vec3(0.33));
            float up = (transpose(mat3(viewMatrix)) * normal).y;
            float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
            reflectedLight.indirectDiffuse += albedo * uFill * (0.25 + 0.75 * facing * facing) * (0.85 - 0.25 * up) * (1.0 - 0.85 * smoothstep(0.1, 1.2, lit));
          }`)
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = floor(vState.x + 1.5) / 16.0;');
    },
  };
}

const TO: [number, number] = [0.13, 0.042];
const DEG = Math.PI / 180;

/** Everything drawn for the cars of one model. */
class Model {
  readonly spec: CarSpec;
  readonly bodies: Batch[];
  /** Per level: front and rear wheels differ only where one can see it. */
  readonly wheels: [Batch, Batch][];
  readonly glass: Batch[];
  readonly discs: Batch;
  readonly castBodies: Batch[];
  readonly castWheels: Batch[];
  readonly steering: Batch;
  readonly ghost: Batch;
  readonly parts: Parts[];
  readonly seat = new Matrix4();
  readonly batches: Batch[];

  constructor(gltf: GLTF, spec: CarSpec, count: number, lighting: Lighting, noise: Texture, livery: Texture, shared: { pane: Material; spinning: Material; veil: Material }) {
    this.spec = spec;
    const material = (wheel: boolean): MeshPhysicalMaterial => lighting.setup(new MeshPhysicalMaterial({ color: 0xffffff, roughness: 1, metalness: 1, emissive: 0x000000, clearcoat: wheel ? 0 : 1, clearcoatRoughness: 0.035, side: DoubleSide }), carPatch(noise, livery, wheel, spec));
    const body = material(false);
    const wheel = material(true);
    const id = spec.id;

    // ---- Bodies.
    const near = merge([{ name: 'body', g: take(gltf, 'body') }, ...rallyParts(spec, 2)]);
    const middle = merge([{ name: 'body', g: take(gltf, 'body_l1') }, ...rallyParts(spec, 1)]).geometry;
    const far = merge([{ name: 'body', g: take(gltf, 'body_l2') }, ...rallyParts(spec, 0)]).geometry;
    this.bodies = [near.geometry, middle, far].map((g, i) => new Batch(`${id} body ${i}`, g, body, count));
    this.glass = ['glass', 'glass_l1'].map((from, i) => new Batch(`${id} glass ${i}`, take(gltf, from), shared.pane, count));
    for (const g of this.glass) g.mesh.renderOrder = 5;

    // ---- Wheels: the left one, turned around for the right side.
    const rubber: Finish = { color: 0x191611, rough: 0.96, kind: 'tyre' };
    const tyre = (sides: number): BufferGeometry => {
      const g = finish(gravelTyre(spec.wheelRadius, spec.wheelWidth, spec.rimRadius, sides), rubber);
      const pos = g.getAttribute('position'), surf = g.getAttribute('aSurf');
      for (let i = 0; i < pos.count; i++) surf.setXY(i, pos.getX(i) / (spec.wheelWidth / 2), Math.hypot(pos.getY(i), pos.getZ(i)) / spec.wheelRadius);
      return g;
    };
    const round = (from: string, sides: number): BufferGeometry => mergeGeometries([take(gltf, from), tyre(sides)])!;
    this.wheels = [['', 48], ['_l1', 20], ['_l2', 10]].map(([level, sides], i) => ['front', 'rear'].map((axle) => new Batch(`${id} ${axle} wheels ${i}`, round(`wheel_${axle}${level}`, sides as number), wheel, count * 2)) as [Batch, Batch]);
    this.discs = new Batch(`${id} discs`, new PlaneGeometry(spec.rimRadius * 2, spec.rimRadius * 2, 1, 1).rotateY(Math.PI / 2).translate(spec.wheelWidth * 0.5 + 0.022, 0, 0), shared.spinning, count * 4);
    this.discs.mesh.renderOrder = 4;

    // ---- Shadows. A little smaller than the car, or the coarse mesh would
    // throw spots on the fine one.
    const shrink = (g: BufferGeometry, by: number): BufferGeometry => {
      const out = g.clone();
      const pos = out.getAttribute('position');
      const nor = out.getAttribute('normal');
      for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) - nor.getX(i) * by, pos.getY(i) - nor.getY(i) * by, pos.getZ(i) - nor.getZ(i) * by);
      return out;
    };
    const plug = finish(new CylinderGeometry(spec.wheelRadius * 0.98, spec.wheelRadius * 0.98, spec.wheelWidth * 0.94, 18).rotateZ(Math.PI / 2), rubber);
    this.castBodies = [shrink(middle, 0.014), far, far].map((g, i) => new Batch(`${id} body shadow ${i}`, g, body, count));
    this.castWheels = [0, 1, 2].map((i) => new Batch(`${id} wheel shadow ${i}`, plug, wheel, count * 4));
    [this.castBodies, this.castWheels].forEach((l) => l.forEach((b, tier) => castIn(b.mesh, [tier], false)));
    // The shadow gets the same dents, or a pushed-in nose would lie in its own shade.
    const dented = new MeshDepthMaterial();
    dented.onBeforeCompile = (shader) => {
      shader.uniforms.uBody = { value: new Vector4(...spec.body) };
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${crumpleGlsl}`).replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = crumple(transformed, aHurt);');
    };
    for (const b of this.castBodies) b.mesh.customDepthMaterial = dented;

    // ---- Steering wheel with gloves. Its own space: +Z points at the driver.
    const { at, tilt, radius } = spec.steering;
    this.seat.makeRotationFromEuler(new Euler(-tilt * DEG, Math.PI, 0, 'YXZ')).setPosition(...at);
    const wheelParts = merge(steeringWheel(radius));
    wheelParts.matrix.copy(this.seat);
    this.steering = new Batch(`${id} steering`, wheelParts.geometry, body, 1);
    this.parts = [near, wheelParts];

    // The best lap, driven by a car of light.
    this.ghost = new Batch(`${id} ghost`, mergeGeometries([far, ...[0, 1, 2, 3].map((i) => plug.clone().translate((i % 2 ? -1 : 1) * spec.halfTrack, spec.wheelRadius, i < 2 ? spec.frontZ : spec.rearZ))])!, shared.veil, 1);
    this.ghost.mesh.renderOrder = 9;

    this.batches = [...this.bodies, ...this.wheels.flat(), ...this.glass, this.discs, ...this.castBodies, ...this.castWheels, this.steering, this.ghost];
  }
}

interface Part { name: string; g: BufferGeometry }

function merge(list: Part[]): Parts {
  let start = 0;
  const names = list.map(({ name, g }) => { const count = g.index!.count; start += count; return { name, start: start - count, count }; });
  return { geometry: mergeGeometries(list.map((o) => o.g))!, matrix: new Matrix4(), names };
}

/** Rally kit and driver. Detail 2 = everything, 0 = only what makes the outline. */
function rallyParts(spec: CarSpec, detail: number): Part[] {
  const [nose, tail] = spec.body;
  const [seatX, , seatZ] = spec.cameras.cockpit;
  const out: Part[] = [];
  const add = (name: string, g: BufferGeometry, f: Finish, at: [number, number, number], turn: [number, number, number] = [0, 0, 0]): void => {
    g.applyMatrix4(new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn)), new Vector3(1, 1, 1)));
    out.push({ name, g: finish(g, f) });
  };
  const flap: Finish = { color: 0x8e1f0c, rough: 0.8 };
  for (const s of [-1, 1]) for (const z of [spec.frontZ, spec.rearZ]) add('flap', new BoxGeometry(0.26, 0.24, 0.012), flap, [s * spec.halfTrack, 0.19, z - spec.wheelRadius - 0.1], [0.12, 0, 0]);
  add('vent', new BoxGeometry(0.34, 0.06, 0.34), TRIM, spec.vent, [0.06, 0, 0]);
  if (detail === 0) return out;
  if (spec.aerial) add('aerial', new CylinderGeometry(0.004, 0.006, 0.42, detail > 1 ? 6 : 3), TRIM, spec.aerial, [-0.3, 0, 0]);
  const strap: Finish = { color: 0xb0140a, rough: 0.7 };
  add('strap', new BoxGeometry(0.05, 0.15, 0.012), strap, [0.45, 0.26, nose - 0.02]);
  add('strap', new BoxGeometry(0.05, 0.15, 0.012), strap, [-0.45, 0.27, tail + 0.01]);
  const fine = detail > 1 ? 1 : 0.5;
  const seg = (v: number): number => Math.max(3, Math.round(v * fine));
  const z = seatZ - 0.12;
  const [dx, dy, dz] = spec.display;
  const casing: Finish = { color: 0x0b0c0d, rough: 0.7, kind: 'inside' };
  add('display case', new BoxGeometry(0.225, 0.1, 0.03), casing, [dx, dy, dz + 0.021], [0.2, 0, 0]);
  add('driver', new CapsuleGeometry(0.17, 0.28, seg(4), seg(12)).scale(1.2, 1, 0.75), { color: 0x1c3640, rough: 0.9, kind: 'driver' }, [seatX, 0.68, z - 0.02]);
  const shell: Finish = { color: 0xd9d4c8, rough: 0.3, kind: 'driver' };
  add('driver', new SphereGeometry(0.13, seg(24), seg(18)).scale(0.9, 1, 1.1), shell, [seatX, 1.055, z]);
  add('driver', new SphereGeometry(0.1, seg(16), seg(10)).scale(0.88, 0.62, 0.9), shell, [seatX, 0.985, z + 0.062]);
  add('driver', new SphereGeometry(0.132, seg(20), seg(10), 0, Math.PI, Math.PI * 0.33, Math.PI * 0.24).scale(0.93, 1, 1.12), { color: 0x050607, rough: 0.08, kind: 'driver' }, [seatX, 1.055, z]);
  add('driver', new CylinderGeometry(0.075, 0.13, 0.1, seg(12)).scale(1, 1, 0.8), { color: 0x101112, rough: 0.9, kind: 'driver' }, [seatX, 0.92, z]);
  return out;
}

const HAND = 0.95;

/** A plain competition wheel with three spokes and the gloves at a quarter to three. */
function steeringWheel(radius: number): Part[] {
  const leather: Finish = { color: 0x101112, rough: 0.85, kind: 'inside' };
  const metal: Finish = { color: 0x2a2c2e, rough: 0.45, metal: 0.8, kind: 'inside' };
  const glove: Finish = { color: 0xc9421a, rough: 0.85, kind: 'inside' };
  const list: Part[] = [];
  const add = (name: string, g: BufferGeometry, f: Finish): void => { list.push({ name, g: finish(g, f) }); };
  add('steering wheel', new TorusGeometry(radius, 0.0155, 12, 44), leather);
  for (const a of [0, Math.PI, -Math.PI / 2]) add('steering wheel', new BoxGeometry(radius - 0.03, 0.03, 0.005).translate(radius / 2 + 0.01, 0, -0.03).rotateY(-0.16).rotateZ(a), metal);
  add('steering wheel', new CylinderGeometry(0.045, 0.05, 0.03, 20).rotateX(Math.PI / 2).translate(0, 0, -0.034), metal);
  add('steering wheel', new CylinderGeometry(0.03, 0.03, 0.2, 10).rotateX(Math.PI / 2).translate(0, 0, -0.14), leather);
  add('mark', new TorusGeometry(radius, 0.0162, 8, 4, 0.16).rotateZ(Math.PI / 2 - 0.08), { color: 0xe0b010, rough: 0.8, kind: 'inside' });
  for (const s of [-1, 1]) {
    const put = (g: BufferGeometry): void => add('glove', g.translate(s * radius * HAND, 0.01, 0.006), glove);
    put(new CapsuleGeometry(0.03, 0.05, 6, 12).scale(0.85, 1.1, 1));
    for (let i = 0; i < 4; i++) put(new CapsuleGeometry(0.0115, 0.042, 4, 8).rotateZ(Math.PI / 2).translate(-s * 0.012, 0.036 - i * 0.024, 0.024));
    put(new CapsuleGeometry(0.012, 0.035, 4, 8).rotateZ(s * 0.7).translate(-s * 0.03, 0.036, -0.012));
  }
  return list;
}

export class Fleet {
  readonly group = new Group();
  readonly cars: CarView[] = [];
  private readonly models = new Map<string, Model>();
  private readonly paints: Paints;
  /** Colours each car wears, as a place in the list of its model. */
  private readonly worn: number[];
  private readonly contacts: Batch;
  private readonly sleeves: Batch;
  private readonly screen: Mesh;
  private readonly display = document.createElement('canvas');
  private readonly displayMap = new CanvasTexture(this.display);
  /** Its number belongs to the picture, or the motion blur takes the dash for scenery. */
  private readonly screenCar = { value: 0 };
  private shown = '';
  private displayAge = 1;

  constructor(files: Record<CarId, GLTF>, specs: CarSpec[], lighting: Lighting, noise: Texture, renderer: WebGLRenderer) {
    const count = specs.length;
    specs.forEach((spec, i) => this.cars.push(new CarView(i, spec)));
    this.paints = new Paints(count, Math.min(8, renderer.capabilities.getMaxAnisotropy()));
    this.worn = specs.map((_, i) => i);
    specs.forEach((spec, i) => this.paints.draw(i, spec));
    const livery = this.paints.texture;

    const pane = lighting.setup(new MeshPhysicalMaterial({ color: 0x0a0f11, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.34, clearcoat: 0, specularIntensity: 1, envMapIntensity: 1.2, depthWrite: false }));
    const spinning = new ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { map: { value: spinTexture() } },
      vertexShader: 'attribute vec4 aState; varying vec2 vUv; varying float vA; void main(){ vUv = uv; vA = aState.x; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D map; varying vec2 vUv; varying float vA; void main(){ vec4 c = texture2D(map, vUv); gl_FragColor = vec4(pow(c.rgb, vec3(2.2)), c.a * vA); }',
    });
    const veil = new ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 w = instanceMatrix * vec4(position, 1.0); vN = mat3(instanceMatrix) * normal; vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'varying vec3 vN; varying vec3 vV; void main(){ float d = length(vV); float rim = 1.0 - abs(dot(normalize(vN), vV / d)); gl_FragColor = vec4(vec3(0.75, 0.95, 1.0) * (0.35 + 1.3 * rim * rim), (0.10 + 0.55 * rim * rim) * smoothstep(3.0, 9.0, d)); }',
    });
    for (const m of [pane, spinning, veil]) keepId(m);
    for (const id of CAR_IDS) this.models.set(id, new Model(files[id], CARS[id], count, lighting, noise, livery, { pane, spinning, veil }));

    // ---- What only the onboard camera sees: sleeves and a digital dash.
    const first = [...this.models.values()][0]!;
    this.sleeves = new Batch('sleeves', finish(new CylinderGeometry(0.034, 0.052, 1, 14).translate(0, 0.5, 0), { color: 0x24505f, rough: 0.92, kind: 'inside' }), first.bodies[0]!.mesh.material as Material, 2);
    this.display.width = 512;
    this.display.height = 192;
    this.displayMap.colorSpace = SRGBColorSpace;
    this.displayMap.generateMipmaps = false;
    this.displayMap.minFilter = this.displayMap.magFilter;
    this.screen = new Mesh(new PlaneGeometry(0.2, 0.075).rotateX(-0.2).rotateY(Math.PI), new ShaderMaterial({
      uniforms: { map: { value: this.displayMap }, car: this.screenCar },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D map; uniform float car; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(map, vUv).rgb * 1.1, (car + 1.0) / 16.0); }',
    }));
    this.screen.matrixAutoUpdate = false;

    // Contact shadow: the light that no sun and no sky reaches under the car.
    const dark = new ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, uniforms: { map: { value: contactTexture() } },
      vertexShader: 'attribute vec4 aState; varying vec2 vUv; varying float vA; void main(){ vUv = uv; vA = aState.x; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D map; varying vec2 vUv; varying float vA; void main(){ gl_FragColor = vec4(0.0, 0.0, 0.0, texture2D(map, vUv).a * vA); }',
    });
    keepId(dark);
    this.contacts = new Batch('contact', new PlaneGeometry(2.25, 4.9), dark, count);
    this.contacts.mesh.renderOrder = 1;

    this.group.add(...this.batches.map((b) => b.mesh), this.screen);
    this.group.matrixAutoUpdate = false;
  }

  private get batches(): Batch[] {
    return [...[...this.models.values()].flatMap((m) => m.batches), this.contacts, this.sleeves];
  }

  /** Another model or other colours for car `i`. */
  change(i: number, spec: CarSpec, livery = i): void {
    const car = this.cars[i]!;
    if (car.spec === spec && this.worn[i] === livery) return;
    if (car.spec !== spec) car.become(spec);
    this.worn[i] = livery;
    this.paints.draw(i, spec, livery);
  }

  /** Meshes in front of the onboard cameras of a car, for `npm run check:view`. */
  parts(car: CarView): Parts[] { return this.models.get(car.spec.id)!.parts; }

  /** Picks the level of detail of each car and writes all instances. */
  update(camera: PerspectiveCamera, frustum: Frustum, shadows: ShadowView[], hero: CarView, inside: boolean, dt: number, ghost: Matrix4 | null = null): void {
    for (const b of this.batches) b.begin();
    if (ghost) this.models.get(hero.spec.id)!.ghost.add(ghost);
    const lens = 1.25 / (2 * Math.tan((camera.fov * Math.PI) / 360));
    let fine = 0;
    order.length = 0;
    for (const car of this.cars) { if (car.gone) { size[car.index] = 0; continue; } size[car.index] = lens / Math.max(0.5, camera.position.distanceTo(car.root.position)); order.push(car); }
    order.sort((a, b) => size[b.index]! - size[a.index]!);
    for (const car of order) {
      const model = this.models.get(car.spec.id)!;
      ball.center.copy(car.root.position);
      ball.center.y += 0.6;
      const seen = frustum.intersectsSphere(ball);
      const id = car.index;
      if (seen) {
        // At most two cars in full detail: the near ones of a fight.
        const share = size[id]!;
        const level = share > TO[0] && fine < 2 ? 0 : share > TO[1] ? 1 : 2;
        if (level === 0) fine++;
        const world = car.root.matrixWorld;
        model.bodies[level]!.add(world, id, car.braking ? 1 : 0, car.dirt, car === hero && inside ? 1 : 0, car.hurt);
        if (level < 2 && !(car === hero && inside)) model.glass[level]!.add(world);
        for (let w = 0; w < 4; w++) {
          model.wheels[level]![w < 2 ? 0 : 1].add(car.wheels[w]!, id, car.spin[w]!, car.dirt);
          if (level < 2 && car.blur[w]! > 0.02) model.discs.add(car.wheels[w]!, car.blur[w]! * 0.82);
        }
        if (level < 2 || share > 0.015) this.contacts.add(car.contact, car.contactDark);
      }
      for (const s of shadows) {
        if (!s.frustum.intersectsSphere(ball)) continue;
        model.castBodies[s.tier]!.add(car.root.matrixWorld, id, 0, 0, 0, car.hurt);
        for (let w = 0; w < 4; w++) model.castWheels[s.tier]!.add(car.wheels[w]!, id);
      }
    }
    this.screen.visible = inside;
    if (inside) this.onboard(hero, dt);
    else if (size[hero.index]! > 0.1) this.turnWheel(hero);
    for (const b of this.batches) b.end();
  }

  private turnWheel(car: CarView): Matrix4 {
    const model = this.models.get(car.spec.id)!;
    m1.makeRotationZ(car.steer * 3.2).premultiply(model.seat);
    m2.multiplyMatrices(car.root.matrixWorld, m1);
    model.steering.add(m2, car.index);
    return m1;
  }

  private onboard(car: CarView, dt: number): void {
    const turned = this.turnWheel(car).clone();
    const { at, radius } = car.spec.steering;
    for (const s of [-1, 1]) {
      // Own space of the wheel: its +X is the right hand side of the car.
      elbow.set(at[0] - s * 0.27, at[1] - 0.2, at[2] - 0.32);
      p.set(s * radius * HAND, 0.01, 0.02).applyMatrix4(turned).sub(elbow);
      const l = p.length();
      q.setFromUnitVectors(up.set(0, 1, 0), p.divideScalar(l));
      m2.compose(elbow, q, side.set(1, l - 0.02, 1)).premultiply(car.root.matrixWorld);
      this.sleeves.add(m2, car.index);
    }
    m2.makeTranslation(...car.spec.display).premultiply(car.root.matrixWorld);
    this.screenCar.value = car.index;
    this.screen.matrixWorld.copy(m2);
    this.screen.matrix.copy(m2);
    // Real dashes refresh slowly too, and each picture is an upload to the graphics card.
    this.displayAge += dt;
    if (this.displayAge > 1 / 12 || dt === 0) { this.displayAge = 0; this.drawDisplay(car.state!, car.spec.maxRpm); }
  }

  private drawDisplay(state: CarState, maxRpm: number): void {
    const speed = Math.round(Math.abs(state.speed) * 3.6);
    const lit = Math.round((Math.min(1, state.rpm / maxRpm) ** 1.6) * 14);
    const key = `${speed}/${state.gear}/${lit}`;
    if (key === this.shown) return;
    this.shown = key;
    const g = this.display.getContext('2d')!;
    g.fillStyle = '#05080a';
    g.fillRect(0, 0, 512, 192);
    for (let i = 0; i < 14; i++) {
      g.fillStyle = i >= lit ? '#152026' : i < 7 ? '#48d06a' : i < 11 ? '#f0b323' : '#ff3a20';
      g.fillRect(16 + i * 34.5, 12, 28, 22);
    }
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.font = '900 130px Arial, sans-serif';
    g.fillText(state.gear < 0 ? 'R' : String(state.gear), 256, 122);
    g.textAlign = 'right';
    g.font = '700 74px Arial, sans-serif';
    g.fillText(String(speed), 480, 108);
    g.font = '400 26px Arial, sans-serif';
    g.fillText('km/h', 480, 164);
    g.textAlign = 'left';
    g.font = '700 38px Arial, sans-serif';
    g.fillText(String(Math.round(state.rpm / 100) * 100), 28, 108);
    g.font = '400 26px Arial, sans-serif';
    g.fillText('rpm', 28, 164);
    this.displayMap.needsUpdate = true;
  }

  /** Fills every list once, so that all shaders and buffers exist before the start. */
  warm(hero: CarView): void {
    const world = hero.root.matrixWorld;
    for (const b of this.batches) { b.begin(); b.add(world, 0, 0, 0.5, 0); b.end(); }
    this.screen.visible = true;
    this.screen.matrixWorld.copy(world);
    if (hero.state) this.drawDisplay(hero.state, hero.spec.maxRpm);
  }
}

const ball = new Sphere(new Vector3(), 2.9);
const order: CarView[] = [];
const size: number[] = [];
const elbow = new Vector3();
const m1 = new Matrix4(), m2 = new Matrix4(), q = new Quaternion();

/** Gravel tyre: high side wall, square shoulders. Axis along x. */
function gravelTyre(radius: number, width: number, rim: number, sides: number): BufferGeometry {
  const w = width / 2;
  const profile = [
    [rim - 0.012, w * 0.78], [rim + 0.01, w * 0.94], [radius - 0.075, w * 1.0], [radius - 0.03, w * 0.99], [radius - 0.008, w * 0.9], [radius, w * 0.72],
    [radius + 0.003, w * 0.3], [radius + 0.003, -w * 0.3], [radius, -w * 0.72], [radius - 0.008, -w * 0.9], [radius - 0.03, -w * 0.99], [radius - 0.075, -w * 1.0], [rim + 0.01, -w * 0.94], [rim - 0.012, -w * 0.78],
  ].map(([r, x]) => new Vector2(r!, x!)).reverse();
  const g = new LatheGeometry(sides > 30 ? profile : profile.filter((_, i) => i % 3 !== 1), sides);
  g.rotateZ(-Math.PI / 2);
  return g;
}

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  return new CanvasTexture(c);
}

function spinTexture(): Texture {
  return canvas(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    r.addColorStop(0, 'rgba(40,38,34,1)');
    r.addColorStop(0.18, 'rgba(120,114,104,0.9)');
    r.addColorStop(0.5, 'rgba(96,90,82,0.62)');
    r.addColorStop(0.86, 'rgba(120,113,102,0.8)');
    r.addColorStop(1, 'rgba(60,56,50,1)');
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
  });
}

function contactTexture(): Texture {
  return canvas(128, 256, (g) => {
    const d = g.createImageData(128, 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 128; x++) {
      const u = Math.abs(x / 127 - 0.5) * 2;
      const v = Math.abs(y / 255 - 0.5) * 2;
      const e = Math.max(0, 1 - Math.hypot(Math.max(0, u - 0.52) / 0.48, Math.max(0, v - 0.68) / 0.32));
      d.data[(y * 128 + x) * 4 + 3] = 255 * e * e * (3 - 2 * e);
    }
    g.putImageData(d, 0, 0);
  });
}
