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
  /** Share of the damage from hits that the car is spared. */
  tough: number;
  /** Share of the grip the line and the braking help plan with. */
  pace: number;
}

export const AIDS: Record<AidLevel, AidSpec> = {
  4: { name: 'Full', line: 'full', brake: 1, steer: 0.62, roam: 1.2, calm: 1, rescue: 1.2, tough: 0.75, pace: 0.7 },
  3: { name: 'Strong', line: 'full', brake: 0.8, steer: 0.45, roam: 2, calm: 0.75, rescue: 1.6, tough: 0.6, pace: 0.76 },
  2: { name: 'Medium', line: 'full', brake: 0.55, steer: 0.28, roam: 3.2, calm: 0.5, rescue: 2, tough: 0.4, pace: 0.82 },
  1: { name: 'Light', line: 'brakes', brake: 0.3, steer: 0.12, roam: 5, calm: 0.25, rescue: 2.6, tough: 0.2, pace: 0.87 },
  0: { name: 'Off', line: 'none', brake: 0, steer: 0, roam: 5, calm: 0, rescue: Infinity, tough: 0, pace: 0.92 },
};

/** Share of the steering help that is missing in a bend while the player does not steer at all. */
const ALONE = 0.85;

/** Another car, as far as the help with braking has to know it. */
export interface Neighbour { at: TrackPoint; along: number; gone: boolean }

export class Aids {
  readonly level: AidLevel;
  spec: AidSpec;
  /** The plan behind the line, the brakes and the steering. */
  readonly driver: Driver;
  /** What the help does right now, 0..1, for the screen and for tests. */
  braking = 0;
  /** The joker lap is done: the lane is no longer offered so readily. */
  taken = false;
  /** Leads into the joker lane; for the lesson. */
  guided = false;
  private readonly track: Track;
  private shift = 0;
  private against = 0;
  private lane = 0;
  private wish = 0;
  /** How much the player steers into the present bend, 0..1. */
  private joins = 0;

  constructor(track: Track, tuning: Tuning, level: AidLevel) {
    this.track = track;
    this.level = level;
    this.spec = AIDS[level];
    this.driver = new Driver(track, tuning, this.spec.pace);
  }

  /** After the car was moved by hand. */
  reset(): void { this.shift = 0; this.against = 0; this.braking = 0; this.lane = 0; this.wish = 0; this.joins = 0; this.driver.joker = 0; }

  /** Adds the help to what the player does. */
  apply(car: Car, at: TrackPoint, input: CarInput, dt: number, others: readonly Neighbour[] = []): CarInput {
    const { spec, driver, track } = this;
    if (spec.brake === 0 && spec.steer === 0) return input;
    const v = car.state.speed;
    this.choose(at, input.steer, dt);
    // The plan moves to where the player wants to be and drifts back to the line afterwards.
    const room = track.half(at.s) - 1.9;
    const plan = driver.offsetAt(at.s);
    const own = at.joker || driver.joker > 0.5 ? 0 : clamp(at.d, -room, room) - plan;
    this.shift += (clamp(own * 0.8, -spec.roam, spec.roam) - this.shift) * Math.min(1, dt * (input.steer === 0 ? 0.6 : 1.6));
    if (input.steer === 0) this.shift -= this.shift * Math.min(1, dt * 0.7);
    const orders: Orders = { ...NO_ORDERS, shift: this.shift };
    const ideal = driver.drive(car, orders);
    const result = { ...input };

    if (spec.steer > 0 && v > 1) {
      // Someone who steers the other way means it.
      const opposed = input.steer !== 0 && input.steer * ideal.steer < 0 && Math.abs(ideal.steer) > 0.25;
      this.against = clamp(this.against + (opposed ? dt / 0.5 : -dt / 0.8), 0, 1);
      // On a straight the help holds the line. A bend belongs to the player: whoever turns in, even
      // with short taps, is helped all the way round, whoever does nothing is not carried through.
      const ahead = track.sample(driver.joker > 0.5 ? track.jokerLine.curvature : track.lineCurvature, at.s + v * 0.25);
      const joining = input.steer * ideal.steer > 0 || (input.steer !== 0 && input.steer * ahead > 0);
      this.joins = clamp(this.joins + (joining ? dt / 0.12 : -dt / 1.1), 0, 1);
      const alone = smoothstep(0.004, 0.012, Math.abs(ahead)) * (1 - this.joins);
      const share = spec.steer * (1 - ALONE * alone) * (1 - 0.8 * this.against) * smoothstep(1, 5, v) * (input.handbrake ? 0.35 : 1);
      result.steer = clamp(lerp(input.steer, ideal.steer, share), -1, 1);
    }

    if (spec.brake > 0 && v > 6 && !input.handbrake) {
      // Wide of the line, or on the way off the road, there is less room for the same speed.
      const h = track.sample(track.heading, at.s), { velocity } = car.state;
      const across = velocity.x * Math.cos(h) - velocity.z * Math.sin(h);
      const out = at.joker || driver.joker > 0.5 ? 0 : Math.max(0, Math.abs(at.d + across * 0.8) - track.half(at.s) + 0.8);
      const wide = Math.max(0, Math.abs(at.d - driver.offsetAt(at.s)) - 2.5);
      const bend = smoothstep(0.004, 0.012, Math.abs(track.sample(track.curvature, at.s)));
      const over = v - driver.speedAt(at.s + v * 0.12) * clamp(1 - wide * 0.04 * bend - out * 0.07, 0.6, 1);
      let close = 0;
      for (const o of others) {
        const gap = o.gone || o.at.joker !== at.joker ? 0 : track.ahead(at.s, o.at.s);
        if (gap > 2 && gap < 40 && Math.abs(o.at.d - at.d) < 1.8) close = Math.max(close, v - Math.max(0, o.along) - Math.max(0, gap - 5) * 0.9);
      }
      const want = clamp(Math.max(ideal.brake * smoothstep(-1, 0.8, over) + smoothstep(0.5, 4, over) * 0.75, smoothstep(0.5, 5, close) * 0.9), 0, 1) * spec.brake;
      // The pedal goes down and comes up again softly.
      this.braking += clamp(want - this.braking, -dt * 5, dt * 6);
      result.brake = Math.max(input.brake, this.braking);
      result.throttle = input.throttle * (1 - spec.brake * Math.max(smoothstep(-0.6, 1.6, over), smoothstep(0, 2, close)));
    } else this.braking = Math.max(0, this.braking - dt * 5);
    return result;
  }

  /** Whoever keeps to the side of the joker lane, or steers there, wants to go there. */
  private choose(at: TrackPoint, steer: number, dt: number): void {
    const { track, driver } = this;
    const j = track.def.joker;
    if (!j) return;
    const into = track.ahead(j.from, at.s), left = track.ahead(at.s, j.to);
    const side = Math.sign(j.out);
    this.wish += (steer * side - this.wish) * Math.min(1, dt / 0.45);
    if (into > -22 && into < j.leave * 0.95) {
      const middle = side * (track.sample(track.main.offset, at.s) + track.sample(track.jokerLine.offset, at.s)) / 2;
      // Steering there says it early, the place on the road says it late. Nobody is led there by accident.
      const by = (this.wish - (this.taken ? 0.75 : 0.4)) * 2.5 * (1 - smoothstep(12, 26, into)) + (at.d * side - middle - 0.3) * smoothstep(6, 18, into);
      if (this.guided || by > 0.15) this.lane = 1;
      // Once chosen it stays, unless the player steers back or is still far away at the island.
      else if (this.wish < -0.45 || (into > 24 && by < -1.5)) this.lane = 0;
    } else if (at.joker) this.lane = 1;
    else if (left < 3 || into < -14) this.lane = 0;
    driver.joker += clamp(this.lane - driver.joker, -dt * 3.5, dt * 3.5);
  }
}
