import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CARS, CAR_IDS } from '../src/cars/index.ts';
import type { CarInput } from '../src/sim/car.ts';
import { rotate, v3, wrapAngle } from '../src/sim/math.ts';
import { DT, initPhysics, Sim } from '../src/sim/sim.ts';
import { STAGE_ONE, Track } from '../src/sim/track.ts';
import { defaultTuning } from '../src/sim/tuning.ts';

await initPhysics();
const track = new Track(STAGE_ONE);
const drive = (over: Partial<CarInput>): CarInput => ({ steer: 0, throttle: 0, brake: 0, handbrake: false, ...over });
const yawOf = (sim: Sim): number => {
  const f = rotate(sim.car.state.rotation, v3(0, 0, 1));
  return Math.atan2(f.x, f.z);
};
const edge = (sim: Sim): number => track.locate(sim.car.state.position.x, sim.car.state.position.z).edge;

test('the physics ground matches the height function', () => {
  const sim = new Sim({ track });
  for (let i = 0; i < 90; i++) sim.step();
  for (const w of sim.car.state.wheels) {
    assert.ok(w.contact);
    assert.ok(Math.abs(w.contactPoint.y - track.height(w.contactPoint.x, w.contactPoint.z)) < 0.03);
  }
  const load = sim.car.state.wheels.reduce((a, w) => a + w.load, 0);
  assert.ok(Math.abs(load / (sim.tuning.mass * sim.tuning.gravity) - 1) < 0.05, `load ${load}`);
});

test('a parked car stays where it is', () => {
  const sim = new Sim({ track });
  for (let i = 0; i < 60; i++) sim.step();
  const a = { ...sim.car.state.position };
  for (let i = 0; i < 600; i++) sim.step(drive({ handbrake: true }));
  const b = sim.car.state.position;
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.15);
});

test('steering left turns left, steering right mirrors it', () => {
  const turn = (steer: number): number => {
    const sim = new Sim({ track });
    for (let i = 0; i < 90; i++) sim.step(drive({ throttle: 0.6 }));
    const y = yawOf(sim);
    for (let i = 0; i < 50; i++) sim.step(drive({ steer, throttle: 0.4 }));
    return wrapAngle(yawOf(sim) - y);
  };
  const l = turn(0.6);
  const r = turn(-0.6);
  assert.ok(l > 0.25 && r < -0.25, `${l} ${r}`);
  assert.ok(Math.abs(l + r) < 0.25);
});

test('the autonomous driver finishes without leaving the track, with a real jump', () => {
  const sim = new Sim({ track });
  let worst = -Infinity;
  let air = 0;
  let top = 0;
  for (let i = 0; i < 40 / DT; i++) {
    sim.step(sim.autoInput());
    worst = Math.max(worst, edge(sim));
    air = Math.max(air, sim.car.state.airborne);
    top = Math.max(top, sim.car.state.speed);
  }
  assert.ok(sim.lastRun !== null && sim.lastRun < 20, `run ${sim.lastRun}`);
  assert.ok(worst < 0, `left the track by ${worst}`);
  assert.ok(air > 0.25, `air time ${air}`);
  assert.ok(top > 27);
  assert.ok(Math.abs(sim.car.state.speed) < 0.3, 'stands at the end');
});

test('the same inputs give exactly the same run', () => {
  const run = (): number[] => {
    const sim = new Sim({ track });
    for (let i = 0; i < 900; i++) sim.step(sim.autoInput());
    const p = sim.car.state.position;
    return [p.x, p.y, p.z, sim.lastRun ?? sim.runTime];
  };
  assert.deepEqual(run(), run());
});

test('the handbrake swings the rear around', () => {
  const swing = (handbrake: boolean): number => {
    const sim = new Sim({ track });
    for (let i = 0; i < 170; i++) sim.step(drive({ throttle: 1 }));
    const y = yawOf(sim);
    for (let i = 0; i < 70; i++) sim.step(drive({ steer: 1, handbrake }));
    return wrapAngle(yawOf(sim) - y);
  };
  const without = swing(false);
  const withIt = swing(true);
  assert.ok(withIt > without * 1.25 && withIt > 1.1, `with ${withIt} without ${without}`);
});

test('every assist combination stays drivable for the driver', () => {
  for (const steering of [true, false]) {
    for (const stability of [true, false]) {
      const sim = new Sim({ track, assists: { steering, stability } });
      for (let i = 0; i < 30 / DT; i++) sim.step(sim.autoInput());
      assert.ok(sim.lastRun !== null, `no finish with steering=${steering} stability=${stability}`);
    }
  }
});

test('extreme tuning never breaks the simulation', () => {
  const sim = new Sim({ track });
  Object.assign(sim.tuning, { gripGravel: 1.4, enginePower: 500, engineTorque: 900, suspensionFrequency: 3.5, suspensionRebound: 1.2, suspensionBump: 1.2, mass: 900 });
  for (let i = 0; i < 1200; i++) {
    sim.step(drive({ throttle: 1, steer: Math.sin(i / 40) }));
    const { position: p, speed } = sim.car.state;
    assert.ok(Number.isFinite(p.x + p.y + p.z + speed) && Math.abs(speed) < 90 && p.y < 30);
  }
});

test('recover puts the car back on the track, upright', () => {
  const sim = new Sim({ track });
  for (let i = 0; i < 500; i++) sim.step(drive({ throttle: 1, steer: 0.5 }));
  sim.recover();
  for (let i = 0; i < 60; i++) sim.step();
  assert.ok(edge(sim) < 0);
  assert.ok(rotate(sim.car.state.rotation, v3(0, 1, 0)).y > 0.97);
});

for (const model of CAR_IDS) test(`${model}: the autonomous driver keeps all wheels on the track with every mix of driving aids and grip`, () => {
  const outer = CARS[model].halfTrack + CARS[model].wheelWidth / 2;
  for (const gripGravel of [0.74, 0.86, 0.98]) for (const steering of [true, false]) for (const stability of [true, false]) {
    const sim = new Sim({ track, tuning: { ...defaultTuning(), gripGravel }, assists: { steering, stability }, models: [model] });
    let worst = -Infinity;
    for (let i = 0; i < 30 / DT && sim.lastRun === null; i++) {
      sim.step(sim.autoInput());
      worst = Math.max(worst, edge(sim));
    }
    const label = `grip ${gripGravel}, steering help ${steering}, stability ${stability}`;
    assert.ok(sim.lastRun !== null, `${label}: no finish`);
    assert.ok(worst < -outer, `${label}: ${(-worst - outer).toFixed(2)} m between tyre and edge`);
  }
});
