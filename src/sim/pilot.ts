// The head of an AI driver in a race: where to go past, when to stay behind,
// when to take the joker lane, and when it all goes wrong. The hands and feet
// are in driver.ts and end in the same `CarInput` a player has.

import type { CarInput } from './car.ts';
import type { Driver, Orders } from './driver.ts';
import { clamp, rotate, v3, wrapAngle } from './math.ts';
import type { Entry, Race } from './race.ts';
import type { Rng } from './rng.ts';
import { DT } from './sim.ts';
import { bendsOf } from './track.ts';

export interface Character { aggression: number; slips: number; nerves: number; reaction: number; joker: 'early' | 'late' | 'free' }
type Lane = 'ideal' | 'left' | 'right';

const CAR = 4.4;
const WIDE = 2.15;

export class Pilot {
  readonly driver: Driver;
  lane: Lane = 'ideal';
  /** Car this driver is trying to pass. */
  target = -1;
  /** Current mistake, for the commentary. */
  mistake: string | null = null;
  private readonly race: Race;
  private readonly me: number;
  private readonly c: Character;
  private readonly rng: Rng;
  private readonly bends: { from: number; to: number; turn: number }[];
  private think = 0;
  private hold = 0;
  private slipLeft = 0;
  private late = 0;
  private rolled = -1;
  private jokerPlan: number;
  private wantsJoker = false;
  private stuck = 0;
  private stuckBehind = 0;
  private backing = 0;
  private lapPace = 1;
  private paceLap = 0;
  private shift = 0;
  /** Metres off the plan left from the place on the grid. */
  private grid: number | null = null;
  /** Stretches before and over the jumps: nobody changes lanes in the air. */
  private readonly jumps: [number, number][];
  private spun = false;
  private squeezed = false;
  /** Neighbour this driver lets go first. */
  private yieldTo = -1;

  constructor(race: Race, me: number, driver: Driver, character: Character, rng: Rng) {
    this.race = race;
    this.me = me;
    this.driver = driver;
    this.c = character;
    this.rng = rng;
    this.bends = bendsOf(race.track.def);
    this.jumps = race.track.jumps.map((s) => [s - 26, s + 24]);
    const r = rng();
    const n = race.laps;
    this.jokerPlan = character.joker === 'early' ? 1 + Math.floor(r * 2) : character.joker === 'late' ? n - Math.floor(r * 2) : 2 + Math.floor(r * (n - 1));
  }

  drive(): CarInput {
    const { race, driver, me } = this;

    const e = race.entries[me]!;
    const car = race.sim.cars[me]!;
    const v = Math.max(car.state.speed, 0);
    if (e.gone) return { steer: 0, throttle: 0, brake: 1, handbrake: true };

    if (race.phase === 'race' && race.time < this.c.reaction) return { steer: 0, throttle: 0.6, brake: 0, handbrake: true };
    if (e.lap !== this.paceLap) { this.paceLap = e.lap; this.lapPace = 1 - this.rng() * 0.012; }

    const orders: Orders = { limit: Infinity, shift: 0, late: 0, pace: this.lapPace };
    if (e.out !== null) return this.park(e, orders);
    if (e.finished !== null) orders.limit = 17;
    if (car.damage.tyres[2] > 0) orders.pace *= 0.86;

    const lost = this.recover(e, v);
    if (lost) return lost;

    this.think -= DT;
    this.hold -= DT;
    if (this.think <= 0) { this.think = 0.1; this.decide(e, v); }
    this.joker(e);
    const flying = this.jumps.some(([a, b]) => e.at.s > a && e.at.s < b);
    if (!flying) this.steerLanes(e);
    this.traffic(e, v, orders);
    this.nerves(e, v);
    // In the pack of the first bends everybody brakes a little earlier.
    orders.late = race.time < 26 && e.position > 1 && this.late === 0 ? -5 : this.late;
    const input = driver.drive(car, orders);
    return this.slip(input, v);
  }

  /** Distance to the next bend, and which way it goes. */
  private next(s: number): { way: number; turn: number; index: number; inside: boolean } {
    const { track } = this.race;
    let best = { way: Infinity, turn: 0, index: 0, inside: false };
    this.bends.forEach((b, i) => {
      const inside = track.wrap(s - b.from) < b.to - b.from;
      const way = inside ? 0 : track.wrap(b.from - s);
      if (way < best.way) best = { way, turn: b.turn, index: i, inside };
    });
    return best;
  }

  /** Ten times a second: attack, defend, give room, or follow the line. */
  private decide(e: Entry, v: number): void {
    const { race } = this;
    const { track } = race;
    const next = this.next(e.at.s);
    let left = false, right = false;
    this.squeezed = false;
    let front: Entry | null = null, gap = Infinity, behind = Infinity;
    for (const o of race.entries) {
      if (o === e || o.gone || o.at.joker !== e.at.joker) continue;
      const ds = track.ahead(e.at.s, o.at.s);
      if (Math.abs(ds) < CAR + 1.2 + Math.max(0, (e.along - o.along) * 0.3)) { if (o.at.d > e.at.d) left = true; else right = true; }
      if (ds > 0 && ds < gap && Math.abs(ds) < 60) { gap = ds; front = o; }
      if (ds < 0 && -ds < behind) behind = -ds;
    }
    // Someone is beside: both keep to their half.
    if (left !== right) { this.lane = left ? 'right' : 'left'; this.hold = 0.5; return; }
    // Three abreast do not fit through a bend: the one in the middle gives in.
    this.squeezed = left && right;
    if (this.squeezed) {
      // File in behind the neighbour who is further ahead, on the side with more room.
      let best = -1, lead = -Infinity;
      for (const o of race.entries) {
        if (o === e || o.gone) continue;
        const ds = track.ahead(e.at.s, o.at.s);
        if (Math.abs(ds) > CAR + 2) continue;
        const score = ds + (o.at.d * next.turn < 0 ? 1.5 : 0);
        if (score > lead) { lead = score; best = o.index; }
      }
      if (this.yieldTo < 0) this.yieldTo = best;
      if (this.yieldTo < 0) { this.lane = 'ideal'; return; }
      this.lane = race.entries[this.yieldTo]!.at.d > e.at.d ? 'left' : 'right';
      this.hold = 1;
      return;
    }
    if (this.yieldTo >= 0) {
      const o = race.entries[this.yieldTo]!;
      if (o.gone || track.ahead(e.at.s, o.at.s) > CAR + 1.4 || track.ahead(e.at.s, o.at.s) < -CAR - 1) this.yieldTo = -1;
      else return;
    }
    const slower = front ? e.along - front.along : 0;
    if (front && gap < 25) this.stuckBehind += 0.1; else this.stuckBehind = Math.max(0, this.stuckBehind - 0.3);
    if (this.target >= 0 && this.hold > 0) return;
    this.target = -1;
    if (front && gap < 6 + v * 0.42 && !next.inside && (next.way > 14 || front.along < 9)) {
      const closing = slower > 0.4 || front.along < 9 || gap < 9;
      // How much of a chance is enough? One look per tenth of a second.
      const nerve = this.c.aggression * (0.05 + 0.03 * Math.min(this.stuckBehind, 6)) * (next.way < 75 ? 1.6 : 1);
      if (closing && (front.along < 9 || this.rng() < nerve)) {
        const inside: Lane = next.turn > 0 ? 'left' : 'right';
        const outside: Lane = inside === 'left' ? 'right' : 'left';
        const open = (l: Lane): boolean => (l === 'left' ? front!.at.d < 2.6 : front!.at.d > -2.6);
        this.lane = open(inside) ? inside : outside;
        // Off the road or crawling: simply take the free side.
        if (front.along < 9) this.lane = front.at.d > 0 ? 'right' : 'left';
        this.target = front.index;
        this.hold = 2.2;
        return;
      }
    }
    // Shut the door before the bend, once and early.
    if (behind < 9 && next.way < 70 && next.way > 30 && !next.inside && this.hold <= 0 && this.rng() < 0.03 * this.c.aggression) {
      this.lane = next.turn > 0 ? 'left' : 'right';
      this.hold = 1.4;
      return;
    }
    if (this.hold <= 0) this.lane = 'ideal';
  }

  private joker(e: Entry): void {
    const { race } = this;
    const j = race.track.def.joker;
    if (!j || e.finished !== null) { this.wantsJoker = false; return; }
    const way = race.track.ahead(e.at.s, j.from);
    if (e.jokerLap === null && way > 0 && way < 40 && !this.wantsJoker) {
      const last = e.lap >= race.laps;
      const free = this.c.joker === 'free' && e.lap > 1 && this.stuckBehind > 6;
      if (last || e.lap >= this.jokerPlan || free) {
        // Not side by side with somebody on the way in, unless it is the last chance.
        const busy = race.entries.some((o) => o !== e && !o.gone && Math.abs(race.track.ahead(e.at.s, o.at.s)) < 6 && (o.at.d - e.at.d) * j.out > 0);
        this.wantsJoker = last || !busy;
      }
    }
    if (this.wantsJoker && way < -(j.to - j.from) - 3) this.wantsJoker = false;
    if (this.wantsJoker && way > 60) this.wantsJoker = false;
  }

  /** Changes the plan smoothly: no car jumps sideways. */
  private steerLanes(e: Entry): void {
    const { driver } = this;
    const j = this.race.track.def.joker;
    const rate = DT * 0.75;
    const go = (from: number, to: number, r: number): number => from + clamp(to - from, -r, r);
    const joker = this.wantsJoker ? 1 : 0;
    // Inside the lane the plan stays; there is no way back over the island.
    const fixed = j && (e.at.joker || (this.race.track.ahead(j.from, e.at.s) > 0 && this.race.track.ahead(j.to, e.at.s) < 0));
    driver.joker = go(driver.joker, joker, fixed ? 0 : DT * 1.6);
    if (joker && fixed) driver.joker = Math.max(driver.joker, 1);
    if (!joker && !fixed) driver.joker = go(driver.joker, 0, DT * 2);
    const side = 1 - driver.joker;
    driver.left = go(driver.left, this.lane === 'left' ? side : 0, rate);
    driver.right = go(driver.right, this.lane === 'right' ? side : 0, rate);
    const sum = driver.left + driver.right + driver.joker;
    if (sum > 1) { driver.left /= sum; driver.right /= sum; if (driver.joker < 1) driver.joker /= sum; else { driver.left = 0; driver.right = 0; } }
  }

  /** Distance to the cars around: brake for what is in the way, give room to what is beside. */
  private traffic(e: Entry, v: number, orders: Orders): void {
    const { race, driver } = this;
    const { track } = race;
    let push = 0;
    for (const o of race.entries) {
      if (o === e || o.gone) continue;
      const ds = track.ahead(e.at.s, o.at.s);
      if (ds < -7 || ds > 12 + v * 1.1) continue;
      if (Math.abs(ds) < CAR + 1.6) {
        // Beside each other: keep a hand's breadth between the doors.
        const room = Math.abs(o.at.d - e.at.d + (o.across - e.across) * 0.35);
        if (room < 2.75) push += (o.at.d > e.at.d ? -1 : 1) * (2.75 - room) * 0.9;
      }
      if (ds <= 0.8) continue;
      // Will the two be in the same place when I get there?
      const time = clamp(ds / Math.max(v - o.along, 2.5), 0, 0.9);
      const mine = driver.offsetAt(e.at.s + v * time) + this.shift;
      const now = Math.abs(o.at.d - e.at.d);
      const then = Math.abs(o.at.d + o.across * Math.min(time, 0.6) - mine);
      const clear = Math.min(now, then);
      if (clear > WIDE + 0.25 || (now > WIDE && then > WIDE + 0.1)) continue;
      const free = ds - CAR - (race.time < 26 ? 1.6 : 0.8);
      const other = Math.max(0, o.along);
      const limit = free > 0 ? other + Math.sqrt(2 * (race.time < 26 ? 2.2 : 3.2) * free) - 0.6 : other - 1.5 + free * 2.5;
      orders.limit = Math.min(orders.limit, Math.max(limit, 2));
    }
    // Off the grid everyone keeps their column and only closes up where there is a gap.
    if (this.grid === null) {
      if (e.at.d > 1) { driver.left = 1; this.lane = 'left'; } else if (e.at.d < -1) { driver.right = 1; this.lane = 'right'; }
      this.hold = 2.5;
      this.grid = e.at.d - driver.offsetAt(e.at.s);
    }
    if (this.grid !== 0 && race.time > 0.8) {
      const way = -Math.sign(this.grid);
      const blocked = race.entries.some((o) => o !== e && !o.gone && Math.abs(track.ahead(e.at.s, o.at.s)) < 8 && (o.at.d - e.at.d) * way > 0 && (o.at.d - e.at.d) * way < 4.2);
      if (!blocked) this.grid += way * Math.min(Math.abs(this.grid), DT * 1.5);
    }
    if (this.yieldTo >= 0) orders.limit = Math.min(orders.limit, Math.max(5, race.entries[this.yieldTo]!.along - 2.2));
    if (!this.jumps.some(([a, b]) => e.at.s > a && e.at.s < b)) this.shift += clamp(clamp(push, -2.2, 2.2) + this.grid - this.shift, -DT * 5, DT * 5);
    // Room is given only as far as there is road.
    const plan = driver.offsetAt(e.at.s);
    const bend = track.sample(track.curvature, e.at.s + v * 0.4);
    // Tyres stand at the inside of the bends, there is grass outside.
    const half = track.def.halfWidth - 1.4, tight = track.def.halfWidth - 1.9;
    if (driver.joker < 0.5) this.shift = clamp(plan + this.shift, bend < -0.008 ? -tight : -half, bend > 0.008 ? tight : half) - plan;
    orders.shift = this.shift;
  }

  /** Before every bend the dice fall: more often under pressure. */
  private nerves(e: Entry, v: number): void {
    const { race } = this;
    const next = this.next(e.at.s);
    if (next.inside) { if (this.late > 0 && race.track.wrap(e.at.s - this.bends[next.index]!.from) > 12) this.late = 0; return; }
    if (next.way > 45 || v < 12) return;
    const id = e.lap * 100 + next.index;
    if (this.rolled === id || e.finished !== null) return;
    this.rolled = id;
    let pressure = 0;
    for (const o of race.entries) if (o !== e && !o.gone) { const ds = race.track.ahead(e.at.s, o.at.s); if (ds > -v * 0.6 && ds < 5) pressure = 1; }
    if (this.rng() > this.c.slips * (1 + this.c.nerves * pressure)) return;
    const kind = this.rng();
    this.mistake = kind < 0.45 ? 'late braking' : kind < 0.7 ? 'lock-up' : 'too much throttle';
    if (kind < 0.45) this.late = 6 + this.rng() * 7;
    else if (kind < 0.7) this.slipLeft = -(0.5 + this.rng() * 0.5);
    else this.slipLeft = 1.1 + this.rng() * 0.7;
    race.events.push({ t: race.time, type: 'mistake', car: this.me, kind: this.mistake });
  }

  /** Carries out the mistake with feet and hands; the physics does the rest. */
  private slip(input: CarInput, v: number): CarInput {
    if (this.slipLeft === 0) return input;
    if (this.slipLeft < 0) {
      // All four wheels locked: straight on for a moment.
      if (input.brake < 0.12) return input;
      this.slipLeft = Math.min(0, this.slipLeft + DT);
      return { ...input, brake: 1, handbrake: this.slipLeft < -0.25 };
    }
    const next = this.next(this.race.entries[this.me]!.at.s);
    if (!next.inside || v < 6) return input;
    this.slipLeft = Math.max(0, this.slipLeft - DT);
    return { ...input, throttle: 1, handbrake: this.slipLeft > 0.75, steer: clamp(input.steer * 1.5, -1, 1) };
  }

  /** Turned round, in the tyres or in the grass: back to the road without a crane. */
  private recover(e: Entry, v: number): CarInput | null {
    const { race } = this;
    const { track } = race;
    const st = race.sim.cars[this.me]!.state;
    const f = rotate(st.rotation, v3(0, 0, 1));
    const up = rotate(st.rotation, v3(0, 1, 0));
    const off = wrapAngle(track.sample(track.heading, e.at.s) - Math.atan2(f.x, f.z));
    const turned = Math.abs(off) > 1.25;
    if (turned && !this.spun) race.events.push({ t: race.time, type: 'spin', car: this.me });
    this.spun = turned;
    this.stuck = v < 1.6 && race.time > 4 ? this.stuck + DT : Math.max(0, this.stuck - DT * 3);
    if (up.y < 0.25 || this.stuck > 9) { race.retire(this.me, up.y < 0.25 ? 'Rolled over' : 'Stuck'); return null; }
    if (this.backing <= 0 && this.stuck > 1.1 && this.stuck % 3.2 < 0.05) this.backing = 1.3;
    if (this.backing > 0) {
      this.backing -= DT;
      // In reverse the nose swings the other way.
      return { steer: clamp(-off * 1.6, -1, 1), throttle: 0, brake: 0.8, handbrake: false };
    }
    if (!turned || Math.abs(st.speed) > 14) return null;
    return { steer: Math.sign(off), throttle: st.speed < 7 ? 0.75 : 0.35, brake: 0, handbrake: false };
  }

  /** A broken car rolls off the line and stops. */
  private park(e: Entry, orders: Orders): CarInput {
    const { driver } = this;
    const side = e.at.d >= 0 ? 1 : -1;
    const goal = side * (this.race.track.def.halfWidth + 2.2);
    this.shift += clamp(goal - driver.offsetAt(e.at.s) - this.shift, -DT * 2.5, DT * 2.5);
    orders.shift = this.shift;
    const age = this.race.time - e.outAt;
    orders.limit = Math.max(0, 14 - age * 2.4);
    const input = driver.drive(this.race.sim.cars[this.me]!, orders);
    return { ...input, throttle: 0, brake: Math.min(input.brake, 0.5), handbrake: orders.limit === 0 };
  }
}
