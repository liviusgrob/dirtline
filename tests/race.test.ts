import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ghostAt, Recorder } from '../src/sim/ghost.ts';
import { circuitItems, obstaclesFrom } from '../src/sim/layout.ts';
import { Race } from '../src/sim/race.ts';
import { DT, initPhysics } from '../src/sim/sim.ts';
import { RALLYCROSS, Track } from '../src/sim/track.ts';

await initPhysics();
const track = new Track(RALLYCROSS);
const obstacles = obstaclesFrom(circuitItems(track), [], track);
const drive = (seed: number, laps: number, until = 480): Race => {
  const race = new Race({ track, seed, laps, obstacles });
  while (!race.over && race.time < until) race.step();
  return race;
};

test('a race runs from the grid to the last finisher and everyone takes the joker once', () => {
  const race = drive(3, 2);
  assert.ok(race.over);
  const home = race.result().filter((e) => e.finished !== null);
  assert.ok(home.length >= 5, `${home.length} cars finished`);
  for (const e of home) {
    assert.equal(e.laps.length, 2);
    assert.ok(e.jokerLap !== null && e.penalty === 0, `${e.racer.name} missed the joker`);
    assert.equal(race.events.filter((v) => v.type === 'joker' && v.car === e.index).length, 1);
  }
  for (let i = 1; i < home.length; i++) assert.ok(home[i]!.finished! >= home[i - 1]!.finished!);
});

test('the same seed gives the same race, another seed another one', () => {
  const end = (seed: number): number[] => drive(seed, 6, 25).sim.cars.flatMap((c) => [c.state.position.x, c.state.position.z]);
  assert.deepEqual(end(5), end(5));
  assert.notDeepEqual(end(5), end(6));
});

test('nobody moves before the light turns green', () => {
  const race = new Race({ track, seed: 2, obstacles });
  const from = race.sim.cars.map((c) => c.state.position.z);
  while (race.time < -DT) race.step({ steer: 0, throttle: 1, brake: 0, handbrake: false });
  race.sim.cars.forEach((c, i) => assert.ok(Math.abs(c.state.position.z - from[i]!) < 0.15, `car ${i} moved ${c.state.position.z - from[i]!}`));
});

test('cutting across the infield does not count and reset brings the car back', () => {
  const race = new Race({ track, seed: 2, player: 0, obstacles });
  while (race.time < 8) race.step({ steer: 0, throttle: 0.3, brake: 0, handbrake: false });
  const e = race.entries[0]!;
  const before = e.total;
  race.sim.put(0, 700, 0, 5);
  for (let i = 0; i < 30; i++) race.step();
  assert.ok(e.lost);
  assert.ok(e.total - before < 15, `gained ${e.total - before} m`);
  race.recover(0);
  race.step();
  assert.ok(!e.lost && Math.abs(e.total - before) < 90, `${e.total} after ${before}`);
});

test('the ghost follows the recorded lap', () => {
  const race = new Race({ track, seed: 4, player: 0, obstacles });
  race.autopilot = true;
  const rec = new Recorder();
  while (race.time < 2) race.step();
  rec.begin(true);
  const path: [number, number][] = [];
  for (let t = 0; t < 14; t += DT) { const p = race.sim.cars[0]!.state; rec.sample(p, t); path.push([p.position.x, p.position.z]); race.step(); }
  const lap = rec.finish(14)!;
  const out = { p: [0, 0, 0], q: [0, 0, 0, 1] };
  let worst = 0;
  path.forEach(([x, z], i) => { if (ghostAt(lap, i * DT, out)) worst = Math.max(worst, Math.hypot(out.p[0]! - x, out.p[2]! - z)); });
  assert.ok(worst < 0.6, `ghost is ${worst} m off`);
});
