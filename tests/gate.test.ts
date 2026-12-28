import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StartGate } from '../src/render/gate.ts';

/** Runs the gate over frame times; returns the time at which the cars start. */
async function run(frame: (t: number, i: number) => number, fade = 400): Promise<{ at: number; gate: StartGate; uncoveredAt: number }> {
  let t = 0, uncoveredAt = Infinity, asked = Infinity;
  let done: () => void = () => {};
  const gate = new StartGate(() => { asked = t; return new Promise((r) => { done = r; }); });
  for (let i = 0; i < 5000; i++) {
    const ms = frame(t, i);
    t += ms;
    if (t >= asked + fade && uncoveredAt === Infinity) { uncoveredAt = t; done(); await Promise.resolve(); await Promise.resolve(); }
    if (gate.frame(ms)) break;
  }
  return { at: t, gate, uncoveredAt };
}

test('the cars start only after the loading screen has gone and 30 frames were on time', async () => {
  const r = await run(() => 16.7);
  assert.ok(r.gate.smooth && r.at >= r.uncoveredAt && r.at < 1200, `${r.at}`);
});

test('a shader that takes ten seconds holds the start, even while the screen fades', async () => {
  const r = await run((_, i) => (i === 12 || i === 45 ? 4000 : 16));
  assert.ok(r.gate.smooth && r.at > 8000 + 73 * 16, `${r.at}`);
});

test('a slow computer starts after 20 seconds', async () => {
  const r = await run(() => 40);
  assert.ok(!r.gate.smooth && r.at >= 20000 && r.at < 20100, `${r.at}`);
});
