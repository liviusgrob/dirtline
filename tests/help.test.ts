import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AIDS, Aids, type AidLevel } from '../src/sim/aids.ts';
import { NEUTRAL, type CarInput } from '../src/sim/car.ts';
import { Judge } from '../src/sim/judge.ts';
import { circuitItems, obstaclesFrom } from '../src/sim/layout.ts';
import { Novice } from '../src/sim/novice.ts';
import { makeRng } from '../src/sim/rng.ts';
import { Race } from '../src/sim/race.ts';
import { DT, initPhysics, Sim } from '../src/sim/sim.ts';
import { bendsOf, RALLYCROSS, STAGE_ONE, Track } from '../src/sim/track.ts';
import { defaultTuning } from '../src/sim/tuning.ts';

await initPhysics();
const track = new Track(RALLYCROSS), tuning = defaultTuning();
const obstacles = obstaclesFrom(circuitItems(track), [], track);
const setup = (level: AidLevel): { aids: Aids; sim: Sim } => {
  const aids = new Aids(track, tuning, level);
  return { aids, sim: new Sim({ track, tuning, obstacles, assists: { steering: true, stability: true, calm: aids.spec.calm } }) };
};
const at = (sim: Sim): ReturnType<Track['locate']> => track.locate(sim.car.state.position.x, sim.car.state.position.z);

// Measured on 29 December 2026, before the driving help existed.
const BEFORE: [boolean, boolean, number[]][] = [
  [true, true, [35.078998566, 0.340953529, 30.765077591, 8.427263864]],
  [true, false, [-21.79650116, 0.502641737, -28.947496414, 7.62450248]],
  [false, true, [36.135303497, 0.006558448, 26.240301132, 8.251520397]],
  [false, false, [15.981472969, 0.003237069, -11.993453979, 12.714296583]],
];
test('without help the car drives exactly as before', () => {
  for (const [steering, stability, end] of BEFORE) {
    const sim = new Sim({ track: STAGE_ONE, assists: { steering, stability } });
    for (let i = 0; i < 900; i++) sim.step({ steer: Math.sign(Math.sin(i / 37)), throttle: i % 200 < 150 ? 1 : 0, brake: i % 200 >= 170 ? 1 : 0, handbrake: i % 230 > 205 });
    const { position: p, speed } = sim.car.state;
    [p.x, p.y, p.z, speed].forEach((v, i) => assert.ok(Math.abs(v - end[i]!) < 1e-6, `${steering}/${stability}: ${v} instead of ${end[i]}`));
  }
});

test('with help off the controls go through untouched', () => {
  const { aids, sim } = setup(0);
  sim.put(0, 100, 0, 30);
  const input: CarInput = { steer: 1, throttle: 1, brake: 0, handbrake: false };
  assert.equal(aids.apply(sim.car, at(sim), input, DT), input);
});

test('a beginner with full help drives clean laps, without help he does not', () => {
  const lap = (level: AidLevel, seed: number): number => {
    const { aids, sim } = setup(level);
    const novice = new Novice(track, tuning, makeRng(seed * 991 + 7)), judge = new Judge();
    let total = 0, s = at(sim).s, time = 0;
    while (total < track.length && time < 120 && judge.mistakes === 0) {
      const here = at(sim);
      total += track.ahead(s, here.s);
      s = here.s;
      sim.step(aids.apply(sim.car, here, novice.drive(sim.car, here), DT));
      judge.step(track, sim.car, here, sim.hits, 0, time > 3);
      time += DT;
    }
    return judge.mistakes === 0 && total >= track.length ? 1 : 0;
  };
  const seeds = [201, 202, 203, 204, 205, 206];
  assert.ok(seeds.reduce((a, n) => a + lap(4, n), 0) >= 5);
  assert.ok(seeds.reduce((a, n) => a + lap(0, n), 0) <= 1);
});

test('full help never takes the wheel away', () => {
  // On the straight the player goes where he wants, to both sides.
  for (const steer of [-1, 1]) {
    const { aids, sim } = setup(4);
    sim.put(0, 900, 0, 18);
    for (let t = 0; t < 1.2; t += DT) sim.step(aids.apply(sim.car, at(sim), { ...NEUTRAL, steer, throttle: 0.5 }, DT));
    assert.ok(at(sim).d * steer > 3.5, `${at(sim).d} m to the side`);
  }
});

test('full help does not drive by itself: only throttle leaves the road in every bend', () => {
  const race = new Race({ track, seed: 1, obstacles, player: 0, help: 4, strength: 0, slot: 5, assists: { steering: true, stability: true, calm: 0 } });
  let seen = 0;
  const places: number[] = [];
  while (race.time < 27) {
    race.step({ ...NEUTRAL, throttle: 1 });
    if (race.judge.mistakes > seen) { seen = race.judge.mistakes; places.push(race.entries[0]!.at.s); }
  }
  assert.ok(race.judge.mistakes >= 3, `${race.judge.mistakes} mistakes`);
  assert.ok(places[0]! < 260, `first bend survived, first mistake at ${places[0]} m`);
  assert.ok(race.entries[0]!.position > 4, `place ${race.entries[0]!.position}`);
});

test('full help helps whoever turns in, roughly', () => {
  // Holds the key of the bend from a little before it to its end, nothing more.
  for (const [i, b] of bendsOf(track.def).entries()) {
    if (b.radius > 40 || b.to + 5 > track.length) continue;
    const { aids, sim } = setup(4);
    sim.put(0, b.from - 60, 0, 16);
    let off = false;
    for (let t = 0; t < 14 && at(sim).s < b.to + 5 && !off; t += DT) {
      const { s, edge } = at(sim), turning = s > b.from - 6 && s < b.to - 4 && Math.floor(t / 0.2) % 2 === 0;
      sim.step(aids.apply(sim.car, at(sim), { ...NEUTRAL, throttle: 1, steer: turning ? Math.sign(b.turn) : 0 }, DT));
      off = edge > 0.85;
    }
    assert.ok(!off && at(sim).s >= b.to + 4, `bend ${i + 1}: ${off ? 'off the road' : 'stuck'} at ${at(sim).s.toFixed(0)} m`);
  }
});

test('less help from step to step', () => {
  for (const l of [1, 2, 3, 4] as const) for (const k of ['brake', 'steer', 'calm'] as const) assert.ok(AIDS[l][k] > AIDS[(l - 1) as AidLevel][k], `${k} at ${l}`);
});

test('the judge counts a trip into the grass, a spin and a crash once each', () => {
  const { sim } = setup(0);
  const judge = new Judge();
  const run = (seconds: number, input: CarInput): void => { for (let t = 0; t < seconds; t += DT) { const here = at(sim); sim.step(input); judge.step(track, sim.car, here, sim.hits, 0, true); } };
  sim.put(0, 940, 0, 20);
  run(1, NEUTRAL);
  assert.equal(judge.mistakes, 0);
  sim.put(0, 940, 9.5, 15);
  run(0.6, NEUTRAL);
  assert.deepEqual([judge.offs, judge.spins], [1, 0]);
  sim.put(0, 940, 0, 20);
  judge.settle();
  run(2.5, { steer: 1, throttle: 0, brake: 0, handbrake: true });
  assert.equal(judge.spins, 1);
});
