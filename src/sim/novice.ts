// A simulated beginner, for testing the driving help. Sees everything late,
// knows only "key down" and "key up", often brakes too late, and does not look
// at the line on the road. The same person drives with and without help.

import type { Car, CarInput } from './car.ts';
import { Driver } from './driver.ts';
import { clamp, dot, rotate, v3, wrapAngle } from './math.ts';
import type { Rng } from './rng.ts';
import { DT } from './sim.ts';
import { bendsOf, type Track, type TrackPoint } from './track.ts';
import type { Tuning } from './tuning.ts';

export interface Habits {
  /** Seconds between seeing and doing. */
  reaction: number;
  /** Chance per bend to brake too late, and by up to how many metres. */
  lateChance: number;
  lateBy: number;
  /** Share of the grip he believes he can use. */
  nerve: number;
  /** Seconds he thinks ahead when the car is turning; shorter than his reaction = he oversteers. */
  foresight: number;
  /** Turn in rad/s he expects from a pressed key. */
  memory: number;
}
export const BEGINNER: Habits = { reaction: 0.35, lateChance: 0.5, lateBy: 18, nerve: 0.8, foresight: 0.3, memory: 0.6 };
/** Someone who has played racing games before. */
export const CASUAL: Habits = { reaction: 0.26, lateChance: 0.3, lateBy: 10, nerve: 0.84, foresight: 0.3, memory: 0.7 };

interface Wish { angle: number; throttle: number; brake: number }

export class Novice {
  private readonly track: Track;
  private readonly rng: Rng;
  private readonly habits: Habits;
  private readonly plan: Driver;
  private readonly bends: { from: number }[];
  private readonly wishes: Wish[] = [];
  private readonly pressed: number[] = [];
  private late = 0;
  private guess = 1;
  private bend = -1;
  private steer = 0;
  private held = 0;
  /** Takes the joker lane on its next way past. */
  joker = false;

  constructor(track: Track, tuning: Tuning, rng: Rng, habits: Habits = BEGINNER) {
    this.track = track;
    this.rng = rng;
    this.habits = habits;
    this.plan = new Driver(track, tuning, habits.nerve);
    this.bends = bendsOf(track.def);
  }

  drive(car: Car, at: TrackPoint): CarInput {
    const { track, rng, habits } = this;
    const st = car.state;
    const v = Math.max(0, st.speed);
    // Before every bend a new judgement of speed and braking point.
    let next = 0, way = Infinity;
    this.bends.forEach((b, i) => { const w = track.wrap(b.from - at.s); if (w < way) { way = w; next = i; } });
    if (next !== this.bend) {
      this.bend = next;
      this.late = rng() < habits.lateChance ? rng() * habits.lateBy : 0;
      this.guess = 0.94 + rng() * 0.16;
    }
    this.plan.joker += clamp((this.joker ? 1 : 0) - this.plan.joker, -DT, DT);

    const f = rotate(st.rotation, v3(0, 0, 1));
    // Frightened by a slide he lifts his foot.
    const slide = v > 4 ? wrapAngle(Math.atan2(st.velocity.x, st.velocity.z) - Math.atan2(f.x, f.z)) : 0;
    // Looks at a point on the road ahead and turns towards it.
    const ahead = 7 + v * 0.62;
    const goal = track.position(at.s + ahead, this.plan.offsetAt(at.s + ahead) * (this.joker ? 1 : 0.7));
    // Even a beginner sees the car turning and lets go of the key in time, more or less.
    const yaw = dot(st.angular, rotate(st.rotation, v3(0, 1, 0)));
    const seen = wrapAngle(Math.atan2(goal.x - st.position.x, goal.z - st.position.z) - Math.atan2(f.x, f.z) - slide * 0.6) - yaw * habits.foresight;
    const safe = this.plan.speedAt(at.s + v * habits.reaction - this.late) * this.guess;
    this.wishes.push({ angle: seen, throttle: v < safe - 0.5 && Math.abs(slide) < 0.45 ? 1 : 0, brake: v > safe + 1.2 ? 1 : 0 });
    if (this.wishes.length <= Math.round(habits.reaction / DT)) return { steer: 0, throttle: 1, brake: 0, handbrake: false };
    const now = this.wishes.shift()!;
    // He remembers roughly what his last presses will do before he can see it.
    const angle = now.angle - this.pressed.reduce((a, b) => a + b, 0) * DT * habits.memory;
    // Steers in presses: guesses how long the key has to be down, and then looks what came of it.
    this.held -= DT;
    if (this.held <= 0) {
      if (this.steer !== 0 && Math.abs(angle) < 0.2) { this.steer = 0; this.held = 0.12; }
      else if (Math.abs(angle) > 0.045) {
        this.steer = Math.sign(angle);
        this.held = clamp((Math.abs(angle) / 0.9) * (0.7 + 0.6 * rng()), 0.08, 0.4);
      } else this.steer = 0;
    }
    this.pressed.push(this.steer);
    if (this.pressed.length > habits.reaction / DT) this.pressed.shift();
    return { steer: this.steer, throttle: now.brake ? 0 : now.throttle, brake: now.brake, handbrake: false };
  }
}
