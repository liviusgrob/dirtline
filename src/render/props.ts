// Tyre walls, concrete, boards, gantries, rocks and loose stones.

import {
  BoxGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Euler, Group, InstancedMesh, LinearMipmapLinearFilter, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry,
  Quaternion, SRGBColorSpace, Vector3, type BufferGeometry, type Material, type Texture,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GANTRY_HALF, type Item } from '../sim/layout.ts';
import { clamp, lerp } from '../sim/math.ts';
import { makeRng } from '../sim/rng.ts';
import type { Track } from '../sim/track.ts';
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

/** The part alone, centred, its longest side 1 m. */
function unit(m: Mesh): BufferGeometry {
  const g = plain(m.geometry).applyMatrix4(m.matrixWorld);
  g.center();
  const b = g.boundingBox!;
  const k = 1 / Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
  g.scale(k, k, k);
  g.computeBoundingBox();
  return g;
}

/** Lower parts of everything outdoors are dusty. */
const dusty = { key: 'dusty', apply(shader: { vertexShader: string; fragmentShader: string }): void {
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vLow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLow = position.y;');
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLow;')
    .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36,0.285,0.205), 0.18 + 0.5 * (1.0 - smoothstep(0.0, 0.55, vLow)));');
} };

export class Props {
  readonly group = new Group();

  constructor(track: Track, lighting: Lighting, items: Item[], models: { tyre: GLTF; barrier: GLTF; rocks: GLTF; stones: GLTF }, stoneDensity: number) {
    this.tyres(lighting, items, models.tyre);
    this.barriers(lighting, items, models.barrier);
    this.boards(lighting, items);
    this.gantries(lighting, items);
    this.tape(lighting, items);
    this.rocks(track, lighting, models.rocks);
    this.stones(track, lighting, models.stones, stoneDensity);
  }

  private instanced(geometry: BufferGeometry, material: Material, list: { m: Matrix4; c?: Color }[], cast = true): void {
    if (list.length === 0) return;
    const mesh = new InstancedMesh(geometry, material, list.length);
    list.forEach((it, i) => { mesh.setMatrixAt(i, it.m); if (it.c) mesh.setColorAt(i, it.c); });
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    this.group.add(mesh);
  }

  private tyres(lighting: Lighting, items: Item[], model: GLTF): void {
    const src = meshes(model)[0]!;
    const g = plain(src.geometry).applyMatrix4(src.matrixWorld);
    // Lay the tyre flat, 0.8 m across.
    g.center();
    g.rotateX(Math.PI / 2);
    g.scale(1.33, 1.5, 1.33);
    const old = src.material as MeshStandardMaterial;
    const mat = lighting.setup(new MeshStandardMaterial({ map: old.map, normalMap: old.normalMap, roughness: 0.95, color: 0xffffff }));
    const rnd = makeRng(8);
    const list: { m: Matrix4; c: Color }[] = [];
    for (const it of items) {
      if (it.type !== 'tyres') continue;
      const paint = Math.floor(it.n / 3) % 2 === 0 ? new Color(3.4, 3.2, 2.9) : new Color(3.2, 0.42, 0.18);
      for (let k = 0; k < 3; k++) {
        const c = k === 1 ? new Color(0.95, 0.9, 0.82) : paint.clone().multiplyScalar(0.75 + 0.3 * rnd());
        list.push({ m: new Matrix4().compose(new Vector3(it.x + (rnd() - 0.5) * 0.09, it.y + 0.1 + k * 0.235, it.z + (rnd() - 0.5) * 0.09), yawOf(rnd() * 6.28), new Vector3(1, 1, 1)), c });
      }
    }
    this.instanced(g, mat, list);
  }

  private barriers(lighting: Lighting, items: Item[], model: GLTF): void {
    const src = meshes(model)[0]!;
    const g = plain(src.geometry).applyMatrix4(src.matrixWorld);
    g.computeBoundingBox();
    const b = g.boundingBox!;
    g.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
    const old = src.material as MeshStandardMaterial;
    const mat = lighting.setup(new MeshStandardMaterial({ map: old.map, normalMap: old.normalMap, roughness: 0.92 }), dusty);
    const rnd = makeRng(18);
    const list = items.filter((i) => i.type === 'barrier').map((it) => ({
      m: new Matrix4().compose(new Vector3(it.x, it.y - 0.04, it.z), yawOf(it.yaw + Math.PI / 2 + (rnd() - 0.5) * 0.05 + (rnd() < 0.5 ? Math.PI : 0)), new Vector3(0.96, 1, 1)),
      c: new Color().setScalar(0.85 + 0.3 * rnd()),
    }));
    this.instanced(g, mat, list);
  }

  private boards(lighting: Lighting, items: Item[]): void {
    const back = lighting.setup(new MeshStandardMaterial({ color: 0x9a948a, roughness: 0.8 }), dusty);
    const wood = lighting.setup(new MeshStandardMaterial({ color: 0x6d5a44, roughness: 0.95 }), dusty);
    const looks = BOARDS.map(([a, b, text, style]) => lighting.setup(new MeshStandardMaterial({ map: boardTexture(a, b, text, style), roughness: 0.55 }), dusty));
    const face = new PlaneGeometry(3.1, 0.95).translate(0, 0.62, 0.026);
    const body = new BoxGeometry(3.1, 0.95, 0.05).translate(0, 0.62, 0);
    const leg = mergeGeometries([-1.3, 0, 1.3].map((x) => new BoxGeometry(0.07, 1.2, 0.07).translate(x, 0.45, -0.07)))!;
    const lists: { m: Matrix4 }[][] = looks.map(() => []);
    const all: { m: Matrix4 }[] = [];
    for (const it of items) {
      if (it.type !== 'board') continue;
      const m = new Matrix4().compose(new Vector3(it.x, it.y, it.z), yawOf(it.yaw).multiply(new Quaternion().setFromEuler(new Euler(-0.07, 0, Math.sin(it.n * 7) * 0.012))), new Vector3(1, 1, 1));
      lists[it.n % looks.length]!.push({ m });
      all.push({ m });
    }
    lists.forEach((l, i) => this.instanced(face, looks[i]!, l, false));
    this.instanced(body, back, all);
    this.instanced(leg, wood, all);
  }

  private gantries(lighting: Lighting, items: Item[]): void {
    const steel = lighting.setup(new MeshStandardMaterial({ color: 0x8d9194, roughness: 0.45, metalness: 0.75 }));
    for (const it of items) {
      if (it.type !== 'gantry') continue;
      const parts: BufferGeometry[] = [];
      const tube = (a: Vector3, b: Vector3, r: number): void => {
        const l = a.distanceTo(b);
        parts.push(new CylinderGeometry(r, r, l, 7).applyQuaternion(new Quaternion().setFromUnitVectors(UP, b.clone().sub(a).normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2));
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
        truss(new Vector3(s * GANTRY_HALF, -0.4, 0), new Vector3(s * GANTRY_HALF, top, 0), X, Z);
        parts.push(new BoxGeometry(1.1, 0.35, 1.1).translate(s * GANTRY_HALF, 0.05, 0));
      }
      truss(new Vector3(-GANTRY_HALF, top, 0), new Vector3(GANTRY_HALF, top, 0), UP, Z);
      const frame = new Mesh(mergeGeometries(parts.map((p) => p.toNonIndexed()))!, steel);
      const banner = new Mesh(new PlaneGeometry(GANTRY_HALF * 2 - 0.6, 1.25), lighting.setup(new MeshStandardMaterial({ map: gantryTexture(it.n === 0 ? 'START' : 'FINISH'), roughness: 0.7 })));
      const rear = new Mesh(banner.geometry, banner.material);
      banner.position.set(0, top - 0.05, -0.25);
      banner.rotation.y = Math.PI;
      rear.position.set(0, top - 0.05, 0.25);
      const g = new Group();
      g.add(frame, banner, rear);
      for (const o of [frame, banner, rear]) { o.castShadow = true; o.receiveShadow = true; }
      g.position.set(it.x, it.y, it.z);
      g.rotation.y = it.yaw;
      this.group.add(g);
    }
  }

  /** Wooden posts with red and white tape, where spectators will stand. */
  private tape(lighting: Lighting, items: Item[]): void {
    const wood = lighting.setup(new MeshStandardMaterial({ color: 0x7a644a, roughness: 0.95 }), dusty);
    const posts = items.filter((i) => i.type === 'post');
    this.instanced(new CylinderGeometry(0.035, 0.045, 1.3, 7).translate(0, 0.5, 0), wood, posts.map((p) => ({ m: new Matrix4().makeTranslation(p.x, p.y, p.z) })));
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
    mesh.castShadow = true;
    this.group.add(mesh);
  }

  private rocks(track: Track, lighting: Lighting, model: GLTF): void {
    const src = meshes(model);
    const shapes = src.map(unit);
    const old = src[0]!.material as MeshStandardMaterial;
    const mat = lighting.setup(new MeshStandardMaterial({ map: old.map, normalMap: old.normalMap, roughness: 0.95, color: 0xe8dcc8 }));
    const rnd = makeRng(55);
    const lists: { m: Matrix4; c: Color }[][] = src.map(() => []);
    for (let i = 0; i < 130; i++) {
      const s = rnd() * track.length;
      const side = rnd() < 0.5 ? -1 : 1;
      const out = lerp(8, 44, rnd());
      const p = track.position(s, side * (track.sample(track.width, s) + out));
      const at = track.locate(p.x, p.z);
      if (at.edge < 8) continue;
      const k = lerp(0.18, 1.15, rnd() ** 2.4);
      const which = Math.floor(rnd() * src.length);
      const m = new Matrix4().compose(new Vector3(p.x, track.height(p.x, p.z) + shapes[which]!.boundingBox!.max.y * k * 0.45, p.z), yawOf(rnd() * 6.28), new Vector3(k, k * (0.7 + 0.4 * rnd()), k));
      lists[which]!.push({ m, c: new Color().setScalar(0.8 + 0.4 * rnd()) });
    }
    shapes.forEach((g, i) => this.instanced(g, mat, lists[i]!));
  }

  /** Thousands of loose stones, dense on the rim, sparse on the driving line. */
  private stones(track: Track, lighting: Lighting, model: GLTF, density: number): void {
    const src = meshes(model);
    const shapes = src.map(unit);
    const old = src[0]!.material as MeshStandardMaterial;
    const mat = lighting.setup(new MeshStandardMaterial({ map: old.map, normalMap: old.normalMap, roughness: 0.95 }));
    const rnd = makeRng(56);
    const cells = 11;
    const lists: { m: Matrix4; c: Color }[][][] = src.map(() => Array.from({ length: cells }, () => []));
    for (let i = 0; i < 30000 * density; i++) {
      const s = rnd() * track.length;
      const w = track.sample(track.width, s);
      const rim = rnd() < 0.72;
      const side = rnd() < 0.5 ? -1 : 1;
      const d = rim ? side * (w + (rnd() + rnd() + rnd() - 1.5) * 1.5 + 0.35) : (rnd() * 2 - 1) * w;
      if (!rim && Math.abs(d - track.sample(track.line, s)) < 1.7 && rnd() < 0.86) continue;
      const p = track.position(s, d);
      const at = track.locate(p.x, p.z);
      const size = rim ? lerp(0.018, 0.13, rnd() ** 4.2) : lerp(0.012, 0.04, rnd() ** 2.5);
      const which = Math.floor(rnd() * src.length);
      const tilt = new Quaternion().setFromEuler(new Euler((rnd() - 0.5) * 0.9, rnd() * 6.28, (rnd() - 0.5) * 0.9));
      const m = new Matrix4().compose(new Vector3(p.x, visualHeight(track, p.x, p.z, at) + shapes[which]!.boundingBox!.max.y * size * 0.35, p.z), tilt, new Vector3(size, size * lerp(0.7, 1.1, rnd()), size));
      const v = lerp(0.75, 1.5, rnd());
      lists[which]![clamp(Math.floor((s / track.length) * cells), 0, cells - 1)]!.push({ m, c: new Color(v * 1.12, v * 0.95, v * 0.76) });
    }
    shapes.forEach((g, i) => { for (const l of lists[i]!) this.instanced(g, mat, l, false); });
  }
}

const BOARDS: [string, string, string, string][] = [
  ['#14303a', '#f3efe6', 'NORDHANG', '900 100px "Arial Black", Arial, sans-serif'],
  ['#f3efe6', '#d9480f', 'Lindöl', 'italic 900 118px Georgia, serif'],
  ['#d9480f', '#fff6ea', 'KORVA TYRES', '900 82px "Arial Black", Arial, sans-serif'],
  ['#f2b705', '#17181a', 'BRISK COFFEE', '900 78px "Arial Black", Arial, sans-serif'],
  ['#f3efe6', '#1d5c3a', 'waldtal.', '900 112px "Trebuchet MS", Arial, sans-serif'],
];

function boardTexture(back: string, front: string, text: string, font: string): Texture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 314;
  const g = c.getContext('2d')!;
  g.fillStyle = back;
  g.fillRect(0, 0, 1024, 314);
  g.fillStyle = front;
  g.fillRect(0, 286, 1024, 12);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = font;
  g.fillText(text, 512, 150);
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
