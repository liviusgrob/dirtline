// Autonomous driver. It produces the same `CarInput` as a human and gets no
// extra grip, power or knowledge about forces.

import type { Car, CarInput } from './car.ts';
import { clamp, dot, lerp, rotate, smoothstep, v3, wrapAngle, type V3 } from './math.ts';
import type { RacingLine, Track } from './track.ts';
import type { Tuning } from './tuning.ts';

export class Driver {
  private readonly track: Track;
  private readonly speed: Float64Array;
  /** Share of the available grip this driver dares to use. */
  readonly commitment: number;

  private readonly line: RacingLine;

  constructor(track: Track, tuning: Tuning, commitment = 0.92, line: RacingLine = track.main) {
    this.track = track;
    this.commitment = commitment;
    this.line = line;
    this.speed = targetSpeeds(track, line, tuning, commitment);
  }

  drive(car: Car, field: readonly Car[] = []): CarInput {
    const { track, line } = this;
    const st = car.state;
    const at = track.locate(st.position.x, st.position.z);
    const v = Math.max(st.speed, 0);

    const { gravity, slipRatioPeak, slipAnglePeak } = car.tuning;
    const mu = lerp(car.tuning.gripGravel, car.tuning.gripAsphalt, track.tarmacAt(at.s, at.d));
    const fwd = rotate(st.rotation, v3(0, 0, 1));
    const yaw = dot(st.angular, rotate(st.rotation, v3(0, 1, 0)));
    const left = dot(st.velocity, rotate(st.rotation, v3(1, 0, 0)));
    const slide = v > 3 ? Math.atan2(left, v) : 0;

    // Where the car should be travelling to: along the line, and back to it if it is off.
    const off = at.d - track.sample(line.offset, at.s);
    const s1 = at.s + v * 0.1;
    const lean = Math.atan2(track.sample(line.offset, s1 + 1) - track.sample(line.offset, s1 - 1), 2 * Math.max(0.3, 1 - track.sample(track.curvature, s1) * at.d));
    const course = Math.atan2(fwd.x, fwd.z) + slide;
    const wish = track.sample(track.heading, s1) + lean - Math.atan2(clamp(off, -4, 4) * 1.5, Math.max(v, 14));
    const bend = track.sample(line.curvature, at.s + v * 0.14);
    // The sideways pull this takes, and the angle the front tyres need for it.
    const pull = v * v * bend + v * 3.2 * clamp(wrapAngle(wish - course), -0.5, 0.5);
    const share = clamp(pull / (mu * gravity), -0.97, 0.97);
    const bite = Math.sign(share) * Math.tan((slipAnglePeak * Math.PI) / 180) * inverseTyre(Math.abs(share));
    const reach = car.spec.frontZ - car.tuning.comForward;
    const wheel = v > 2.5
      ? slide + (reach * yaw) / v + bite + (v * bend - yaw) * 0.05
      : Math.atan((car.spec.frontZ - car.spec.rearZ) * bend) + wrapAngle(wish - course);
    const steer = clamp((wheel - st.steerAid) / Math.max(st.steerRange, 0.05), -1, 1);

    // Pushed far wide of the line there is less grip and less room: slow down for it.
    const wide = Math.max(0, Math.abs(off) - 1.6);
    // A stage ends: brake to a halt on the pad behind the finish.
    const stopping = !track.closed && at.s > track.def.finishAt + 2;
    const ease = clamp(1 - wide * 0.035, 0.75, 1);
    const plan = (time: number): number => track.sample(this.speed, at.s + v * time) * ease;
    const target = Math.min(stopping ? 0 : plan(0.1), stopping ? 0 : this.gap(car, field, fwd, v));
    const error = target - v;
    // The foot is on the brake when the plan asks for it, not once the car is too fast.
    const planned = stopping ? 0 : ((plan(0.22) - plan(0.02)) / 0.2);
    const full = car.tuning.brakeTorque / car.spec.wheelRadius / car.tuning.mass;
    let throttle = planned < -1 && error < 0.6 ? 0 : clamp(error * 0.55 + 0.25, 0, 1);
    let brake = planned < -1.2 || error < -0.8 ? clamp((-planned - 0.8 - error * 2.2) / full, 0, 1) : 0;
    if (stopping) { throttle = 0; brake = v > 0.6 ? 0.8 : 0; }
    if (brake > 0) throttle = 0;
    // Tyres that corner have less left for pulling: feed the power in with the exit.
    const used = clamp(Math.abs(yaw) * v / (mu * gravity), 0, 1);
    throttle *= clamp(1.25 * Math.sqrt(1 - used * used * 0.9), 0, 1);
    // Wheel slip in shares of the slip with the most grip.
    let spin = 0;
    let lock = 0;
    for (const w of st.wheels) if (w.contact) { spin = Math.max(spin, w.slipLong); lock = Math.max(lock, -w.slipLong); }
    const peak = slipRatioPeak * Math.max(v, 7);
    throttle *= clamp(1 - (spin / peak - 0.9) / 1.3, 0.15, 1) * clamp(1 - (Math.abs(slide) - 0.2) / 0.4, 0.1, 1);
    brake *= clamp(1 - (lock / peak - 0.8) / 1.2, 0.4, 1) * clamp(1.15 - Math.abs(slide) / 0.6, 0.55, 1);
    return { steer, throttle, brake, handbrake: stopping && v < 0.8 };
  }

  /** Speed that keeps the distance to a car straight ahead. */
  private gap(car: Car, field: readonly Car[], fwd: V3, v: number): number {
    let limit = Infinity;
    const p = car.state.position;
    for (const other of field) {
      if (other === car) continue;
      const q = other.state.position;
      const ahead = (q.x - p.x) * fwd.x + (q.z - p.z) * fwd.z;
      if (ahead < 0 || ahead > 8 + v * 0.8) continue;
      if (Math.abs((q.x - p.x) * fwd.z - (q.z - p.z) * fwd.x) > 2.2) continue;
      limit = Math.min(limit, Math.max(0, other.state.speed) + (ahead - 6.5 - v * 0.12) * 0.9);
    }
    return limit;
  }
}

/** Slip, in shares of the peak, that gives this share of the grip. */
function inverseTyre(force: number): number {
  let x = force * 0.7;
  for (let i = 0; i < 4; i++) x += (force - x * (1.5 - 0.5 * x * x)) / Math.max(1.5 - 1.5 * x * x, 0.25);
  return clamp(x, 0, 1);
}

/** Shares of the grip a driver plans with. The rest is for steering corrections. */
const CORNER = 0.9;
const BRAKES = 0.78;

/**
 * Fastest speed per sample that still allows every later bend: grip of the
 * surface there, load over crests and in dips, and no more braking than the
 * tyres have left while they are cornering.
 */
export function targetSpeeds(track: Track, line: RacingLine, tuning: Tuning, commitment: number): Float64Array {
  const n = track.count;
  const ds = track.length / (n - 1);
  const g = tuning.gravity;
  const out = new Float64Array(n);
  const mu = new Float64Array(n), rise = new Float64Array(n), dip = new Float64Array(n);
  const height = (i: number): number => track.sample(track.elevation, i * ds);
  for (let i = 0; i < n; i++) {
    const s = i * ds;
    const tar = track.tarmacAt(s, line.offset[i]!);
    mu[i] = (tuning.gripGravel + (tuning.gripAsphalt - tuning.gripGravel) * tar) * commitment;
    rise[i] = (height(i + 4) - height(i - 4)) / (8 * ds);
    dip[i] = (height(i + 8) - 2 * height(i) + height(i - 8)) / (8 * ds) ** 2;
    // Load grows in a dip and fades over a crest. On a straight a jump costs nothing.
    const turn = Math.abs(line.curvature[i]!);
    const bend = turn - mu[i]! * CORNER * clamp(dip[i]!, -0.02, 0.01) * smoothstep(0.006, 0.02, turn);
    out[i] = Math.min(60, Math.sqrt((mu[i]! * CORNER * g) / Math.max(bend, 1e-3)));
  }
  const laps = track.closed ? 2 : 1;
  for (let i = laps * (n - 1) - 1; i >= 0; i--) {
    const k = i % (n - 1);
    const next = out[k + 1]!;
    const load = Math.max(0.15, 1 + (next * next * dip[k]!) / g);
    const used = Math.min(1, (next * next * Math.abs(line.curvature[k]!)) / (mu[k]! * load * g));
    const slow = mu[k]! * load * g * BRAKES * Math.sqrt(1 - used * used * 0.96) + g * rise[k]!;
    out[k] = Math.min(out[k]!, Math.sqrt(next * next + 2 * Math.max(slow, 0.3) * ds * line.stretch[k]!));
    if (k === 0) out[n - 1] = track.closed ? out[0]! : out[n - 1]!;
  }
  return out;
}
