// Driving help for a person, in five steps from full help to none. It works on
// the same `CarInput` everybody has: no extra grip, no extra power. The help
// leans on the controls, the player always keeps the larger say, and whoever
// steers against it for a moment is left alone.

import type { Car, CarInput } from './car.ts';
import { Driver, NO_ORDERS, type Orders } from './driver.ts';
import { clamp, lerp, smoothstep } from './math.ts';
import type { Track, TrackPoint } from './track.ts';
import type { Tuning } from './tuning.ts';

/** 0 = none ... 4 = full. */
export type AidLevel = 0 | 1 | 2 | 3 | 4;

export interface AidSpec {
  name: string;
  /** Line on the road: everywhere, only where to brake, or none. */
  line: 'full' | 'brakes' | 'none';
  /** Shares 0..1 of the help with braking and with steering. */
  brake: number;
  steer: number;
  /** Metres the player may keep beside the line before the help pulls back. */
  roam: number;
  /** Extra stability against spins and less wheelspin, 0..1. */
  calm: number;
  /** Seconds off the road or stuck until the car is put back; Infinity = key R only. */
  rescue: number;
  /** Share of the grip the line and the braking help plan with. */
  pace: number;
}

export const AIDS: Record<AidLevel, AidSpec> = {
  4: { name: 'Full', line: 'full', brake: 1, steer: 0.62, roam: 1.2, calm: 1, rescue: 1.2, pace: 0.7 },
  3: { name: 'Strong', line: 'full', brake: 0.8, steer: 0.45, roam: 2, calm: 0.75, rescue: 1.6, pace: 0.76 },
  2: { name: 'Medium', line: 'full', brake: 0.55, steer: 0.28, roam: 3.2, calm: 0.5, rescue: 2, pace: 0.82 },
  1: { name: 'Light', line: 'brakes', brake: 0.3, steer: 0.12, roam: 5, calm: 0.25, rescue: 2.6, pace: 0.87 },
  0: { name: 'Off', line: 'none', brake: 0, steer: 0, roam: 5, calm: 0, rescue: Infinity, pace: 0.92 },
};

export class Aids {
  readonly level: AidLevel;
  spec: AidSpec;
  /** The plan behind the line, the brakes and the steering. */
  readonly driver: Driver;
  /** What the help does right now, 0..1, for the screen and for tests. */
  braking = 0;
  private readonly track: Track;
  private shift = 0;
  private against = 0;
  private lane = 0;

  constructor(track: Track, tuning: Tuning, level: AidLevel) {
    this.track = track;
    this.level = level;
    this.spec = AIDS[level];
    this.driver = new Driver(track, tuning, this.spec.pace);
  }

  /** After the car was moved by hand. */
  reset(): void { this.shift = 0; this.against = 0; this.braking = 0; this.lane = 0; this.driver.joker = 0; }

  /** Adds the help to what the player does. */
  apply(car: Car, at: TrackPoint, input: CarInput, dt: number): CarInput {
    const { spec, driver, track } = this;
    if (spec.brake === 0 && spec.steer === 0) return input;
    const v = car.state.speed;
    this.choose(at, dt);
    // The plan moves to where the player wants to be and drifts back to the line afterwards.
    const room = track.def.halfWidth - 1.9;
    const plan = driver.offsetAt(at.s);
    const own = at.joker || driver.joker > 0.5 ? 0 : clamp(at.d, -room, room) - plan;
    this.shift += (clamp(own * 0.8, -spec.roam, spec.roam) - this.shift) * Math.min(1, dt * (input.steer === 0 ? 0.6 : 1.6));
    if (input.steer === 0) this.shift -= this.shift * Math.min(1, dt * 0.7);
    const orders: Orders = { ...NO_ORDERS, shift: this.shift };
    const ideal = driver.drive(car, orders);
    const out = { ...input };

    if (spec.steer > 0 && v > 1) {
      // Someone who steers the other way means it.
      const opposed = input.steer !== 0 && input.steer * ideal.steer < 0 && Math.abs(ideal.steer) > 0.25;
      this.against = clamp(this.against + (opposed ? dt / 0.5 : -dt / 0.8), 0, 1);
      const share = spec.steer * (1 - 0.8 * this.against) * smoothstep(1, 5, v) * (input.handbrake ? 0.35 : 1);
      out.steer = clamp(lerp(input.steer, ideal.steer, share), -1, 1);
    }

    if (spec.brake > 0 && v > 6 && !input.handbrake) {
      const over = v - driver.speedAt(at.s + v * 0.12);
      const want = clamp(ideal.brake * smoothstep(-1, 0.8, over) + smoothstep(0.5, 4, over) * 0.75, 0, 1) * spec.brake;
      // The pedal goes down and comes up again softly.
      this.braking += clamp(want - this.braking, -dt * 5, dt * 6);
      out.brake = Math.max(input.brake, this.braking);
      out.throttle = input.throttle * (1 - spec.brake * smoothstep(-0.6, 1.6, over));
    } else this.braking = Math.max(0, this.braking - dt * 5);
    return out;
  }

  /** Whoever keeps to the side of the joker lane wants to go there. */
  private choose(at: TrackPoint, dt: number): void {
    const j = this.track.def.joker;
    if (!j) return;
    const into = this.track.ahead(j.from, at.s), left = this.track.ahead(at.s, j.to);
    const side = at.d * Math.sign(j.out);
    if (into > -14 && into < j.leave * 0.75) this.lane = side > lerp(3.2, 5.5, clamp(into / 20, 0, 1)) ? 1 : 0;
    else if (at.joker) this.lane = 1;
    else if (left < 3 || into < -14) this.lane = 0;
    this.driver.joker += clamp(this.lane - this.driver.joker, -dt * 2, dt * 2);
  }
}
