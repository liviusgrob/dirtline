// Track and terrain meshes and their shared material.

import {
  BufferAttribute, BufferGeometry, DataTexture, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, RepeatWrapping, RGBAFormat, type PerspectiveCamera, type Texture,
} from 'three';
import { clamp, smoothstep } from '../sim/math.ts';
import { fbm2, makeRng } from '../sim/rng.ts';
import type { Track, TrackPoint } from '../sim/track.ts';
import type { Lighting } from './lighting.ts';

/** 0 = green, 1 = dry. Ground, grass and dust all use this. */
export function dryness(x: number, z: number, at: TrackPoint): number {
  const patches = 0.52 + 0.75 * fbm2(x / 27, z / 27, 3, 71);
  return clamp(patches + 0.45 * (1 - smoothstep(0, 14, at.edge)), 0, 1);
}

/** Ground height as drawn: physics height plus the fine relief. */
export function visualHeight(track: Track, x: number, z: number, at: TrackPoint = track.locate(x, z)): number {
  return track.height(x, z, at) + track.detail(x, z, at);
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
    this.material = groundMaterial(lighting, layersA, layersB, noise);
    this.group.add(this.ribbon(track));
    this.terrain(track);
  }

  /** Coarser triangles for the tiles further away. */
  update(camera: PerspectiveCamera, detail: number): void {
    const zoom = Math.tan((camera.fov * Math.PI) / 360) / 0.577 / detail;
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

  /** Fine mesh along the course, with ruts, closed by round caps on the pads. */
  private ribbon(track: Track): Group {
    const out = new Group();
    const across = 104;
    const overlap = 3.2;
    const row = (s: number): [number, number][] => {
      const w = track.sample(track.width, s) + overlap;
      return Array.from({ length: across + 1 }, (_, i) => {
        const p = track.position(s, -w + (2 * w * i) / across);
        return [p.x, p.z];
      });
    };
    const step = 0.36;
    const rowsPerMesh = 80;
    const rows = Math.round(track.length / step);
    for (let from = 0; from < rows; from += rowsPerMesh) {
      const to = Math.min(rows, from + rowsPerMesh);
      const points: [number, number][][] = [];
      for (let r = from; r <= to; r++) points.push(row((r / rows) * track.length));
      out.add(this.add(this.grid(track, points, overlap), 12, 45));
    }
    for (const end of [0, 1]) {
      const s = end * track.length;
      const c = track.position(s, 0);
      const w = track.sample(track.width, s) + overlap;
      const points: [number, number][][] = [];
      for (let a = 0; a <= 72; a++) {
        const angle = c.heading + (end ? Math.PI / 2 - (a / 72) * Math.PI : -Math.PI / 2 - (a / 72) * Math.PI);
        points.push(Array.from({ length: 53 }, (_, i) => [c.x + Math.sin(angle) * ((w * i) / 52), c.z + Math.cos(angle) * ((w * i) / 52)]));
      }
      out.add(this.add(this.grid(track, points, overlap), 12, 45));
    }
    return out;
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
        this.add(this.grid(track, points, 0, 0.5), cells === 80 ? 8 : 0, 60);
      }
    }
  }

  /**
   * Grid of world points. The ribbon dips below the terrain at its rim and the
   * terrain stays below the ribbon on the track, so no seam can open.
   */
  private grid(track: Track, points: [number, number][][], overlap: number, skirt = 0): { geometry: BufferGeometry; lods: Lods } {
    const nu = points.length;
    const nv = points[0]!.length;
    const pad = skirt > 0 ? 1 : 0;
    const count = (nu + 2 * pad) * (nv + 2 * pad);
    const pos = new Float32Array(count * 3);
    const nor = new Float32Array(count * 3);
    const info = new Float32Array(count * 4);
    let o = 0;
    for (let u = -pad; u < nu + pad; u++) {
      for (let v = -pad; v < nv + pad; v++) {
        const [x, z] = points[clamp(u, 0, nu - 1)]![clamp(v, 0, nv - 1)]!;
        const at = track.locate(x, z);
        let y = visualHeight(track, x, z, at);
        if (overlap > 0) y -= 0.12 * smoothstep(overlap - 0.8, overlap, at.edge);
        else y -= 0.35 * (1 - smoothstep(overlap + 1.4, overlap + 2.2, at.edge));
        if (u < 0 || v < 0 || u >= nu || v >= nv) y -= skirt;
        const e = overlap > 0 ? 0.09 : 0.35;
        const hx = visualHeight(track, x + e, z) - visualHeight(track, x - e, z);
        const hz = visualHeight(track, x, z + e) - visualHeight(track, x, z - e);
        const l = Math.hypot(hx, 2 * e, hz);
        pos.set([x, y, z], o * 3);
        nor.set([-hx / l, (2 * e) / l, -hz / l], o * 3);
        const line = track.sample(track.line, at.s);
        // Swept driving line: the field polishes it, loose stones collect beside it.
        const swept = Math.exp(-(((at.d - line) / 1.9) ** 2)) * (at.edge < 0 ? 1 : 0);
        info.set([at.edge, track.rut(at.s, at.d), dryness(x, z, at), swept], o * 4);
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
    g.setIndex(new BufferAttribute(new Uint32Array(index), 1));
    g.computeBoundingSphere();
    return { geometry: g, lods };
  }
}

/** Every `stride`-th grid line, always with the first, the last and the skirt. */
function lines(n: number, pad: number, stride: number): number[] {
  const out: number[] = pad ? [0] : [];
  for (let i = 0; i < n - 1; i += stride) out.push(i + pad);
  out.push(n - 1 + pad);
  if (pad) out.push(n + pad);
  return out;
}

function groundMaterial(lighting: Lighting, a: Texture, b: Texture, noise: Texture): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ roughness: 1, metalness: 0 });
  return lighting.setup(m, {
    key: 'ground',
    apply(shader) {
      Object.assign(shader.uniforms, { tA: { value: a }, tB: { value: b }, tN: { value: noise } });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aInfo; varying vec4 vInfo; varying vec3 vWorld;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInfo = aInfo; vWorld = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', /* glsl */`#include <common>
          varying vec4 vInfo; varying vec3 vWorld;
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
          vec2 groundBump; float groundRough; float groundAo;`)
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

            float w[6];
            float road = 1.0 - smoothstep(-0.5, 0.7, edge);
            float loose = smoothstep(-2.4, -0.4, edge) * (1.0 - smoothstep(0.7, 2.2, edge));
            loose = max(loose, road * smoothstep(0.62, 0.86, n2.b * 0.6 + n1.a * 0.4) * (1.0 - swept) * 0.75);
            float verge = smoothstep(0.3, 1.6, edge) * (1.0 - smoothstep(2.6, 5.4, edge));
            float field = smoothstep(1.7, 4.2, edge);
            w[0] = road * (1.0 - 0.65 * loose);
            w[1] = loose;
            w[2] = road * clamp(rut * 0.85 + swept * 0.12, 0.0, 0.8);
            w[3] = verge;
            w[4] = field * smoothstep(0.32, 0.72, dry);
            w[5] = field * (1.0 - smoothstep(0.32, 0.72, dry));

            float sizes[6] = float[6](2.48, 3.2, 1.7, 1.5, 2.0, 2.0);
            Soil s[6];
            float top = 0.0;
            // A layer far below the strongest one cannot show, not even with its highest stones.
            float least = max(0.02, max(max(max(w[0], w[1]), max(w[2], w[3])), max(w[4], w[5])) - 0.5);
            // Size of a pixel on the ground, so that a zoomed camera keeps the relief.
            bool near = max(dot(dx, dx), dot(dy, dy)) < 0.012;
            for (int i = 0; i < 6; i++) {
              s[i] = Soil(vec3(0.0), 0.0, vec2(0.0), 0.0, 0.0);
              if (w[i] > least) { s[i] = soil(float(i), sizes[i], p, dx, dy, i < 3 ? slow : n2.g * 0.6 + n1.r * 0.4, near); top = max(top, w[i] + s[i].height * 0.55); }
            }
            // Height blend: the higher stones of the weaker layer still show.
            vec3 color = vec3(0.0); vec2 bump = vec2(0.0); float rough = 0.0; float ao = 0.0; float sum = 0.0;
            for (int i = 0; i < 6; i++) {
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
            color = mix(color, gravel * 1.02, dust * 0.72);
            color *= mix(1.0, 0.72, rut * road);                       // damp soil in the ruts
            color *= 1.0 + 0.10 * swept * road;
            color *= 0.80 + 0.42 * mix(n2.a, slow, 0.4);               // slow tone changes
            color = mix(color, color * vec3(1.12, 1.0, 0.80), field * dry * 0.6);
            // Dust thrown out by the cars whitens the first metres of grass.
            color = mix(color, vec3(0.36, 0.29, 0.21), 0.38 * field * (1.0 - smoothstep(2.0, 9.0, edge)));

            diffuseColor.rgb *= color;
            float far = 1.0 - smoothstep(25.0, 110.0, dist);
            groundBump = bump * mix(0.35, 1.0, far) * (1.0 + 0.35 * loose);
            groundRough = clamp(rough * 1.05 - 0.10 * swept * road, 0.45, 1.0);
            groundAo = mix(1.0, ao, 0.9) * (1.0 - 0.28 * rut * road);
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
  });
}

