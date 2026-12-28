// The course: centre line, elevation, terrain and surface types as pure
// functions of the position. Physics, AI and graphics all read the same
// functions, so what you see is what the wheels touch.

import { clamp, lerp, smoothstep, wrapAngle } from './math.ts';
import { fbm2, noise2 } from './rng.ts';

export interface TrackSegment {
  length: number;
  /** Turn over the segment in degrees; positive = left. */
  turn: number;
}

export interface TrackDef {
  id: string;
  name: string;
  seed: number;
  startHeading: number;
  segments: TrackSegment[];
  /** Elevation keys [distance, height]; smoothed before use. */
  elevation: [number, number][];
  halfWidth: number;
  /** Radius of the gravel pads at both ends. */
  padRadius: number;
  startAt: number;
  finishAt: number;
}

export const STAGE_ONE: TrackDef = {
  id: 'stage-one',
  name: 'Lindenhof Test Stage',
  seed: 11,
  startHeading: 0,
  segments: [
    { length: 112, turn: 0 },
    { length: 60, turn: -128 },
    { length: 46, turn: 20 },
    { length: 112, turn: 0 },
  ],
  elevation: [
    [0, 0], [30, 0], [44, 0.2], [62, 2.5], [86, 0.3], [98, 0],
    [120, -0.5], [165, 0.2], [215, 0.9], [262, 0.3], [330, 0.2],
  ],
  halfWidth: 5.4,
  padRadius: 14,
  startAt: 16,
  finishAt: 252,
};

export type SurfaceId = 'gravel' | 'loose' | 'grass' | 'asphalt';

export interface TrackPoint {
  /** Distance along the centre line. */
  s: number;
  /** Signed offset; positive = left. */
  d: number;
  /** Distance to the track edge; negative = on the track. */
  edge: number;
}

const DS = 0.5;
const CELL = 4;

export class Track {
  readonly def: TrackDef;
  readonly count: number;
  readonly length: number;
  readonly x: Float64Array;
  readonly z: Float64Array;
  readonly heading: Float64Array;
  readonly curvature: Float64Array;
  readonly elevation: Float64Array;
  readonly width: Float64Array;
  readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Racing line: offset and curvature per centre line sample. */
  readonly line: Float64Array;
  readonly lineCurvature: Float64Array;

  private readonly cells: Uint16Array;
  private readonly cellsX: number;
  private readonly cellsZ: number;

  constructor(def: TrackDef) {
    this.def = def;
    const total = def.segments.reduce((a, b) => a + b.length, 0);
    const n = Math.round(total / DS) + 1;
    this.count = n;
    this.length = (n - 1) * DS;

    const raw = new Float64Array(n);
    let from = 0;
    for (const seg of def.segments) {
      const first = Math.ceil(from / DS);
      const last = Math.min(n, Math.ceil((from + seg.length) / DS));
      // Spread over whole samples, so a loop turns by exactly 360 degrees.
      for (let i = first; i < last; i++) raw[i] = (seg.turn * Math.PI) / 180 / ((last - first) * DS);
      from += seg.length;
    }
    // Wide smoothing gives the bends an entry and an exit like a clothoid.
    this.curvature = blur(blur(raw, 11), 11);

    this.heading = new Float64Array(n);
    this.x = new Float64Array(n);
    this.z = new Float64Array(n);
    this.heading[0] = def.startHeading;
    for (let i = 1; i < n; i++) {
      this.heading[i] = this.heading[i - 1]! + this.curvature[i]! * DS;
      const h = (this.heading[i]! + this.heading[i - 1]!) / 2;
      this.x[i] = this.x[i - 1]! + Math.sin(h) * DS;
      this.z[i] = this.z[i - 1]! + Math.cos(h) * DS;
    }

    const elev = new Float64Array(n);
    for (let i = 0; i < n; i++) elev[i] = keyed(def.elevation, i * DS);
    this.elevation = blur(blur(elev, 5), 5);

    this.width = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const s = i * DS;
      const pad = Math.max(1 - smoothstep(0, 18, s), smoothstep(this.length - 18, this.length, s));
      this.width[i] = lerp(def.halfWidth + 0.5 * noise2(s / 23, 3.3, def.seed), def.padRadius, pad);
    }

    const margin = 130;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      minX = Math.min(minX, this.x[i]!); maxX = Math.max(maxX, this.x[i]!);
      minZ = Math.min(minZ, this.z[i]!); maxZ = Math.max(maxZ, this.z[i]!);
    }
    this.bounds = { minX: minX - margin, maxX: maxX + margin, minZ: minZ - margin, maxZ: maxZ + margin };

    this.cellsX = Math.ceil((this.bounds.maxX - this.bounds.minX) / CELL) + 1;
    this.cellsZ = Math.ceil((this.bounds.maxZ - this.bounds.minZ) / CELL) + 1;
    this.cells = new Uint16Array(this.cellsX * this.cellsZ);
    for (let cz = 0; cz < this.cellsZ; cz++) {
      for (let cx = 0; cx < this.cellsX; cx++) {
        const px = this.bounds.minX + cx * CELL;
        const pz = this.bounds.minZ + cz * CELL;
        let best = 0;
        let bestD = Infinity;
        for (let i = 0; i < n; i += 2) {
          const dd = (this.x[i]! - px) ** 2 + (this.z[i]! - pz) ** 2;
          if (dd < bestD) { bestD = dd; best = i; }
        }
        this.cells[cz * this.cellsX + cx] = best;
      }
    }

    this.line = this.solveLine();
    this.lineCurvature = this.solveLineCurvature();
  }

  /** Closest point of the centre line for a world position. */
  locate(px: number, pz: number): TrackPoint {
    const cx = clamp(Math.round((px - this.bounds.minX) / CELL), 0, this.cellsX - 1);
    const cz = clamp(Math.round((pz - this.bounds.minZ) / CELL), 0, this.cellsZ - 1);
    let i = this.cells[cz * this.cellsX + cx]!;
    let best = (this.x[i]! - px) ** 2 + (this.z[i]! - pz) ** 2;
    for (let step = 8; step >= 1; step >>= 1) {
      for (;;) {
        const a = i - step >= 0 ? (this.x[i - step]! - px) ** 2 + (this.z[i - step]! - pz) ** 2 : Infinity;
        const b = i + step < this.count ? (this.x[i + step]! - px) ** 2 + (this.z[i + step]! - pz) ** 2 : Infinity;
        if (a < best && a <= b) { i -= step; best = a; } else if (b < best) { i += step; best = b; } else break;
      }
    }
    const sinH = Math.sin(this.heading[i]!);
    const cosH = Math.cos(this.heading[i]!);
    const dx = px - this.x[i]!;
    const dz = pz - this.z[i]!;
    const along = dx * sinH + dz * cosH;
    const s = clamp(i * DS + along, 0, this.length);
    const over = i * DS + along - s;
    const side = dx * cosH - dz * sinH;
    const dist = Math.hypot(over, side);
    const d = side < 0 ? -dist : dist;
    return { s, d, edge: dist - this.sample(this.width, s) };
  }

  /** Linear lookup in one of the per-sample arrays. */
  sample(array: Float64Array, s: number): number {
    const f = clamp(s / DS, 0, this.count - 1);
    const i = Math.min(Math.floor(f), this.count - 2);
    return array[i]! + (array[i + 1]! - array[i]!) * (f - i);
  }

  /** World position on the ground at distance s and offset d. */
  position(s: number, d: number): { x: number; z: number; heading: number } {
    const h = this.sample(this.heading, s);
    return {
      x: this.sample(this.x, s) + Math.cos(h) * d,
      z: this.sample(this.z, s) - Math.sin(h) * d,
      heading: h,
    };
  }

  /** Ground height the physics uses. Everything in it is wider than one metre. */
  height(px: number, pz: number, at: TrackPoint = this.locate(px, pz)): number {
    const seed = this.def.seed;
    const { s, d, edge } = at;
    const k = this.sample(this.curvature, s);

    // Bends lean slightly inwards, straights have a flat crown for the water.
    const bank = clamp(-k * 1.15, -0.05, 0.05);
    const inner = clamp(d, -this.def.padRadius, this.def.padRadius);
    let road = this.sample(this.elevation, s) + bank * inner - 0.0016 * inner * inner;
    road += 0.022 * noise2(px / 1.9, pz / 1.9, seed + 5) + 0.05 * noise2(px / 9, pz / 9, seed + 6);
    // Braking bumps before and inside the bend.
    road += 0.012 * Math.sin((s * 2 * Math.PI) / 3.4) * smoothstep(82, 96, s) * (1 - smoothstep(118, 130, s));

    // A swept-up rim of gravel; thicker where cars run wide.
    const wide = 0.1 + 0.22 * smoothstep(0.008, 0.035, Math.abs(k)) * (Math.sign(-k) === Math.sign(d) ? 1 : 0.35);
    road += wide * (0.75 + 0.25 * noise2(s / 5, d > 0 ? 1.5 : 7.5, seed + 9)) * Math.exp(-(((edge - 0.55) / 0.7) ** 2));

    const land = this.terrain(px, pz, at);
    const t = smoothstep(0.6, 11, edge);
    return lerp(road, land, t);
  }

  /** The country around the course. */
  private terrain(px: number, pz: number, at: TrackPoint): number {
    const seed = this.def.seed;
    const base = this.sample(this.elevation, at.s) * 0.5;
    const rolling = 2.6 * fbm2(px / 62, pz / 62, 4, seed + 20) + 0.16 * fbm2(px / 6, pz / 6, 2, seed + 30);
    // Banks on the outside of the bend, where the spectators stand.
    const k = this.sample(this.curvature, at.s);
    const outside = k < 0 ? at.d > 0 : at.d < 0;
    const bank = outside ? 2.4 * smoothstep(0.012, 0.03, Math.abs(k)) * smoothstep(5, 15, at.edge) * (1 - smoothstep(24, 44, at.edge)) : 0;
    // The land climbs towards the forest and hides the edge of the world.
    const rim = 9 * smoothstep(45, 125, at.edge);
    return base + rolling * smoothstep(0, 30, at.edge) + bank + rim + 0.25;
  }

  /**
   * Fine relief for the eye only: ruts of a few centimetres. The heightfield of
   * the physics is too coarse for them; wheels are placed on it when drawn.
   */
  detail(px: number, pz: number, at: TrackPoint): number {
    if (at.edge > 1.5) return 0;
    const seed = this.def.seed;
    return -0.055 * this.rut(at.s, at.d) * (1 - smoothstep(-0.6, 0.6, at.edge)) + 0.008 * noise2(px / 0.55, pz / 0.55, seed + 41);
  }

  /** 0..1: how deep in a wheel rut this point lies. */
  rut(s: number, d: number): number {
    const seed = this.def.seed;
    const line = this.sample(this.line, s);
    const pads = smoothstep(6, 26, s) * (1 - smoothstep(this.length - 26, this.length - 6, s));
    let r = 0;
    for (let i = 0; i < 3; i++) {
      const wander = line * (i === 2 ? 0.45 : 1) + (i - 0.6) * 0.9 * noise2(s / 31, i * 5.1, seed + 50) + (i === 2 ? 1.1 : 0);
      const strength = (i === 0 ? 1 : 0.6) * (0.7 + 0.3 * noise2(s / 8, i * 3.7, seed + 51));
      for (const w of [-0.86, 0.86]) {
        const u = (d - wander - w) / 0.2;
        r = Math.max(r, strength * Math.exp(-u * u));
      }
    }
    return r * pads;
  }

  /** What the tyre stands on. */
  surface(at: TrackPoint, px: number, pz: number): SurfaceId {
    const ragged = at.edge + 0.45 * noise2(px / 2.2, pz / 2.2, this.def.seed + 60);
    if (ragged < -0.35) return 'gravel';
    if (ragged < 1.6) return 'loose';
    return 'grass';
  }

  /** Ideal line: the bend is opened as far as the width allows. */
  private solveLine(): Float64Array {
    const n = this.count;
    const step = 4;
    const m = Math.floor((n - 1) / step) + 1;
    const off = new Float64Array(m);
    const px = (i: number, o: number): number => this.x[i * step]! + Math.cos(this.heading[i * step]!) * o;
    const pz = (i: number, o: number): number => this.z[i * step]! - Math.sin(this.heading[i * step]!) * o;
    for (let it = 0; it < 4000; it++) {
      for (let i = 2; i < m - 2; i++) {
        // Zero fourth difference = smoothest curvature.
        const tx = (4 * (px(i - 1, off[i - 1]!) + px(i + 1, off[i + 1]!)) - px(i - 2, off[i - 2]!) - px(i + 2, off[i + 2]!)) / 6;
        const tz = (4 * (pz(i - 1, off[i - 1]!) + pz(i + 1, off[i + 1]!)) - pz(i - 2, off[i - 2]!) - pz(i + 2, off[i + 2]!)) / 6;
        const h = this.heading[i * step]!;
        const target = (tx - this.x[i * step]!) * Math.cos(h) - (tz - this.z[i * step]!) * Math.sin(h);
        const limit = this.def.halfWidth - 1.7;
        off[i] = clamp(lerp(off[i]!, target, 0.8), -limit, limit);
      }
    }
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const f = Math.min(i / step, m - 1);
      const j = Math.min(Math.floor(f), m - 2);
      out[i] = lerp(off[j]!, off[j + 1]!, f - j);
    }
    return blur(out, 4);
  }

  private solveLineCurvature(): Float64Array {
    const n = this.count;
    const hs = new Float64Array(n);
    const at = (i: number): [number, number] => {
      const j = clamp(i, 0, n - 1);
      const h = this.heading[j]!;
      return [this.x[j]! + Math.cos(h) * this.line[j]!, this.z[j]! - Math.sin(h) * this.line[j]!];
    };
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const [ax, az] = at(i - 6);
      const [bx, bz] = at(i);
      const [cx, cz] = at(i + 6);
      const l = Math.hypot(cx - ax, cz - az) / 2;
      const turn = wrapAngle(Math.atan2(cx - bx, cz - bz) - Math.atan2(bx - ax, bz - az));
      out[i] = i < 6 || i > n - 7 || l < 0.1 ? 0 : turn / l;
      hs[i] = turn;
    }
    return blur(out, 4);
  }
}

function blur(src: Float64Array, radius: number): Float64Array {
  const n = src.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let j = -radius; j <= radius; j++) sum += src[clamp(i + j, 0, n - 1)]!;
    out[i] = sum / (2 * radius + 1);
  }
  return out;
}

function keyed(keys: [number, number][], s: number): number {
  for (let i = 1; i < keys.length; i++) {
    const [s1, h1] = keys[i]!;
    if (s <= s1) {
      const [s0, h0] = keys[i - 1]!;
      return lerp(h0, h1, smoothstep(0, 1, (s - s0) / (s1 - s0)));
    }
  }
  return keys[keys.length - 1]![1];
}
