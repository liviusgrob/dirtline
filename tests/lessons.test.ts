import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NEUTRAL, type CarInput } from '../src/sim/car.ts';
import { circuitItems, obstaclesFrom } from '../src/sim/layout.ts';
import { GATES, LESSONS, School, SKIP_AFTER } from '../src/sim/lessons.ts';
import { rotate, v3, wrapAngle } from '../src/sim/math.ts';
import { CASUAL, Novice } from '../src/sim/novice.ts';
import { Pupil } from '../src/sim/pupil.ts';
import { lastBend, Practice } from '../src/sim/practice.ts';
import { makeRng } from '../src/sim/rng.ts';
import { DT, initPhysics } from '../src/sim/sim.ts';
import { bendsOf, RALLYCROSS, Track } from '../src/sim/track.ts';

await initPhysics();
const track = new Track(RALLYCROSS);
const obstacles = obstaclesFrom(circuitItems(track), [], track);

/** Presses keys like a person who does what the lesson says. */
function pupil(school: School): () => CarInput {
  const novice = new Novice(track, school.race.sim.tuning, makeRng(5), CASUAL);
  let hand = 0, cut = -1;
  return () => {
    const { id } = school.lesson;
    const car = school.race.sim.cars[0]!, { at } = school.race.entries[0]!, st = car.state;
    if (cut !== school.cuts) { cut = school.cuts; hand = 0; }
    novice.joker = id === 'joker';
    const i = { ...novice.drive(car, at) };
    if (id === 'gas') return { ...NEUTRAL, throttle: 1 };
    if (id === 'steer') {
      const g = GATES.find((x) => x.s > at.s + 2) ?? { s: 1030, d: 0 };
      const f = rotate(st.rotation, v3(0, 0, 1)), p = track.position(g.s + 3, g.d);
      const a = wrapAngle(Math.atan2(p.x - st.position.x, p.z - st.position.z) - Math.atan2(f.x, f.z)) - st.angular.y * 0.25;
      return { ...i, steer: Math.abs(a) > 0.04 ? Math.sign(a) : 0 };
    }
    if (id === 'lift') return { ...i, brake: 0, throttle: at.s > 1028 && at.s < 1085 ? 0 : 1 };
    if (id === 'drift' && at.s > 488 && hand < 0.35) { hand += DT; return { ...i, steer: -1, brake: 0, handbrake: true }; }
    if (id === 'catch') return { ...i, steer: at.s < 988 ? 0 : school.race.judge.turned > 0.2 ? -1 : i.steer };
    if (id === 'jump') return { ...i, throttle: 1, brake: 0, steer: at.s > 268 && at.s < 300 ? 0 : i.steer };
    return i;
  };
}

test('someone who does what the lessons say gets through all of them in about two minutes', () => {
  const school = new School({ track, seed: 1, obstacles });
  const press = pupil(school);
  const seen: string[] = [];
  let clock = 0;
  while (!school.finished && clock < 240) {
    if (seen[seen.length - 1] !== school.lesson.id) seen.push(school.lesson.id);
    school.step(press());
    clock += DT / school.pace;
  }
  assert.ok(school.finished, `stopped at ${school.lesson.id} after ${school.tries} tries: ${school.message}`);
  assert.deepEqual(seen, ['gas', 'steer', 'brake', 'lift', 'drift', 'catch', 'jump', 'joker']);
  assert.ok(clock < 130, `took ${clock} s`);
});

test('whoever does not do it stays in the lesson and hears why', () => {
  const only = (over: Partial<CarInput>, id: string, message: string): void => {
    const from = LESSONS.findIndex((l) => l.id === id);
    const school = new School({ track, seed: 1, obstacles, from });
    for (let t = 0; t < 40 && school.tries < 5; t += DT) school.step({ ...NEUTRAL, ...over });
    assert.equal(school.index, from);
    assert.equal(school.tries, 5, `${id}: ${school.tries} tries`);
    assert.equal(school.ease, 2);
    assert.equal(school.message, message);
  };
  only({ throttle: 1 }, 'brake', 'No brakes: press {brake} before the bend');
  only({ throttle: 1 }, 'lift', 'Still on {gas}: let go before you turn in');
  only({ throttle: 1 }, 'catch', 'Nothing done: steer {right} when the tail moves');
  only({ throttle: 1 }, 'joker', 'Missed it: keep left before the tyre stacks');
});

test('a failed try starts again at the same place, at once', () => {
  const school = new School({ track, seed: 1, obstacles, from: LESSONS.findIndex((l) => l.id === 'brake') });
  while (school.tries === 0) school.step({ ...NEUTRAL, throttle: 1 });
  const { from, speed } = school.lesson;
  assert.ok(Math.abs(school.race.entries[0]!.at.s - from) < 1);
  assert.ok(Math.abs(school.race.sim.cars[0]!.state.speed - speed) < 1);
  assert.equal(school.message, 'Too fast: brake before the bend');
  assert.equal(school.progress, 0);
});

test('time almost stands still at the moment that counts, until the key is pressed', () => {
  const at = (brake: number): number => {
    const school = new School({ track, seed: 1, obstacles, from: LESSONS.findIndex((l) => l.id === 'brake') });
    let slow = 0;
    while (school.tries === 0 && school.race.entries[0]!.at.s < 160) {
      if (school.pace < 0.1) slow += DT / school.pace;
      school.step({ ...NEUTRAL, throttle: brake && slow > 0.5 ? 0 : 1, brake: slow > 0.5 ? brake : 0 });
    }
    return slow;
  };
  assert.ok(at(1) < 1, 'goes on with the key');
  assert.ok(at(0) > 3 && at(0) < 5, 'does not wait for ever');
});

test('every bend can be practised over and over', () => {
  const bends = bendsOf(track.def);
  bends.forEach((b, i) => { assert.equal(lastBend(track, b.from + 3), i); assert.equal(lastBend(track, b.to + 5), i); });
  bends.forEach((_, i) => {
    const p = new Practice({ track, seed: 1, bend: i, help: 4, assists: { steering: true, stability: true }, obstacles });
    for (let t = 0; t < 40 && p.tries < 2; t += DT) p.step(p.race.pilots[0]!.driver.drive(p.race.sim.cars[0]!));
    assert.equal(p.clean, 2, `bend ${i + 1}: ${p.tries} tries, ${p.message}`);
    assert.ok(p.best! > 2 && p.best! < 20);
    p.race.sim.world.free();
  });
});

// Whoever presses what lights up has to pass, however late and however he presses.
for (const [from, { id }] of LESSONS.entries()) {
  test(`${id}: pressing only the keys that light up is enough`, () => {
    const presses = id === 'steer' ? [0, 0.125, 0.25].flatMap((delay) => [false, true].map((taps) => ({ delay, taps }))) : [{ delay: 0.25, taps: false }];
    for (const car of ['delta', 'e30'] as const) for (const how of presses) {
      const school = new School({ track, seed: 1, obstacles, from, car }), pupil = new Pupil(how);
      while (school.index === from && school.tries < 5 && pupil.clock < 120) school.step(pupil.press(school));
      assert.ok(school.index > from, `${car}, ${JSON.stringify(how)}: ${school.tries} tries, ${school.message}`);
      school.race.sim.world.free();
    }
  });
}

test('after three failed tries the lesson gets easier, after five it can be left out', () => {
  const school = new School({ track, seed: 1, obstacles, from: 1 });
  const ease: number[] = [];
  while (school.tries < SKIP_AFTER) {
    const before = school.tries;
    assert.equal(school.skippable, false);
    while (school.tries === before) school.step({ ...NEUTRAL, steer: 1 });
    ease.push(school.ease);
  }
  assert.deepEqual(ease, [0, 0, 1, 1, 2]);
  assert.equal(school.skippable, true);
  school.skip();
  assert.equal(school.lesson.id, 'brake');
  assert.equal(school.tries, 0);
  assert.equal(school.skippable, false);
});
