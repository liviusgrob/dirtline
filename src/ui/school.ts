// What a lesson looks like on the screen: how far one is, a few large words with
// one sentence, the keys on both sides of the car, and briefly what went wrong.

import type { Control } from '../sim/lessons.ts';
import { el } from './hud.ts';
import type { Hints } from './input.ts';

const KEYS: Record<Hints, Record<Control, string>> = {
  wasd: { gas: 'W', brake: 'S', left: 'A', right: 'D', hand: 'Space' },
  arrows: { gas: '↑', brake: '↓', left: '←', right: '→', hand: 'Space' },
  gamepad: { gas: 'RT', brake: 'LT', left: 'LS ←', right: 'LS →', hand: 'A' },
};
const NAMES: Record<Control, string> = { gas: 'Throttle', brake: 'Brake', left: 'Left', right: 'Right', hand: 'Handbrake' };
/** Which side of the car a key stands on, from the outside to the car. */
const SIDES: Control[][] = [['hand', 'brake', 'left'], ['right', 'gas']];

/** Milliseconds a message stays. */
const MESSAGE = 2000;

export interface Board {
  /** Top left: where we are. */
  place: string;
  title: string;
  text: string;
  keys: Control[];
  /** Keys to press at this moment. */
  now: Control[];
  /** The throttle should be let go now. */
  letGo: boolean;
  progress: number;
  message: string;
  /** Number of the message; a new one stays for its own two seconds. */
  said: number;
  mood: 'good' | 'bad' | '';
  steps: { done: number; of: number } | null;
  /** Gates of the lesson and how many are done. */
  gates: { done: number; of: number } | null;
  /** What Esc does here. */
  leave: string;
  /** Offered after many tries. */
  next: boolean;
}

export class SchoolBoard {
  readonly root = el('div', 'school');
  private readonly place = el('b');
  private readonly steps = el('div', 'steps');
  private readonly title = el('h2');
  private readonly text = el('p');
  private readonly message = el('div', 'message');
  private readonly gates = el('div', 'gates');
  private readonly sides = [el('div', 'side left'), el('div', 'side right')];
  private readonly leave = el('div', 'leave');
  private readonly next = el('button', 'next');
  private here: HTMLElement | null = null;
  private shown = '';
  private said = -1;
  private until = 0;
  private caps: { box: HTMLElement; name: HTMLElement; control: Control }[] = [];

  /** `next`: the player leaves this lesson out. */
  constructor(parent: HTMLElement, next: () => void) {
    this.root.hidden = true;
    this.next.onclick = next;
    // Never focused: the space bar is the handbrake.
    this.next.tabIndex = -1;
    this.next.onmousedown = (e) => e.preventDefault();
    const way = el('div', 'way'), task = el('div', 'task');
    way.append(this.place, this.steps);
    task.append(this.title, this.text, this.message, this.next);
    this.message.setAttribute('role', 'status');
    this.root.append(way, task, this.gates, ...this.sides, this.leave);
    parent.append(this.root);
  }

  hide(): void { this.root.hidden = true; }

  show(b: Board, hints: Hints): void {
    this.root.hidden = false;
    if (b.said !== this.said) { this.said = b.said; this.until = performance.now() + MESSAGE; }
    if (performance.now() > this.until) b.message = '';
    // Written only when something changes; the bar moves with every frame.
    const key = JSON.stringify([b.place, b.title, b.text, b.keys, b.message, b.mood, b.steps, b.gates, b.letGo, b.leave, b.next, hints]);
    if (key !== this.shown) {
      this.shown = key;
      this.place.textContent = b.place;
      this.title.textContent = b.title;
      this.text.textContent = b.text;
      this.message.textContent = b.message;
      this.message.className = `message ${b.mood}${b.message ? ' on' : ''}`;
      this.steps.replaceChildren(...Array.from({ length: b.steps?.of ?? 1 }, (_, i) => { const s = el('i', b.steps && i < b.steps.done ? 'done' : ''); s.append(el('u')); return s; }));
      this.here = b.steps ? (this.steps.children[b.steps.done]?.firstElementChild ?? null) as HTMLElement | null : this.steps.firstElementChild!.firstElementChild as HTMLElement;
      this.gates.replaceChildren(...Array.from({ length: b.gates?.of ?? 0 }, (_, i) => { const g = el('span', i < b.gates!.done ? 'done' : i === b.gates!.done ? 'now' : ''); g.append(el('b', '', String(i + 1))); return g; }));
      this.next.hidden = !b.next;
      this.next.replaceChildren('Next lesson', el('kbd', '', hints === 'gamepad' ? 'View' : 'Enter'));
      this.caps = [];
      this.sides.forEach((side, k) => side.replaceChildren(...SIDES[k]!.filter((c) => b.keys.includes(c)).map((control) => {
        const cell = el('div', 'cap'), box = el('kbd', '', KEYS[hints][control]), go = b.letGo && control === 'gas', name = el('span', '', go ? 'Let go' : NAMES[control]);
        cell.classList.toggle('off', go);
        cell.append(box, name);
        this.caps.push({ box: cell, name, control });
        return cell;
      })));
      this.leave.replaceChildren(el('b', '', hints === 'gamepad' ? 'Start' : 'Esc'), ` ${b.leave}`);
    }
    for (const c of this.caps) c.box.classList.toggle('now', b.now.includes(c.control));
    if (this.here) this.here.style.transform = `scaleX(${b.progress.toFixed(3)})`;
  }
}
