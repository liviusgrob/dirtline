// Overlays: run timer, speed, hints, pause, F statistics, T tuning menu.

import { TUNING_ENTRIES, defaultTuning, type Tuning, type TuningKey } from '../sim/tuning.ts';
import { CREDITS } from '../credits.ts';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

export const clock = (t: number | null): string => (t === null ? '–' : `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`);

export interface HudState {
  speed: number;
  gear: number;
  rpm: number;
  maxRpm: number;
  time: number;
  running: boolean;
  last: number | null;
  best: number | null;
  auto: boolean;
  camera: string;
}

export class Hud {
  readonly root = el('div', 'hud');
  private readonly time = el('div', 'time');
  private readonly laps = el('div', 'laps');
  private readonly speed = el('span', 'kmh');
  private readonly gear = el('span', 'gear');
  private readonly revs = el('i');
  private readonly mode = el('div', 'mode');
  private readonly hint = el('div', 'hint');
  private readonly note = el('div', 'note');
  private noteTimer = 0;

  constructor(parent: HTMLElement) {
    const bug = el('div', 'bug');
    bug.append(el('b', '', 'DIRTLINE'), this.time, this.laps);
    const gauge = el('div', 'gauge');
    const bar = el('div', 'revs');
    bar.append(this.revs);
    const row = el('div', 'row');
    row.append(this.gear, this.speed, el('small', '', 'km/h'));
    gauge.append(row, bar);
    this.hint.innerHTML = '<kbd>W A S D</kbd> drive <kbd>Space</kbd> handbrake <kbd>C</kbd> camera <kbd>R</kbd> reset <kbd>P</kbd> autopilot <kbd>Esc</kbd> pause';
    this.root.append(bug, gauge, this.mode, this.hint, this.note);
    parent.append(this.root);
  }

  update(s: HudState): void {
    // Writing the same text again would still cost a new layout.
    const set = (e: HTMLElement, text: string): void => { if (e.textContent !== text) e.textContent = text; };
    set(this.time, clock(s.running ? s.time : (s.last ?? 0)));
    this.time.classList.toggle('live', s.running);
    set(this.laps, s.best === null ? '' : `BEST ${clock(s.best)}`);
    set(this.speed, String(Math.round(Math.abs(s.speed) * 3.6)));
    set(this.gear, s.gear < 0 ? 'R' : String(s.gear));
    this.revs.style.transform = `scaleX(${Math.min(1, s.rpm / s.maxRpm).toFixed(3)})`;
    this.revs.classList.toggle('red', s.rpm > s.maxRpm * 0.93);
    set(this.mode, s.auto ? 'AUTOPILOT · press P to drive' : '');
  }

  hideHint(): void {
    this.hint.classList.add('gone');
  }

  say(text: string): void {
    this.note.textContent = text;
    this.note.classList.add('on');
    window.clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => this.note.classList.remove('on'), 1600);
  }
}

/** Key F: the numbers Livius sends back after testing. */
export class Stats {
  private readonly box = el('pre', 'stats');
  private readonly frames: number[] = [];
  shown = false;
  private last = 0;
  private readonly info: () => string;

  constructor(parent: HTMLElement, info: () => string) {
    this.info = info;
    this.box.hidden = true;
    parent.append(this.box);
  }

  toggle(): void {
    this.shown = !this.shown;
    this.box.hidden = !this.shown;
    this.frames.length = 0;
  }

  /** Forget frames that belong to a pause or a quality change. */
  restart(): void {
    this.frames.length = 0;
  }

  frame(ms: number, now: number): void {
    this.frames.push(ms);
    // Ten seconds at 60 fps.
    if (this.frames.length > 600) this.frames.shift();
    if (!this.shown || now - this.last < 500 || this.frames.length < 5) return;
    this.last = now;
    const sum = this.frames.reduce((a, b) => a + b, 0);
    const sorted = [...this.frames].sort((a, b) => b - a);
    const slow = sorted[Math.max(0, Math.ceil(sorted.length * 0.01) - 1)]!;
    this.box.textContent = [
      `average  ${(1000 / (sum / this.frames.length)).toFixed(1)} fps  (last ${(sum / 1000).toFixed(0)} s)`,
      `slowest  ${sorted[0]!.toFixed(1)} ms   1% low ${(1000 / slow).toFixed(0)} fps`,
      this.info(),
    ].join('\n');
  }
}

/** Key T: every driving value, live. */
export class TuningMenu {
  open = false;
  private readonly panel = el('div', 'tuning');
  private readonly tuning: Tuning;
  private readonly rows = new Map<TuningKey, () => void>();
  private readonly changed: () => void;

  constructor(parent: HTMLElement, tuning: Tuning, changed: () => void, say: (t: string) => void) {
    this.tuning = tuning;
    this.changed = changed;
    this.panel.hidden = true;
    const head = el('header');
    const copy = el('button', '', 'Copy values');
    const save = el('button', '', 'Save file');
    const reset = el('button', '', 'Reset all');
    copy.onclick = () => { void navigator.clipboard.writeText(this.export()).then(() => say('Values copied'), () => say('Copy blocked, use Save file')); };
    save.onclick = () => {
      const a = el('a');
      a.href = URL.createObjectURL(new Blob([this.export()], { type: 'application/json' }));
      a.download = 'dirtline-tuning.json';
      a.click();
      URL.revokeObjectURL(a.href);
    };
    reset.onclick = () => { Object.assign(this.tuning, defaultTuning()); this.refresh(); this.changed(); say('Defaults restored'); };
    head.append(el('h2', '', 'Tuning'), copy, save, reset);
    this.panel.append(head);
    const defaults = defaultTuning();
    let group = '';
    for (const e of TUNING_ENTRIES) {
      if (e.group !== group) { group = e.group; this.panel.append(el('h3', '', group)); }
      const label = el('label');
      const slider = el('input');
      Object.assign(slider, { type: 'range', min: String(e.min), max: String(e.max), step: String(e.step) });
      const out = el('output');
      const digits = e.step >= 1 ? 0 : e.step >= 0.1 ? 1 : e.step >= 0.01 ? 2 : 3;
      const show = (): void => {
        slider.value = String(this.tuning[e.key]);
        out.textContent = `${this.tuning[e.key].toFixed(digits)} ${e.unit}`;
        label.classList.toggle('changed', Math.abs(this.tuning[e.key] - defaults[e.key]) > e.step / 2);
      };
      slider.oninput = () => { this.tuning[e.key] = Number(slider.value); show(); this.changed(); };
      // Double click on the name: back to the default of this value.
      label.ondblclick = () => { this.tuning[e.key] = defaults[e.key]; show(); this.changed(); };
      label.append(el('span', '', e.label), slider, out);
      this.panel.append(label);
      this.rows.set(e.key, show);
      show();
    }
    parent.append(this.panel);
  }

  toggle(): void {
    this.open = !this.open;
    this.panel.hidden = !this.open;
    if (!this.open && document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  refresh(): void {
    for (const show of this.rows.values()) show();
  }

  private export(): string {
    return JSON.stringify(this.tuning, null, 2);
  }
}

export interface PauseChoice { label: string; run: () => void; state?: () => string }

export class PauseMenu {
  open = false;
  private readonly panel = el('div', 'pause');
  private readonly buttons: { b: HTMLButtonElement; c: PauseChoice }[] = [];

  constructor(parent: HTMLElement, choices: PauseChoice[]) {
    this.panel.hidden = true;
    this.panel.append(el('h1', '', 'DIRTLINE'));
    for (const c of choices) {
      const b = el('button');
      b.onclick = () => { c.run(); this.refresh(); };
      this.buttons.push({ b, c });
      this.panel.append(b);
    }
    const more = el('details');
    more.append(el('summary', '', 'Credits'));
    for (const c of CREDITS) {
      const p = el('p');
      const a = el('a', '', c.title);
      a.href = c.url;
      a.target = '_blank';
      a.rel = 'noreferrer';
      p.append(a, ` – ${c.author}, ${c.license}${c.changes ? `. ${c.changes}` : ''}`);
      more.append(p);
    }
    this.panel.append(more);
    this.refresh();
    parent.append(this.panel);
  }

  toggle(on = !this.open): void {
    this.open = on;
    this.panel.hidden = !on;
    if (on) { this.refresh(); this.buttons[0]!.b.focus(); }
  }

  private refresh(): void {
    for (const { b, c } of this.buttons) b.textContent = c.state ? `${c.label}: ${c.state()}` : c.label;
  }
}
