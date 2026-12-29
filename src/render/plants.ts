// Pines and birches, grass and shrubs. Leaves let the low sun through.

import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Matrix4, Mesh, MeshDepthMaterial, MeshStandardMaterial, Quaternion, RGBADepthPacking, Vector3, type Material, type Texture,
} from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { lerp, smoothstep } from '../sim/math.ts';
import { fbm2, makeRng, noise2, type Rng } from '../sim/rng.ts';
import type { Track } from '../sim/track.ts';
import type { Fields, Thing } from './field.ts';
import { toLens } from './cameras.ts';
import { dryness, SLAB, visualHeight } from './ground.ts';
import type { Lighting, ShaderPatch } from './lighting.ts';

export const wind = { value: 0 };

/** Bark, twigs and whole trees are layers of one array texture: `aTree` = u, v, layer, is wood. */
function treeSkin(shader: { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string }, layers: Texture): void {
  shader.uniforms.tTrees = { value: layers };
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 aTree; varying vec2 vLeaf; varying float vLayer; varying float vWood;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeaf = aTree.xy; vLayer = aTree.z; vWood = aTree.w;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform mediump sampler2DArray tTrees; varying vec2 vLeaf; varying float vLayer; varying float vWood;')
    .replace('#include <map_fragment>', 'diffuseColor *= texture(tTrees, vec3(vLeaf, floor(vLayer + 0.5)));');
}

/** Light that shines through a leaf when the sun is behind it. */
function leafPatch(key: string, translucency: number, tint: string, sway: number, trees?: Texture): ShaderPatch {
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
      if (trees) treeSkin(shader, trees);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <lights_physical_pars_fragment>', /* glsl */`#include <lights_physical_pars_fragment>
          void RE_Direct_Leaf(const in IncidentLight light, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cn, const in PhysicalMaterial mat, inout ReflectedLight r) {
            float ndl = dot(n, light.direction);
            float front = clamp((ndl + 0.35) / 1.35, 0.0, 1.0);
            float through = clamp((-ndl + 0.5) / 1.5, 0.0, 1.0);
            float toward = pow(clamp(dot(-v, light.direction), 0.0, 1.0), 5.0);
            vec3 trans = mat.diffuseColor * ${tint} * (0.45 * through + 1.5 * toward) * ${translucency.toFixed(2)}${trees ? ' * (1.0 - vWood)' : ''};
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

/** Kinds of trees as tools/build-trees.mjs numbers them: six pines, two birches. */
const YOUNG = 5, BIRCH = 6;

export interface TreeSpot { x: number; z: number; scale: number; yaw: number; kind: number; edge: number; /** Radius of the trunk. */ trunk: number }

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
      const size = rnd();
      const yaw = rnd() * 6.28;
      const pick = rnd();
      const at = track.locate(x, z);
      if (at.edge < 11 || lens(x, z) < 9) continue;
      if (track.def.open) {
        // An airfield: wood only at the horizon, before it a few birches in twos and threes.
        if (track.paved(x, z) > 0) continue;
        const group = smoothstep(0.34, 0.5, fbm2(x / 34, z / 34, 2, 66)) * smoothstep(30, 44, at.edge) * (1 - smoothstep(70, 90, at.edge));
        if (keep > group * 0.13 + (at.d < 0 ? 0 : 1) * smoothstep(100, 128, at.edge + 22 * noise2(x / 60, z / 60, 91)) * 0.95) continue;
        const far = at.d > 0 && at.edge > 88;
        const kind = far && pick > 0.3 ? Math.floor(((pick * 31.7) % 1) * 4.999) : BIRCH + (yaw > 3.1 ? 1 : 0);
        const scale = (far ? 0.7 : 0.6) + size * 0.42;
        out.push({ x, z, scale, yaw, kind, edge: at.edge, trunk: 0.16 * scale });
        continue;
      }
      const wood = fbm2(x / 48, z / 48, 3, 90);
      // Forest closes in with distance; near the track only groups and single trees.
      let density = smoothstep(0.12, 0.42, wood) * smoothstep(12, 26, at.edge) * 0.55 + smoothstep(48, 74, at.edge) * 0.95;
      // Keep a gap towards the sun, or the track would lie in shadow all the way.
      const p = track.position(at.s, 0);
      const l = Math.hypot(x - p.x, z - p.z);
      const toSun = ((x - p.x) * sun.x + (z - p.z) * sun.z) / Math.max(l, 1) / Math.hypot(sun.x, sun.z);
      if (toSun > 0.3 && at.edge < 62) density *= 0.1;
      if (keep > density) continue;
      // Birches in groups, young pines along the edge of the wood.
      const birch = smoothstep(0.05, 0.3, fbm2(x / 30, z / 30, 2, 41)) * (1 - 0.6 * smoothstep(40, 80, at.edge));
      const young = 0.34 * (1 - smoothstep(20, 50, at.edge));
      const kind = pick < birch * 0.75 ? BIRCH + (yaw > 3.1 ? 1 : 0) : (pick * 7.3) % 1 < young ? YOUNG : Math.floor(((pick * 31.7) % 1) * 4.999);
      const scale = kind === YOUNG ? 0.8 + size * 0.7 : kind >= BIRCH ? 0.75 + size * 0.45 : 0.72 + size * 0.36;
      out.push({ x, z, scale, yaw, kind, edge: at.edge, trunk: (kind === YOUNG ? 0.05 : kind >= BIRCH ? 0.16 : 0.24) * scale });
    }
  }
  return out;
}

const UP = new Vector3(0, 1, 0);

export interface PlantOptions { grass: number; bushes: number }

export class Plants {
  readonly group = new Group();

  constructor(track: Track, lighting: Lighting, fields: Fields, spots: TreeSpot[], tex: { treeLayers: Texture; grassCards: Texture }, models: { trees: GLTF; shrub: GLTF; dryGrass: GLTF }, options: PlantOptions) {
    this.trees(track, lighting, fields, spots, tex.treeLayers, models.trees);
    if (options.grass > 0) this.grass(track, lighting, fields, tex.grassCards, options.grass);
    this.details(track, lighting, fields, models, options.bushes);
  }

  private trees(track: Track, lighting: Lighting, fields: Fields, spots: TreeSpot[], layers: Texture, file: GLTF): void {
    const leaves = lighting.setup(new MeshStandardMaterial({ alphaTest: 0.4, side: DoubleSide, roughness: 0.85 }), leafPatch('tree', 0.55, 'vec3(1.25,1.2,0.5)', 0.035, layers));
    // Keep crown normals as built: with DoubleSide three would flip them per face.
    unflip(leaves);
    const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, alphaTest: 0.4, side: DoubleSide });
    depth.onBeforeCompile = (shader) => treeSkin(shader as never, layers);
    const level = (k: number): BufferGeometry[] => [0, 1, 2, 3, 4, 5, 6, 7].map((kind) => {
      const mesh = file.scene.getObjectByName(`tree_${kind}_${k}`) as Mesh;
      mesh.updateMatrix();
      const g = plain(mesh.geometry).applyMatrix4(mesh.matrix);
      const src = mesh.geometry.getAttribute('_tree');
      const skin = new Float32Array(src.count * 4), flex = new Float32Array(src.count);
      for (let i = 0; i < src.count; i++) {
        const code = Math.round(src.getZ(i) * 16);
        skin.set([src.getX(i) * 32, src.getY(i) * 32, code % 8, code >> 3], i * 4);
        flex[i] = src.getW(i);
      }
      g.setAttribute('aTree', new BufferAttribute(skin, 4));
      g.setAttribute('aFlex', new BufferAttribute(flex, 1));
      return g;
    });
    const things: Thing[] = spots.map((s) => {
      const v = 0.85 + 0.35 * ((s.yaw * 13) % 1);
      const c = s.kind >= BIRCH ? new Color(v * 1.12, v * 0.92, v * 0.8) : new Color(v * (0.92 + 0.14 * ((s.yaw * 5) % 1)), v * 0.9, v * 0.86);
      return { m: new Matrix4().compose(new Vector3(s.x, track.height(s.x, s.z) - 0.06, s.z), new Quaternion().setFromAxisAngle(UP, s.yaw), new Vector3(s.scale, s.scale * (0.92 + 0.16 * ((s.yaw * 7) % 1)), s.scale)), c, shape: s.kind };
    });
    const [near, middle, far] = [level(0), level(1), level(2)] as [BufferGeometry[], BufferGeometry[], BufferGeometry[]];
    fields.add(things, {
      name: 'trees', size: 24, material: leaves, order: 4, lens: 0.8,
      levels: [{ shapes: near, to: 24 }, { shapes: middle, to: 62 }, { shapes: far, to: Infinity }],
      casters: [middle, far, far], casterDepth: depth,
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
    const lens = toLens(track), paved = track.slabs.length > 0;
    for (let gx = minX; gx < maxX; gx += size) {
      for (let gz = minZ; gz < maxZ; gz += size) {
        const x = gx + rnd() * 0.6;
        const z = gz + rnd() * 0.6;
        const roll = rnd();
        const yaw = rnd() * 6.28;
        const vary = rnd();
        const at = track.locate(x, z);
        if (at.edge < 0.9 || at.edge > (track.def.open ? 62 : 40) || lens(x, z) < 2.5) continue;
        // Bare near the track, dense in the meadow, thinner far away where the texture is enough.
        const bare = noise2(x / 5, z / 5, 33) * 0.35;
        const cover = smoothstep(0.9, 4.6, at.edge + bare * 4) * (1 - (track.def.open ? 0.8 : 0.72) * smoothstep(track.def.open ? 10 : 14, 36, at.edge));
        if (roll > cover * density) continue;
        if (paved && track.paved(x, z) > 0.1) continue;
        const dry = dryness(x, z, at, track.def.open);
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
    this.joints(track, things, density);
    fields.add(things, {
      name: 'grass', size: 12, material, order: 6,
      levels: [{ shapes: shapes(26, 1), to: 16 }, { shapes: shapes(13, 1.35), to: 42 }, { shapes: shapes(7, 1.75), to: 150, share: (d) => 1.2 - d / 190 }],
    }, this.group);
  }

  /** Grass that has grown out of the joints of the old concrete; low where cars drive, dense where they never do. */
  private joints(track: Track, things: Thing[], density: number): void {
    const rnd = makeRng(501), L = 1.5;
    for (const b of track.slabs) for (const across of [false, true]) {
      const [far, wide] = across ? [b.width, b.length] : [b.length, b.width];
      for (let lane = Math.ceil(-wide / SLAB) * SLAB; lane <= wide; lane += SLAB) for (let t = -far + L / 2; t < far; t += L) {
        const u = across ? lane : t, v = across ? t : lane;
        const x = b.x + b.sin * u + b.cos * v, z = b.z + b.cos * u - b.sin * v;
        const at = track.locate(x, z), out = smoothstep(-3.5, 1, at.edge), pick = rnd(), high = rnd(), order = rnd();
        if (pick > (0.05 + 0.75 * out) * smoothstep(-0.25, 0.25, noise2(x / 9, z / 9, 77)) * (0.4 + 0.6 * density)) continue;
        const s = (0.16 + 0.42 * high) * (0.45 + 0.55 * out), yaw = Math.atan2(b.sin, b.cos) + (across ? Math.PI / 2 : 0), tone = 0.7 + 0.35 * high;
        things.push({ m: new Matrix4().compose(new Vector3(x, visualHeight(track, x, z, at) - 0.02, z), new Quaternion().setFromAxisAngle(UP, yaw), new Vector3(0.16, s, 1)), shape: high > 0.4 ? 2 : 0, rank: order, c: new Color(tone, tone * 0.98, tone * 0.9) });
      }
    }
  }

  private details(track: Track, lighting: Lighting, fields: Fields, models: { shrub: GLTF; dryGrass: GLTF }, density: number): void {
    const rnd = makeRng(1234);
    const lens = toLens(track);
    const { minX, maxX, minZ, maxZ } = track.bounds;
    const sets: [GLTF, number, number, number, number, number, string, number[]][] = [
      // model, tries, min edge, max edge, scale from, scale to, shader key
      [models.shrub, (2000 * density * track.length) / 330, 4, 40, 1.1, 2.3, 'shrub', [10, 28, 130]],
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
        if (at.edge < lo || noise2(p.x / 7, p.z / 7, key.length) < -0.1 || lens(p.x, p.z) < (key === 'shrub' ? 13 : 7) || track.paved(p.x, p.z) > 0) continue;
        if (track.def.open && key === 'shrub' && (at.edge < 14 || rnd() < 0.5)) continue;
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
