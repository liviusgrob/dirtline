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
  /** Half widths by distance [distance, half width] where the road is not equally wide everywhere. */
  widths?: [number, number][];
  /** Radius of the gravel pads at both ends. */
  padRadius: number;
  startAt: number;
  finishAt: number;
  /** The end joins the beginning. */
  closed?: boolean;
  /** Stretches of tarmac [from, to]; everything else is gravel. */
  asphalt?: [number, number][];
  /** Stretches with braking bumps [from, to]. */
  bumps?: [number, number][];
  joker?: JokerDef;
  /** Flat, open land all around instead of hills and banks. */
  open?: boolean;
  /** Metres of land beside the course, up to the edge of the world. */
  margin?: number;
  /** Old concrete beside the road: a rectangle seen from a point of the centre line, lengthwise along its direction. */
  pavement?: Pavement[];
}

export interface Pavement { s: number; d: number; length: number; width: number }

/** The longer extra lane everyone takes once: runs beside the main road. */
export interface JokerDef {
  from: number;
  to: number;
  /** Offset of its centre line from the main one, positive = left. */
  out: number;
  /** Length of the way out and of the way back. */
  leave: number;
  join: number;
  halfWidth: number;
}

/** A way around the course: offset from the centre line, its bends and its length. */
export interface RacingLine {
  offset: Float64Array;
  curvature: Float64Array;
  /** Metres driven per metre of centre line. */
  stretch: Float64Array;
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
  bumps: [[82, 130]],
};

/**
 * The rallycross circuit. Straights, bends and heights come from
 * tools/plan-track.ts, which also proves that the lap closes.
 */
const arc = (turn: number, radius: number): TrackSegment => ({ length: (Math.abs(turn) * Math.PI * radius) / 180, turn });
const straight = (length: number): TrackSegment => ({ length, turn: 0 });
export const RALLYCROSS: TrackDef = {
  id: 'rallycross',
  name: 'Lindenhof',
  seed: 11,
  startHeading: 0,
  closed: true,
  segments: [
    straight(165), arc(-114, 24), straight(158.370), arc(80, 33), straight(68), arc(-176, 28), straight(140.088), arc(71, 44),
    straight(67), arc(-130, 20), straight(179.853), arc(-55, 51), straight(71), arc(-36, 35),
  ],
  elevation: [
    [0, 0], [170, 0.4], [214, 0.6], [266, 1.2], [286, 3.3], [312, 2.2], [330, 2.6], [400, 4.2], [450, 5.6], [520, 6.4], [580, 6.1], [604, 5.9],
    [622, 7.3], [646, 5.2], [712, 3.9], [790, 2.2], [860, 1.0], [940, 0.2], [1050, -0.4], [1140, -0.2], [1200, 0],
  ],
  halfWidth: 7,
  padRadius: 7,
  startAt: 50,
  finishAt: 50,
  asphalt: [[-2, 221], [819, 990], [1112, 1202]],
  bumps: [[340, 384], [455, 505], [682, 726], [1030, 1070]],
  joker: { from: 793, to: 923, out: 15, leave: 34, join: 38, halfWidth: 4.5 },
};
/** Bends by number, for plans, cameras and the scenery: [from, to] in metres. */
export function bendsOf(def: TrackDef): { from: number; to: number; turn: number; radius: number }[] {
  const out: { from: number; to: number; turn: number; radius: number }[] = [];
  let s = 0;
  for (const g of def.segments) {
    if (g.turn !== 0) out.push({ from: s, to: s + g.length, turn: g.turn, radius: g.length / Math.abs((g.turn * Math.PI) / 180) });
    s += g.length;
  }
  return out;
}

export type SurfaceId = 'gravel' | 'loose' | 'grass' | 'asphalt';

export interface TrackPoint {
  /** Distance along the centre line. */
  s: number;
  /** Signed offset; positive = left. */
  d: number;
  /** Distance to the track edge; negative = on the track. */
  edge: number;
  /** True where the joker lane is the closer road. */
  joker: boolean;
}

const DS = 0.5;
/** Distance of the side lanes from the middle of the road: two cars fit. */
const LANE = 1.35;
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
  readonly main: RacingLine;
  /** The main line with the joker lane taken; the same as `main` without one. */
  readonly jokerLine: RacingLine;
  /** Share of tarmac per sample, 0..1. */
  readonly tarmac: Float64Array;
  /** Centre of the joker lane per sample. */
  readonly jokerOffset: Float64Array;

  /** The concrete areas in the world: middle, direction and half sizes. */
  readonly slabs: { x: number; z: number; sin: number; cos: number; length: number; width: number }[];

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
      const last = Math.min(def.closed ? n - 1 : n, Math.ceil((from + seg.length) / DS - 1e-6));
      // Spread over whole samples, so a loop turns by exactly 360 degrees.
      for (let i = first; i < last; i++) raw[i] = (seg.turn * Math.PI) / 180 / ((last - first) * DS);
      from += seg.length;
    }
    // Wide smoothing gives the bends an entry and an exit like a clothoid.
    const wrap = def.closed ?? false;
    this.curvature = blur(blur(raw, 11, wrap), 11, wrap);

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
    if (wrap) {
      // The plan closes to a few centimetres; spread the rest over the lap.
      const gx = this.x[n - 1]!, gz = this.z[n - 1]!;
      if (Math.hypot(gx, gz) > 1) throw new Error(`${def.id} does not close: ${gx.toFixed(2)} ${gz.toFixed(2)}`);
      for (let i = 0; i < n; i++) { this.x[i]! -= (gx * i) / (n - 1); this.z[i]! -= (gz * i) / (n - 1); }
    }

    const elev = new Float64Array(n);
    for (let i = 0; i < n; i++) elev[i] = keyed(def.elevation, i * DS);
    this.elevation = blur(blur(elev, 5, wrap), 5, wrap);

    this.width = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const s = i * DS;
      const pad = wrap ? 0 : Math.max(1 - smoothstep(0, 18, s), smoothstep(this.length - 18, this.length, s));
      this.width[i] = lerp(this.half(s) + 0.5 * this.along(s, 23, 3.3, def.seed), def.padRadius, pad);
    }

    this.tarmac = new Float64Array(n);
    this.jokerOffset = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const s = i * DS;
      for (const [a, b] of def.asphalt ?? []) this.tarmac[i] = Math.max(this.tarmac[i]!, smoothstep(a - 1, a + 1, s) * (1 - smoothstep(b - 1, b + 1, s)));
      const j = def.joker;
      if (j) this.jokerOffset[i] = j.out * smoothstep(j.from, j.from + j.leave, s) * (1 - smoothstep(j.to - j.join, j.to, s));
    }

    const margin = def.margin ?? 130;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      minX = Math.min(minX, this.x[i]!); maxX = Math.max(maxX, this.x[i]!);
      minZ = Math.min(minZ, this.z[i]!); maxZ = Math.max(maxZ, this.z[i]!);
    }
    this.bounds = { minX: minX - margin, maxX: maxX + margin, minZ: minZ - margin, maxZ: maxZ + margin };

    this.slabs = (def.pavement ?? []).map((p) => { const { x, z, heading } = this.position(p.s, p.d); return { x, z, sin: Math.sin(heading), cos: Math.cos(heading), length: p.length / 2, width: p.width / 2 }; });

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

    this.main = this.solveLine(false);
    this.jokerLine = def.joker ? this.solveLine(true) : this.main;
  }

  private sides?: { left: RacingLine; right: RacingLine };
  /** Best ways around on the left and on the right half: room for two cars side by side. */
  get lanes(): { left: RacingLine; right: RacingLine } {
    return (this.sides ??= { left: this.solveLine(false, 1), right: this.solveLine(false, -1) });
  }

  /** Crests that throw a car into the air. */
  get jumps(): number[] {
    const out: number[] = [];
    const h = (s: number): number => this.sample(this.elevation, s);
    for (let s = 8; s < this.length - 8; s += 1) {
      const bend = (h(s - 4) - 2 * h(s) + h(s + 4)) / 16;
      if (bend < -0.013 && (out.length === 0 || s - out[out.length - 1]! > 30)) out.push(s);
    }
    return out;
  }

  get closed(): boolean {
    return this.def.closed ?? false;
  }

  /** Racing line offset and curvature of the main road. */
  get line(): Float64Array { return this.main.offset; }
  get lineCurvature(): Float64Array { return this.main.curvature; }

  /** Brings a distance into the lap. */
  wrap(s: number): number {
    if (!this.closed) return s;
    const r = s % this.length;
    return r < 0 ? r + this.length : r;
  }

  /** Signed way from a to b, the short way round. */
  ahead(a: number, b: number): number {
    if (!this.closed) return b - a;
    const r = this.wrap(b - a);
    return r > this.length / 2 ? r - this.length : r;
  }

  /** Share of tarmac under a car at this place. */
  tarmacAt(s: number, d: number): number {
    const j = this.def.joker;
    if (j && s > j.from && s < j.to && Math.abs(d - this.sample(this.jokerOffset, s)) < j.halfWidth && Math.abs(d) > this.half(s)) return 0;
    return this.sample(this.tarmac, s);
  }

  /** Half the planned width of the road at a distance; `width` adds the ragged edge to it. */
  half(s: number): number {
    const { widths, halfWidth } = this.def;
    return widths ? keyed(widths, this.wrap(s)) : halfWidth;
  }

  /** Noise along the course that also fits where the lap closes. */
  private along(s: number, size: number, channel: number, seed: number): number {
    const a = noise2(s / size, channel, seed);
    if (!this.closed || s < this.length - 30) return a;
    return lerp(a, noise2((s - this.length) / size, channel, seed), smoothstep(this.length - 30, this.length, s));
  }

  /** Closest point of the centre line for a world position. */
  locate(px: number, pz: number): TrackPoint {
    const cx = clamp(Math.round((px - this.bounds.minX) / CELL), 0, this.cellsX - 1);
    const cz = clamp(Math.round((pz - this.bounds.minZ) / CELL), 0, this.cellsZ - 1);
    let i = this.cells[cz * this.cellsX + cx]!;
    let best = (this.x[i]! - px) ** 2 + (this.z[i]! - pz) ** 2;
    const last = this.count - 1;
    const step_ = (k: number): number => (this.closed ? (k < 0 ? k + last : k >= last ? k - last : k) : k);
    for (let step = 8; step >= 1; step >>= 1) {
      for (;;) {
        const l = step_(i - step), r = step_(i + step);
        const a = l >= 0 ? (this.x[l]! - px) ** 2 + (this.z[l]! - pz) ** 2 : Infinity;
        const b = r <= last ? (this.x[r]! - px) ** 2 + (this.z[r]! - pz) ** 2 : Infinity;
        if (a < best && a <= b) { i = l; best = a; } else if (b < best) { i = r; best = b; } else break;
      }
    }
    const sinH = Math.sin(this.heading[i]!);
    const cosH = Math.cos(this.heading[i]!);
    const dx = px - this.x[i]!;
    const dz = pz - this.z[i]!;
    const side = dx * cosH - dz * sinH;
    // Beside a bend the way along the centre line is shorter or longer.
    const along = (dx * sinH + dz * cosH) / (this.closed ? Math.max(0.3, 1 - this.curvature[i]! * side) : 1);
    if (this.closed) {
      const s = this.wrap(i * DS + clamp(along, -DS, DS));
      const edge = Math.abs(side) - this.sample(this.width, s);
      const lane = this.jokerEdge(s, side);
      return { s, d: side, edge: Math.min(edge, lane), joker: lane < edge };
    }
    const s = clamp(i * DS + along, 0, this.length);
    const over = i * DS + along - s;
    const dist = Math.hypot(over, side);
    const d = side < 0 ? -dist : dist;
    return { s, d, edge: dist - this.sample(this.width, s), joker: false };
  }

  /** Distance to the edge of the joker lane; Infinity where there is none. */
  private jokerEdge(s: number, d: number): number {
    const j = this.def.joker;
    if (!j || s < j.from || s > j.to) return Infinity;
    const off = this.sample(this.jokerOffset, s);
    const slope = (this.sample(this.jokerOffset, s + 1) - this.sample(this.jokerOffset, s - 1)) / 2 / Math.max(0.3, 1 - this.sample(this.curvature, s) * off);
    return Math.abs(d - off) / Math.hypot(1, slope) - j.halfWidth;
  }

  /** Linear lookup in one of the per-sample arrays. */
  sample(array: Float64Array, s: number): number {
    const f = clamp(this.wrap(s) / DS, 0, this.count - 1);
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
    const rough = at.joker ? 1 : 1 - 0.75 * this.sample(this.tarmac, s);
    road += rough * (0.022 * noise2(px / 1.9, pz / 1.9, seed + 5) + 0.05 * noise2(px / 9, pz / 9, seed + 6));
    // Braking bumps before and inside the bends.
    for (const [a, b] of this.def.bumps ?? []) if (s > a && s < b) road += rough * 0.012 * Math.sin((s * 2 * Math.PI) / 3.4) * smoothstep(a, a + 14, s) * (1 - smoothstep(b - 12, b, s));

    // A swept-up rim of gravel; thicker where cars run wide.
    const paved = this.paved(px, pz);
    const wide = (1 - paved) * (0.1 + 0.22 * smoothstep(0.008, 0.035, Math.abs(k)) * (Math.sign(-k) === Math.sign(d) ? 1 : 0.35));
    road += rough * wide * (0.75 + 0.25 * this.along(s, 5, d > 0 ? 1.5 : 7.5, seed + 9)) * Math.exp(-(((edge - 0.55) / 0.7) ** 2));

    const land = this.def.open ? this.plain(px, pz, at, paved) : this.terrain(px, pz, at);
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

  /** Open land: level, with a slope down from whatever is higher, and a low rise at the horizon. */
  private plain(px: number, pz: number, at: TrackPoint, paved: number): number {
    const seed = this.def.seed;
    const base = lerp(this.sample(this.elevation, at.s) - 0.1, 0.15, smoothstep(2, 30, at.edge));
    const rolling = 0.55 * fbm2(px / 70, pz / 70, 3, seed + 20) * smoothstep(4, 40, at.edge) + 0.12 * fbm2(px / 6, pz / 6, 2, seed + 30) * smoothstep(1, 6, at.edge) + 0.08;
    return base + rolling * (1 - paved) + 5 * smoothstep(85, 165, at.edge);
  }

  /** 1 on the old concrete beside the road, 0 off it. */
  paved(px: number, pz: number): number {
    let most = 0;
    for (const b of this.slabs) {
      const x = px - b.x, z = pz - b.z;
      const out = Math.max(Math.abs(x * b.sin + z * b.cos) - b.length, Math.abs(x * b.cos - z * b.sin) - b.width);
      if (out < 1.2) most = Math.max(most, 1 - smoothstep(-0.2, 1.2, out));
    }
    return most;
  }

  /**
   * Fine relief for the eye only: ruts of a few centimetres. The heightfield of
   * the physics is too coarse for them; wheels are placed on it when drawn.
   */
  detail(px: number, pz: number, at: TrackPoint): number {
    if (at.edge > 1.5) return 0;
    const seed = this.def.seed;
    const loose = at.joker ? 1 : 1 - this.sample(this.tarmac, at.s);
    if (loose === 0) return 0;
    return loose * (-0.055 * this.rut(at.s, at.d, at.joker) * (1 - smoothstep(-0.6, 0.6, at.edge)) + 0.008 * noise2(px / 0.55, pz / 0.55, seed + 41));
  }

  /** 0..1: how deep in a wheel rut this point lies. */
  rut(s: number, d: number, joker = false): number {
    const seed = this.def.seed;
    const line = this.sample(joker ? this.jokerLine.offset : this.line, s);
    const pads = this.closed ? 1 : smoothstep(6, 26, s) * (1 - smoothstep(this.length - 26, this.length - 6, s));
    let r = 0;
    for (let i = 0; i < 3; i++) {
      const wander = line * (i === 2 && !joker ? 0.45 : 1) + (i - 0.6) * 0.9 * this.along(s, 31, i * 5.1, seed + 50) + (i === 2 ? 1.1 : 0);
      const strength = (i === 0 ? 1 : 0.6) * (0.7 + 0.3 * this.along(s, 8, i * 3.7, seed + 51));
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
    if (ragged >= -0.35 && this.slabs.length > 0 && this.paved(px, pz) > 0.5) return 'asphalt';
    if (ragged < -0.35) return !at.joker && this.sample(this.tarmac, at.s) > 0.5 ? 'asphalt' : 'gravel';
    if (ragged < 1.6) return 'loose';
    return 'grass';
  }

  /**
   * Ideal line: the smoothest way around that fits between the edges, so every
   * bend is opened from the outside over the apex to the outside. Solved from
   * coarse to fine, because on the fine grid alone wide changes take for ever.
   */
  private solveLine(joker: boolean, side = 0): RacingLine {
    const n = this.count - 1;
    const { closed } = this;
    const ROOM = 1.9;
    const low = new Float64Array(n + 1), high = new Float64Array(n + 1);
    const j = this.def.joker;
    for (let i = 0; i <= n; i++) {
      const s = i * DS;
      const half = this.half(s) - ROOM;
      low[i] = side > 0 ? LANE : -half; high[i] = side < 0 ? -LANE : half;
      if (!joker || !j || s < j.from || s > j.to) continue;
      const off = this.jokerOffset[i]!;
      // Lane and road are one surface until the island begins.
      const split = smoothstep(0.15, 0.55, off / j.out);
      low[i] = lerp(low[i]!, off - (j.halfWidth - ROOM + 0.3), j.out > 0 ? split : 1);
      high[i] = lerp(high[i]!, off + (j.halfWidth - ROOM + 0.3), j.out > 0 ? 1 : split);
      if (j.out > 0) high[i] = Math.max(half, off + (j.halfWidth - ROOM + 0.3)); else low[i] = Math.min(-half, off - (j.halfWidth - ROOM + 0.3));
    }
    let coarse: { step: number; off: Float64Array } | null = null;
    for (const step of [32, 16, 8, 4]) {
      const m = Math.round(n / step) + (closed ? 0 : 1);
      const node = (k: number): number => Math.min(n, Math.round((closed ? k / m : k / (m - 1)) * n));
      const at = Array.from({ length: m }, (_, k) => node(k));
      const cx = at.map((i) => this.x[i]!), cz = at.map((i) => this.z[i]!);
      const cos = at.map((i) => Math.cos(this.heading[i]!)), sin = at.map((i) => Math.sin(this.heading[i]!));
      const off = new Float64Array(m);
      const prev = coarse;
      for (let k = 0; k < m; k++) off[k] = prev ? pick(prev.off, at[k]! / n, closed) : clamp(0, low[at[k]!]!, high[at[k]!]!);
      const id = (k: number): number => (closed ? (k + m) % m : clamp(k, 0, m - 1));
      const px = (k: number): number => cx[k]! + cos[k]! * off[k]!;
      const pz = (k: number): number => cz[k]! - sin[k]! * off[k]!;
      const from = closed ? 0 : 2, to = closed ? m : m - 2;
      for (let it = 0; it < 1600; it++) {
        for (let k = from; k < to; k++) {
          // Zero fourth difference = smoothest curvature.
          const a = id(k - 2), b = id(k - 1), c = id(k + 1), e = id(k + 2);
          const tx = (4 * (px(b) + px(c)) - px(a) - px(e)) / 6;
          const tz = (4 * (pz(b) + pz(c)) - pz(a) - pz(e)) / 6;
          const target = (tx - cx[k]!) * cos[k]! - (tz - cz[k]!) * sin[k]!;
          off[k] = clamp(off[k]! + 1.25 * (target - off[k]!), low[at[k]!]!, high[at[k]!]!);
        }
      }
      coarse = { step, off };
    }
    const offset = new Float64Array(n + 1);
    for (let i = 0; i <= n; i++) offset[i] = pick(coarse!.off, i / n, closed);
    const smooth = blur(blur(offset, 3, closed), 3, closed);
    return this.follow(smooth);
  }

  /** Bends and length of a way given by its offsets. */
  private follow(offset: Float64Array): RacingLine {
    const n = this.count - 1;
    const id = (i: number): number => (this.closed ? (i + n) % n : clamp(i, 0, n));
    const X = new Float64Array(n + 1), Z = new Float64Array(n + 1);
    for (let i = 0; i <= n; i++) { X[i] = this.x[i]! + Math.cos(this.heading[i]!) * offset[i]!; Z[i] = this.z[i]! - Math.sin(this.heading[i]!) * offset[i]!; }
    const curvature = new Float64Array(n + 1), stretch = new Float64Array(n + 1);
    for (let i = 0; i <= n; i++) {
      const a = id(i - 6), b = id(i), c = id(i + 6);
      const l1 = Math.hypot(X[b]! - X[a]!, Z[b]! - Z[a]!), l2 = Math.hypot(X[c]! - X[b]!, Z[c]! - Z[b]!);
      const edge = !this.closed && (i < 6 || i > n - 6);
      curvature[i] = edge || l1 + l2 < 0.2 ? 0 : wrapAngle(Math.atan2(X[c]! - X[b]!, Z[c]! - Z[b]!) - Math.atan2(X[b]! - X[a]!, Z[b]! - Z[a]!)) / ((l1 + l2) / 2);
      stretch[i] = edge ? 1 : (l1 + l2) / (12 * DS);
    }
    return { offset, curvature: blur(curvature, 4, this.closed), stretch };
  }
}

/** Linear lookup at a share 0..1 of evenly spaced nodes. */
function pick(nodes: Float64Array, share: number, closed: boolean): number {
  const m = nodes.length;
  const f = share * (closed ? m : m - 1);
  const i = Math.min(Math.floor(f), closed ? m : m - 2);
  return lerp(nodes[closed ? i % m : i]!, nodes[closed ? (i + 1) % m : i + 1]!, f - i);
}

/** In a closed lap the last sample repeats the first one. */
function blur(src: Float64Array, radius: number, closed = false): Float64Array {
  const n = src.length;
  const lap = n - 1;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let j = -radius; j <= radius; j++) sum += src[closed ? (i + j + lap) % lap : clamp(i + j, 0, n - 1)]!;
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
