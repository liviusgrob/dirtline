// Keyboard and gamepad. The mouse only works in the menus, never for driving.

import { NEUTRAL, type CarInput } from '../sim/car.ts';
import { clamp } from '../sim/math.ts';

export type Action = 'camera' | 'reset' | 'pause' | 'stats' | 'tuning' | 'auto' | 'steerHelp' | 'stability' | 'confirm' | 'ghost' | 'up' | 'down' | 'left' | 'right' | 'tabLeft' | 'tabRight' | 'next';

const KEYS: Record<string, Action> = {
  KeyC: 'camera', KeyR: 'reset', Escape: 'pause', KeyF: 'stats', KeyT: 'tuning', KeyP: 'auto', Digit1: 'steerHelp', Digit2: 'stability', Enter: 'confirm', KeyG: 'ghost',
};
const DRIVE = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);
/** Standard gamepad mapping: buttons that trigger actions. */
const PAD: [number, Action][] = [[3, 'camera'], [1, 'reset'], [9, 'pause'], [8, 'auto'], [0, 'confirm'], [12, 'up'], [13, 'down'], [14, 'left'], [15, 'right'], [4, 'tabLeft'], [5, 'tabRight']];
/** The same keys while a menu is open. */
const MENU: Record<string, Action> = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', KeyQ: 'tabLeft', KeyE: 'tabRight' };

/** Names of the keys to show. */
export type Hints = 'wasd' | 'arrows' | 'gamepad';

export class Input {
  /** What the player last used, for the right key hints. */
  device: 'keyboard' | 'gamepad' = 'keyboard';
  private arrows = false;
  private readonly down = new Set<string>();
  private readonly padDown = new Set<number>();
  private readonly act: (a: Action) => void;
  private pushed = false;
  private rumbleUntil = 0;
  /** In a menu the arrow keys choose instead of driving. */
  menu = false;

  constructor(act: (a: Action) => void) {
    this.act = act;
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const typing = e.target instanceof HTMLInputElement && e.target.type !== 'range';
      if (typing) return;
      if (this.menu && e.code in MENU && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        this.device = 'keyboard';
        act(MENU[e.code]!);
        return;
      }
      // The space bar presses a focused button.
      if (this.menu && e.code === 'Space') return;
      if (DRIVE.has(e.code)) {
        // Arrow keys belong to a focused slider of the tuning menu.
        if (e.target instanceof HTMLInputElement && e.code.startsWith('Arrow')) return;
        if (!e.repeat && e.code === 'ArrowUp') act('up');
        if (!e.repeat && e.code === 'ArrowDown') act('down');
        this.down.add(e.code);
        this.device = 'keyboard';
        if (e.code !== 'Space') this.arrows = e.code.startsWith('Arrow');
        e.preventDefault();
        return;
      }
      const a = KEYS[e.code];
      if (!a || e.repeat) return;
      this.device = 'keyboard';
      // A focused button answers to Enter by itself.
      if (a === 'confirm' && document.activeElement?.matches('button, a, summary')) return;
      e.preventDefault();
      act(a);
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
  }

  get hints(): Hints { return this.device === 'gamepad' ? 'gamepad' : this.arrows ? 'arrows' : 'wasd'; }

  /** Call once per frame: gamepad buttons have no events. */
  poll(): void {
    const pad = this.pad();
    if (!pad) { this.padDown.clear(); return; }
    // Only a real press counts, never the stick: a worn one drifts by itself.
    if (pad.buttons.some((b) => b.pressed && b.value > 0.3)) this.device = 'gamepad';
    // The stick moves the mark once per push.
    const x = pad.axes[0] ?? 0, y = pad.axes[1] ?? 0, far = Math.max(Math.abs(x), Math.abs(y));
    if (far < 0.4) this.pushed = false;
    else if (this.menu && far > 0.7 && !this.pushed) { this.pushed = true; this.act(Math.abs(y) >= Math.abs(x) ? (y < 0 ? 'up' : 'down') : x < 0 ? 'left' : 'right'); }
    for (const [button, action] of PAD) {
      const on = pad.buttons[button]?.pressed ?? false;
      if (on && !this.padDown.has(button)) { this.padDown.add(button); this.act(action); }
      if (!on) this.padDown.delete(button);
    }
  }

  read(): CarInput {
    const has = (...c: string[]): number => (c.some((k) => this.down.has(k)) ? 1 : 0);
    const input: CarInput = {
      ...NEUTRAL,
      steer: has('KeyA', 'ArrowLeft') - has('KeyD', 'ArrowRight'),
      throttle: has('KeyW', 'ArrowUp'),
      brake: has('KeyS', 'ArrowDown'),
      handbrake: has('Space') === 1,
    };
    const pad = this.pad();
    if (pad) {
      const axis = pad.axes[0] ?? 0;
      // While somebody plays on the keyboard a drifting stick must not steer either.
      const dead = this.device === 'gamepad' ? 0.08 : 0.3;
      // Fine near the centre, full lock at the stop.
      const x = Math.abs(axis) < dead ? 0 : ((Math.abs(axis) - dead) / (1 - dead)) ** 1.35 * Math.sign(axis);
      const gas = pad.buttons[7]?.value ?? 0;
      const brake = pad.buttons[6]?.value ?? 0;
      const hand = pad.buttons[0]?.pressed ?? false;
      if (x !== 0 && input.steer === 0) input.steer = clamp(-x, -1, 1);
      input.throttle = Math.max(input.throttle, gas);
      input.brake = Math.max(input.brake, brake);
      input.handbrake ||= hand;
    }
    return input;
  }

  /** Strength 0..1. */
  rumble(strength: number, ms: number): void {
    const pad = this.pad();
    if (this.device !== 'gamepad' || !pad?.vibrationActuator) return;
    const now = performance.now();
    if (now < this.rumbleUntil && strength < 0.5) return;
    this.rumbleUntil = now + ms * 0.7;
    void pad.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: clamp(strength, 0, 1), weakMagnitude: clamp(strength * 0.7, 0, 1) }).catch(() => undefined);
  }

  private pad(): Gamepad | null {
    for (const p of navigator.getGamepads?.() ?? []) if (p?.connected && p.mapping === 'standard') return p;
    return null;
  }
}
