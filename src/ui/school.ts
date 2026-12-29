// What a lesson looks like on the screen: one sentence with the keys in it, the
// keys to press, a bar that fills, and one line on what went wrong.

import type { Control } from '../sim/lessons.ts';
import { el } from './hud.ts';
import type { Hints } from './input.ts';

const KEYS: Record<Hints, Record<Control, string>> = {
  wasd: { gas: 'W', brake: 'S', left: 'A', right: 'D', hand: 'Space' },
  arrows: { gas: '↑', brake: '↓', left: '←', right: '→', hand: 'Space' },
  gamepad: { gas: 'RT', brake: 'LT', left: 'LS ←', right: 'LS →', hand: 'A' },
};
const NAMES: Record<Control, string> = { gas: 'throttle', brake: 'brake', left: 'left', right: 'right', hand: 'handbrake' };

/** Text with `{gas}` and the like turned into the keys of the player. */
export function withKeys(text: string, hints: Hints): (Node | string)[] {
  return text.split(/(\{\w+\})/).filter(Boolean).map((part) => {
    const control = /^\{(\w+)\}$/.exec(part)?.[1] as Control | undefined;
    return control ? el('kbd', '', KEYS[hints][control]) : part;
  });
}

/** Milliseconds a message stays. */
const MESSAGE = 2000;

export interface Board {
  /** Small line above: where we are. */
  title: string;
  text: string;
  keys: Control[];
  /** Keys to press at this moment. */
  now: Control[];
  lift: boolean;
  progress: number;
  message: string;
  /** Number of the message; a new one stays for its own two seconds. */
  said: number;
  mood: 'good' | 'bad' | '';
  steps: { done: number; of: number } | null;
  /** What Esc does here. */
  leave: string;
  /** Offered after many tries. */
  next: boolean;
}

export class SchoolBoard {
  readonly root = el('div', 'school');
  private readonly title = el('small');
  private readonly steps = el('div', 'steps');
  private readonly text = el('p');
  private readonly keys = el('div', 'keys');
  private readonly bar = el('i');
  private readonly message = el('div', 'message');
  private readonly leave = el('div', 'leave');
  private shown = '';
  /** A message stays for a moment, not until the next one. */
  private said = -1;
  private until = 0;
  private caps: { box: HTMLElement; control: Control }[] = [];

  private readonly next = el('button', 'next');

  /** `next`: the player leaves this lesson out. */
  constructor(parent: HTMLElement, next: () => void) {
    this.root.hidden = true;
    this.next.onclick = next;
    // Never focused: the space bar is the handbrake.
    this.next.tabIndex = -1;
    this.next.onmousedown = (e) => e.preventDefault();
    const card = el('div', 'card'), head = el('div', 'head'), body = el('div', 'body'), track = el('div', 'progress');
    head.append(this.title, this.steps);
    body.append(this.keys, this.text);
    track.append(this.bar);
    card.append(head, body, track);
    this.message.setAttribute('role', 'status');
    this.root.append(card, this.message, this.next, this.leave);
    parent.append(this.root);
  }

  hide(): void { this.root.hidden = true; }

  show(b: Board, hints: Hints): void {
    this.root.hidden = false;
    if (b.said !== this.said) { this.said = b.said; this.until = performance.now() + MESSAGE; }
    if (performance.now() > this.until) b.message = '';
    // Written only when something changes; the bar moves with every frame.
    const key = JSON.stringify([b.title, b.text, b.keys, b.message, b.mood, b.steps, b.lift, b.leave, b.next, hints]);
    if (key !== this.shown) {
      this.shown = key;
      this.title.textContent = b.title;
      this.text.replaceChildren(...withKeys(b.text, hints));
      this.message.replaceChildren(...withKeys(b.message, hints));
      this.message.className = `message ${b.mood}${b.message ? ' on' : ''}`;
      this.steps.replaceChildren(...Array.from({ length: b.steps?.of ?? 0 }, (_, i) => el('i', i < b.steps!.done ? 'done' : i === b.steps!.done ? 'here' : '')));
      this.next.hidden = !b.next;
      this.next.replaceChildren('Next lesson', el('kbd', '', hints === 'gamepad' ? 'View' : 'Enter'));
      this.caps = b.keys.map((control) => {
        const box = el('kbd', b.lift && control === 'gas' ? 'lift' : '', KEYS[hints][control]);
        if (hints === 'gamepad' || control === 'hand') box.classList.add('wide');
        box.append(el('span', '', b.lift && control === 'gas' ? 'let go' : NAMES[control]));
        return { box, control };
      });
      this.keys.replaceChildren(...this.caps.map((c) => c.box));
      this.leave.replaceChildren(el('kbd', '', hints === 'gamepad' ? 'Start' : 'Esc'), b.leave);
    }
    for (const c of this.caps) c.box.classList.toggle('now', b.now.includes(c.control));
    this.bar.style.transform = `scaleX(${b.progress.toFixed(3)})`;
    this.bar.classList.toggle('full', b.progress >= 1);
  }
}
