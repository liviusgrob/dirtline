// Many copies of a few shapes (grass, stones, trees, tyres) in a handful of
// draw calls. The copies are sorted into map squares. Each frame the squares in
// view are written, nearest level of detail first, into one instance buffer per
// shape and level. Shadows get their own list per cascade and coarser shapes.

import {
  DynamicDrawUsage, Frustum, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Sphere, type BufferGeometry, type Color, type Material, type Object3D, type PerspectiveCamera, type Mesh, MeshDepthMaterial, type MeshStandardMaterial,
} from 'three';
import type { ShadowView } from './lighting.ts';

export interface Thing {
  m: Matrix4;
  c: Color;
  shape: number;
  /** Things with a low rank stay longest when a square is thinned out. */
  rank?: number;
}

export interface Level {
  shapes: BufferGeometry[];
  /** Used up to this distance in metres. */
  to: number;
  /** Share of the things at a distance, 1 = all. */
  share?: (distance: number) => number;
}

export interface FieldOptions {
  name: string;
  size: number;
  material: Material;
  levels: Level[];
  /** Shapes that cast the shadow, per tier: near, middle, far. */
  casters?: (BufferGeometry[] | null)[];
  casterMaterial?: Material;
  casterDepth?: Material;
  /** Opaque things nearest the lens are drawn first. */
  order?: number;
  /** How strongly a long lens brings them closer, see `nearness`. */
  lens?: number;
}

interface Cell { ball: Sphere; matrices: Float32Array[]; colors: Float32Array[]; level: number; amount: number }
interface Pack { mesh: InstancedMesh; matrices: Float32Array; colors: Float32Array | null }

/** Layer 0 is the picture, layers 1 to 3 are the shadow tiers. */
export function castIn(object: Object3D, tiers: number[], visible = true): void {
  object.castShadow = true;
  if (!visible) object.layers.disable(0);
  for (const t of tiers) object.layers.enable(1 + t);
  if ((object as Mesh).isMesh) (object as Mesh).customDepthMaterial = depthMaterial(object as Mesh);
}

const depths = new Map<string, MeshDepthMaterial>();

/**
 * three shares one depth material between all casters and changes it from draw
 * to draw. Which shader it needs then depends on the order of the objects, and
 * a new camera angle could compile one in the middle of a race. One material
 * per kind of caster keeps the shaders fixed.
 */
function depthMaterial(mesh: Mesh): MeshDepthMaterial {
  const m = mesh.material as MeshStandardMaterial;
  const cut = m.alphaTest > 0;
  const key = [(mesh as unknown as InstancedMesh).isInstancedMesh === true, m.side, m.map !== null, cut ? m.uuid : ''].join();
  let d = depths.get(key);
  if (!d) depths.set(key, d = new MeshDepthMaterial());
  return d;
}

const STEPS = 8;
const SLACK = 6;
const probe = new Sphere();

function pack(o: FieldOptions, geometry: BufferGeometry, material: Material, capacity: number, tint: boolean): Pack {
  const mesh = new InstancedMesh(geometry, material, Math.max(1, capacity));
  mesh.name = o.name;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  if (tint) mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(Math.max(1, capacity) * 3), 3).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.count = 0;
  mesh.visible = false;
  return { mesh, matrices: mesh.instanceMatrix.array as Float32Array, colors: tint ? (mesh.instanceColor!.array as Float32Array) : null };
}

function send(p: Pack, count: number): void {
  p.mesh.count = count;
  p.mesh.visible = count > 0;
  if (count === 0) return;
  for (const a of [p.mesh.instanceMatrix, p.mesh.instanceColor]) {
    if (!a) continue;
    a.clearUpdateRanges();
    a.addUpdateRange(0, count * a.itemSize);
    a.needsUpdate = true;
  }
}

/**
 * How much closer a long lens brings things, 1 = the lens of the chase camera.
 * A little less than it really does: the picture of a long lens is full of far
 * things, all of them at full detail would break the budget. `power` = 1 would
 * be the full effect. Trees stand against the sky and need more of it.
 */
export const nearness = (camera: PerspectiveCamera, power = 0.65): number => (Math.tan((camera.fov * Math.PI) / 360) / 0.577) ** power;

export class Field {
  readonly group = new Group();
  private readonly cells: Cell[] = [];
  private readonly levels: Level[];
  private readonly packs: Pack[][];
  private readonly casters: (Pack[] | null)[];
  private readonly castKeys = [-1, -1, -1];
  private readonly shapes: number;
  private readonly lens: number | undefined;

  constructor(things: Thing[], o: FieldOptions) {
    this.levels = o.levels;
    this.lens = o.lens;
    this.shapes = o.levels[0]!.shapes.length;
    const totals = new Array<number>(this.shapes).fill(0);
    const sorted = new Map<string, Thing[]>();
    for (const t of things) {
      totals[t.shape]!++;
      const e = t.m.elements;
      const key = `${Math.floor(e[12]! / o.size)},${Math.floor(e[14]! / o.size)}`;
      (sorted.get(key) ?? sorted.set(key, []).get(key)!).push(t);
    }
    for (const g of o.levels[0]!.shapes) g.computeBoundingSphere();
    for (const list of sorted.values()) {
      list.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
      const ball = new Sphere().makeEmpty();
      for (const t of list) ball.union(probe.copy(o.levels[0]!.shapes[t.shape]!.boundingSphere!).applyMatrix4(t.m));
      const matrices: Float32Array[] = [];
      const colors: Float32Array[] = [];
      for (let s = 0; s < this.shapes; s++) {
        const own = list.filter((t) => t.shape === s);
        const m = new Float32Array(own.length * 16);
        const c = new Float32Array(own.length * 3);
        own.forEach((t, i) => { t.m.toArray(m, i * 16); t.c.toArray(c, i * 3); });
        matrices.push(m);
        colors.push(c);
      }
      this.cells.push({ ball, matrices, colors, level: -1, amount: 0 });
    }
    this.packs = o.levels.map((l) => l.shapes.map((g, s) => {
      const p = pack(o, g, o.material, totals[s]!, true);
      p.mesh.receiveShadow = true;
      p.mesh.renderOrder = o.order ?? 0;
      this.group.add(p.mesh);
      return p;
    }));
    this.casters = [0, 1, 2].map((tier) => o.casters?.[tier]?.map((g, s) => {
      const p = pack(o, g, o.casterMaterial ?? o.material, totals[s]!, false);
      castIn(p.mesh, [tier], false);
      if (o.casterDepth) p.mesh.customDepthMaterial = o.casterDepth;
      this.group.add(p.mesh);
      return p;
    }) ?? null);
  }

  /** `detail` stretches all distances; a long lens brings far things close. */
  update(camera: PerspectiveCamera, frustum: Frustum, detail: number): void {
    const zoom = nearness(camera, this.lens) / detail;
    const { x, y, z } = camera.position;
    let stale = false;
    for (const c of this.cells) {
      const b = c.ball;
      const d = Math.max(0, Math.hypot(b.center.x - x, b.center.y - y, b.center.z - z) - b.radius) * zoom;
      let level = 0;
      while (level < this.levels.length && d > this.levels[level]!.to) level++;
      if (level === this.levels.length) level = -1;
      const amount = level < 0 ? 0 : Math.ceil(Math.min(1, this.levels[level]!.share?.(d) ?? 1) * STEPS) / STEPS;
      // Squares just outside the picture are kept ready, so turning the camera
      // does not rewrite the buffers in every frame.
      const seen = frustum.intersectsSphere(b);
      probe.center.copy(b.center);
      probe.radius = b.radius + SLACK;
      const near = seen || frustum.intersectsSphere(probe);
      if (seen && (c.level !== level || c.amount !== amount)) stale = true;
      wanted.push(near ? level : -1, amount);
    }
    if (stale) this.write();
    wanted.length = 0;
  }

  private write(): void {
    this.cells.forEach((c, i) => { c.level = wanted[i * 2]!; c.amount = wanted[i * 2 + 1]!; });
    this.packs.forEach((shapes, level) => shapes.forEach((p, s) => {
      let n = 0;
      for (const c of this.cells) {
        if (c.level !== level) continue;
        const k = Math.ceil((c.matrices[s]!.length / 16) * c.amount);
        if (k === 0) continue;
        p.matrices.set(k * 16 === c.matrices[s]!.length ? c.matrices[s]! : c.matrices[s]!.subarray(0, k * 16), n * 16);
        p.colors!.set(k * 3 === c.colors[s]!.length ? c.colors[s]! : c.colors[s]!.subarray(0, k * 3), n * 3);
        n += k;
      }
      send(p, n);
    }));
  }

  cast({ tier, frustum }: ShadowView): void {
    const packs = this.casters[tier];
    if (!packs) return;
    let key = 7;
    hit.length = 0;
    this.cells.forEach((c, i) => { if (frustum.intersectsSphere(c.ball)) { hit.push(c); key = (Math.imul(key, 31) + i + 1) | 0; } });
    if (key === this.castKeys[tier]) return;
    this.castKeys[tier] = key;
    packs.forEach((p, s) => {
      let n = 0;
      for (const c of hit) { p.matrices.set(c.matrices[s]!, n * 16); n += c.matrices[s]!.length / 16; }
      send(p, n);
    });
  }

  /** Puts one copy into every list, so that shaders and buffers exist before the start. */
  warm(): void {
    const c = this.cells[0];
    if (!c) return;
    for (const p of [...this.packs.flat(), ...this.casters.flatMap((l) => l ?? [])]) {
      const from = this.cells.find((q) => q.matrices.some((m) => m.length > 0))!;
      p.matrices.set(from.matrices.find((m) => m.length > 0)!.subarray(0, 16));
      p.mesh.count = 1;
      p.mesh.visible = true;
      p.mesh.instanceMatrix.needsUpdate = true;
      if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
    }
    // The next update writes the true lists.
    for (const q of this.cells) q.level = -2;
    this.castKeys.fill(-1);
  }
}

const wanted: number[] = [];
const hit: Cell[] = [];

/** All fields of the stage. */
export class Fields {
  readonly list: Field[] = [];
  readonly frustum = new Frustum();
  private readonly matrix = new Matrix4();
  private readonly detail: number;

  constructor(detail: number) {
    this.detail = detail;
  }

  add(things: Thing[], options: FieldOptions, to: Object3D): void {
    if (things.length === 0) return;
    const f = new Field(things, options);
    this.list.push(f);
    to.add(f.group);
  }

  update(camera: PerspectiveCamera, shadows: ShadowView[]): void {
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const f of this.list) {
      f.update(camera, this.frustum, this.detail);
      for (const s of shadows) f.cast(s);
    }
  }

  warm(): void {
    for (const f of this.list) f.warm();
  }
}
