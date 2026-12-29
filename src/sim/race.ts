// One race: grid, lights, laps, joker rule, damage, retirements, result.
// Runs without graphics and gives the same race for the same seed.

import type { CarId } from '../cars/index.ts';
import { Aids, type AidLevel } from './aids.ts';
import { NEUTRAL, undamaged, type CarInput } from './car.ts';
import { Driver } from './driver.ts';
import { clamp, smoothstep } from './math.ts';
import { Judge } from './judge.ts';
import { Pilot } from './pilot.ts';
import { DIFFICULTY, levelFor, RACERS, type Difficulty, type Racer } from './racers.ts';
import { makeRng, type Rng } from './rng.ts';
import { DT, Sim, type Obstacle } from './sim.ts';
import type { Track, TrackPoint } from './track.ts';
import type { Assists } from './car.ts';
import type { Tuning } from './tuning.ts';

export type Phase = 'grid' | 'race' | 'done';

export interface Entry {
  racer: Racer;
  index: number;
  at: TrackPoint;
  /** Metres since the start line; negative on the grid. */
  total: number;
  /** Speed along the course and across it (positive = to the left). */
  along: number;
  across: number;
  position: number;
  lap: number;
  lapStart: number;
  laps: number[];
  best: number | null;
  /** Lap in which the joker lane was taken. */
  jokerLap: number | null;
  finished: number | null;
  /** When this car passed every tenth metre, for the gaps. */
  passed: number[];
  /** Seconds added to the finish time. */
  penalty: number;
  out: string | null;
  outAt: number;
  /** Not entered in this race: never on the track, not in the tables. */
  absent: boolean;
  /** Taken off the track by the marshals. */
  gone: boolean;
  /** Left the course and has to come back where it left. */
  lost: boolean;
  /** Something broken from the start of the race, waiting to give up. */
  failure: { at: number; kind: 'engine' | 'puncture' } | null;
  hurt: number;
}

export type RaceEvent =
  | { t: number; type: 'go' | 'done' }
  | { t: number; type: 'lead'; car: number; from: number }
  /** `how`: fought out on the road, after a mistake or crash of the other, or by the joker lane. */
  | { t: number; type: 'pass'; car: number; other: number; position: number; how: 'fight' | 'mistake' | 'joker' }
  | { t: number; type: 'joker' | 'finish' | 'spin' | 'rescue'; car: number }
  | { t: number; type: 'mistake'; car: number; kind: string }
  | { t: number; type: 'out'; car: number; reason: string }
  | { t: number; type: 'contact'; car: number; other: number; power: number; heavy: boolean }
  | { t: number; type: 'lap'; car: number; time: number; lap: number };

export interface RaceOptions {
  track: Track;
  seed: number;
  laps?: number;
  /** Index of the car a person drives, or null. */
  player?: number | null;
  /** Model of the player's car. */
  car?: CarId;
  difficulty?: Difficulty;
  /** Driver rating 0..1 the opponents are made for; takes the place of `difficulty`. */
  strength?: number;
  /** Driving help for the player. */
  help?: AidLevel;
  /** Place of the player on the grid, 0 = first; drawn by lot if left out. */
  slot?: number;
  /** Who drives, as indices of `RACERS`; everyone if left out. */
  field?: number[];
  /** No grid, no lights, no end: the car stands on the road and may go. For lessons and practice. */
  free?: boolean;
  tuning?: Tuning;
  /** Switches of the player; `help` adds its own share to this object. */
  assists?: Assists;
  obstacles?: Obstacle[];
}

/** Speed change that counts as a contact, and as a heavy one. */
export const CONTACT = 0.35;
export const HEAVY = 2.5;
const NO_JOKER = 30;

export class Race {
  readonly sim: Sim;
  readonly track: Track;
  readonly laps: number;
  readonly entries: Entry[] = [];
  readonly pilots: Pilot[] = [];
  readonly events: RaceEvent[] = [];
  readonly player: number | null;
  /** Entry indices in race order. */
  order: number[] = [];
  phase: Phase = 'grid';
  /** Seconds since the green light; negative before it. */
  time: number;
  /** Lights that are on, 0..3; all go out at the start. */
  lights = 0;
  /** The AI drives the car of the player. */
  autopilot = false;
  /** Help for the player, and the count of what went wrong. */
  readonly aids: Aids | null;
  readonly judge = new Judge();
  readonly free: boolean;
  private waiting = 0;
  /** Everyone but the player, for the help with braking. */
  private readonly others: Entry[];
  private readonly rng: Rng;
  private readonly inputs: CarInput[] = [];
  private readonly touching = new Map<string, { until: number; sum: number; event: RaceEvent & { type: 'contact' } | null }>();
  private leader = -1;
  private challenger = -1;
  private challenge = 0;
  /** Pairs that have just changed places: car, other, seconds ahead. */
  private readonly swaps = new Map<string, { car: number; other: number; since: number }>();
  private standing: number[] = [];
  private readonly trouble: number[] = RACERS.map(() => -99);
  private readonly inJoker: number[] = RACERS.map(() => -99);

  constructor(o: RaceOptions) {
    this.track = o.track;
    this.free = o.free ?? false;
    this.laps = this.free ? Infinity : o.laps ?? 6;
    this.player = o.player ?? null;
    this.rng = makeRng(o.seed * 7919 + 17);
    const level = o.strength === undefined ? DIFFICULTY[o.difficulty ?? 'hard'] : levelFor(o.strength);
    this.sim = new Sim({ track: o.track, tuning: o.tuning, assists: o.assists, obstacles: o.obstacles, cars: RACERS.length, models: RACERS.map((r, i) => (i === this.player && o.car ? o.car : r.car)) });
    this.aids = this.player === null ? null : new Aids(o.track, this.sim.tuning, o.help ?? 0);
    if (this.aids && o.assists) o.assists.calm = this.aids.spec.calm;
    this.time = -(3.2 + this.rng() * 1.6);
    const here = (i: number): boolean => o.field?.includes(i) ?? true;
    const grid = shuffled(RACERS.length, this.rng).sort((a, b) => Number(here(b)) - Number(here(a)));
    if (o.slot !== undefined && this.player !== null) { const from = grid.indexOf(this.player); [grid[from], grid[o.slot]] = [grid[o.slot]!, grid[from]!]; }
    // Who is quick today and who is not, -0.5..0.5 in even steps; different in every race.
    const rivals = grid.filter((i) => i !== this.player && here(i));
    const ladder = RACERS.map(() => 0);
    if (level.spread > 0) shuffled(rivals.length, makeRng(o.seed * 337 + 91)).forEach((k, n) => { ladder[rivals[n]!] = k / Math.max(1, rivals.length - 1) - 0.5; });
    RACERS.forEach((racer, i) => {
      const slot = grid.indexOf(i);
      // Rows of three, two and three, like in a rallycross final.
      const row = slot < 3 ? 0 : slot < 5 ? 1 : 2;
      const place = row === 0 ? slot : row === 1 ? slot - 3 : slot - 5;
      const d = row === 1 ? (place === 0 ? -2.1 : 2.1) : (place - 1) * -4;
      const s = this.track.wrap(this.track.def.startAt - 5 - row * 8);
      this.sim.put(i, s, d);
      const p = this.sim.cars[i]!.state.position;
      const at = this.track.locate(p.x, p.z);
      const r = this.rng();
      this.entries.push({
        racer: i === this.player ? { ...racer, name: 'You', short: 'YOU' } : racer, index: i, at, total: this.track.ahead(this.track.def.startAt, at.s), along: 0, across: 0, position: slot + 1, lap: 0, lapStart: 0, laps: [], passed: [], best: null,
        jokerLap: null, finished: null, penalty: 0, out: here(i) ? null : 'Not entered', outAt: 0, absent: !here(i), gone: !here(i), lost: false, hurt: 0,
        failure: i !== this.player && r < 0.055 ? { at: (0.12 + 0.8 * this.rng()) * this.laps * this.track.length, kind: this.rng() < 0.6 ? 'engine' : 'puncture' } : null,
      });
      // Nobody is equally good every day.
      const form = (this.rng() - 0.5) * 0.028;
      const pace = clamp(racer.pace + form + level.pace + level.spread * ladder[i]!, 0.35, 0.985);
      Object.assign(this.sim.cars[i]!.damage, undamaged());
      this.pilots.push(new Pilot(this, i, new Driver(this.track, this.sim.tuning, pace).prepare(), {
        aggression: racer.aggression * level.aggression, slips: racer.slips * level.slips, nerves: racer.nerves,
        reaction: racer.reaction + level.reaction + this.rng() * 0.12, joker: racer.joker,
      }, makeRng(o.seed * 104729 + i * 1301 + 5)));
    });
    for (const e of this.entries) if (e.absent) this.sim.cars[e.index]!.body.setEnabled(false);
    if (this.free) { this.phase = 'race'; this.time = 0; }
    this.others = this.entries.filter((e) => e.index !== this.player);
    this.order = [...grid];
    this.leader = grid[0]!;
  }

  get over(): boolean { return this.phase === 'done'; }

  /** Cars that take part. */
  get field(): Entry[] { return this.entries.filter((e) => !e.absent); }

  /** Everyone drives one tick; `human` steers the player's car. */
  step(human: CarInput = NEUTRAL): void {
    const { sim } = this;
    this.time += DT;
    if (this.phase === 'grid') {
      this.lights = this.time > -0.001 ? 0 : clamp(Math.floor(this.time + 4), 0, 3);
      if (this.time >= 0) { this.phase = 'race'; this.events.push({ t: 0, type: 'go' }); }
    }
    for (let i = 0; i < sim.cars.length; i++) {
      const own = i === this.player && !this.autopilot && this.entries[i]!.finished === null && this.entries[i]!.out === null;
      let input = own ? this.aids!.apply(sim.cars[i]!, this.entries[i]!.at, human, DT, this.others) : this.pilots[i]!.drive();
      if (this.phase === 'grid') input = { steer: 0, throttle: own ? human.throttle : 0.5, brake: 0, handbrake: true };
      this.inputs[i] = input;
    }
    sim.step(this.inputs);
    // Held on the grid: engines may roar, wheels may not turn.
    if (this.phase === 'grid') for (const c of sim.cars) { c.body.setLinvel({ x: 0, y: c.body.linvel().y, z: 0 }, true); for (const w of c.state.wheels) w.omega = 0; }
    this.follow();
    this.watch(human);
    this.contacts();
    this.breakdowns();
    this.rank();
    const first = this.entries[this.order[0]!]!.finished;
    // Whoever is not home 90 seconds after the winner is classified by distance.
    if (this.phase === 'race' && (this.entries.every((e) => e.finished !== null || e.out !== null) || (first !== null && this.time > first + 90))) { this.phase = 'done'; this.events.push({ t: this.time, type: 'done' }); }
  }

  /** Counts the player's mistakes and puts the car back when the help says so. */
  private watch(human: CarInput): void {
    const e = this.player === null ? null : this.entries[this.player]!;
    if (!e || this.phase !== 'race' || this.autopilot || e.finished !== null || e.out !== null) return;
    const { judge, aids } = this;
    // Whoever stands on the road and does nothing wants to stand there.
    const trying = this.time > 2 && (e.at.edge > 0 || human.throttle > 0.3 || human.brake > 0.3);
    judge.step(this.track, this.sim.cars[e.index]!, e.at, this.sim.hits, e.index, trying);
    if (this.free) return;
    const limit = aids!.spec.rescue;
    if (Math.max(judge.offFor, judge.stuckFor, judge.turnedFor) < limit) { this.waiting = 0; return; }
    // Not in front of somebody who is just coming past, but not for ever either.
    this.waiting += DT;
    if (this.recover(e.index, true, this.waiting < 1.5 ? 1.3 : 0)) this.events.push({ t: this.time, type: 'rescue', car: e.index });
  }

  /** Stands the player's car somewhere else and forgets what was before; for lessons and practice. */
  place(car: number, s: number, d: number, speed = 0): void {
    const e = this.entries[car]!;
    this.sim.put(car, s, d, speed);
    Object.assign(this.sim.cars[car]!.damage, undamaged());
    const p = this.sim.cars[car]!.state.position;
    e.at = this.track.locate(p.x, p.z);
    e.total = this.track.wrap(e.at.s - this.track.def.startAt);
    e.lost = false;
    e.jokerLap = null;
    if (this.aids) this.aids.taken = false;
    e.hurt = 0;
    this.settled();
  }

  private settled(): void { this.judge.settle(); this.aids?.reset(); this.waiting = 0; }

  /** Where everyone is, laps and joker lane. */
  private follow(): void {
    const { track } = this;
    for (const e of this.entries) {
      if (e.gone) continue;
      const st = this.sim.cars[e.index]!.state;
      const before = e.at.s;
      const at = track.locate(st.position.x, st.position.z);
      const h = track.sample(track.heading, at.s);
      e.along = st.velocity.x * Math.sin(h) + st.velocity.z * Math.cos(h);
      e.across = st.velocity.x * Math.cos(h) - st.velocity.z * Math.sin(h);
      e.at = at;
      const here = track.wrap(track.def.startAt + e.total);
      const step = track.ahead(e.lost ? here : before, at.s);
      // A jump along the course is a short cut: only the place where it began counts.
      if (Math.abs(step) > 15) { e.lost = true; continue; }
      e.lost = false;
      e.total += track.ahead(here, at.s);
      while (e.total >= e.passed.length * 10) e.passed.push(this.time);
      const joker = track.def.joker;
      if (joker && at.joker && e.jokerLap === null && Math.abs(at.d - joker.out) < joker.halfWidth && at.s > joker.from + joker.leave && at.s < joker.to - joker.join) {
        e.jokerLap = Math.max(1, e.lap);
        if (this.aids && e.index === this.player) this.aids.taken = true;
        this.events.push({ t: this.time, type: 'joker', car: e.index });
      }
      const lap = Math.floor(e.total / track.length) + 1;
      if (e.total < 0 || lap <= e.lap || e.finished !== null) continue;
      // Exact moment of crossing the line, not the end of the tick.
      const crossed = this.time - (e.total - (lap - 1) * track.length) / Math.max(e.along, 1);
      if (e.lap > 0) {
        const time = crossed - e.lapStart;
        e.laps.push(time);
        if (e.best === null || time < e.best) e.best = time;
        this.events.push({ t: this.time, type: 'lap', car: e.index, time, lap: e.lap });
      }
      e.lap = lap;
      e.lapStart = crossed;
      if (lap > this.laps) {
        e.lap = this.laps;
        e.penalty = joker && e.jokerLap === null ? NO_JOKER : 0;
        e.finished = crossed + e.penalty;
        this.events.push({ t: this.time, type: 'finish', car: e.index });
      }
    }
  }

  private contacts(): void {
    for (const h of this.sim.hits) {
      const e = this.entries[h.car]!;
      this.hurt(h.car, h.power, h.side, h.along, h.other < 0);
      if (h.other < 0 || h.car > h.other || this.phase === 'grid') continue;
      const key = `${h.car}-${h.other}`;
      let c = this.touching.get(key);
      if (!c || this.time > c.until) { c = { until: 0, sum: 0, event: null }; this.touching.set(key, c); }
      c.until = this.time + 1;
      c.sum += h.power;
      if (c.sum > CONTACT && !c.event && e.finished === null) {
        c.event = { t: this.time, type: 'contact', car: h.car, other: h.other, power: c.sum, heavy: false };
        this.events.push(c.event);
      }
      if (c.event) { c.event.power = c.sum; c.event.heavy = c.sum > HEAVY; }
    }
  }

  /** What a hit breaks. Rubbing is free, walls and rams are not. */
  private hurt(car: number, power: number, side: number, along: number, solid: boolean): void {
    if (this.phase === 'grid' || power < 0.16) return;
    const e = this.entries[car]!;
    const d = this.sim.cars[car]!.damage;
    const amount = power * (solid ? 0.075 : 0.06) * (car === this.player && !this.autopilot ? 1 - this.aids!.spec.tough : 1);
    // A push backwards comes from the front.
    if (along < -0.4) d.front = Math.min(1, d.front - along * amount);
    if (along > 0.4) d.rear = Math.min(1, d.rear + along * amount);
    if (side > 0.4) d.right = Math.min(1, d.right + side * amount);
    if (side < -0.4) d.left = Math.min(1, d.left - side * amount);
    d.engine = Math.max(d.engine, 0.45 * smoothstep(0.35, 1, d.front));
    if (Math.abs(side) > 0.4 && power > 0.5) d.bent = clamp(d.bent + side * power * 0.006, -0.05, 0.05);
    e.hurt = d.front + 0.6 * d.rear + 0.9 * (d.left + d.right);
    if (e.out === null && (d.front >= 0.98 || e.hurt > 1.55)) this.retire(car, 'Accident damage');
  }

  private breakdowns(): void {
    for (const e of this.entries) {
      const car = this.sim.cars[e.index]!;
      const f = e.failure;
      if (f && e.total > f.at && e.out === null && e.finished === null) {
        if (f.kind === 'engine') {
          car.damage.engine = Math.min(1, car.damage.engine + DT * 0.3);
          if (car.damage.engine > 0.97) this.retire(e.index, 'Engine');
        } else if (car.damage.tyres[2] === 0) {
          car.damage.tyres[2] = 0.45;
          car.damage.bent = clamp(car.damage.bent + 0.012, -0.05, 0.05);
          this.events.push({ t: this.time, type: 'mistake', car: e.index, kind: 'puncture' });
        }
      }
      if (e.out !== null && !e.gone && this.time - e.outAt > 5 && car.state.speed < 1 && (e.at.edge < 1.2 || this.time - e.outAt > 40)) this.remove(e.index);
    }
  }

  /**
   * Puts a car back on the road where it left it, not into another car. `rolling`:
   * already at speed. `clear`: seconds until the next car may arrive there.
   */
  recover(car: number, rolling = false, clear = 0): boolean {
    const e = this.entries[car]!;
    if (e.out !== null || this.phase === 'grid') return false;
    const { track, sim } = this;
    let s = e.lost ? track.wrap(track.def.startAt + e.total) : e.at.s;
    const lane = e.at.joker && !e.lost;
    for (let tries = 0; tries < 12; tries++, s = track.wrap(s - 6)) {
      const line = track.sample(lane ? track.jokerLine.offset : track.line, s);
      const p = track.position(s, line);
      const busy = this.entries.some((o) => {
        if (o.index === car || o.gone) return false;
        const q = sim.cars[o.index]!.state.position;
        const way = track.ahead(o.at.s, s);
        return Math.hypot(q.x - p.x, q.z - p.z) < 6 || (way > 0 && way < o.along * clear + 6 && clear > 0);
      });
      if (busy) continue;
      const plan = rolling && this.aids ? clamp(this.aids.driver.speedAt(s) * 0.7, 6, 15) : 0;
      sim.put(car, s, line, plan);
      e.at = track.locate(p.x, p.z);
      e.lost = false;
      e.total += track.ahead(track.wrap(track.def.startAt + e.total), e.at.s);
      if (car === this.player) this.settled();
      return true;
    }
    return false;
  }

  retire(car: number, reason: string): void {
    const e = this.entries[car]!;
    if (e.out !== null || e.finished !== null) return;
    e.out = reason;
    e.outAt = this.time;
    this.events.push({ t: this.time, type: 'out', car, reason });
  }

  /** The recovery truck takes the car away. */
  private remove(car: number): void {
    const e = this.entries[car]!;
    e.gone = true;
    const body = this.sim.cars[car]!.body;
    body.setEnabled(false);
  }

  private rank(): void {
    const key = (e: Entry): number => (e.finished !== null ? 1e7 - e.finished : e.out !== null ? e.total - 1e6 : e.total);
    const order = [...this.order].sort((a, b) => key(this.entries[b]!) - key(this.entries[a]!));
    if (this.phase === 'race') {
      const first = this.entries[order[0]!]!;
      // The lead changes hands once the new leader has kept it for half a second.
      if (order[0] !== this.leader && first.total > 20) {
        if (order[0] !== this.challenger) { this.challenger = order[0]!; this.challenge = 0; }
        this.challenge += DT;
        if (this.challenge > 0.5) { this.events.push({ t: this.time, type: 'lead', car: order[0]!, from: this.leader }); this.leader = order[0]!; }
      } else this.challenger = -1;
    }
    this.order = order;
    this.passes();
    order.forEach((i, k) => { this.entries[i]!.position = k + 1; });
  }

  /** A change of place counts once it has lasted a second. */
  private passes(): void {
    if (this.standing.length === 0) this.standing = [...this.order];
    for (const e of this.entries) {
      if (e.at.joker) this.inJoker[e.index] = this.time;
      if (e.out !== null || e.along < 6 || e.at.edge > 0.6) this.trouble[e.index] = this.time;
    }
    if (this.phase !== 'race' || this.time < 1) return;
    const rank = (i: number): number => this.order.indexOf(i);
    for (let k = 0; k < this.standing.length; k++) for (let m = k + 1; m < this.standing.length; m++) {
      const front = this.standing[k]!, car = this.standing[m]!;
      const id = `${car}>${front}`;
      if (rank(car) > rank(front)) { this.swaps.delete(id); continue; }
      const w = this.swaps.get(id);
      if (!w) { this.swaps.set(id, { car, other: front, since: this.time }); continue; }
      if (this.time - w.since < 1) continue;
      this.swaps.delete(id);
      this.standing = [...this.order];
      const lately = (t: number, span: number): boolean => w.since - t < span;
      if (this.entries[car]!.finished === null && this.entries[front]!.finished === null) {
        const how = lately(this.trouble[front]!, 4) ? 'mistake' : lately(Math.max(this.inJoker[front]!, this.inJoker[car]!), 5) ? 'joker' : 'fight';
        this.events.push({ t: w.since, type: 'pass', car, other: front, position: rank(car) + 1, how });
      }
      return;
    }
  }

  /** Seconds one car is behind another: by the finish, or by when the other was at this place. */
  gap(e: Entry, front: Entry): number {
    if (e.finished !== null && front.finished !== null) return e.finished - front.finished;
    const then = front.passed[Math.floor(e.total / 10)];
    return then === undefined ? 0 : Math.max(0, this.time - then);
  }

  /** Result table in finishing order; retired cars last. */
  result(): Entry[] { return this.order.map((i) => this.entries[i]!); }
}

function shuffled(n: number, rng: Rng): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}
