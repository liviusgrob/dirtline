// A simulated pupil who knows nothing: presses exactly the keys that light up,
// a moment late, and nothing else. Whoever does what the screen says has to pass.

import { NEUTRAL, type CarInput } from './car.ts';
import type { Control, School } from './lessons.ts';
import { DT } from './sim.ts';

export interface PupilOptions {
  /** Seconds between seeing the light and moving the finger, in real time. */
  delay: number;
  /** Taps the key again and again instead of holding it. */
  taps?: boolean;
}

export class Pupil {
  private readonly o: PupilOptions;
  private readonly seen: { at: number; keys: readonly Control[] }[] = [];
  private keys: readonly Control[] = [];
  private since = 0;
  /** Real seconds: they run on while the game is in slow motion. */
  clock = 0;

  constructor(o: PupilOptions) { this.o = o; }

  /** What he presses this tick. */
  press(school: School): CarInput {
    this.clock += DT / school.pace;
    this.seen.push({ at: this.clock, keys: school.now });
    while (this.seen.length > 0 && this.seen[0]!.at <= this.clock - this.o.delay) {
      const { keys } = this.seen.shift()!;
      if (keys.join() !== this.keys.join()) this.since = this.clock;
      this.keys = keys;
    }
    const has = (k: Control): boolean => this.keys.includes(k);
    const steer = Number(has('left')) - Number(has('right'));
    const up = this.o.taps && (this.clock - this.since) % 0.25 > 0.14;
    return { ...NEUTRAL, steer: up ? 0 : steer, throttle: Number(has('gas')), brake: Number(has('brake')), handbrake: has('hand') };
  }
}
