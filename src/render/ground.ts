// Track and terrain meshes and their shared material.

import {
  BufferAttribute, BufferGeometry, DataTexture, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, RepeatWrapping, RGBAFormat, type PerspectiveCamera, type Texture,
} from 'three';
import { clamp, smoothstep } from '../sim/math.ts';
import { fbm2, makeRng } from '../sim/rng.ts';
import type { Track, TrackPoint } from '../sim/track.ts';
import { nearness } from './field.ts';
import type { Lighting } from './lighting.ts';

/** 0 = green, 1 = dry. Ground, grass and dust all use this. */
export function dryness(x: number, z: number, at: TrackPoint, open = false): number {
  // Open land has no shade: late in the summer it is straw with a few green hollows.
  const patches = (open ? 0.86 : 0.52) + 0.75 * fbm2(x / 27, z / 27, 3, 71);
  return clamp(patches + 0.45 * (1 - smoothstep(0, 14, at.edge)), 0, 1);
}

/** Ground height as drawn: physics height plus the fine relief. */
export function visualHeight(track: Track, x: number, z: number, at: TrackPoint = track.locate(x, z)): number {
  return track.height(x, z, at) + track.detail(x, z, at);
}

/** Side of one plate of the old concrete in metres. */
export const SLAB = 5;

/** Tiling picture of broken concrete: red = cracks, green = joints sealed with tar. */
function crackTexture(): DataTexture {
  const n = 512, data = new Uint8Array(n * n * 4), torn = makeRng(9), tear = Array.from({ length: 128 * 128 }, () => torn() - 0.5);
  const net = (cells: number, seed: number, half: number, share: number, k: number): void => {
    const rnd = makeRng(seed), at = Array.from({ length: cells * cells }, () => [rnd(), rnd(), rnd()] as const);
    const cell = (i: number, j: number): readonly [number, number, number] => at[((i + cells) % cells) + ((j + cells) % cells) * cells]!;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const w = (2 * Math.PI) / n;
      // Bent a little: concrete does not break along a ruler.
      const jag = tear[(x >> 2) + (y >> 2) * 128]! * (1 - (x % 4) / 4) + tear[(((x >> 2) + 1) % 128) + (y >> 2) * 128]! * ((x % 4) / 4), jog = tear[(y >> 2) + (x >> 2) * 128]! * (1 - (y % 4) / 4) + tear[(((y >> 2) + 1) % 128) + (x >> 2) * 128]! * ((y % 4) / 4);
      const u = ((x + 4 * Math.sin(y * w * 7) + 5 * jag) / n) * cells, v = ((y + 4 * Math.sin(x * w * 6 + 1) + 5 * jog) / n) * cells;
      const i0 = Math.floor(u), j0 = Math.floor(v);
      let a = 9, b = 9, ka = 0, kb = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const c = cell(i0 + i, j0 + j), d = Math.hypot(i0 + i + c[0] - u, j0 + j + c[1] - v);
        if (d < a) { b = a; kb = ka; a = d; ka = c[2]; } else if (d < b) { b = d; kb = c[2]; }
      }
      // Only some of the borders are broken.
      const broken = (ka + kb) * 0.5 < share || Math.abs(ka - kb) < share * 0.3 ? 1 : 0;
      data[(y * n + x) * 4 + k] = 255 * broken * Math.max(0, 1 - (((b - a) * n) / cells) / half);
    }
  };
  net(8, 71, 1.25, 0.33, 0);
  net(4, 72, 2.6, 0.34, 1);
  const t = new DataTexture(data, n, n, RGBAFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Tiling random texture; bilinear filtering turns it into value noise. */
export function noiseTexture(): DataTexture {
  const n = 256;
  const rnd = makeRng(4242);
  const data = new Uint8Array(n * n * 4);
  for (let i = 0; i < data.length; i++) data[i] = Math.floor(rnd() * 256);
  const t = new DataTexture(data, n, n, RGBAFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Start and length of the index list for each stride: every, every second, every fourth line. */
type Lods = [number, number][];

export class Ground {
  readonly group = new Group();
  private readonly tiles: { mesh: Mesh; lods: Lods; near: number; far: number }[] = [];
  readonly material: MeshStandardMaterial;

  constructor(track: Track, lighting: Lighting, layersA: Texture, layersB: Texture, noise: Texture) {
    this.material = groundMaterial(lighting, layersA, layersB, noise, track.closed && !track.def.open ? track.def.startAt : -9999, track.slabs);
    this.ribbon(track);
    this.terrain(track);
  }

  /** Coarser triangles for the tiles further away. */
  update(camera: PerspectiveCamera, detail: number): void {
    const zoom = nearness(camera) / detail;
    for (const { mesh, lods, near, far } of this.tiles) {
      const b = mesh.geometry.boundingSphere!;
      const d = Math.max(0, b.center.distanceTo(camera.position) - b.radius) * zoom;
      const [start, count] = lods[d < near ? 0 : d < far ? 1 : 2]!;
      mesh.geometry.setDrawRange(start, count);
    }
  }

  private add({ geometry, lods }: { geometry: BufferGeometry; lods: Lods }, near: number, far: number): Mesh {
    const mesh = new Mesh(geometry, this.material);
    mesh.renderOrder = 10; // after everything that hides it, its shader is the most expensive one
    this.tiles.push({ mesh, lods, near, far });
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    return mesh;
  }

  /** Fine mesh along the course, with ruts. A stage ends in round caps on its pads. */
  private ribbon(track: Track): void {
    const overlap = 3.2;
    const step = 0.36;
    const rowsPerMesh = 80;
    /** `at` gives the middle and the half width of the strip. */
    const strip = (from: number, to: number, across: number, at: (s: number) => [number, number], joker: boolean): void => {
      const rows = Math.round((to - from) / step);
      for (let first = 0; first < rows; first += rowsPerMesh) {
        const points: [number, number][][] = [];
        const along: number[] = [];
        for (let r = first; r <= Math.min(rows, first + rowsPerMesh); r++) {
          const s = from + ((to - from) * r) / rows;
          const [mid, w] = at(s);
          along.push(s);
          points.push(Array.from({ length: across + 1 }, (_, i) => { const p = track.position(s, mid - w + (2 * w * i) / across); return [p.x, p.z]; }));
        }
        this.add(this.grid(track, points, { overlap, along, joker }), 12, 45);
      }
    };
    strip(0, track.length, 104, (s) => [0, track.sample(track.width, s) + overlap], false);
    const j = track.def.joker;
    if (j) strip(j.from + 2, j.to - 2, 72, (s) => [track.sample(track.jokerOffset, s), j.halfWidth + overlap], true);
    if (track.closed) return;
    for (const end of [0, 1]) {
      const s = end * track.length;
      const c = track.position(s, 0);
      const w = track.sample(track.width, s) + overlap;
      const points: [number, number][][] = [];
      for (let a = 0; a <= 72; a++) {
        const angle = c.heading + (end ? Math.PI / 2 - (a / 72) * Math.PI : -Math.PI / 2 - (a / 72) * Math.PI);
        points.push(Array.from({ length: 53 }, (_, i) => [c.x + Math.sin(angle) * ((w * i) / 52), c.z + Math.cos(angle) * ((w * i) / 52)]));
      }
      this.add(this.grid(track, points, { overlap }), 12, 45);
    }
  }

  /** The country around, coarser with distance. */
  private terrain(track: Track): void {
    const { minX, maxX, minZ, maxZ } = track.bounds;
    const size = 48;
    for (let x = minX; x < maxX; x += size) {
      for (let z = minZ; z < maxZ; z += size) {
        const near = track.locate(x + size / 2, z + size / 2).edge - size * 0.71;
        const cells = near < 4 ? 80 : near < 22 ? 40 : 16;
        const points: [number, number][][] = [];
        for (let i = 0; i <= cells; i++) points.push(Array.from({ length: cells + 1 }, (_, j) => [x + (size * i) / cells, z + (size * j) / cells]));
        this.add(this.grid(track, points, { skirt: 0.5 }), cells === 80 ? 8 : 0, 60);
      }
    }
  }

  /**
   * Grid of world points. The ribbon dips below the terrain at its rim and the
   * terrain stays below the ribbon on the track, so no seam can open.
   */
  private grid(track: Track, points: [number, number][][], { overlap = 0, skirt = 0, along = null, joker = false }: { overlap?: number; skirt?: number; along?: number[] | null; joker?: boolean }): { geometry: BufferGeometry; lods: Lods } {
    const nu = points.length;
    const nv = points[0]!.length;
    const pad = skirt > 0 ? 1 : 0;
    const count = (nu + 2 * pad) * (nv + 2 * pad);
    const pos = new Float32Array(count * 3);
    const nor = new Float32Array(count * 3);
    const info = new Float32Array(count * 4);
    const road = new Float32Array(count * 4);
    const spots = points.map((l) => l.map(([x, z]) => track.locate(x, z)));
    const heights = points.map((l, u) => l.map(([x, z], v) => visualHeight(track, x, z, spots[u]![v]!)));
    let o = 0;
    for (let u = -pad; u < nu + pad; u++) {
      for (let v = -pad; v < nv + pad; v++) {
        const i = clamp(u, 0, nu - 1), k = clamp(v, 0, nv - 1);
        const [x, z] = points[i]![k]!;
        const at = spots[i]![k]!;
        let y = heights[i]![k]!;
        const beside = Math.abs(at.d) - track.sample(track.width, at.s);
        if (overlap > 0) y -= 0.12 * smoothstep(overlap - 0.8, overlap, at.edge);
        else y -= 0.35 * (1 - smoothstep(1.4, 2.2, at.edge));
        // Where the joker lane leaves and joins, the main road is on top.
        if (joker) y -= 0.15 * (1 - smoothstep(overlap - 0.8, overlap - 0.2, beside));
        if (u < 0 || v < 0 || u >= nu || v >= nv) y -= skirt;
        let sx: number, sz: number;
        if (i > 0 && k > 0 && i < nu - 1 && k < nv - 1) {
          // Slope from the four neighbours in the grid.
          const [ax, az] = points[i - 1]![k]!, [bx, bz] = points[i + 1]![k]!, [cx, cz] = points[i]![k - 1]!, [dx, dz] = points[i]![k + 1]!;
          const px = bx - ax, pz = bz - az, ph = heights[i + 1]![k]! - heights[i - 1]![k]!;
          const qx = dx - cx, qz = dz - cz, qh = heights[i]![k + 1]! - heights[i]![k - 1]!;
          const det = px * qz - pz * qx;
          sx = (ph * qz - qh * pz) / det;
          sz = (qh * px - ph * qx) / det;
        } else {
          const e = overlap > 0 ? 0.18 : 0.35;
          sx = (visualHeight(track, x + e, z) - visualHeight(track, x - e, z)) / (2 * e);
          sz = (visualHeight(track, x, z + e) - visualHeight(track, x, z - e)) / (2 * e);
        }
        const l = Math.hypot(sx, 1, sz);
        pos.set([x, y, z], o * 3);
        nor.set([-sx / l, 1 / l, -sz / l], o * 3);
        // Swept driving line: the field polishes it, loose stones collect beside it.
        const line = track.sample(at.joker ? track.jokerLine.offset : track.line, at.s);
        const swept = Math.exp(-(((at.d - line) / (at.joker ? 1.4 : 2.1)) ** 2)) * (at.edge < 0 ? 1 : 0);
        info.set([at.edge, track.rut(at.s, at.d, at.joker), dryness(x, z, at, track.def.open), swept], o * 4);
        if (along) {
          const s = along[i]! + track.ahead(along[i]!, at.s);
          road.set([track.tarmacAt(at.s, at.d), s, at.joker ? 0 : kerb(track, at.s, at.d), at.d], o * 4);
        }
        o++;
      }
    }
    const w = nv + 2 * pad;
    // Faces must look up, whichever way the rows run.
    const [ax, az] = points[0]![nv - 2]!;
    const [bx, bz] = points[0]![nv - 1]!;
    const [cx, cz] = points[1]![nv - 2]!;
    const flip = (bz - az) * (cx - ax) - (bx - ax) * (cz - az) < 0;
    const index: number[] = [];
    const lods: Lods = [];
    for (const stride of [1, 2, 4]) {
      const start = index.length;
      const rows = lines(nu, pad, stride);
      const cols = lines(nv, pad, stride);
      for (let u = 0; u + 1 < rows.length; u++) for (let v = 0; v + 1 < cols.length; v++) {
        const a = rows[u]! * w + cols[v]!;
        const b = rows[u]! * w + cols[v + 1]!;
        const c = rows[u + 1]! * w + cols[v]!;
        const d = rows[u + 1]! * w + cols[v + 1]!;
        if (flip) index.push(a, c, b, b, c, d);
        else index.push(a, b, c, b, d, c);
      }
      lods.push([start, index.length - start]);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('normal', new BufferAttribute(nor, 3));
    g.setAttribute('aInfo', new BufferAttribute(info, 4));
    g.setAttribute('aRoad', new BufferAttribute(road, 4));
    g.setIndex(new BufferAttribute(new Uint32Array(index), 1));
    g.computeBoundingSphere();
    return { geometry: g, lods };
  }
}

/** 0..1: painted kerb on the inside of a tarmac bend and on its way out. */
function kerb(track: Track, s: number, d: number): number {
  if (track.sample(track.tarmac, s) < 0.5) return 0;
  const inside = Math.max(0, track.sample(track.curvature, s) * Math.sign(d), 0.7 * -track.sample(track.curvature, s - 22) * Math.sign(d));
  return smoothstep(0.008, 0.016, inside);
}

/** Every `stride`-th grid line, always with the first, the last and the skirt. */
function lines(n: number, pad: number, stride: number): number[] {
  const out: number[] = pad ? [0] : [];
  for (let i = 0; i < n - 1; i += stride) out.push(i + pad);
  out.push(n - 1 + pad);
  if (pad) out.push(n + pad);
  return out;
}

function groundMaterial(lighting: Lighting, a: Texture, b: Texture, noise: Texture, start: number, slabs: Track['slabs'] = []): MeshStandardMaterial {
  const old = slabs.length > 0 ? airfieldPaint(slabs) : null;
  const m = new MeshStandardMaterial({ roughness: 1, metalness: 0 });
  return lighting.setup(m, {
    key: old ? 'ground-airfield' : 'ground',
    apply(shader) {
      Object.assign(shader.uniforms, { tA: { value: a }, tB: { value: b }, tN: { value: noise }, uStart: { value: start }, ...(old ? { tC: { value: crackTexture() } } : {}) });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aInfo; attribute vec4 aRoad; varying vec4 vInfo; varying vec4 vRoad; varying vec3 vWorld;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInfo = aInfo; vRoad = aRoad; vWorld = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', /* glsl */`#include <common>
          varying vec4 vInfo; varying vec4 vRoad; varying vec3 vWorld; uniform float uStart;
          uniform mediump sampler2DArray tA; uniform mediump sampler2DArray tB; uniform sampler2D tN;
          struct Soil { vec3 color; float height; vec2 bump; float rough; float ao; };
          const mat2 TURN = mat2(0.7986, 0.6018, -0.6018, 0.7986);

          // Two copies of each tile, one turned and scaled, mixed by slow noise:
          // the repeat of the texture is gone.
          Soil soil(float layer, float size, vec2 p, vec2 dx, vec2 dy, float mixer, bool near) {
            vec2 uv = p / size;
            vec2 uv2 = TURN * p / (size * 1.37) + 0.37;
            float m = smoothstep(0.43, 0.57, mixer);
            // Far away the fine relief is smaller than a pixel.
            vec4 a = vec4(0.0), b = near ? vec4(0.0) : vec4(0.5, 0.5, 0.9, 0.85);
            if (m < 0.99) {
              a += (1.0 - m) * textureGrad(tA, vec3(uv, layer), dx / size, dy / size);
              if (near) b += (1.0 - m) * textureGrad(tB, vec3(uv, layer), dx / size, dy / size);
            }
            if (m > 0.01) {
              vec2 gx = TURN * dx / (size * 1.37), gy = TURN * dy / (size * 1.37);
              a += m * textureGrad(tA, vec3(uv2, layer), gx, gy);
              if (near) {
                vec4 t = textureGrad(tB, vec3(uv2, layer), gx, gy);
                vec2 q = (vec2(t.x, 1.0 - t.y) * 2.0 - 1.0) * TURN;
                t.xy = vec2(q.x, -q.y) * 0.5 + 0.5;
                b += m * t;
              }
            }
            return Soil(a.rgb, a.a, b.xy * 2.0 - 1.0, b.z, b.w);
          }
          vec2 groundBump; float groundRough; float groundAo;
          ${old?.head ?? ''}`)
        .replace('#include <map_fragment>', /* glsl */`
          {
            vec2 p = vWorld.xz; // KTX2 rows run down, so image up is -z
            vec2 dx = dFdx(p), dy = dFdy(p);
            float dist = length(vViewPosition);
            vec4 n1 = texture2D(tN, p / 230.0);       // ~1 m
            vec4 n2 = texture2D(tN, p / 1790.0);      // ~7 m
            vec4 n3 = texture2D(tN, p / 61.0);        // ~0.25 m
            float slow = n2.r * 0.65 + n1.r * 0.35;
            float edge = vInfo.x + (n1.g - 0.5) * 1.5 + (n3.g - 0.5) * 0.55 + (n2.g - 0.5) * 1.1;
            float rut = vInfo.y;
            float dry = clamp(vInfo.z + (n1.b - 0.5) * 0.5, 0.0, 1.0);
            float swept = vInfo.w;

            // Tarmac: a cleaner edge, and gravel carried onto it where the surface changes.
            float tar = smoothstep(0.38, 0.62, vRoad.x + (n1.g - 0.5) * 0.5 + (n3.g - 0.5) * 0.35);
            edge = mix(edge, vInfo.x + (n3.g - 0.5) * 0.35 + (n1.g - 0.5) * 0.4, tar);
            float w[7];
            float road = 1.0 - smoothstep(-0.5, 0.7, edge);
            float loose = smoothstep(-2.4, -0.4, edge) * (1.0 - smoothstep(0.7, 2.2, edge));
            loose = max(loose, road * smoothstep(0.62, 0.86, n2.b * 0.6 + n1.a * 0.4) * (1.0 - swept) * 0.75);
            loose *= 1.0 - tar * (0.55 + 0.45 * (1.0 - smoothstep(-0.9, 0.0, edge)));
            float verge = smoothstep(0.3, 1.6, edge) * (1.0 - smoothstep(2.6, 5.4, edge));
            float field = smoothstep(1.7, 4.2, edge);
            w[0] = road * (1.0 - 0.65 * loose) * (1.0 - tar);
            w[1] = loose;
            w[2] = road * clamp(rut * 0.85 + swept * 0.12, 0.0, 0.8) * (1.0 - tar);
            w[3] = verge;
            w[4] = field * smoothstep(0.32, 0.72, dry);
            w[5] = field * (1.0 - smoothstep(0.32, 0.72, dry));
            w[6] = road * tar;
            ${old?.weights ?? ''}

            float sizes[7] = float[7](2.48, 3.2, 1.7, 1.5, 2.0, 2.0, 2.2);
            Soil s[7];
            float top = 0.0;
            // A layer far below the strongest one cannot show, not even with its highest stones.
            float least = max(0.02, max(max(max(w[0], w[1]), max(w[2], w[3])), max(max(w[4], w[5]), w[6])) - 0.5);
            // Size of a pixel on the ground, so that a zoomed camera keeps the relief.
            bool near = max(dot(dx, dx), dot(dy, dy)) < 0.012;
            for (int i = 0; i < 7; i++) {
              s[i] = Soil(vec3(0.0), 0.0, vec2(0.0), 0.0, 0.0);
              if (w[i] > least) { s[i] = soil(float(i), sizes[i], p, dx, dy, i < 3 ? slow : n2.g * 0.6 + n1.r * 0.4, near); top = max(top, w[i] + s[i].height * 0.55); }
            }
            // Height blend: the higher stones of the weaker layer still show.
            vec3 color = vec3(0.0); vec2 bump = vec2(0.0); float rough = 0.0; float ao = 0.0; float sum = 0.0;
            for (int i = 0; i < 7; i++) {
              if (w[i] <= least) continue;
              float k = max(w[i] + s[i].height * 0.55 - top + 0.16, 0.0);
              color += s[i].color * k; bump += s[i].bump * k; rough += s[i].rough * k; ao += s[i].ao * k; sum += k;
            }
            sum = max(sum, 1e-4);
            color /= sum; bump /= sum; rough /= sum; ao /= sum;

            // One family of colours: pale ochre gravel, everything else dusted by it.
            float grey = dot(color, vec3(0.3, 0.59, 0.11));
            vec3 gravel = grey * vec3(1.26, 1.02, 0.76);
            float dust = clamp(road + loose + verge * 0.55, 0.0, 1.0);
            float hard = road * tar * (1.0 - loose);
            ${old ? 'hard = max(hard, pave);' : ''}
            dust *= 1.0 - hard;
            color = mix(color, gravel * 1.02, dust * 0.72);
            color *= mix(1.0, 0.72, rut * road * (1.0 - tar));                       // damp soil in the ruts
            color *= 1.0 + 0.10 * swept * road * (1.0 - tar);
            if (hard > 0.0) {
              // Dust lies where nobody drives, rubber where everybody does.
              vec3 old = grey * vec3(1.03, 1.0, 0.95) * 1.15;
              old = mix(old, vec3(0.30, 0.245, 0.18), (1.0 - swept) * (0.18 + 0.5 * smoothstep(0.45, 0.75, slow) + 0.35 * smoothstep(-2.0, -0.4, vInfo.x)) * 0.8);
              old *= 1.0 - 0.38 * swept;
              ${old?.concrete ?? ''}
              // Paint: kerbs in the bends, a white line elsewhere, the start line and the grid.
              float worn = smoothstep(0.25, 0.6, n3.b * 0.6 + n1.r * 0.5);
              float px = max(length(vec2(dFdx(vInfo.x), dFdy(vInfo.x))), 0.004);
              float inKerb = vRoad.z * smoothstep(-1.05 - px, -1.05 + px, vInfo.x) * (1.0 - smoothstep(-0.18 - px, -0.18 + px, vInfo.x));
              float ps = max(length(vec2(dFdx(vRoad.y), dFdy(vRoad.y))), 0.002);
              float stripe = smoothstep(-ps, ps, (abs(fract(vRoad.y / 2.4) - 0.5) - 0.25) * 2.4);
              old = mix(old, mix(vec3(0.42, 0.035, 0.02), vec3(0.62, 0.59, 0.53), stripe) * (0.7 + 0.3 * worn), inKerb * (0.72 + 0.28 * worn));
              float line = (1.0 - vRoad.z) * smoothstep(-0.52 - px, -0.52 + px, vInfo.x) * (1.0 - smoothstep(-0.38 - px, -0.38 + px, vInfo.x));
              float ahead = vRoad.y - uStart;
              float cross = abs(vRoad.w);
              if (ahead > -30.0 && ahead < 3.0 && vInfo.x < -0.5) {
                float box = floor(ahead / 0.45) + floor(vRoad.w / 0.45);
                float chess = step(0.0, ahead) * step(ahead, 0.9);
                line = max(line, chess * step(0.5, fract(box * 0.5)));
                // Grid boxes: rows of three, two and three.
                for (int r = 0; r < 3; r++) {
                  float nose = ahead + 5.0 + float(r) * 8.0 - 2.55;
                  float to = r == 1 ? abs(cross - 2.1) : abs(vRoad.w - 4.0 * floor(vRoad.w / 4.0 + 0.5));
                  float inRow = r == 1 ? 1.0 : step(cross, 5.4);
                  line = max(line, inRow * step(to, 1.2) * smoothstep(0.075 + ps, 0.075, abs(nose)));
                  line = max(line, inRow * smoothstep(0.06 + px, 0.06, abs(to - 1.2)) * step(-1.1, nose) * step(nose, 0.075));
                }
              }
              ${old?.lines ?? ''}
              old = mix(old, vec3(0.62, 0.59, 0.53), line * (0.5 + 0.4 * worn)${old ? ' * 0.8' : ''});
              color = mix(color, old, hard);
            }
            color *= 0.80 + 0.42 * mix(n2.a, slow, 0.4);               // slow tone changes
            color = mix(color, color * vec3(1.12, 1.0, 0.80), field * dry * 0.6);
            ${old ? 'color = mix(color, mix(vec3(0.115, 0.13, 0.042), vec3(0.265, 0.205, 0.088), smoothstep(0.25, 0.85, dry)) * (0.5 + 2.6 * grey), field * 0.85);' : ''}
            // Dust thrown out by the cars whitens the first metres of grass.
            color = mix(color, vec3(0.36, 0.29, 0.21), ${old ? '0.16' : '0.38'} * field * (1.0 - smoothstep(2.0, 9.0, edge)));

            diffuseColor.rgb *= color;
            float far = 1.0 - smoothstep(25.0, 110.0, dist);
            groundBump = bump * mix(0.35, 1.0, far) * (1.0 + 0.35 * loose) * mix(1.0, 0.55, hard);
            groundRough = clamp(rough * 1.05 - 0.10 * swept * road - 0.08 * hard, 0.45, 1.0);
            groundAo = mix(1.0, ao, 0.9) * (1.0 - 0.28 * rut * road * (1.0 - tar));
          }`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = groundRough;')
        .replace('#include <normal_fragment_maps>', /* glsl */`
          {
            vec3 N = normalize(normal);
            vec3 T = normalize((viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz - N * dot((viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz, N));
            vec3 B = cross(N, T);
            float nz = sqrt(max(1.0 - dot(groundBump, groundBump), 0.05));
            normal = normalize(T * groundBump.x + B * groundBump.y + N * nz);
          }`)
        .replace('#include <aomap_fragment>', /* glsl */`
          reflectedLight.indirectDiffuse *= groundAo;
          reflectedLight.indirectSpecular *= groundAo * 0.6;
          reflectedLight.directDiffuse *= mix(1.0, groundAo, 0.45);`);
    },
  }, 0.75);
}

/** Runway and apron: plates with grass in the joints, cracks, tar, rubber and the faded signs of the runway. */
function airfieldPaint(slabs: Track['slabs']): { head: string; weights: string; concrete: string; lines: string } {
  const f = (v: number): string => v.toFixed(4);
  return {
    head: /* glsl */`
      uniform sampler2D tC;
      /** Metres outside the nearest concrete area (negative inside); \`uv\` = along and across it. */
      float slabAt(vec2 p, out vec2 uv, out float runway) {
        float least = 1e4; uv = vec2(0.0); runway = 0.0;
        ${slabs.map((b, i) => `{ vec2 q = p - vec2(${f(b.x)}, ${f(b.z)}); vec2 k = vec2(q.x * ${f(b.sin)} + q.y * ${f(b.cos)}, q.x * ${f(b.cos)} - q.y * ${f(b.sin)});
          vec2 a = abs(k) - vec2(${f(b.length)}, ${f(b.width)}); float o = max(a.x, a.y); if (o < least${i > 0 ? ' && least > 0.0' : ''}) { least = o; uv = k; runway = ${i === 0 ? '1.0' : '0.0'}; } }`).join('\n        ')}
        return least;
      }
      float bar(float x, float from, float to, float px) { return smoothstep(from - px, from + px, x) * (1.0 - smoothstep(to - px, to + px, x)); }
      /** Figures of the runway from bars, 3 m wide and 9 m high, the foot at y = 0. */
      float figure(vec2 q, int n, float px) {
        float up = bar(q.y, 8.0, 9.0, px) * bar(q.x, 0.0, 3.0, px), mid = bar(q.y, 4.0, 5.0, px) * bar(q.x, 0.0, 3.0, px), low = bar(q.y, 0.0, 1.0, px) * bar(q.x, 0.0, 3.0, px);
        float lu = bar(q.x, 0.0, 0.8, px) * bar(q.y, 4.0, 9.0, px), ll = bar(q.x, 0.0, 0.8, px) * bar(q.y, 0.0, 5.0, px), ru = bar(q.x, 2.2, 3.0, px) * bar(q.y, 4.0, 9.0, px), rl = bar(q.x, 2.2, 3.0, px) * bar(q.y, 0.0, 5.0, px);
        if (n == 0) return max(max(up, low), max(max(lu, ll), max(ru, rl)));
        if (n == 4) return max(max(mid, lu), max(ru, rl));
        return max(max(up, mid), max(low, max(ru, ll)));
      }`,
    weights: /* glsl */`
      vec2 uv; float runway;
      float beyond = slabAt(p, uv, runway);
      // The meadow eats into the rim of the concrete.
      float pave = 1.0 - smoothstep(-0.25, 0.25, beyond + (n1.g - 0.5) * 1.7 + (n3.g - 0.5) * 0.8 + 0.35);
      if (beyond > 0.3) { uv = vRoad.yw; runway = 0.0; }
      for (int i = 0; i < 6; i++) w[i] *= 1.0 - pave;
      w[6] = max(w[6], pave);
      field *= 1.0 - pave; verge *= 1.0 - pave; loose *= 1.0 - pave;`,
    concrete: /* glsl */`
      vec2 fw = vec2(length(vec2(dFdx(uv.x), dFdy(uv.x))), length(vec2(dFdx(uv.y), dFdy(uv.y)))) + 1e-3;
      float beside = smoothstep(-3.0, 0.8, vInfo.x);
      // Every plate has aged in its own way.
      vec2 plate = floor(uv / ${f(SLAB)} + 0.5);
      float own = fract(sin(dot(plate, vec2(12.9898, 78.233))) * 43758.5453);
      old = vec3(0.215, 0.198, 0.168) * (0.70 + 2.4 * grey) * (1.0 + 0.26 * (own - 0.5));
      old *= 0.84 + 0.32 * slow;
      old = mix(old, vec3(0.34, 0.285, 0.205), 0.34 * smoothstep(0.42, 0.75, n2.b * 0.6 + n1.b * 0.4));
      old *= 1.0 - 0.30 * swept - 0.22 * smoothstep(0.60, 0.80, n2.a * 0.5 + n1.a * 0.5) * (1.0 - beside);
      vec4 broke = texture2D(tC, uv / 13.0), broke2 = texture2D(tC, (TURN * uv).yx / 21.0);
      float crack = max(broke.r, broke2.r * 0.8);
      old = mix(old, vec3(0.045, 0.042, 0.038), 0.75 * smoothstep(0.25, 0.6, max(broke.g, broke2.g)) * step(0.45, own));
      old *= 1.0 - 0.72 * smoothstep(0.08, 0.7, crack);
      vec2 joint = (0.5 - abs(fract(uv / ${f(SLAB)} + 0.5) - 0.5)) * ${f(SLAB)};
      float weed = smoothstep(0.40, 0.66, n2.g * 0.45 + n1.r * 0.35 + n3.r * 0.2 + 0.20 * beside);
      vec2 half2 = vec2(0.02 + 0.085 * weed * smoothstep(0.2, 0.8, n3.b));
      vec2 inJoint = (1.0 - smoothstep(half2, half2 + fw, joint)) * min(vec2(1.0), 2.4 * half2 / fw);
      float seam = max(inJoint.x, inJoint.y);
      vec3 green = mix(vec3(0.105, 0.115, 0.035), vec3(0.24, 0.20, 0.09), n3.a) * (0.7 + 0.5 * n1.a);
      old = mix(old, mix(vec3(0.05, 0.046, 0.04), green, weed), seam * 0.9);
      old = mix(old, green, 0.75 * weed * beside * smoothstep(0.05, 0.4, crack));`,
    lines: /* glsl */`
      {
        float gone = 1.0 - smoothstep(0.34, 0.62, n1.b * 0.45 + n3.g * 0.35 + n2.r * 0.25) * 0.72 - 0.35 * smoothstep(0.1, 0.6, crack);
        float q = max(fw.x, 0.004), r = max(fw.y, 0.004), u = uv.x, a = abs(uv.x), side = abs(uv.y);
        float white = 0.0, yellow = 0.0;
        if (runway > 0.5) {
          line *= step(136.0, a);
          float open = 1.0 - smoothstep(134.0, 134.5, a);
          white = max(white, open * bar(side, 9.05, 9.5, r));
          // Middle line, threshold and the direction in tens of degrees, seen by whoever comes.
          white = max(white, bar(mod(u + 100.0, 20.0), 0.0, 12.0, q) * (1.0 - smoothstep(0.22 - r, 0.22 + r, side)) * step(a, 92.0));
          white = max(white, bar(a, 112.0, 127.0, q) * bar(mod(side - 0.7, 1.7), 0.0, 0.95, r) * step(0.7, side) * step(side, 8.6));
          vec2 k = u < 0.0 ? vec2(-uv.y, u + 110.0) : vec2(uv.y, 110.0 - u);
          float z = max(q, r);
          white = max(white, max(figure(k - vec2(-3.5, 0.0), u < 0.0 ? 0 : 2, z), figure(k - vec2(0.5, 0.0), u < 0.0 ? 4 : 2, z)));
          // Beyond its ends nobody lands: arrows across the whole width.
          yellow = bar(mod(a + side, 13.0), 0.0, 1.0, z) * smoothstep(141.0, 141.6, a + side) * step(0.2, vInfo.x) * step(side, 14.0);
        } else if (beyond > 0.3) {
          line *= 0.9;
          yellow = 1.0 - smoothstep(0.09 - r, 0.09 + r, side);
        }
        old = mix(old, vec3(0.66, 0.63, 0.56), white * gone * 0.86);
        old = mix(old, vec3(0.60, 0.40, 0.06), yellow * gone * 0.7);
      }`,
  };
}
