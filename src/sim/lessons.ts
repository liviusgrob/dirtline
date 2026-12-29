// The driving school: one short task after the other, on its own ground (Falkenried,
// sim/training.ts) with the real car. This file knows what to show and when a task is done; the pictures
// are in ui/school.ts. It runs in the terminal as well.

import { AIDS, type AidSpec } from './aids.ts';
import type { CarInput } from './car.ts';
import { clamp, dot, rotate, v3, wrapAngle } from './math.ts';
import { Race } from './race.ts';
import { DT, type Obstacle } from './sim.ts';
import type { Track, TrackPoint } from './track.ts';
import type { Tuning } from './tuning.ts';

export type Control = 'gas' | 'brake' | 'left' | 'right' | 'hand';
export interface Gate { s: number; d: number }

/** What a lesson looks at, once per tick. */
export interface Look {
  at: TrackPoint;
  /** Metres since the start of the lesson. */
  way: number;
  speed: number;
  /** Angle between nose and travel (radians) and turning speed. */
  slide: number;
  yaw: number;
  /** Angle between nose and course of the road. */
  turned: number;
  airborne: boolean;
  input: CarInput;
  joker: boolean;
  time: number;
  /** 0 = first three tries, then 1, after five tries 2. */
  ease: number;
  /** Keys that bring the car to a place on the road: distance and offset from the middle. */
  toward: (s: number, d: number) => Control[];
  /** Keys that keep the car on the way the help would drive. */
  along: (joker?: boolean) => Control[];
}
export interface Verdict { progress: number; done?: boolean; failed?: string; now?: Control[]; /** Gates that are behind the car. */ gates?: number }

export interface Lesson {
  id: string;
  /** Two or three words, very large. */
  title: string;
  /** One short sentence. The keys themselves stand beside the car. */
  text: string;
  /** Every key that can light up. */
  keys: Control[];
  /** The task is to let go of the throttle: its key says so when the time has come. */
  lift?: boolean;
  good: string;
  /** Said after three tries, together with the stronger help. */
  hint: string;
  off: string;
  spin: string;
  from: number;
  d: number;
  speed: number;
  /** The game holds this speed (m/s), so there is only one thing to do. */
  cruise?: number;
  /** The throttle does nothing above this speed (m/s). */
  most?: number;
  gates?: Gate[];
  /** Rows of cones that show the way. */
  cones?: Gate[];
  aids: Partial<AidSpec>;
  /** What the aids become after three tries. */
  more: Partial<AidSpec>;
  /** After three tries the car leans this much towards the key that is lit, 0..1. */
  lead?: number;
  /** Turns the car at this place, rad/s. */
  kick?: { s: number; yaw: number };
  /** From here on time almost stands still until the player does the one thing that counts. */
  moment?: { s: number; done: (i: CarInput) => boolean };
  begin: () => (l: Look) => Verdict;
}

/** Tries after which the lesson gets easier, and after which it can be left out. */
export const HELP_AFTER = 3, SKIP_AFTER = 5;

/**
 * Seconds the light on a key is ahead of the car: somebody sees it, presses, and
 * the car needs a moment to answer. A light for the present would always be late.
 */
const AHEAD = 0.26, SWING = 0.4;
/** Radians to the target at which a key lights up, and at which it goes out again. */
const LIGHT = 0.07, DARK = 0.015;

/** That long the game waits: in seconds of the race, and how slowly they pass. */
const WAIT = 0.3, CRAWL = 0.08;

const KMH = 1 / 3.6;
export const GATES: Gate[] = [{ s: 242, d: 2.4 }, { s: 278, d: -2.4 }, { s: 314, d: 2.4 }];

/** Two rows of cones, one on each side of a way through these places. */
function lane(way: Gate[], every: number, half = 3): Gate[] {
  const out: Gate[] = [];
  for (let i = 0; i + 1 < way.length; i++) {
    const a = way[i]!, b = way[i + 1]!, n = Math.max(1, Math.round((b.s - a.s) / every));
    for (let k = 1; k <= (i + 2 === way.length ? n : n - 1); k++) {
      const u = k / n, d = a.d + (b.d - a.d) * u * u * (3 - 2 * u);
      for (const side of [-half, half]) out.push({ s: a.s + (b.s - a.s) * u, d: d + side });
    }
  }
  return out;
}

export const LESSONS: Lesson[] = [
  {
    id: 'gas', title: 'Get going', text: 'Hold the throttle and do not let go', keys: ['gas'], good: 'That is the pace',
    hint: 'Keep the throttle pressed until 80 km/h', off: 'Off the road: just hold the throttle', spin: 'Turned round: just hold the throttle',
    from: 10, d: 0, speed: 0, aids: { steer: 0.9 }, more: { steer: 1 },
    begin: () => (l) => ({ progress: l.speed / (80 * KMH), done: l.speed >= 80 * KMH, failed: l.way > 100 ? 'Too slow: keep the throttle pressed' : undefined }),
  },
  {
    id: 'steer', title: 'Through the gates', text: 'Tap left and right to follow the arrows', keys: ['left', 'right'], good: 'Clean through all three',
    hint: 'Slower now: aim at the next gate early', off: 'Off the road: shorter taps left and right', spin: 'Too much steering: use short taps',
    from: 206, d: 0, speed: 12, cruise: 12, gates: GATES, cones: lane([{ s: 214, d: 0 }, ...GATES, { s: 332, d: 0 }], 11), aids: { line: 'none', steer: 0, brake: 0 }, more: { line: 'none', steer: 0, brake: 0 }, lead: 0.4,
    begin: () => {
      let next = 0;
      return (l) => {
        const g = GATES[next]!;
        const now = l.toward(g.s + 2, g.d);
        if (l.at.s < g.s) return { progress: next / 3, now, gates: next };
        if (Math.abs(l.at.d - g.d) > 2.1 + 0.3 * l.ease) return { progress: next / 3, gates: next, failed: 'Missed the gate: start to steer earlier' };
        next++;
        return { progress: next / 3, done: next === 3, gates: next };
      };
    },
  },
  {
    id: 'brake', title: 'Brake in time', text: 'Brake before the bend, then steer through', keys: ['gas', 'brake', 'left', 'right'], good: 'Slow in, fast out',
    hint: 'Brake as soon as the line turns red', off: 'Off the road: brake a little earlier', spin: 'Turned round: brake before the bend, not in it',
    from: 370, d: 3, speed: 22, most: 26, aids: { brake: 0, steer: 0.55 }, more: { brake: 0.7, steer: 0.62 },
    moment: { s: 442, done: (i) => i.brake > 0.3 },
    begin: () => {
      let used = false;
      return (l) => {
        if (l.input.brake > 0.3 && l.at.s < 480) used = true;
        if (l.at.s > 480 && !used) return { progress: 0.6, failed: 'No brakes: brake before the bend' };
        if (l.at.s > 472 && l.at.s < 480 && l.speed > 19.5 + l.ease) return { progress: 0.6, failed: 'Too fast: brake before the bend' };
        const slow = l.speed < 15;
        return { progress: l.way / 148, done: l.at.s > 518, now: l.at.s < 436 ? ['gas'] : l.at.s < 480 && !slow ? ['brake'] : [...(l.speed < 11 ? ['gas' as const] : []), ...l.along()] };
      };
    },
  },
  {
    id: 'lift', title: 'Lift and turn', text: 'Let go of the throttle to turn in', keys: ['gas', 'left', 'right'], lift: true, good: 'The nose turns in by itself',
    hint: 'Let go of the throttle when the line turns yellow', off: 'Too wide: let go of the throttle earlier', spin: 'Turned round: steer more gently',
    from: 527, d: -3, speed: 24, most: 26, aids: { brake: 0, steer: 0.55 }, more: { brake: 0.6, steer: 0.62 },
    moment: { s: 594, done: (i) => i.throttle < 0.2 },
    begin: () => {
      let lifted = 0;
      return (l) => {
        if (l.input.brake > 0.3) return { progress: 0, failed: 'No brake this time: only let go of the throttle' };
        if (l.at.s > 582 && l.at.s < 640 && l.input.throttle < 0.2) lifted += DT;
        if (l.at.s > 640 && lifted < 0.35) return { progress: 0.5, failed: 'Still on the throttle: let go before you turn in' };
        return { progress: clamp(l.way / 139, 0, 1), done: l.at.s > 666, now: l.at.s < 590 ? ['gas'] : [...(l.at.s > 645 || l.speed < 12 ? ['gas' as const] : []), ...l.along()] };
      };
    },
  },
  {
    id: 'drift', title: 'Handbrake turn', text: 'Steer right, then tap the handbrake', keys: ['gas', 'left', 'right', 'hand'], good: 'That was a drift',
    hint: 'Slower now: right first, then a short handbrake', off: 'Too wide: turn in earlier', spin: 'Too long: let go of the handbrake sooner',
    from: 674, d: 1, speed: 17, most: 18, aids: { steer: 0.45, brake: 1, calm: 0.5 }, more: { calm: 0.8, steer: 0.55 },
    moment: { s: 730, done: (i) => i.handbrake },
    begin: () => {
      let held = 0, used = false, after = 0, pulled = 0;
      return (l) => {
        const goal = 0.7 - 0.15 * l.ease;
        const bend = l.at.s > 714 && l.at.s < 792;
        if (l.input.handbrake && bend) { used = true; pulled += DT; }
        if (bend && used && Math.abs(l.slide) > 0.2 && l.speed > 4) held += DT;
        if (held >= goal) after += DT;
        if (l.at.s > 794 && held < goal) return { progress: held / goal, failed: used ? 'Hardly a slide: hold the handbrake a little longer' : 'No slide: tap the handbrake while you turn in' };
        return { progress: held / goal, done: after > 0.6, now: l.at.s < 716 ? ['gas'] : pulled < 0.25 || (pulled < 0.6 && Math.abs(l.slide) < 0.25) ? ['right', 'hand'] : [...(l.speed < 13 ? ['gas' as const] : []), ...l.along()] };
      };
    },
  },
  {
    id: 'catch', title: 'Catch the slide', text: 'The tail slides out: steer right to catch it', keys: ['right'], good: 'Caught it',
    hint: 'Slower now: steer right as soon as the tail moves', off: 'Too late: steer right at once', spin: 'Spun: steer right the moment the tail moves',
    from: 802, d: -2.5, speed: 16, cruise: 16, kick: { s: 832, yaw: 2.4 }, aids: { steer: 0.45, brake: 0, calm: 1 }, more: { steer: 0.6 },
    moment: { s: 835, done: (i) => i.steer < -0.3 },
    begin: () => {
      let calm = 0, steered = 0, since = 0;
      return (l) => {
        if (since === 0 && Math.abs(l.yaw) < 1.2) return { progress: 0, now: [] };
        since += DT;
        if (l.input.steer < -0.3) steered += DT;
        // Caught: no slide any more, and the nose points down the road again.
        calm = since > 0.3 && Math.abs(l.slide) < 0.17 && Math.abs(l.turned) < 0.25 ? calm + DT : 0;
        const idle = 'Nothing done: steer right when the tail moves';
        if (l.at.s > 898 || (calm > 0.7 && steered < 0.1)) return { progress: 0, failed: steered < 0.1 ? idle : 'Still sliding: a short tap right, then straighten up' };
        return { progress: Math.max(clamp(1 - Math.abs(l.turned) / 0.6, 0, 0.7), calm / 0.2), done: calm > 0.2 && steered >= 0.1, now: l.turned > 0.15 ? ['right'] : [] };
      };
    },
  },
  {
    id: 'jump', title: 'Over the jump', text: 'Hold the throttle and keep the wheels straight', keys: ['gas'], good: 'Straight and long',
    hint: 'Only throttle, no steering in the air', off: 'Crooked: point the car straight before you take off', spin: 'Crooked: no steering in the air',
    from: 872, d: 0, speed: 19, aids: { line: 'none', steer: 0.8 }, more: { line: 'none', steer: 0.95 },
    begin: () => {
      let flown = 0, landed = 0;
      return (l) => {
        if (l.airborne && l.at.s > 922) flown += DT;
        else if (flown > 0.18) landed += DT;
        if (l.at.s > 986 && landed === 0) return { progress: 0.8, failed: 'Too slow to fly: hold the throttle' };
        return { progress: clamp(l.way / 95, 0, 1), done: landed > 0.35 };
      };
    },
  },
  {
    id: 'joker', title: 'The joker lane', text: 'Once per race: take the longer lane on the left', keys: ['gas', 'left', 'right'], good: 'Joker lap done',
    hint: 'Keep left, the car helps you in', off: 'Off the road: brake a little and keep left', spin: 'Turned round: slower into the joker lane',
    from: 1040, d: 3, speed: 14, most: 17, aids: { steer: 0.62 }, more: { steer: 0.8 },
    moment: { s: 1086, done: (i) => i.steer > 0.3 },
    begin: () => (l) => ({ progress: clamp(l.way / 125, 0, 1), done: l.joker && l.at.s > 1166, failed: l.at.s > 1122 && !l.at.joker ? 'Missed it: keep left before the tyre stacks' : undefined, now: [...(l.speed < 13 ? ['gas' as const] : []), ...l.along(true)] }),
  },
];

export interface SchoolOptions { track: Track; seed: number; tuning?: Tuning; obstacles?: Obstacle[]; car?: Race['entries'][number]['racer']['car']; from?: number }

export class School {
  readonly race: Race;
  index = 0;
  /** Failed tries in this lesson. */
  tries = 0;
  progress = 0;
  /** What was wrong last time, or the praise at the end of a lesson. */
  message = '';
  /** Counts up with every message, so that the same one twice is seen twice. */
  said = 0;
  state: 'drive' | 'passed' = 'drive';
  /** Keys to light up at this moment. */
  now: Control[] = [];
  finished = false;
  /** Gates of the lesson that are done. */
  gates = 0;
  /** Set by the picture: the next lesson waits until `advance` is called behind a curtain. */
  patient = false;
  /** Counts up whenever the car was moved: the picture cuts. */
  cuts = 0;
  private look: ((l: Look) => Verdict) = () => ({ progress: 0 });
  private time = 0;
  private rest = 0;
  private kicked = false;
  private lit: Control | null = null;
  private still = 0;
  /** The moment of the lesson: how long the game has waited, and whether the key has come. */
  private waited = 0;
  private pressed = false;
  private readonly assists = { steering: true, stability: true, calm: 1 };

  constructor(o: SchoolOptions) {
    this.race = new Race({ track: o.track, seed: o.seed, tuning: o.tuning, obstacles: o.obstacles, car: o.car, player: 0, field: [0], free: true, help: 4, assists: this.assists });
    this.index = o.from ?? 0;
    this.put();
  }

  get lesson(): Lesson { return LESSONS[Math.min(this.index, LESSONS.length - 1)]!; }
  /** 0, or how much extra help there is: 1 after three failed tries, 2 after five. */
  get ease(): number { return this.tries >= SKIP_AFTER ? 2 : this.tries >= HELP_AFTER ? 1 : 0; }
  /** Nobody is kept in a lesson for ever: after five tries it may be left out. */
  get skippable(): boolean { return this.tries >= SKIP_AFTER && this.state === 'drive'; }
  private get waiting(): boolean {
    const { moment } = this.lesson;
    return moment !== undefined && this.state === 'drive' && !this.pressed && this.waited < WAIT && this.race.entries[0]!.at.s >= moment.s;
  }
  /** Speed of time: slow while the task is new, and slower for whoever needs more help. */
  get pace(): number {
    if (this.waiting) return CRAWL;
    const calm = this.ease > 0 && this.state === 'drive' ? 0.75 - 0.1 * this.ease : 1;
    const start = this.tries === 0 ? 0.3 + 0.7 * clamp(this.time / 1.1, 0, 1) : 0.55 + 0.45 * clamp(this.time / 0.5, 0, 1);
    return Math.min(calm, this.lesson.speed > 0 ? start : 1);
  }

  /** Back to the place where the lesson begins. */
  private put(): void {
    const { race, lesson, ease } = this;
    race.place(0, lesson.from, lesson.d, lesson.speed);
    const aids = race.aids!;
    aids.spec = { ...AIDS[4], ...lesson.aids, ...(ease > 0 ? lesson.more : {}) };
    aids.guided = false;
    this.assists.calm = aids.spec.calm;
    race.judge.offs = race.judge.spins = race.judge.crashes = 0;
    this.look = lesson.begin();
    this.time = 0;
    this.kicked = false;
    this.lit = null;
    this.still = 0;
    this.waited = 0;
    this.pressed = false;
    this.progress = 0;
    this.now = [];
    this.gates = 0;
    this.cuts++;
  }

  /** Which of the two steering keys turns the car to this place, seen from where it will be when the finger moves. */
  private toward(s: number, d: number): Control[] {
    const { race } = this, st = race.sim.cars[0]!.state, { track } = race;
    const p = track.position(track.wrap(s), d), f = rotate(st.rotation, v3(0, 0, 1));
    const yaw = dot(st.angular, rotate(st.rotation, v3(0, 1, 0)));
    const nose = Math.atan2(f.x, f.z) + yaw * SWING + race.judge.slide * 0.5;
    const angle = wrapAngle(Math.atan2(p.x - st.position.x - st.velocity.x * AHEAD, p.z - st.position.z - st.velocity.z * AHEAD) - nose);
    const side = angle > 0 ? 'left' : 'right';
    if (Math.abs(angle) > LIGHT) this.lit = side;
    else if (this.lit !== side || Math.abs(angle) < DARK) this.lit = null;
    return this.lit ? [this.lit] : [];
  }

  private along(joker = false): Control[] {
    const { race } = this, { at } = race.entries[0]!, { driver } = race.aids!;
    const s = at.s + 7 + Math.max(0, race.sim.cars[0]!.state.speed) * 0.75;
    return this.toward(s, joker ? race.track.sample(race.track.jokerLine.offset, s) : driver.offsetAt(race.track.wrap(s)));
  }

  /** The praise has been read. */
  get ready(): boolean { return this.state === 'passed' && this.rest <= 0; }
  advance(): void { if (this.state === 'passed' && !this.finished) this.next(); }

  /** Leaves this lesson out. */
  skip(): void { if (!this.finished) this.next(); }

  private next(): void {
    this.index++;
    this.tries = 0;
    this.message = '';
    this.state = 'drive';
    if (this.index >= LESSONS.length) { this.finished = true; return; }
    this.put();
  }

  /** One tick with what the player presses. */
  step(human: CarInput): void {
    if (this.finished) return;
    const { race, lesson } = this;
    const car = race.sim.cars[0]!;
    const v = car.state.speed;
    const input = { ...human };
    if (this.waiting) { if (lesson.moment!.done(human)) this.pressed = true; else this.waited += DT; }
    if (lesson.cruise !== undefined) { input.throttle = clamp((lesson.cruise * (1 - 0.12 * this.ease) - v) * 0.6 + 0.15, 0, 1) * clamp(1.6 - Math.abs(race.judge.slide) * 5, 0, 1); input.brake = 0; }
    if (lesson.most !== undefined) input.throttle *= clamp((lesson.most - v) * 0.8, 0, 1);
    if (lesson.lead !== undefined && this.ease > 0 && this.state === 'drive') input.steer = clamp(input.steer + (Number(this.now.includes('left')) - Number(this.now.includes('right'))) * lesson.lead, -1, 1);
    const { kick } = lesson;
    // Straight on until then: the car must not wander to its line.
    if (kick && this.state === 'drive') race.aids!.spec.steer = this.kicked ? (this.ease > 0 ? lesson.more : lesson.aids).steer! : 0;
    if (kick && !this.kicked && this.state === 'drive' && race.entries[0]!.at.s >= kick.s) {
      this.kicked = true;
      const w = car.body.angvel();
      car.body.setAngvel({ x: w.x, y: w.y + kick.yaw * (this.ease > 0 ? 0.8 : 1), z: w.z }, true);
    }
    // With extra help one press on the key is enough to be led into the joker lane.
    if (lesson.id === 'joker' && this.ease > 0 && human.steer > 0.3) race.aids!.guided = true;
    race.step(input);
    this.time += DT;
    if (this.state === 'passed') { this.rest -= DT; if (this.rest <= 0 && !this.patient) this.next(); return; }

    const st = car.state, { judge } = race, { at } = race.entries[0]!;
    this.still = v < 2 && lesson.id !== 'gas' ? this.still + DT : 0;
    const verdict = this.look({
      at, way: race.track.ahead(lesson.from, at.s), speed: Math.max(0, st.speed), slide: judge.slide, turned: judge.turned, yaw: dot(st.angular, rotate(st.rotation, v3(0, 1, 0))),
      airborne: st.airborne > 0, input: human, joker: race.entries[0]!.jokerLap !== null, time: this.time, ease: this.ease,
      toward: (s, d) => this.toward(s, d), along: (joker) => this.along(joker),
    });
    this.progress = clamp(verdict.progress, 0, 1);
    this.gates = verdict.gates ?? 0;
    this.now = verdict.now ?? lesson.keys;
    const wrong = judge.spins > 0 ? lesson.spin : judge.offs + judge.crashes > 0 ? lesson.off : verdict.failed ?? (this.still > 3 ? 'Standing still: hold the throttle' : undefined);
    if (wrong) { this.fail(wrong); return; }
    if (verdict.done) { this.state = 'passed'; this.progress = 1; this.message = lesson.good; this.said++; this.rest = 1.3; race.aids!.spec = { ...AIDS[4] }; this.assists.calm = 1; }
  }

  private fail(why: string): void {
    this.tries++;
    this.message = why;
    this.said++;
    this.put();
  }
}
