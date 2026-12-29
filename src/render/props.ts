// Tyre walls, concrete, boards, gantries, rocks and loose stones.

import {
  BoxGeometry, BufferAttribute, CanvasTexture, Color, CylinderGeometry, DoubleSide, Euler, Group, LinearMipmapLinearFilter, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry,
  Quaternion, SRGBColorSpace, Vector3, type BufferGeometry, type Texture,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { gantryHalf, type Item } from '../sim/layout.ts';
import { lerp } from '../sim/math.ts';
import { makeRng } from '../sim/rng.ts';
import type { Track } from '../sim/track.ts';
import { castIn, type Fields, type Thing } from './field.ts';
import { visualHeight } from './ground.ts';
import type { Lighting } from './lighting.ts';
import { plain } from './plants.ts';

const UP = new Vector3(0, 1, 0);
const yawOf = (a: number): Quaternion => new Quaternion().setFromAxisAngle(UP, a);

function meshes(gltf: GLTF): Mesh[] {
  const out: Mesh[] = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if ((o as Mesh).isMesh) out.push(o as Mesh); });
  return out;
}

/** The parts of a file, each with its coarser copies. */
function detailed(gltf: GLTF, levels: number): Mesh[][] {
  const all = meshes(gltf);
  return all.filter((m) => !/_l\d$/.test(m.name)).map((m) => Array.from({ length: levels }, (_, k) => {
    const found = k === 0 ? m : all.find((o) => o.name === `${m.name}_l${k}`);
    if (!found) throw new Error(`level ${k} of ${m.name} is missing`);
    return found;
  }));
}

/** A part and its coarser copies, centred together, the longest side 1 m. */
function unit(levels: Mesh[]): BufferGeometry[] {
  const all = levels.map((m) => plain(m.geometry).applyMatrix4(m.matrixWorld));
  all[0]!.computeBoundingBox();
  const b = all[0]!.boundingBox!;
  const c = b.getCenter(new Vector3());
  const k = 1 / Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
  for (const g of all) { g.translate(-c.x, -c.y, -c.z); g.scale(k, k, k); g.computeBoundingBox(); }
  return all;
}

/** Gives every corner of a part the same colour, so that parts can share one mesh. */
function tint(g: BufferGeometry, color: Color, uv?: [number, number, number, number]): BufferGeometry {
  const n = g.getAttribute('position').count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(c, i * 3);
  g.setAttribute('color', new BufferAttribute(c, 3));
  const t = g.getAttribute('uv');
  for (let i = 0; i < n; i++) t.setXY(i, uv ? lerp(uv[0], uv[2], t.getX(i)) : WHITE.x, uv ? lerp(uv[1], uv[3], t.getY(i)) : WHITE.y);
  return g;
}

/** Lower parts of everything outdoors are dusty. */
const dusty = (own: boolean) => ({ key: own ? 'dusty' : 'dusty-merged', apply(shader: { vertexShader: string; fragmentShader: string }): void {
  // Merged boards and posts bring their height above the ground along.
  shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${own ? '' : 'attribute float aLow;'} varying float vLow;`).replace('#include <begin_vertex>', `#include <begin_vertex>\nvLow = ${own ? 'position.y' : 'aLow'};`);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLow;')
    .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36,0.285,0.205), 0.18 + 0.5 * (1.0 - smoothstep(0.0, 0.55, vLow)));');
} });

export class Props {
  readonly group = new Group();

  constructor(track: Track, lighting: Lighting, fields: Fields, items: Item[], models: { tyre: GLTF; barrier: GLTF; rocks: GLTF; stones: GLTF }, stoneDensity: number) {
    this.tyres(lighting, fields, items, models.tyre);
    this.barriers(lighting, fields, items, models.barrier);
    this.boards(lighting, items);
    this.jokerSign(lighting, items);
    this.gantries(track, lighting, items);
    this.tape(lighting, items);
    this.rocks(track, lighting, fields, models.rocks);
    this.stones(track, lighting, fields, models.stones, stoneDensity);
  }

  private tyres(lighting: Lighting, fields: Fields, items: Item[], model: GLTF): void {
    const src = detailed(model, 2)[0]!;
    const shapes = src.map((m) => plain(m.geometry).applyMatrix4(m.matrixWorld));
    // Lay the tyre flat, 0.8 m across.
    shapes[0]!.computeBoundingBox();
    const middle = shapes[0]!.boundingBox!.getCenter(new Vector3());
    for (const g of shapes) { g.translate(-middle.x, -middle.y, -middle.z); g.rotateX(Math.PI / 2); g.scale(1.33, 1.5, 1.33); }
    shapes[0]!.computeBoundingBox();
    const box = shapes[0]!.boundingBox!;
    const old = src[0]!.material as MeshStandardMaterial;
    const mat = lighting.setup(new MeshStandardMaterial({ map: old.map, normalMap: old.normalMap, roughness: 0.95, color: 0xffffff }), undefined, 2.6);
    const rnd = makeRng(8);
    const list: Thing[] = [];
    for (const it of items) {
      if (it.type !== 'tyres') continue;
      const paint = Math.floor(it.n / 3) % 2 === 0 ? new Color(3.4, 3.2, 2.9) : new Color(3.2, 0.42, 0.18);
      for (let k = 0; k < 3; k++) {
        const c = k === 1 ? new Color(1.5, 1.42, 1.3) : paint.clone().multiplyScalar(0.75 + 0.3 * rnd());
        list.push({ m: new Matrix4().compose(new Vector3(it.x + (rnd() - 0.5) * 0.09, it.y + 0.1 + k * 0.235, it.z + (rnd() - 0.5) * 0.09), yawOf(rnd() * 6.28), new Vector3(1, 1, 1)), c, shape: 0 });
      }
    }
    // For the sun a tyre is a drum.
    const drum = (sides: number): BufferGeometry[] => [new CylinderGeometry(box.max.x * 0.97, box.max.x * 0.97, (box.max.y - box.min.y) * 0.96, sides)];
    fields.add(list, { name: 'tyres', size: 14, material: mat, order: 2, levels: [{ shapes: [shapes[0]!], to: 14 }, { shapes: [shapes[1]!], to: 160 }], casters: [drum(16), drum(8), drum(6)] }, this.group);
  }

  private barriers(lighting: Lighting, fields: Fields, items: Item[], model: GLTF): void {
    const src = detailed(model, 3)[0]!;
    const shapes = src.map((m) => plain(m.geometry).applyMatrix4(m.matrixWorld));
    shapes[0]!.computeBoundingBox();
    const b = shapes[0]!.boundingBox!;
    const [x, y, z] = [-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2];
    for (const g of shapes) g.translate(x, y, z);
    const old = src[0]!.material as MeshStandardMaterial;
    const mat = lighting.setup(new MeshStandardMaterial({ map: old.map, normalMap: old.normalMap, roughness: 0.92 }), dusty(true));
    const rnd = makeRng(18);
    const list: Thing[] = items.filter((i) => i.type === 'barrier').map((it) => ({
      m: new Matrix4().compose(new Vector3(it.x, it.y - 0.04, it.z), yawOf(it.yaw + Math.PI / 2 + (rnd() - 0.5) * 0.05 + (rnd() < 0.5 ? Math.PI : 0)), new Vector3(0.96, 1, 1)),
      c: new Color().setScalar(0.85 + 0.3 * rnd()), shape: 0,
    }));
    const [fine, mid, coarse] = shapes.map((g) => [g]) as [BufferGeometry[], BufferGeometry[], BufferGeometry[]];
    fields.add(list, { name: 'barriers', size: 14, material: mat, order: 2, levels: [{ shapes: fine, to: 9 }, { shapes: mid, to: 45 }, { shapes: coarse, to: 300 }], casters: [mid, coarse, coarse] }, this.group);
  }

  /** All boards share one picture and one mesh. */
  private boards(lighting: Lighting, items: Item[]): void {
    const back = new Color(0x9a948a);
    const wood = new Color(0x6d5a44);
    const parts: BufferGeometry[] = [];
    for (const it of items) {
      if (it.type !== 'board') continue;
      const look = it.n % BOARDS.length;
      const v = 1 - (look + 1) / (BOARDS.length + 0.1);
      const board = mergeGeometries([
        tint(new PlaneGeometry(3.1, 0.95).translate(0, 0.62, 0.026), new Color(1, 1, 1), [0, v + 0.002, 1, v + 1 / (BOARDS.length + 0.1) - 0.002]),
        tint(new BoxGeometry(3.1, 0.95, 0.05).translate(0, 0.62, 0), back),
        ...[-1.3, 0, 1.3].map((x) => tint(new BoxGeometry(0.07, 1.2, 0.07).translate(x, 0.45, -0.07), wood)),
      ])!;
      low(board);
      parts.push(board.applyMatrix4(new Matrix4().compose(new Vector3(it.x, it.y, it.z), yawOf(it.yaw).multiply(new Quaternion().setFromEuler(new Euler(-0.07, 0, Math.sin(it.n * 7) * 0.012))), new Vector3(1, 1, 1))));
    }
    this.solid(new Mesh(mergeGeometries(parts)!, lighting.setup(new MeshStandardMaterial({ map: boardsTexture(), vertexColors: true, roughness: 0.68 }), dusty(false))));
  }

  /** Tells the drivers which way the longer lane goes. `n` = 1: it leaves to the left. */
  private jokerSign(lighting: Lighting, items: Item[]): void {
    const it = items.find((o) => o.type === 'joker');
    if (!it) return;
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 400; // the lowest strip stays white, for the wood
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 384, 1024, 16);
    const half = (x: number, back: string, ink: string, text: string, left: boolean): void => {
      g.fillStyle = back;
      g.fillRect(x, 0, 512, 384);
      g.fillStyle = ink;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = 'italic 900 128px "Arial Black", Arial, sans-serif';
      g.fillText(text, x + 256, 108, 470);
      const u = left ? -1 : 1;
      g.beginPath();
      for (const [px, py] of [[-150, -26], [40, -26], [40, -78], [160, 0], [40, 78], [40, 26], [-150, 26]] as const) g.lineTo(x + 256 + u * px, 272 + py);
      g.fill();
    };
    const first = it.n > 0;
    half(first ? 0 : 512, '#f2b705', '#14181b', 'JOKER', first);
    half(first ? 512 : 0, '#14303a', '#f3efe6', 'LAP', !first);
    const map = new CanvasTexture(c);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
    const at = (o: BufferGeometry): BufferGeometry => o.applyMatrix4(new Matrix4().compose(new Vector3(it.x, it.y, it.z), yawOf(it.yaw), new Vector3(1, 1, 1)));
    const board = mergeGeometries([
      tint(new PlaneGeometry(2.6, 0.975).translate(0, 1.6, 0.031), new Color(1, 1, 1), [0, 0.042, 1, 1]),
      tint(new BoxGeometry(2.6, 0.975, 0.06).translate(0, 1.6, 0), new Color(0x9a948a), [0.5, 0.01, 0.51, 0.02]),
      ...[-1.1, 1.1].map((x) => tint(new BoxGeometry(0.08, 2.1, 0.08).translate(x, 1.0, -0.07), new Color(0x6d5a44), [0.5, 0.01, 0.51, 0.02])),
    ])!;
    low(board);
    this.solid(new Mesh(at(board), lighting.setup(new MeshStandardMaterial({ map, vertexColors: true, roughness: 0.6 }), dusty(false))));
  }

  private solid(mesh: Mesh): void {
    castIn(mesh, [0, 1, 2]);
    mesh.receiveShadow = true;
    mesh.renderOrder = 2;
    this.group.add(mesh);
  }

  private gantries(track: Track, lighting: Lighting, items: Item[]): void {
    const steel = lighting.setup(new MeshStandardMaterial({ color: 0x8d9194, roughness: 0.45, metalness: 0.75 }));
    for (const it of items) {
      if (it.type !== 'gantry') continue;
      const half = gantryHalf(track, track.locate(it.x, it.z).s);
      const parts: BufferGeometry[] = [];
      const tube = (a: Vector3, b: Vector3, r: number): void => {
        const l = a.distanceTo(b);
        parts.push(new CylinderGeometry(r, r, l, r > 0.02 ? 6 : 4, 1, true).applyQuaternion(new Quaternion().setFromUnitVectors(UP, b.clone().sub(a).normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2));
      };
      const truss = (from: Vector3, to: Vector3, u: Vector3, v: Vector3): void => {
        const n = Math.round(from.distanceTo(to) / 0.5);
        const corner = (t: number, i: number): Vector3 => from.clone().lerp(to, t).addScaledVector(u, i === 0 || i === 3 ? -0.2 : 0.2).addScaledVector(v, i < 2 ? -0.2 : 0.2);
        for (let i = 0; i < 4; i++) {
          tube(corner(0, i), corner(1, i), 0.027);
          for (let k = 0; k < n; k++) tube(corner(k / n, i), corner((k + 1) / n, (i + 1) % 4), 0.012);
        }
      };
      const X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1);
      const top = 5.0;
      for (const s of [-1, 1]) {
        truss(new Vector3(s * half, -0.4, 0), new Vector3(s * half, top, 0), X, Z);
        parts.push(new BoxGeometry(1.1, 0.35, 1.1).translate(s * half, 0.05, 0));
      }
      truss(new Vector3(-half, top, 0), new Vector3(half, top, 0), UP, Z);
      const frame = new Mesh(mergeGeometries(parts.map((p) => p.toNonIndexed()))!, steel);
      const cloth = (): BufferGeometry => new PlaneGeometry(half * 2 - 0.6, 1.25);
      const banner = new Mesh(mergeGeometries([cloth().rotateY(Math.PI).translate(0, top - 0.05, -0.25), cloth().translate(0, top - 0.05, 0.25)])!, lighting.setup(new MeshStandardMaterial({ map: gantryTexture(it.n === 2 ? 'SCHOOL' : it.n === 0 ? 'START' : track.closed ? 'WALDTAL' : 'FINISH'), roughness: 0.7 })));
      for (const o of [frame, banner]) {
        o.position.set(it.x, it.y, it.z);
        o.rotation.y = it.yaw;
        this.solid(o);
      }
    }
  }

  /** Wooden posts with red and white tape, where spectators will stand. */
  private tape(lighting: Lighting, items: Item[]): void {
    const wood = lighting.setup(new MeshStandardMaterial({ color: 0x7a644a, roughness: 0.95 }), dusty(false));
    const posts = items.filter((i) => i.type === 'post');
    if (posts.length === 0) return;
    this.solid(new Mesh(mergeGeometries(posts.map((p) => low(new CylinderGeometry(0.035, 0.045, 1.3, 7).translate(0, 0.5, 0)).translate(p.x, p.y, p.z)))!, wood));
    const strips: BufferGeometry[] = [];
    for (let i = 1; i < posts.length; i++) {
      const a = posts[i - 1]!;
      const b = posts[i]!;
      const l = Math.hypot(a.x - b.x, a.z - b.z);
      if (l > 7) continue;
      const g = new PlaneGeometry(l, 0.075, 8, 1);
      const p = g.getAttribute('position');
      const uv = g.getAttribute('uv');
      for (let k = 0; k < p.count; k++) {
        const t = p.getX(k) / l + 0.5;
        const y = p.getY(k);
        p.setXYZ(k, lerp(a.x, b.x, t), lerp(a.y, b.y, t) + 1.02 - 0.5 * t * (1 - t) + y, lerp(a.z, b.z, t));
        uv.setX(k, (t * l) / 0.6);
      }
      g.computeVertexNormals();
      strips.push(g);
    }
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 4;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#efe9e0';
    ctx.fillRect(0, 0, 32, 4);
    ctx.fillStyle = '#c4200f';
    ctx.fillRect(0, 0, 16, 4);
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    t.wrapS = 1000;
    const mesh = new Mesh(mergeGeometries(strips)!, lighting.setup(new MeshStandardMaterial({ map: t, side: DoubleSide, roughness: 0.6 })));
    castIn(mesh, [0, 1]);
    this.group.add(mesh);
  }

  private rocks(track: Track, lighting: Lighting, fields: Fields, model: GLTF): void {
    const src = detailed(model, 2).slice(0, 3);
    const shapes = src.map(unit);
    const old = src[0]![0]!.material as MeshStandardMaterial;
    const mat = lighting.setup(new MeshStandardMaterial({ map: old.map, normalMap: old.normalMap, roughness: 0.95, color: 0xe8dcc8 }));
    const rnd = makeRng(55);
    const things: Thing[] = [];
    for (let i = 0; i < ((track.def.open ? 24 : 130) * track.length) / 330; i++) {
      const s = rnd() * track.length;
      const side = rnd() < 0.5 ? -1 : 1;
      const out = lerp(8, 44, rnd());
      const p = track.position(s, side * (track.sample(track.width, s) + out));
      const at = track.locate(p.x, p.z);
      if (at.edge < 8 || track.paved(p.x, p.z) > 0) continue;
      const k = lerp(0.18, 1.15, rnd() ** 2.4);
      const which = Math.floor(rnd() * src.length);
      const m = new Matrix4().compose(new Vector3(p.x, track.height(p.x, p.z) + shapes[which]![0]!.boundingBox!.max.y * k * 0.45, p.z), yawOf(rnd() * 6.28), new Vector3(k, k * (0.7 + 0.4 * rnd()), k));
      things.push({ m, shape: which, rank: -k, c: new Color().setScalar(0.8 + 0.4 * rnd()) });
    }
    const [fine, coarse] = [0, 1].map((l) => shapes.map((g) => g[l]!)) as [BufferGeometry[], BufferGeometry[]];
    fields.add(things, { name: 'rocks', size: 24, material: mat, order: 3, levels: [{ shapes: fine, to: 16 }, { shapes: coarse, to: 160 }], casters: [coarse, coarse, null] }, this.group);
  }

  /** Thousands of loose stones, dense on the rim, sparse on the driving line. */
  private stones(track: Track, lighting: Lighting, fields: Fields, model: GLTF, density: number): void {
    const src = detailed(model, 2).slice(0, 3);
    const shapes = src.map(unit);
    const old = src[0]![0]!.material as MeshStandardMaterial;
    const mat = lighting.setup(new MeshStandardMaterial({ map: old.map, roughness: 0.95 }));
    const rnd = makeRng(56);
    const things: Thing[] = [];
    for (let i = 0; i < (30000 * density * track.length) / 330; i++) {
      const s = rnd() * track.length;
      const w = track.sample(track.width, s);
      const rim = rnd() < 0.72;
      const side = rnd() < 0.5 ? -1 : 1;
      const d = rim ? side * (w + (rnd() + rnd() + rnd() - 1.5) * 1.5 + 0.35) : (rnd() * 2 - 1) * w;
      if (!rim && Math.abs(d - track.sample(track.line, s)) < 1.7 && rnd() < 0.86) continue;
      const p = track.position(s, d);
      const at = track.locate(p.x, p.z);
      // Tarmac is swept: only a few stones, and those along its edge.
      if (at.edge < -0.7 && !at.joker && track.sample(track.tarmac, s) > 0.5) continue;
      if (track.paved(p.x, p.z) > 0 && rnd() < 0.96) continue;
      const size = rim ? lerp(0.018, 0.13, rnd() ** 4.2) : lerp(0.012, 0.04, rnd() ** 2.5);
      const which = Math.floor(rnd() * src.length);
      const tilt = new Quaternion().setFromEuler(new Euler((rnd() - 0.5) * 0.9, rnd() * 6.28, (rnd() - 0.5) * 0.9));
      const m = new Matrix4().compose(new Vector3(p.x, visualHeight(track, p.x, p.z, at) + shapes[which]![0]!.boundingBox!.max.y * size * 0.35, p.z), tilt, new Vector3(size, size * lerp(0.7, 1.1, rnd()), size));
      const v = lerp(0.75, 1.5, rnd());
      things.push({ m, shape: which, rank: -size, c: new Color(v * 1.12, v * 0.95, v * 0.76) });
    }
    // Small stones vanish first: at 60 m only the big ones are a pixel wide.
    const [fine, coarse] = [0, 1].map((l) => shapes.map((g) => g[l]!)) as [BufferGeometry[], BufferGeometry[]];
    fields.add(things, { name: 'stones', size: 7, material: mat, order: 7, levels: [{ shapes: fine, to: 5 }, { shapes: coarse, to: 90, share: (d) => Math.max(0.1, 1.25 - d / 32) }] }, this.group);
  }
}

const BOARDS: [string, string, string, string][] = [
  ['#14303a', '#f3efe6', 'NORDHANG', '900 100px "Arial Black", Arial, sans-serif'],
  ['#f3efe6', '#d9480f', 'Lindöl', 'italic 900 118px Georgia, serif'],
  ['#d9480f', '#fff6ea', 'KORVA TYRES', '900 82px "Arial Black", Arial, sans-serif'],
  ['#f2b705', '#17181a', 'HELMRA COFFEE', '900 78px "Arial Black", Arial, sans-serif'],
  ['#f3efe6', '#1d5c3a', 'waldtal.', '900 112px "Trebuchet MS", Arial, sans-serif'],
];

/** A white spot of the board picture, for parts that only have a colour. */
const WHITE = { x: 0.5, y: 0.004 };

/** Height above the ground, before the part moves to its place. */
function low(g: BufferGeometry): BufferGeometry {
  const p = g.getAttribute('position');
  const a = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) a[i] = p.getY(i);
  g.setAttribute('aLow', new BufferAttribute(a, 1));
  return g;
}

function boardsTexture(): Texture {
  const c = document.createElement('canvas');
  const h = 314;
  c.width = 1024;
  c.height = Math.round(h * (BOARDS.length + 0.1));
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  BOARDS.forEach(([back, front, text, font], i) => {
    g.fillStyle = back;
    g.fillRect(0, i * h, 1024, h);
    g.fillStyle = front;
    g.fillRect(0, i * h + 286, 1024, 12);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = font;
    g.fillText(text, 512, i * h + 150);
  });
  return image(c);
}

function gantryTexture(word: string): Texture {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 176;
  const g = c.getContext('2d')!;
  g.fillStyle = '#14303a';
  g.fillRect(0, 0, 2048, 176);
  g.fillStyle = '#d9480f';
  g.beginPath();
  g.moveTo(0, 0); g.lineTo(430, 0); g.lineTo(340, 176); g.lineTo(0, 176);
  g.moveTo(2048, 0); g.lineTo(1710, 0); g.lineTo(1620, 176); g.lineTo(2048, 176);
  g.fill();
  g.fillStyle = '#f6f2e8';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'italic 900 128px "Arial Black", Arial, sans-serif';
  g.fillText('DIRTLINE', 1000, 92);
  g.font = '900 74px "Arial Black", Arial, sans-serif';
  g.fillText(word, 185, 92);
  g.fillText(word, 1860, 92);
  return image(c);
}

function image(c: HTMLCanvasElement): Texture {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 8;
  return t;
}
