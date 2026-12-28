// Autonomous driver. It produces the same `CarInput` as a human and gets no
// extra grip, power or knowledge about forces.

import type { Car, CarInput } from './car.ts';
import { clamp, dot, rotate, v3, wrapAngle, type V3 } from './math.ts';
import type { Track } from './track.ts';
import type { Tuning } from './tuning.ts';

/** How strongly the driver steers into a slide. */
const CATCH = 1.1;

export class Driver {
  private readonly track: Track;
  private readonly speed: Float64Array;
  /** Share of the available grip this driver dares to use. */
  readonly commitment: number;

  constructor(track: Track, tuning: Tuning, commitment = 0.92) {
    this.track = track;
    this.commitment = commitment;
    this.speed = targetSpeeds(track, tuning, commitment);
  }

  drive(car: Car, field: readonly Car[] = []): CarInput {
    const { track } = this;
    const st = car.state;
    const at = track.locate(st.position.x, st.position.z);
    const v = Math.max(st.speed, 0);

    const look = clamp(3.5 + v * 0.42, 5, 18);
    const aim = Math.min(at.s + look, track.length - 0.5);
    const p = track.position(aim, track.sample(track.line, aim));
    const fwd = rotate(st.rotation, v3(0, 0, 1));
    const heading = Math.atan2(fwd.x, fwd.z);
    const dx = p.x - st.position.x;
    const dz = p.z - st.position.z;
    const bearing = wrapAngle(Math.atan2(dx, dz) - heading);
    const wheelbase = car.spec.frontZ - car.spec.rearZ;
    const pursuit = Math.atan((2 * wheelbase * Math.sin(bearing)) / Math.max(Math.hypot(dx, dz), 3));
    const yaw = dot(st.angular, rotate(st.rotation, v3(0, 1, 0)));
    const wantYaw = v * track.sample(track.lineCurvature, at.s + v * 0.12);
    // Feet and hands of a rally driver: feel the slide, steer into it, and
    // breathe on the pedals. Works with and without the driving aids.
    const left = dot(st.velocity, rotate(st.rotation, v3(1, 0, 0)));
    const slide = v > 3 ? Math.atan2(left, v) : 0;
    const catching = Math.sign(slide) * Math.max(Math.abs(slide) - 0.07, 0) * CATCH;
    const steer = clamp((pursuit * 1.9 + (wantYaw - yaw) * 0.09 + catching) / 0.42, -1, 1);

    // A stage ends: brake to a halt on the pad behind the finish.
    // Pushed wide of the line there is less grip and less room: slow down for it.
    const wide = Math.max(0, Math.abs(at.d - track.sample(track.line, at.s)) - 0.9);
    const target = at.s > track.def.finishAt + 2 ? 0 : track.sample(this.speed, at.s + v * 0.1) * clamp(1 - wide * 0.09, 0.6, 1);
    const stopping = target === 0;
    const error = Math.min(target, stopping ? 0 : this.gap(car, field, fwd, v)) - v;
    let throttle = clamp(error * 0.55 + 0.25, 0, 1);
    let brake = error < -0.8 ? clamp(-error * 0.22, 0, 1) : 0;
    if (stopping) { throttle = 0; brake = v > 0.6 ? 0.8 : 0; }
    if (brake > 0) throttle = 0;
    // Lift while the car is steering hard, or it washes wide.
    throttle *= 1 - 0.45 * Math.abs(steer) * clamp(v / 14, 0, 1);
    let spin = 0;
    let lock = 0;
    for (const w of st.wheels) if (w.contact) { spin = Math.max(spin, w.slipLong); lock = Math.max(lock, -w.slipLong); }
    throttle *= clamp(1 - (spin - 1.6) / 3.2, 0.12, 1) * clamp(1 - (Math.abs(slide) - 0.16) / 0.4, 0.1, 1);
    brake *= clamp(1 - (lock - 1.8) / 4, 0.45, 1) * clamp(1.15 - Math.abs(slide) / 0.6, 0.55, 1);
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

/** Fastest speed per sample that still allows every later bend. */
export function targetSpeeds(track: Track, tuning: Tuning, commitment: number): Float64Array {
  const n = track.count;
  const ds = track.length / (n - 1);
  const grip = tuning.gripGravel * tuning.gravity * commitment;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.min(60, Math.sqrt((grip * 0.86) / Math.max(Math.abs(track.lineCurvature[i]!), 1e-4)));
  for (let i = n - 2; i >= 0; i--) {
    const next = out[i + 1]!;
    out[i] = Math.min(out[i]!, Math.sqrt(next * next + 2 * grip * 0.72 * ds));
  }
  return out;
}
