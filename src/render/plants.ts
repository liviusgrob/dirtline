// Trees from branch cards, grass and shrubs. Leaves let the low sun through.

import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Matrix4, Mesh, MeshDepthMaterial, MeshStandardMaterial, Quaternion, RGBADepthPacking, Vector3, type Material, type Texture,
} from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, lerp, smoothstep } from '../sim/math.ts';
import { fbm2, makeRng, noise2, type Rng } from '../sim/rng.ts';
import type { Track } from '../sim/track.ts';
import type { Fields, Thing } from './field.ts';
import { toLens } from './cameras.ts';
import { dryness, visualHeight } from './ground.ts';
import type { Lighting, ShaderPatch } from './lighting.ts';

export const wind = { value: 0 };

/** Light that shines through a leaf when the sun is behind it. */
function leafPatch(key: string, translucency: number, tint: string, sway: number, bark?: Texture): ShaderPatch {
  return {
    key,
    apply(shader) {
      shader.uniforms.uWind = wind;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uWind; attribute float aFlex;')
        .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec3 root = instanceMatrix[3].xyz;
            float gust = sin(uWind * 1.3 + root.x * 0.11 + root.z * 0.07) + 0.5 * sin(uWind * 3.1 + root.x * 0.9 + position.x * 3.0);
            transformed.xz += vec2(0.8, 0.35) * gust * aFlex * ${sway.toFixed(3)};
          #endif`);
      if (bark) {
        // Trunk and crown are one mesh: aBark tells the trunk from the leaves.
        shader.uniforms.tBark = { value: bark };
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float aBark; varying float vBark;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBark = aBark;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vBark; uniform sampler2D tBark;')
          .replace('#include <map_fragment>', 'diffuseColor *= vBark > 0.5 ? vec4(texture2D(tBark, vMapUv).rgb * vec3(0.69, 0.578, 0.479), 1.0) : texture2D(map, vMapUv);');
      }
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <lights_physical_pars_fragment>', /* glsl */`#include <lights_physical_pars_fragment>
          void RE_Direct_Leaf(const in IncidentLight light, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cn, const in PhysicalMaterial mat, inout ReflectedLight r) {
            float ndl = dot(n, light.direction);
            float front = clamp((ndl + 0.35) / 1.35, 0.0, 1.0);
            float through = clamp((-ndl + 0.5) / 1.5, 0.0, 1.0);
            float toward = pow(clamp(dot(-v, light.direction), 0.0, 1.0), 5.0);
            vec3 trans = mat.diffuseColor * ${tint} * (0.45 * through + 1.5 * toward) * ${translucency.toFixed(2)}${bark ? ' * (1.0 - vBark)' : ''};
            r.directDiffuse += light.color * RECIPROCAL_PI * (mat.diffuseColor * front + trans);
          }
          #undef RE_Direct
          #define RE_Direct RE_Direct_Leaf`);
    },
  };
}

interface Builder { pos: number[]; nor: number[]; uv: number[]; flex: number[]; index: number[] }
const builder = (): Builder => ({ pos: [], nor: [], uv: [], flex: [], index: [] });

function toGeometry(b: Builder): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(b.pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(b.nor), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(b.uv), 2));
  g.setAttribute('aFlex', new BufferAttribute(new Float32Array(b.flex), 1));
  g.setIndex(b.index);
  g.computeBoundingSphere();
  return g;
}

/** One bent branch card; `u0..u1` picks the picture in the atlas. */
function card(b: Builder, root: Vector3, dir: Vector3, side: Vector3, len: number, width: number, droop: number, u0: number, u1: number, segments: number, centre: Vector3): void {
  const base = b.pos.length / 3;
  const p = new Vector3();
  const n = new Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    for (const s of [-1, 1]) {
      p.copy(root).addScaledVector(dir, len * t).addScaledVector(side, (s * width) / 2);
      p.y -= droop * len * t * t + Math.abs(s) * width * 0.08;
      b.pos.push(p.x, p.y, p.z);
      // Normals point away from the crown, so the tree is shaded as one volume.
      n.copy(p).sub(centre).normalize();
      n.y = n.y * 0.6 + 0.35;
      n.normalize();
      b.nor.push(n.x, n.y, n.z);
      b.uv.push(s < 0 ? u0 : u1, 1 - t); // KTX2: v = 0 is the top row
      b.flex.push(t * len * 0.35 + p.y * 0.05);
    }
  }
  for (let i = 0; i < segments; i++) {
    const a = base + i * 2;
    b.index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
}

function trunk(height: number, radius: number, sides: number, lean: number): BufferGeometry {
  const b = builder();
  const rings = sides > 5 ? 5 : 2;
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const rad = radius * (1 - 0.93 * t) * (r === 0 ? 1.35 : 1);
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      b.pos.push(Math.cos(a) * rad + lean * t * t, height * t - 0.2, Math.sin(a) * rad);
      b.nor.push(Math.cos(a), 0.1, Math.sin(a));
      b.uv.push((i / sides) * 2, (height * t) / 1.6);
      b.flex.push(height * t * 0.05);
    }
  }
  for (let r = 0; r < rings; r++) for (let i = 0; i < sides; i++) {
    const a = r * (sides + 1) + i;
    b.index.push(a, a + sides + 1, a + 1, a + 1, a + sides + 1, a + sides + 2);
  }
  return toGeometry(b);
}

/** Crown and trunk in one mesh. */
function join(crown: BufferGeometry, stem: BufferGeometry): BufferGeometry {
  const g = mergeGeometries([crown, stem])!;
  const flag = new Float32Array(g.getAttribute('position').count);
  flag.fill(1, crown.getAttribute('position').count);
  g.setAttribute('aBark', new BufferAttribute(flag, 1));
  return g;
}

function makeTree(kind: 'fir' | 'pine', seed: number, detail: number): BufferGeometry {
  const rnd = makeRng(seed);
  const b = builder();
  const height = kind === 'fir' ? 11.5 : 12.5;
  const lean = (rnd() - 0.5) * (kind === 'fir' ? 0.2 : 0.9);
  const sector = kind === 'fir' ? 0 : 0.5;
  const dir = new Vector3();
  const side = new Vector3();
  const root = new Vector3();
  const centre = new Vector3();
  const place = (t: number, len: number, rise: number, droop: number, width: number, segs: number, angle: number): void => {
    dir.set(Math.cos(angle) * Math.cos(rise), Math.sin(rise), Math.sin(angle) * Math.cos(rise));
    side.set(-Math.sin(angle), (rnd() - 0.5) * 0.7, Math.cos(angle)).normalize();
    root.set(lean * t * t, height * t, 0);
    centre.set(lean * t * t, height * t - len * 0.35, 0);
    const u = sector + (rnd() < 0.5 ? 0 : 0.25);
    card(b, root, dir, side, len, width, droop, u + 0.004, u + 0.246, segs, centre);
  };
  if (kind === 'fir') {
    const whorls = Math.round(24 * detail) + 5;
    const slim = 0.85 + rnd() * 0.35;
    for (let i = 0; i < whorls; i++) {
      const t = 0.07 + 0.89 * (i / (whorls - 1)) ** 0.92;
      const len = (3.0 * (1 - t) ** 0.82 + 0.32) * slim * (0.86 + 0.28 * rnd());
      const n = Math.max(3, Math.round((detail > 0.5 ? 8 : 4) * (1 - 0.55 * t)));
      const turn = rnd() * 6.28;
      for (let k = 0; k < n; k++) place(t + (rnd() - 0.5) * 0.02, len, lerp(-0.12, 0.62, t * t), 0.2 * (1 - t), len * lerp(detail > 0.5 ? 0.62 : 1.15, 0.8, t), detail > 0.5 ? 3 : 1, turn + (k / n) * 6.28 + (rnd() - 0.5) * 0.4);
    }
  } else {
    const clusters = Math.round(46 * detail) + 14;
    for (let i = 0; i < clusters; i++) {
      const t = 0.46 + 0.52 * (i / clusters);
      const round = Math.sin(clamp((t - 0.4) / 0.62, 0, 1) * Math.PI) ** 0.7;
      const len = (0.8 + 2.1 * round) * (0.75 + 0.5 * rnd());
      const a = rnd() * 6.28;
      place(t, len, 0.1 + 0.55 * rnd(), 0.05, len * (detail > 0.5 ? 0.7 : 1.1), detail > 0.5 ? 2 : 1, a);
      if (detail > 0.5) place(t, len * 0.85, 0.35 + 0.5 * rnd(), 0, len * 0.7, 2, a + 0.5);
    }
    place(0.96, 1.3, 1.3, 0, 1.0, 1, rnd() * 6.28);
    place(0.96, 1.3, 1.3, 0, 1.0, 1, rnd() * 6.28);
  }
  return join(toGeometry(b), trunk(height * 0.98, kind === 'fir' ? 0.17 : 0.2, detail > 0.5 ? 9 : 4, lean));
}

export interface TreeSpot { x: number; z: number; scale: number; yaw: number; kind: number; edge: number }

/** Where trees stand. Shared with the physics, so trunks near the track are solid. */
export function treeSpots(track: Track, seed: number, sun: { x: number; z: number }): TreeSpot[] {
  const rnd = makeRng(seed * 31 + 5);
  const out: TreeSpot[] = [];
  const cell = 5.2;
  const lens = toLens(track);
  const { minX, maxX, minZ, maxZ } = track.bounds;
  for (let gx = minX + 4; gx < maxX - 4; gx += cell) {
    for (let gz = minZ + 4; gz < maxZ - 4; gz += cell) {
      const x = gx + rnd() * cell;
      const z = gz + rnd() * cell;
      const keep = rnd();
      const scale = 0.62 + rnd() * 0.62;
      const yaw = rnd() * 6.28;
      const pick = rnd();
      const at = track.locate(x, z);
      if (at.edge < 11 || lens(x, z) < 9) continue;
      const wood = fbm2(x / 48, z / 48, 3, 90);
      // Forest closes in with distance; near the track only groups and single trees.
      let density = smoothstep(0.12, 0.42, wood) * smoothstep(12, 26, at.edge) * 0.55 + smoothstep(48, 74, at.edge) * 0.95;
      // Keep a gap towards the sun, or the track would lie in shadow all the way.
      const p = track.position(at.s, 0);
      const l = Math.hypot(x - p.x, z - p.z);
      const toSun = ((x - p.x) * sun.x + (z - p.z) * sun.z) / Math.max(l, 1) / Math.hypot(sun.x, sun.z);
      if (toSun > 0.3 && at.edge < 62) density *= 0.1;
      if (keep > density) continue;
      out.push({ x, z, scale, yaw, kind: Math.floor(pick * 4.999), edge: at.edge });
    }
  }
  return out;
}

const UP = new Vector3(0, 1, 0);

export interface PlantOptions { grass: number }

export class Plants {
  readonly group = new Group();

  constructor(track: Track, lighting: Lighting, fields: Fields, spots: TreeSpot[], tex: { treeCards: Texture; grassCards: Texture; bark: Texture }, models: { shrub: GLTF; dryGrass: GLTF }, options: PlantOptions) {
    this.trees(track, lighting, fields, spots, tex);
    if (options.grass > 0) this.grass(track, lighting, fields, tex.grassCards, options.grass);
    this.details(track, lighting, fields, models, options.grass);
  }

  private trees(track: Track, lighting: Lighting, fields: Fields, spots: TreeSpot[], tex: { treeCards: Texture; bark: Texture }): void {
    const leaves = lighting.setup(new MeshStandardMaterial({ map: tex.treeCards, alphaTest: 0.36, side: DoubleSide, roughness: 0.8 }), leafPatch('tree', 0.5, 'vec3(1.25,1.2,0.5)', 0.012, tex.bark));
    // Keep crown normals as built: with DoubleSide three would flip them per face.
    unflip(leaves);
    const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
    depth.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float aBark; varying float vBark;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBark = aBark;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vBark;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a = max(diffuseColor.a, vBark);');
    };
    const kinds = ['fir', 'fir', 'fir', 'pine', 'pine'] as const;
    const full = kinds.map((kind, k) => makeTree(kind, 300 + k * 7, 1));
    const far = kinds.map((kind, k) => makeTree(kind, 300 + k * 7, 0.22));
    const things: Thing[] = spots.map((s) => {
      const v = 0.78 + 0.4 * ((s.yaw * 13) % 1);
      return {
        m: new Matrix4().compose(new Vector3(s.x, track.height(s.x, s.z) - 0.1, s.z), new Quaternion().setFromAxisAngle(UP, s.yaw), new Vector3(s.scale, s.scale * (0.92 + 0.2 * ((s.yaw * 7) % 1)), s.scale)),
        c: new Color(v * (0.95 + 0.2 * ((s.yaw * 5) % 1)), v, v * 0.92), shape: s.kind,
      };
    });
    fields.add(things, {
      name: 'trees', size: 24, material: leaves, order: 4,
      levels: [{ shapes: full, to: 30 }, { shapes: far, to: Infinity }],
      casters: [far, far, far], casterDepth: depth,
    }, this.group);
  }

  /** Patches of grass tufts. The dry variant follows the dry ground texture. */
  private grass(track: Track, lighting: Lighting, fields: Fields, cards: Texture, density: number): void {
    const material = lighting.setup(new MeshStandardMaterial({ map: cards, alphaTest: 0.34, side: DoubleSide, roughness: 0.9 }), leafPatch('grass', 0.6, 'vec3(1.12,1.05,0.7)', 0.05));
    unflip(material);
    const rnd = makeRng(977);
    const size = 1.5;
    // Fewer and wider tufts with distance; the first tufts are the same ones.
    const shapes = (count: number, wide: number): BufferGeometry[] => [0, 1].flatMap((row) => [0, 1].map((i) => tuftPatch(makeRng(60 + row * 10 + i), size, row === 1, count, wide)));
    const things: Thing[] = [];
    const { minX, maxX, minZ, maxZ } = track.bounds;
    const normal = new Vector3();
    const q = new Quaternion();
    const turn = new Quaternion();
    const rnd2 = makeRng(978);
    const lens = toLens(track);
    for (let gx = minX; gx < maxX; gx += size) {
      for (let gz = minZ; gz < maxZ; gz += size) {
        const x = gx + rnd() * 0.6;
        const z = gz + rnd() * 0.6;
        const roll = rnd();
        const yaw = rnd() * 6.28;
        const vary = rnd();
        const at = track.locate(x, z);
        if (at.edge < 0.9 || at.edge > 40 || lens(x, z) < 2.5) continue;
        // Bare near the track, dense in the meadow, thinner far away where the texture is enough.
        const bare = noise2(x / 5, z / 5, 33) * 0.35;
        const cover = smoothstep(0.9, 4.6, at.edge + bare * 4) * (1 - 0.72 * smoothstep(14, 36, at.edge));
        if (roll > cover * density) continue;
        const dry = dryness(x, z, at);
        const s = (0.62 + 0.55 * vary) * lerp(0.62, 1.15, smoothstep(1, 8, at.edge)) * (1 + 0.45 * smoothstep(16, 36, at.edge));
        const e = 0.7;
        normal.set(track.height(x - e, z) - track.height(x + e, z), 2 * e, track.height(x, z - e) - track.height(x, z + e)).normalize();
        q.setFromUnitVectors(UP, normal).multiply(turn.setFromAxisAngle(UP, yaw));
        const m = new Matrix4().compose(new Vector3(x, visualHeight(track, x, z, at) - 0.03, z), q, new Vector3(1 + s * 0.3, s, 1 + s * 0.3));
        const v = 0.72 + 0.4 * vary;
        const kind = (dry + (vary - 0.5) * 0.5 > 0.5 ? 2 : 0) + Math.floor(yaw) % 2;
        const dusty = 1 - smoothstep(1, 9, at.edge);
        things.push({ m, shape: kind, rank: rnd2(), c: kind > 1 ? new Color(v * 0.74, v * 0.74, v * 0.92) : new Color(v * lerp(0.92, 1.05, dusty), v * lerp(0.95, 0.94, dusty), v * lerp(0.95, 0.86, dusty)) });
      }
    }
    fields.add(things, {
      name: 'grass', size: 12, material, order: 6,
      levels: [{ shapes: shapes(26, 1), to: 16 }, { shapes: shapes(13, 1.35), to: 42 }, { shapes: shapes(7, 1.75), to: 150, share: (d) => 1.2 - d / 190 }],
    }, this.group);
  }

  private details(track: Track, lighting: Lighting, fields: Fields, models: { shrub: GLTF; dryGrass: GLTF }, density: number): void {
    const rnd = makeRng(1234);
    const lens = toLens(track);
    const { minX, maxX, minZ, maxZ } = track.bounds;
    const sets: [GLTF, number, number, number, number, number, string, number[]][] = [
      // model, tries, min edge, max edge, scale from, scale to, shader key
      [models.shrub, (1500 * density * track.length) / 330, 4, 40, 2.2, 5.2, 'shrub', [10, 28, 130]],
      [models.dryGrass, (5200 * density * track.length) / 330, 1.2, 16, 0.9, 2.1, 'drygrass', [7, 18, 70]],
    ];
    for (const [gltf, tries, lo, hi, s0, s1, key, reach] of sets) {
      const all: Mesh[] = [];
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((o) => { if ((o as Mesh).isMesh) all.push(o as Mesh); });
      const meshes = all.filter((m) => !/_l\d$/.test(m.name)).slice(0, 3);
      const src = meshes[0]!.material as MeshStandardMaterial;
      const material = lighting.setup(new MeshStandardMaterial({ map: src.map, alphaTest: 0.4, side: DoubleSide, roughness: 0.85 }), leafPatch(key, 0.7, 'vec3(1.2,1.1,0.6)', 0.02));
      unflip(material);
      const things: Thing[] = [];
      for (let i = 0; i < tries; i++) {
        const s = rnd() * track.length;
        const side = rnd() < 0.5 ? -1 : 1;
        const p = track.position(s, side * (track.sample(track.width, s) + lerp(lo, hi, rnd() ** 1.6)));
        if (p.x < minX || p.x > maxX || p.z < minZ || p.z > maxZ) continue;
        const at = track.locate(p.x, p.z);
        if (at.edge < lo || noise2(p.x / 7, p.z / 7, key.length) < -0.1 || lens(p.x, p.z) < (key === 'shrub' ? 13 : 7)) continue;
        const k = lerp(s0, s1, rnd());
        const mesh = Math.floor(rnd() * meshes.length);
        const m = new Matrix4().compose(new Vector3(p.x, visualHeight(track, p.x, p.z, at) - 0.02, p.z), new Quaternion().setFromAxisAngle(UP, rnd() * 6.28), new Vector3(k, k * (0.8 + 0.4 * rnd()), k));
        const v = 0.8 + 0.35 * rnd();
        things.push({ m, shape: mesh, rank: -k, c: new Color(v, v, v * 0.94) });
      }
      const level = (suffix: string): BufferGeometry[] => meshes.map((mesh) => {
        const own = all.find((m) => m.name === mesh.name + suffix)!;
        const g = plain(own.geometry).applyMatrix4(own.matrixWorld);
        const pos = g.getAttribute('position');
        const flex = new Float32Array(pos.count);
        for (let j = 0; j < pos.count; j++) flex[j] = Math.max(0, pos.getY(j)) * 0.4;
        g.setAttribute('aFlex', new BufferAttribute(flex, 1));
        return g;
      });
      fields.add(things, {
        name: key, size: 14, material, order: 5,
        levels: [{ shapes: level(''), to: reach[0]! }, { shapes: level('_l1'), to: reach[1]! }, { shapes: level('_l2'), to: reach[2]!, share: (d) => 1.35 - d / reach[2]! }],
      }, this.group);
    }
  }
}

/** Copies a quantised geometry into plain floats. */
export function plain(src: BufferGeometry): BufferGeometry {
  const g = new BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const a = src.getAttribute(name);
    if (!a) continue;
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(name, new BufferAttribute(out, a.itemSize));
  }
  if (src.index) g.setIndex(src.index.clone());
  return g;
}

function unflip(m: Material): void {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    prev.call(m, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;');
  };
}

function tuftPatch(rnd: Rng, size: number, dry: boolean, count: number, wide: number): BufferGeometry {
  const b = builder();
  for (let i = 0; i < count; i++) {
    const x = (rnd() - 0.5) * size;
    const z = (rnd() - 0.5) * size;
    const narrow = 0.34 + rnd() * 0.26;
    const h = narrow * (0.75 + rnd() * 0.5);
    const w = narrow * wide;
    const sprite = Math.floor(rnd() * 5);
    const a0 = rnd() * Math.PI;
    // Atlas: five columns, green row on top, tufts fill the lower part of a cell.
    const u0 = sprite / 5 + 0.006;
    const u1 = (sprite + 1) / 5 - 0.006;
    const v0 = dry ? 0.997 : 0.497;
    const v1 = v0 - 0.31;
    for (const turn of [0, Math.PI / 2]) {
      const c = Math.cos(a0 + turn) * w * 0.5;
      const s = Math.sin(a0 + turn) * w * 0.5;
      const lx = (rnd() - 0.5) * 0.1;
      const lz = (rnd() - 0.5) * 0.1;
      const base = b.pos.length / 3;
      b.pos.push(x - c, 0, z - s, x + c, 0, z + s, x - c + lx, h, z - s + lz, x + c + lx, h, z + s + lz);
      for (const top of [0, 0, 1, 1]) { b.nor.push(lx * 2, 1, lz * 2); b.flex.push(top * h); }
      b.uv.push(u0, v0, u1, v0, u0, v1, u1, v1);
      b.index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }
  return toGeometry(b);
}
