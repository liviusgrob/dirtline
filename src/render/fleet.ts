// All cars of a race. Every car is an instance of the same few meshes, so eight
// cars cost about as many draw calls as one: body, wheels, glass and shadows,
// each in up to three levels of detail. Colour and surface of the parts are
// stored in the corners of the mesh, the paint comes from one array texture.

import {
  BoxGeometry, BufferAttribute, CanvasTexture, CapsuleGeometry, Color, CustomBlending, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, LatheGeometry,
  Matrix4, Mesh, MeshDepthMaterial, MeshPhysicalMaterial, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Quaternion, ShaderMaterial, Sphere, SphereGeometry, SrcAlphaFactor, SRGBColorSpace, Vector2, Vector3, ZeroFactor,
  type BufferGeometry, type Frustum, type Material, type PerspectiveCamera, type Texture, type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CarState, Damage } from '../sim/car.ts';
import type { CarSpec } from '../sim/cars.ts';
import type { Track } from '../sim/track.ts';
import { castIn } from './field.ts';
import { LAYER, liveryArray, type Livery } from './livery.ts';
import type { Lighting, ShaderPatch, ShadowView } from './lighting.ts';
import { LOOK } from './look.ts';
import { plain } from './plants.ts';

/** Gravel wheels are small, the tyre has a high side wall. */
const RIM = 0.235;

/** What a part is made of. The shader reads the number. */
const KIND = { trim: 0, paint: 1, inside: 2, brake: 3, lamp: 4, tyre: 5, driver: 6, still: 7 } as const;
type Kind = keyof typeof KIND;
interface Finish { color: number; rough: number; metal?: number; kind?: Kind }

const FINISH: Record<string, Finish> = {
  'Paint 1 Carmine': { color: 0xffffff, rough: 0.42, kind: 'paint' }, 'Paint 2 Carmine': { color: 0x0c0d0e, rough: 0.62 }, Black: { color: 0x0c0d0e, rough: 0.62 },
  Mechanical: { color: 0x1b1c1d, rough: 0.7, metal: 0.3 }, Brakelight: { color: 0x300404, rough: 1, kind: 'brake' }, Mirror: { color: 0xcfd4d8, rough: 0.05, metal: 1 },
  Headlight: { color: 0x222222, rough: 1, kind: 'lamp' }, Signallight: { color: 0x4a2606, rough: 0.4 },
  Rim1: { color: 0xd8d3c8, rough: 0.42, metal: 0.25 }, Rim2: { color: 0x8c8f92, rough: 0.35, metal: 0.9 }, Disc: { color: 0x77716a, rough: 0.45, metal: 0.9 }, Brake: { color: 0xb02010, rough: 0.45, metal: 0.2, kind: 'still' },
  'Interior 1': { color: 0x2b2d30, rough: 0.92, kind: 'inside' }, 'Interior 2': { color: 0x303338, rough: 0.95, kind: 'inside' }, 'Interior 3 Carmine': { color: 0x35383c, rough: 0.9, kind: 'inside' },
  'Panel Sides': { color: 0x232527, rough: 0.9, kind: 'inside' }, Dashboard: { color: 0x0c0d0e, rough: 0.62, kind: 'inside' }, Floormat: { color: 0x0e0e0e, rough: 0.95, kind: 'inside' }, Hardware: { color: 0x8a8d90, rough: 0.4, metal: 0.9 },
};
const TRIM = FINISH.Black!;
const CARBON: Finish = { color: 0x101214, rough: 0.4, metal: 0.2 };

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

/** Meshes below a node of the file, in car space, with their finish. */
function take(gltf: GLTF, name: string, skip: RegExp | null = null): { name: string; g: BufferGeometry }[] {
  const from = gltf.scene.getObjectByName(name);
  if (!from) throw new Error(`car part missing: ${name}`);
  const out: { name: string; g: BufferGeometry }[] = [];
  from.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const material = (m.material as Material).name;
    if (skip?.test(material)) return;
    m.updateMatrix();
    out.push({ name: material, g: plain(m.geometry).applyMatrix4(m.matrix) });
  });
  return out;
}

/** Per car: where it is, what it does, and where its cameras sit. */
export class CarView {
  readonly root = new Group();
  readonly wheels: Matrix4[] = [0, 1, 2, 3].map(() => new Matrix4());
  readonly spin = [0, 0, 0, 0];
  readonly blur = [0, 0, 0, 0];
  /** Seats of the cameras, checked by `npm run check:view`. */
  readonly mounts = { hood: new Vector3(0, 1.13, 1.22), cockpit: new Vector3(0, 0.99, 0.36) };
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
  private readonly spec: CarSpec;

  constructor(index: number, spec: CarSpec) {
    this.index = index;
    this.spec = spec;
    this.root.matrixAutoUpdate = false;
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
  attribute vec4 aHurt;
  float dent;
  vec3 crumple(vec3 p, vec4 h) {
    float n = sin(p.x * 9.0 + p.y * 7.0) * 0.55 + sin(p.y * 17.0 - p.x * 5.0 + p.z * 6.0) * 0.45;
    float front = h.x * smoothstep(1.4, 2.35, p.z);
    float rear = h.y * (1.0 - smoothstep(-2.25, -1.4, p.z));
    float low = (1.0 - smoothstep(0.72, 0.95, p.y)) * (1.0 - smoothstep(0.75, 1.35, abs(p.z + 0.05)));
    float left = h.z * low * smoothstep(0.35, 0.8, p.x), right = h.w * low * smoothstep(0.35, 0.8, -p.x);
    dent = max(max(front, rear), max(left, right));
    p.z += rear * (0.26 + 0.14 * n) - front * (0.34 + 0.17 * n);
    p.y -= (front + rear) * 0.06 * (1.0 + n);
    p.x += (right - left) * (0.11 + 0.07 * n) + (front - rear) * 0.05 * n;
    return p;
  }`;

const dirtGlsl = /* glsl */`
  float dirtMask(vec3 p, float amount) {
    vec2 a = p.zy * 0.55 + p.x * 0.13;
    float n = texture2D(tNoise, a * 0.11).r * 0.5 + texture2D(tNoise, a * 0.33).g * 0.3 + texture2D(tNoise, a * 1.3).b * 0.2;
    float low = 1.0 - smoothstep(0.12, 0.78, p.y);
    // Wheels throw the dirt at the sills behind them and at the tail.
    float front = exp(-pow((p.z - 0.72) / 0.55, 2.0));
    float rear = 1.0 - smoothstep(-2.2, -1.35, p.z);
    float m = low * 0.85 + front * low * 0.7 + rear * 0.55 + 0.10;
    return smoothstep(0.42, 0.98, m * amount * 1.25 + (n - 0.5) * 0.85) ;
  }`;

/** Body: aState = car, brake light, dirt, camera inside. Wheel: car, spin angle, dirt, 0. */
function carPatch(noise: Texture, livery: Texture, wheel: boolean): ShaderPatch {
  const px = (v: number): string => (v / LAYER.height).toFixed(5);
  return {
    key: wheel ? 'fleet-wheel' : 'fleet-body',
    apply(shader) {
      Object.assign(shader.uniforms, { tNoise: { value: noise }, tLivery: { value: livery }, uDust: { value: LOOK.dustColor } });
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
          uniform sampler2D tNoise; uniform mediump sampler2DArray tLivery; uniform vec3 uDust; float gDirt; float gPaint;\n${dirtGlsl}`)
        .replace('#include <map_fragment>', /* glsl */`
          diffuseColor.rgb = vTint;
          gPaint = 0.0;
          ${wheel ? '' : /* glsl */`if (vSurf.z > 0.5 && vSurf.z < 1.5) {
            // Livery projected from the side and from above. Both sides read forwards.
            gPaint = 1.0;
            float along = clamp(0.5 + (vCar.z + 0.2) / 4.6, 0.002, 0.998);
            float high = clamp((vCar.y - 0.05) / 1.3, 0.004, 0.996);
            float over = clamp(0.5 - vCar.x / 2.2, 0.004, 0.996);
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
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y * (1.0 - gDirt);')
        .replace('#include <emissivemap_fragment>', /* glsl */`
          ${wheel ? '' : `if (vSurf.z > 2.5 && vSurf.z < 3.5) totalEmissiveRadiance = vec3(1.0, 0.03, 0.01) * mix(1.2, 26.0, vState.y);
          if (vSurf.z > 3.5 && vSurf.z < 4.5) totalEmissiveRadiance = vec3(1.0, 0.87, 0.64) * 7.0;`}`)
        .replace('#include <normal_fragment_begin>', wheel ? '#include <normal_fragment_begin>' : '#include <normal_fragment_begin>\nif (vDent > 0.02) { vec3 flatN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); if (dot(flatN, normal) < 0.0) flatN = -flatN; normal = normalize(mix(normal, flatN, min(0.8, vDent * 1.6))); }')
        .replace('#include <normal_fragment_maps>', wheel ? /* glsl */`
          if (vSurf.z > 4.5 && vSurf.z < 5.5) {
            // Tread blocks: three rows around the tyre, shoulders in between.
            float r = length(vCar.yz);
            float round = atan(vCar.y, vCar.z) * 5.0929582; // 32 blocks
            float row = abs(vCar.x) / 0.14;
            float shift = row < 0.36 ? 0.5 : 0.0;
            float cut = smoothstep(0.02, 0.09, abs(fract(round + shift) - 0.5) - 0.0) ;
            float gap = 1.0 - smoothstep(0.03, 0.06, abs(row - 0.36));
            float groove = max(1.0 - cut, gap) * smoothstep(0.325, 0.345, r) * (1.0 - smoothstep(6.0, 16.0, length(vViewPosition)));
            diffuseColor.rgb *= 1.0 - 0.75 * groove;
            roughnessFactor = 0.96;
          }` : '')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= gPaint * (1.0 - gDirt);\n#endif')
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = floor(vState.x + 1.5) / 16.0;');
    },
  };
}

const TO: [number, number] = [0.13, 0.042];

export class Fleet {
  readonly group = new Group();
  readonly cars: CarView[] = [];
  /** Meshes in front of the onboard cameras. */
  readonly parts: Parts[] = [];
  private readonly spec: CarSpec;
  private readonly bodies: Batch[];
  private readonly wheels: Batch[];
  private readonly glass: Batch[];
  private readonly discs: Batch;
  private readonly contacts: Batch;
  private readonly castBodies: Batch[];
  private readonly castWheels: Batch[];
  private readonly steering: Batch;
  private readonly sleeves: Batch;
  private readonly ghost: Batch;
  private readonly screen: Mesh;
  private readonly seat = new Matrix4();
  private readonly hands: { hand: Vector3; elbow: Vector3 }[] = [];
  private readonly display = document.createElement('canvas');
  private readonly displayMap = new CanvasTexture(this.display);
  private shown = '';
  private displayAge = 1;

  constructor(gltf: GLTF, spec: CarSpec, liveries: Livery[], lighting: Lighting, noise: Texture, count: number, renderer: WebGLRenderer) {
    this.spec = spec;
    gltf.scene.updateMatrixWorld(true);
    for (let i = 0; i < count; i++) this.cars.push(new CarView(i, spec));
    const livery = liveryArray(liveries.slice(0, count), Math.min(8, renderer.capabilities.getMaxAnisotropy()));

    const material = (wheel: boolean): MeshPhysicalMaterial => lighting.setup(new MeshPhysicalMaterial({ color: 0xffffff, roughness: 1, metalness: 1, emissive: 0x000000, clearcoat: wheel ? 0 : 1, clearcoatRoughness: 0.035, side: DoubleSide }), carPatch(noise, livery, wheel));
    const body = material(false);
    const wheel = material(true);

    // ---- Bodies.
    const extra = this.rallyParts();
    const shell = (list: { name: string; g: BufferGeometry }[], solidGlass: boolean): { name: string; g: BufferGeometry }[] => list.filter((o) => solidGlass || o.name !== 'Glass').map((o) => ({ name: o.name, g: finish(o.g, o.name === 'Glass' ? { color: 0x070a0b, rough: 0.05 } : FINISH[o.name] ?? TRIM) }));
    const full = [...shell(take(gltf, 'body'), false), ...extra(2)];
    const near = this.merge('body', full);
    this.parts.push(near);
    const middle = mergeGeometries([...shell(take(gltf, 'body_l1'), false), ...extra(1)].map((o) => o.g))!;
    const far = mergeGeometries([...shell(take(gltf, 'body_l2'), true), ...extra(0)].map((o) => o.g))!;
    this.bodies = [near.geometry, middle, far].map((g, i) => new Batch(`body ${i}`, g, body, count));

    const pane = lighting.setup(new MeshPhysicalMaterial({ color: 0x0a0f11, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.38, clearcoat: 0, specularIntensity: 1, envMapIntensity: 1.2, depthWrite: false }));
    keepId(pane);
    this.glass = ['body', 'body_l1'].map((from, i) => new Batch(`glass ${i}`, take(gltf, from).find((o) => o.name === 'Glass')!.g, pane, count));
    for (const g of this.glass) g.mesh.renderOrder = 5;

    // ---- Wheels: one model, turned around for the right side.
    const k = RIM / 0.3;
    const rubber: Finish = { color: 0x191611, rough: 0.96, kind: 'tyre' };
    const fit = (o: { name: string; g: BufferGeometry }): BufferGeometry => finish(o.g.scale(1, k, k), FINISH[o.name] ?? TRIM);
    const round = (from: string, sides: number, calipers: boolean): BufferGeometry => mergeGeometries([
      ...take(gltf, from, /^Tire/).map(fit), ...(calipers ? take(gltf, 'caliper').map(fit) : []),
      finish(gravelTyre(spec.wheelRadius, spec.wheelWidth, RIM, sides), rubber),
    ])!;
    this.wheels = [round('wheel', 48, true), round('wheel_l1', 20, false), round('wheel_l2', 10, false)].map((g, i) => new Batch(`wheels ${i}`, g, wheel, count * 4));
    const spinning = new ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { map: { value: spinTexture() } },
      vertexShader: 'attribute vec4 aState; varying vec2 vUv; varying float vA; void main(){ vUv = uv; vA = aState.x; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D map; varying vec2 vUv; varying float vA; void main(){ vec4 c = texture2D(map, vUv); gl_FragColor = vec4(pow(c.rgb, vec3(2.2)), c.a * vA); }',
    });
    keepId(spinning);
    this.discs = new Batch('discs', new PlaneGeometry(RIM * 2, RIM * 2, 1, 1).rotateY(Math.PI / 2).translate(0.119, 0, 0), spinning, count * 4);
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
    this.castBodies = [shrink(middle, 0.014), far, far].map((g, i) => new Batch(`body shadow ${i}`, g, body, count));
    this.castWheels = [0, 1, 2].map((i) => new Batch(`wheel shadow ${i}`, plug, wheel, count * 4));
    [this.castBodies, this.castWheels].forEach((l) => l.forEach((b, tier) => castIn(b.mesh, [tier], false)));

    // The shadow gets the same dents, or a pushed-in nose would lie in its own shade.
    const dented = new MeshDepthMaterial();
    dented.onBeforeCompile = (shader) => { shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${crumpleGlsl}`).replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = crumple(transformed, aHurt);'); };
    for (const b of this.castBodies) b.mesh.customDepthMaterial = dented;

    // ---- What only the onboard camera sees: wheel, gloves, sleeves, a digital dash.
    const cockpit = this.cockpit(gltf);
    this.parts.push(cockpit.wheel);
    this.steering = new Batch('steering', cockpit.wheel.geometry, body, 1);
    this.sleeves = new Batch('sleeves', cockpit.sleeve, body, 2);
    this.display.width = 512;
    this.display.height = 192;
    this.displayMap.colorSpace = SRGBColorSpace;
    this.displayMap.generateMipmaps = false;
    this.displayMap.minFilter = this.displayMap.magFilter;
    this.screen = new Mesh(new PlaneGeometry(0.27, 0.1).rotateX(-0.25).rotateY(Math.PI).translate(0, 0.752, 1.2), new ShaderMaterial({
      uniforms: { map: { value: this.displayMap } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(map, vUv).rgb * 1.1, 0.0625); }',
    }));
    this.screen.matrixAutoUpdate = false;

    // Contact shadow: the light that no sun and no sky reaches under the car.
    const dark = new ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, uniforms: { map: { value: contactTexture() } },
      vertexShader: 'attribute vec4 aState; varying vec2 vUv; varying float vA; void main(){ vUv = uv; vA = aState.x; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D map; varying vec2 vUv; varying float vA; void main(){ gl_FragColor = vec4(0.0, 0.0, 0.0, texture2D(map, vUv).a * vA); }',
    });
    keepId(dark);
    this.contacts = new Batch('contact', new PlaneGeometry(2.7, 5.3), dark, count);
    this.contacts.mesh.renderOrder = 1;

    // The best lap, driven by a car of light.
    const veil = new ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 w = instanceMatrix * vec4(position, 1.0); vN = mat3(instanceMatrix) * normal; vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'varying vec3 vN; varying vec3 vV; void main(){ float d = length(vV); float rim = 1.0 - abs(dot(normalize(vN), vV / d)); gl_FragColor = vec4(vec3(0.75, 0.95, 1.0) * (0.35 + 1.3 * rim * rim), (0.10 + 0.55 * rim * rim) * smoothstep(3.0, 9.0, d)); }',
    });
    keepId(veil);
    const shape = [far, ...[0, 1, 2, 3].map((i) => plug.clone().translate((i % 2 ? -1 : 1) * spec.halfTrack, spec.wheelRadius, i < 2 ? spec.frontZ : spec.rearZ))];
    this.ghost = new Batch('ghost', mergeGeometries(shape)!, veil, 1);
    this.ghost.mesh.renderOrder = 9;

    this.group.add(...this.batches.map((b) => b.mesh), this.screen);
    this.group.matrixAutoUpdate = false;
  }

  private get batches(): Batch[] {
    return [...this.bodies, ...this.wheels, ...this.glass, this.discs, this.contacts, ...this.castBodies, ...this.castWheels, this.steering, this.sleeves, this.ghost];
  }

  private merge(_name: string, list: { name: string; g: BufferGeometry }[]): Parts {
    let start = 0;
    const names = list.map(({ name, g }) => { const count = g.index!.count; start += count; return { name, start: start - count, count }; });
    return { geometry: mergeGeometries(list.map((o) => o.g))!, matrix: new Matrix4(), names };
  }

  /** Rally kit and driver. Detail 2 = everything, 0 = only what makes the outline. */
  private rallyParts(): (detail: number) => { name: string; g: BufferGeometry }[] {
    const { frontZ, rearZ } = this.spec;
    return (detail) => {
      const out: { name: string; g: BufferGeometry }[] = [];
      const add = (name: string, g: BufferGeometry, f: Finish, at: [number, number, number], turn: [number, number, number] = [0, 0, 0]): void => {
        g.applyMatrix4(new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Group().rotation.set(...turn)), new Vector3(1, 1, 1)));
        out.push({ name, g: finish(g, f) });
      };
      const flap: Finish = { color: 0x8e1f0c, rough: 0.8 };
      for (const s of [-1, 1]) {
        add('flap', new BoxGeometry(0.3, 0.27, 0.014), flap, [s * 0.95, 0.2, frontZ - 0.47], [0.12, 0, 0]);
        add('flap', new BoxGeometry(0.32, 0.27, 0.014), flap, [s * 0.95, 0.2, rearZ - 0.47], [0.12, 0, 0]);
        // Rear wing on two stays.
        if (detail > 0) add('wing', new BoxGeometry(0.03, 0.26, 0.2), CARBON, [s * 0.55, 1.06, -1.72], [-0.25, 0, 0]);
        add('wing', new BoxGeometry(0.02, 0.2, 0.42), TRIM, [s * 0.92, 1.2, -1.84]);
      }
      add('wing', new BoxGeometry(1.84, 0.028, 0.34), CARBON, [0, 1.2, -1.84], [0.14, 0, 0]);
      add('vent', new BoxGeometry(0.34, 0.07, 0.36), TRIM, [0, 1.165, 0.12], [0.1, 0, 0]);
      if (detail === 0) return out;
      add('aerial', new CylinderGeometry(0.004, 0.006, 0.42, detail > 1 ? 6 : 3), TRIM, [-0.35, 1.34, -0.5], [-0.25, 0, 0]);
      const strap: Finish = { color: 0xb0140a, rough: 0.7 };
      add('strap', new BoxGeometry(0.05, 0.16, 0.012), strap, [0.45, 0.32, 2.36]);
      add('strap', new BoxGeometry(0.05, 0.16, 0.012), strap, [-0.45, 0.36, -2.0]);
      const fine = detail > 1 ? 1 : 0.5;
      const seg = (v: number): number => Math.max(3, Math.round(v * fine));
      add('driver', new CapsuleGeometry(0.19, 0.3, seg(4), seg(12)).scale(1.2, 1, 0.75), { color: 0x1c3640, rough: 0.9, kind: 'driver' }, [0, 0.52, 0.2]);
      add('driver', new SphereGeometry(0.145, seg(24), seg(18)).scale(0.92, 1, 1.12), { color: 0xe8e4da, rough: 0.25, kind: 'driver' }, [0, 0.925, 0.24]);
      add('driver', new SphereGeometry(0.147, seg(20), seg(10), Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.36, Math.PI * 0.2).scale(0.94, 1, 1.13), { color: 0x050607, rough: 0.08, kind: 'driver' }, [0, 0.925, 0.24]);
      return out;
    };
  }

  private cockpit(gltf: GLTF): { wheel: Parts; sleeve: BufferGeometry } {
    const suit: Finish = { color: 0x24505f, rough: 0.92, kind: 'inside' };
    const glove: Finish = { color: 0xc9421a, rough: 0.85, kind: 'inside' };
    const node = gltf.scene.getObjectByName('steering')!;
    node.updateMatrix();
    this.seat.copy(node.matrix);
    const list = take(gltf, 'steering').map((o) => ({ name: 'steering wheel', g: finish(o.g, { ...(FINISH[o.name] ?? TRIM), kind: 'inside' }) }));
    for (const s of [-1, 1]) {
      const hand = new Vector3(s * 0.152, 0.25, 0.012);
      const add = (g: BufferGeometry): void => { list.push({ name: 'glove', g: finish(g.translate(hand.x, hand.y, hand.z), glove) }); };
      add(new CapsuleGeometry(0.03, 0.05, 6, 12).scale(0.85, 1, 1.25).rotateX(Math.PI / 2));
      for (let i = 0; i < 4; i++) add(new CapsuleGeometry(0.0115, 0.042, 4, 8).rotateZ(Math.PI / 2).translate(-s * 0.012, 0.03, -0.036 + i * 0.024));
      add(new CapsuleGeometry(0.012, 0.035, 4, 8).rotateZ(s * 0.9).translate(-s * 0.03, -0.012, 0.036));
      this.hands.push({ hand, elbow: new Vector3(s * 0.3, 0.56, 0.5) });
    }
    const wheel = this.merge('steering', list);
    wheel.matrix.copy(this.seat);
    return { wheel, sleeve: finish(new CylinderGeometry(0.036, 0.055, 1, 14).translate(0, 0.5, 0), suit) };
  }

  /** Picks the level of detail of each car and writes all instances. */
  update(camera: PerspectiveCamera, frustum: Frustum, shadows: ShadowView[], hero: CarView, inside: boolean, dt: number, ghost: Matrix4 | null = null): void {
    for (const b of this.batches) b.begin();
    if (ghost) this.ghost.add(ghost);
    const lens = 1.25 / (2 * Math.tan((camera.fov * Math.PI) / 360));
    let fine = 0;
    order.length = 0;
    for (const car of this.cars) { if (car.gone) { size[car.index] = 0; continue; } size[car.index] = lens / Math.max(0.5, camera.position.distanceTo(car.root.position)); order.push(car); }
    order.sort((a, b) => size[b.index]! - size[a.index]!);
    for (const car of order) {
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
        this.bodies[level]!.add(world, id, car.braking ? 1 : 0, car.dirt, car === hero && inside ? 1 : 0, car.hurt);
        if (level < 2 && !(car === hero && inside)) this.glass[level]!.add(world);
        for (let w = 0; w < 4; w++) {
          this.wheels[level]!.add(car.wheels[w]!, id, car.spin[w]!, car.dirt);
          if (level < 2 && car.blur[w]! > 0.02) this.discs.add(car.wheels[w]!, car.blur[w]! * 0.82);
        }
        if (level < 2 || share > 0.015) this.contacts.add(car.contact, car.contactDark);
      }
      for (const s of shadows) {
        if (!s.frustum.intersectsSphere(ball)) continue;
        this.castBodies[s.tier]!.add(car.root.matrixWorld, id, 0, 0, 0, car.hurt);
        for (let w = 0; w < 4; w++) this.castWheels[s.tier]!.add(car.wheels[w]!, id);
      }
    }
    this.screen.visible = inside;
    if (inside) this.onboard(hero, dt);
    else if (size[hero.index]! > 0.1) this.turnWheel(hero);
    for (const b of this.batches) b.end();
  }

  private turnWheel(car: CarView): Matrix4 {
    m1.makeRotationY(-car.steer * 3.2).premultiply(this.seat);
    m2.multiplyMatrices(car.root.matrixWorld, m1);
    this.steering.add(m2, car.index);
    return m1;
  }

  private onboard(car: CarView, dt: number): void {
    const turned = this.turnWheel(car).clone();
    for (const { hand, elbow } of this.hands) {
      p.copy(hand).applyMatrix4(turned).sub(elbow);
      const l = p.length();
      q.setFromUnitVectors(up.set(0, 1, 0), p.divideScalar(l));
      m2.compose(elbow, q, side.set(1, l - 0.02, 1)).premultiply(car.root.matrixWorld);
      this.sleeves.add(m2, car.index);
    }
    this.screen.matrixWorld.copy(car.root.matrixWorld);
    this.screen.matrix.copy(car.root.matrixWorld);
    // Real dashes refresh slowly too, and each picture is an upload to the graphics card.
    this.displayAge += dt;
    if (this.displayAge > 1 / 12 || dt === 0) { this.displayAge = 0; this.drawDisplay(car.state!); }
  }

  private drawDisplay(state: CarState): void {
    const speed = Math.round(Math.abs(state.speed) * 3.6);
    const lit = Math.round((Math.min(1, state.rpm / this.spec.maxRpm) ** 1.6) * 14);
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
    if (hero.state) this.drawDisplay(hero.state);
  }
}

const ball = new Sphere(new Vector3(), 2.9);
const order: CarView[] = [];
const size: number[] = [];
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
