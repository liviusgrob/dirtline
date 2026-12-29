import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NEUTRAL } from '../src/sim/car.ts';
import { circuitItems, obstaclesFrom } from '../src/sim/layout.ts';
import { Race } from '../src/sim/race.ts';
import { levelFor } from '../src/sim/racers.ts';
import { DT, initPhysics } from '../src/sim/sim.ts';
import { FIRST, helpFor, rate, type Outcome } from '../src/sim/skill.ts';
import { RALLYCROSS, Track } from '../src/sim/track.ts';

await initPhysics();
const track = new Track(RALLYCROSS);
const obstacles = obstaclesFrom(circuitItems(track), [], track);
const outcome = (over: Partial<Outcome>): Outcome => ({ place: 3, offs: 0, spins: 0, laps: 6, best: 56, out: false, ...over });

test('the rating rises with wins, falls with last places and moves by small steps', () => {
  for (const skill of [0, 10, 28, 55, 90, 100]) for (const races of [0, 9]) {
    const after = [1, 2, 3, 4, 5, 6, 7, 8].map((place) => rate(skill, races, outcome({ place })));
    for (let i = 1; i < 8; i++) assert.ok(after[i]! <= after[i - 1]!, `${skill}: place ${i + 1} is worth more than ${i}`);
    assert.ok(after[0]! >= skill && after[7]! <= skill);
    for (const a of after) assert.ok(Math.abs(a - skill) <= 12 && a >= 0 && a <= 100);
    assert.ok(rate(skill, races, outcome({ place: 2, offs: 9, spins: 3 })) <= rate(skill, races, outcome({ place: 2 })));
    assert.ok(rate(skill, races, outcome({ best: 52 })) >= rate(skill, races, outcome({ best: 62 })));
  }
});

test('newcomers get full help, and the help does not flicker between two steps', () => {
  assert.equal(helpFor(FIRST), 4);
  assert.deepEqual([0, 45, 60, 75, 95].map((s) => helpFor(s)), [4, 3, 2, 1, 0]);
  for (let s = 0; s <= 100; s++) {
    const level = helpFor(s, 4);
    assert.equal(helpFor(s - 1, level), level, `at ${s}`);
    assert.equal(helpFor(s + 1, helpFor(s, 0)), helpFor(s, 0), `at ${s}`);
  }
});

test('no opponent ever gets more than the hard ones, whatever the rating', () => {
  for (let s = 0; s <= 1; s += 0.1) { const l = levelFor(s); assert.ok(l.pace <= 0 && l.pace + l.spread / 2 <= 0, `at ${s}`); }
});

test('with help a car that is lost in the grass comes back rolling, without help it stays', () => {
  for (const help of [4, 0] as const) {
    const race = new Race({ track, seed: 2, player: 0, obstacles, strength: 0.2, help, assists: { steering: true, stability: true } });
    while (race.time < 12) race.step({ ...NEUTRAL, throttle: 0.35 });
    race.place(0, 300, 12, 3);
    race.entries[0]!.total = 250;
    for (let t = 0; t < 3.5; t += DT) race.step(NEUTRAL);
    const back = race.events.some((e) => e.type === 'rescue');
    assert.equal(back, help === 4);
    if (help === 4) assert.ok(race.entries[0]!.at.edge < 0);
    race.sim.world.free();
  }
});

test('a short field and a car alone on the track', () => {
  const race = new Race({ track, seed: 3, player: 0, obstacles, laps: 1, field: [0, 1, 2, 5], strength: 0, help: 4, assists: { steering: true, stability: true } });
  race.autopilot = true;
  assert.equal(race.field.length, 4);
  assert.deepEqual(race.order.slice(0, 4).sort(), [0, 1, 2, 5]);
  while (!race.over && race.time < 200) race.step();
  assert.ok(race.over);
  assert.ok(race.field.every((e) => e.finished !== null || e.out !== null));
  assert.ok(race.entries[7]!.absent && race.entries[7]!.total <= 0);
  const alone = new Race({ track, seed: 3, player: 0, obstacles, field: [0], free: true });
  alone.place(0, 900, 1, 15);
  for (let t = 0; t < 1; t += DT) alone.step({ ...NEUTRAL, throttle: 1 });
  assert.ok(alone.phase === 'race' && alone.entries[0]!.at.s > 912 && alone.field.length === 1);
});
