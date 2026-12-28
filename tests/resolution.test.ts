import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AutoResolution } from '../src/render/resolution.ts';

const FRAME = 1000 / 60;

/** A graphics card that needs `full` ms at full resolution, on a 60 Hz screen. */
function drive(full: number, timer: boolean, seconds: number, start = 1): { scale: number; late: number; changes: number } {
  let changes = 0;
  const auto = new AutoResolution(start, () => { changes++; });
  let late = 0, n = 0;
  for (let t = 0; t < seconds * 1000;) {
    const cost = full * (0.2 + 0.8 * auto.scale ** 2);
    const ms = Math.ceil(cost / FRAME - 1e-6) * FRAME;
    auto.frame(ms, timer ? [cost] : [], timer);
    t += ms;
    if (t > seconds * 500) { n++; if (ms > FRAME * 1.5) late++; }
  }
  return { scale: auto.scale, late: late / n, changes };
}

for (const timer of [true, false]) {
  test(`auto resolution settles, ${timer ? 'with' : 'without'} a clock on the graphics card`, () => {
    const slow = drive(24, timer, 120);
    assert.ok(slow.scale < 0.9 && slow.scale >= 0.55, `scale ${slow.scale}`);
    assert.ok(slow.late < 0.08, `late ${slow.late}`);
    assert.ok(slow.changes < 14, `${slow.changes} changes`);
    const fast = drive(6, timer, 120, 0.6);
    assert.ok(fast.scale > 0.99, `scale ${fast.scale}`);
    assert.equal(fast.late, 0);
    assert.ok(drive(200, timer, 60).scale >= 0.55);
  });
}

test('a slow processor does not cost resolution', () => {
  const auto = new AutoResolution(1, () => {});
  for (let i = 0; i < 2000; i++) auto.frame(33, [5], true);
  assert.equal(auto.scale, 1);
});
