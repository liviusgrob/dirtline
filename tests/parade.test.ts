import assert from 'node:assert/strict';
import { test } from 'node:test';
import { obstaclesFrom, stageItems } from '../src/sim/layout.ts';
import { Parade } from '../src/sim/parade.ts';
import { DT, initPhysics, Sim } from '../src/sim/sim.ts';
import { STAGE_ONE, Track } from '../src/sim/track.ts';

await initPhysics();
const track = new Track(STAGE_ONE);

test('eight cars keep going for the whole performance test, the same way every time', () => {
  const run = (): { last: number[]; loops: number; heavy: number; slow: number; off: number } => {
    const sim = new Sim({ track, cars: 8, obstacles: obstaclesFrom(stageItems(track), [], track) });
    const parade = new Parade(sim);
    let loops = 0, heavy = 0, slow = 0, off = 0, n = 0;
    for (let i = 0; i < 38 / DT; i++) {
      parade.step();
      loops += parade.moved.length;
      for (const c of sim.cars) {
        n++;
        if (c.state.impact > 3) heavy++;
        if (i > 300 && c.state.speed < 3) slow++;
        if (track.locate(c.state.position.x, c.state.position.z).edge > 0.5) off++;
      }
    }
    return { last: sim.cars.map((c) => c.state.position.x), loops, heavy, slow: slow / n, off: off / n };
  };
  const a = run();
  assert.deepEqual(a, run());
  assert.ok(a.loops >= 12, `only ${a.loops} loops`);
  assert.ok(a.slow < 0.05 && a.off < 0.05, JSON.stringify(a));
});
