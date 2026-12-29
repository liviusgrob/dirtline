import assert from 'node:assert/strict';
import { test } from 'node:test';

// A page without a browser: just the events and the gamepad.
const listeners = new Map<string, (e: unknown) => void>();
const button = (): { pressed: boolean; value: number } => ({ pressed: false, value: 0 });
const pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, button) };
class Element {}
Object.assign(globalThis, { window: { addEventListener: (n: string, f: (e: unknown) => void) => listeners.set(n, f) }, document: { activeElement: null, body: null }, HTMLInputElement: Element, HTMLElement: Element });
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [pad] }, configurable: true });
const { Input } = await import('../src/ui/input.ts');
const key = (type: 'keydown' | 'keyup', code: string): void => listeners.get(type)!({ code, target: null, preventDefault: () => undefined });

test('a drifting stick changes neither the key symbols nor the steering', () => {
  const input = new Input(() => undefined);
  assert.equal(input.hints, 'wasd');
  for (const drift of [0.05, 0.12, -0.2, 0.28]) {
    pad.axes[0] = drift;
    input.poll();
    assert.equal(input.read().steer, 0, `drift ${drift}`);
    assert.equal(input.hints, 'wasd', `drift ${drift}`);
  }
  key('keydown', 'KeyA');
  assert.equal(input.read().steer, 1, 'the key wins over the stick');
  key('keyup', 'KeyA');
});

test('the symbols follow a real press on the gamepad and go back with the keyboard', () => {
  const input = new Input(() => undefined);
  pad.axes[0] = 0;
  pad.buttons[7] = { pressed: true, value: 0.9 };
  input.poll();
  assert.equal(input.hints, 'gamepad');
  pad.buttons[7] = button();
  pad.axes[0] = 0.5;
  input.poll();
  assert.equal(input.hints, 'gamepad');
  assert.ok(input.read().steer < -0.2);
  pad.axes[0] = 0;
  key('keydown', 'ArrowUp');
  input.poll();
  assert.equal(input.hints, 'arrows');
  key('keyup', 'ArrowUp');
});
