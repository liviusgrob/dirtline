// "Practice this bend": one bend, alone, as often as you like.

import type { AidLevel } from './aids.ts';
import type { Assists, CarInput } from './car.ts';
import type { CarId } from '../cars/index.ts';
import { Driver } from './driver.ts';
import { Race } from './race.ts';
import { DT, type Obstacle } from './sim.ts';
import { bendsOf, type Track } from './track.ts';
import type { Tuning } from './tuning.ts';

/** Metres before the bend where every try begins, and after it where it ends. */
const RUN_UP = 85;
const RUN_OUT = 28;

/** Number of the bend the car is in or has driven last, from 0. */
export function lastBend(track: Track, s: number): number {
  let best = 0, way = Infinity;
  bendsOf(track.def).forEach((b, i) => { const w = track.wrap(s - b.from); if (w < way) { way = w; best = i; } });
  return best;
}

export interface PracticeOptions { track: Track; seed: number; bend: number; help: AidLevel; assists: Assists; tuning?: Tuning; obstacles?: Obstacle[]; car?: CarId }

export class Practice {
  readonly race: Race;
  readonly bend: number;
  tries = 0;
  clean = 0;
  best: number | null = null;
  message = '';
  progress = 0;
  /** Counts up whenever the car was moved: the picture cuts. */
  cuts = 0;
  private readonly from: number;
  private readonly to: number;
  private readonly length: number;
  private readonly plan: Driver;
  private time = 0;
  private hot = false;

  constructor(o: PracticeOptions) {
    this.race = new Race({ track: o.track, seed: o.seed, tuning: o.tuning, obstacles: o.obstacles, car: o.car, player: 0, field: [0], free: true, help: o.help, assists: o.assists });
    this.bend = o.bend;
    const bends = bendsOf(o.track.def), b = bends[o.bend]!, before = bends[(o.bend + bends.length - 1) % bends.length]!;
    // Not back into the bend before.
    const room = o.track.wrap(b.from - before.to);
    this.from = o.track.wrap(b.from - Math.min(RUN_UP, Math.max(20, room - 4)));
    this.to = o.track.wrap(b.from);
    this.length = o.track.wrap(b.to - this.from) + RUN_OUT;
    this.plan = new Driver(o.track, this.race.sim.tuning, 0.9);
    this.put();
  }

  private put(): void {
    const { plan, race, from } = this;
    race.place(0, from, plan.offsetAt(from), Math.min(28, plan.speedAt(from) * 0.85));
    race.judge.offs = race.judge.spins = race.judge.crashes = 0;
    this.time = 0;
    this.hot = false;
    this.cuts++;
  }

  private again(message: string): void { this.tries++; this.message = message; this.put(); }

  step(human: CarInput): void {
    const { race, plan } = this;
    race.step(human);
    this.time += DT;
    const { at } = race.entries[0]!, { judge } = race;
    const way = race.track.ahead(this.from, at.s);
    this.progress = Math.min(1, Math.max(0, way / this.length));
    if (Math.abs(race.track.ahead(this.to, at.s)) < 6 && race.sim.cars[0]!.state.speed > plan.speedAt(at.s) * 1.14) this.hot = true;
    // Something went wrong: say what, and back to the start of it at once.
    if (judge.spins > 0) this.again(this.hot ? 'Too fast: brake before the bend' : 'Spun: less throttle until the car points straight');
    else if (judge.offs + judge.crashes > 0) this.again(this.hot ? 'Too fast: brake before the bend' : 'Too wide: turn in a little earlier');
    else if (judge.stuckFor > 3) this.again('');
    else if (way >= this.length) {
      const record = this.best === null || this.time < this.best;
      this.clean++;
      if (record) this.best = this.time;
      this.again(`${record && this.clean > 1 ? 'Your best' : 'Clean'}: ${this.time.toFixed(2)} s`);
    }
  }
}
