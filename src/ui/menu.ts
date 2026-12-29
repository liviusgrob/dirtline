// The menus: start screen, main menu, pause, end of the Rally School, and the
// settings that fold out from the right over any of them. Everything works with
// the mouse, the keyboard and a gamepad; the chosen entry is the focused one.

import { CARS, CAR_IDS, type CarId, type Livery } from '../cars/index.ts';
import { CREDITS } from '../credits.ts';
import { el } from './hud.ts';
import type { Hints } from './input.ts';

type Hint = [keys: string, pad: string, text: string];
const CHOOSE: Hint = ['↑ ↓', 'D-pad', 'Choose'];
const CONFIRM: Hint = ['Enter', 'A', 'Confirm'];

export interface Entry {
  label: string;
  run: () => void;
  /** One sentence about it, at the bottom left. */
  text?: string;
  big?: boolean;
  /** Only offered when this is true. */
  when?: () => boolean;
}

/** A menu over the picture. */
export class Sheet {
  readonly root: HTMLElement;
  /** What Esc or B does; nothing if left out. */
  onBack: (() => void) | null = null;
  protected readonly foot = el('div', 'hints');
  protected hints: Hint[] = [CHOOSE, CONFIRM];
  private device: Hints | null = null;
  private last: HTMLElement | null = null;

  constructor(parent: HTMLElement, cls: string) {
    this.root = el('div', `sheet ${cls}`);
    this.root.hidden = true;
    // The mouse and the keys move the same mark.
    this.root.addEventListener('mouseover', (e) => (e.target as HTMLElement).closest<HTMLElement>('[data-row]')?.focus({ preventScroll: true }));
    this.root.addEventListener('focusin', (e) => { const row = (e.target as HTMLElement).closest<HTMLElement>('[data-row]'); if (row) this.mark(row); });
    parent.append(this.root);
  }

  get open(): boolean { return !this.root.hidden; }

  toggle(on: boolean): void {
    this.root.hidden = !on;
    if (on) { this.refresh(); this.first()?.focus({ preventScroll: true }); } else if (this.root.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }

  /** Back from the settings: the mark returns to where it was. */
  resume(): void { this.refresh(); (this.last?.offsetParent ? this.last : this.first())?.focus({ preventScroll: true }); }

  protected rows(): HTMLElement[] { return [...this.root.querySelectorAll<HTMLElement>('[data-row]')].filter((r) => r.offsetParent !== null); }
  protected first(): HTMLElement | undefined { return this.rows()[0]; }
  protected refresh(): void {}
  protected mark(row: HTMLElement): void {
    if (this.last !== row) { this.last?.classList.remove('on'); this.last = row; }
    row.classList.add('on');
  }

  move(by: number): void {
    const all = this.rows();
    const at = all.indexOf(document.activeElement as HTMLElement);
    all[at < 0 ? 0 : (at + by + all.length) % all.length]?.focus();
  }

  /** Left and right. */
  side(_by: number): void {}
  /** Q and E, or the shoulder buttons. */
  tab(_by: number): void {}

  confirm(): void {
    const e = document.activeElement;
    if (e instanceof HTMLElement && this.root.contains(e)) e.click(); else this.move(0);
  }

  /** Names of the keys at the bottom, for what the player holds in their hands. */
  keys(device: Hints, force = false): void {
    if (device === this.device && !force) return;
    this.device = device;
    this.foot.replaceChildren(...this.hints.map(([keys, pad, text]) => { const s = el('span'); s.append(el('b', '', device === 'gamepad' ? pad : keys), ` ${text}`); return s; }));
  }

  protected setHints(list: Hint[]): void { if (JSON.stringify(list) === JSON.stringify(this.hints)) return; this.hints = list; if (this.device) this.keys(this.device, true); }
}

/** A sheet with a column of large entries and a sentence about the chosen one. */
export class ListSheet extends Sheet {
  protected readonly list = el('nav', 'list');
  protected readonly about = el('p', 'about');
  private readonly entries: { b: HTMLButtonElement; e: Entry }[] = [];

  constructor(parent: HTMLElement, cls: string, entries: Entry[]) {
    super(parent, cls);
    for (const e of entries) {
      const b = el('button', `entry${e.big ? ' big' : ''}`);
      b.dataset.row = '';
      b.append(el('span', '', e.label));
      b.onclick = e.run;
      this.entries.push({ b, e });
      this.list.append(b);
    }
  }

  protected override refresh(): void { for (const { b, e } of this.entries) b.hidden = e.when ? !e.when() : false; }

  protected override mark(row: HTMLElement): void {
    super.mark(row);
    const text = this.entries.find((x) => x.b === row)?.e.text;
    if (text !== undefined) this.about.textContent = text;
  }
}

/** The very first picture. */
export class StartScreen extends ListSheet {
  private readonly tip = el('p', 'tip', 'New here? Learn to drive in two minutes.');
  private readonly newcomer: () => boolean;

  constructor(parent: HTMLElement, laps: number, newcomer: () => boolean, go: { school: () => void; menu: () => void }) {
    super(parent, 'front', [
      { label: 'Start Rally School', run: go.school, big: true, when: newcomer },
      { label: 'Main menu', run: go.menu, when: newcomer },
      { label: 'Play', run: go.menu, big: true, when: () => !newcomer() },
    ]);
    this.newcomer = newcomer;
    const words = ['', 'One lap', 'Two laps', 'Three laps', 'Four laps', 'Five laps', 'Six laps'];
    this.root.append(el('h1', '', 'Dirtline'), el('p', 'claim', `Eight cars. ${words[laps]}. One joker.`), this.tip, this.list, this.foot);
  }

  protected override refresh(): void { super.refresh(); this.tip.hidden = !this.newcomer(); }
}

export interface Look { car: CarId; paint: number }

/** Main menu: what to do on the left, the car on the right. */
export class MainMenu extends ListSheet {
  private readonly look: Look;
  private readonly name = el('h2');
  private readonly paints = el('div', 'paints');
  private readonly changed: () => void;

  constructor(parent: HTMLElement, entries: Entry[], look: Look, changed: () => void, settings: () => void) {
    super(parent, 'main', entries);
    this.look = look;
    this.changed = changed;
    const set = el('button', 'chip');
    set.dataset.row = '';
    set.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 5h7M12 5h3M1 11h3M8 11h7"/><circle cx="10" cy="5" r="2"/><circle cx="6" cy="11" r="2"/></svg>Settings';
    set.onclick = settings;
    const arrow = (by: number, label: string): HTMLButtonElement => {
      const b = el('button', 'arrow', by < 0 ? '‹' : '›');
      b.setAttribute('aria-label', label);
      b.tabIndex = -1;
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = () => this.nextCar(by);
      return b;
    };
    const pick = el('div', 'pick'), row = el('div', 'model');
    row.append(arrow(-1, 'Previous car'), this.name, arrow(1, 'Next car'));
    this.paints.dataset.row = '';
    this.paints.tabIndex = 0;
    this.paints.setAttribute('role', 'radiogroup');
    this.paints.setAttribute('aria-label', 'Paint');
    // Enter on the paints takes the next one.
    this.paints.onclick = (e) => { if (e.target === this.paints) this.nextPaint(1); };
    pick.append(row, this.paints);
    this.root.append(el('div', 'brand', 'Dirtline'), this.list, this.about, this.foot, pick, set);
    this.show();
  }

  override side(by: number): void { if (document.activeElement === this.paints) this.nextPaint(by); else this.nextCar(by); }

  protected override mark(row: HTMLElement): void {
    super.mark(row);
    this.setHints([CHOOSE, ['← →', 'D-pad ← →', row === this.paints ? 'Change paint' : 'Change car'], CONFIRM]);
    if (row === this.paints) this.about.textContent = 'Pick the paint and the number you race with.';
    else if (row.classList.contains('chip')) this.about.textContent = 'Driving, picture, controls and the Rally School.';
  }

  private nextCar(by: number): void {
    this.look.car = CAR_IDS[(CAR_IDS.indexOf(this.look.car) + by + CAR_IDS.length) % CAR_IDS.length]!;
    this.look.paint %= CARS[this.look.car].liveries.length;
    this.show();
    this.changed();
  }

  private nextPaint(by: number): void {
    const n = CARS[this.look.car].liveries.length;
    this.paint((this.look.paint + by + n) % n);
  }

  private paint(i: number): void { if (i === this.look.paint) return; this.look.paint = i; this.show(); this.changed(); }

  private show(): void {
    const spec = CARS[this.look.car];
    this.name.textContent = spec.name;
    this.paints.replaceChildren(...spec.liveries.map((l: Livery, i) => {
      const b = el('button', `paint${i === this.look.paint ? ' chosen' : ''}`);
      b.append(el('b', '', String(l.number)));
      b.style.setProperty('--base', l.base);
      b.style.setProperty('--second', l.second);
      b.style.color = dark(l.base) ? '#f6f2e8' : '#0b171c';
      b.tabIndex = -1;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(i === this.look.paint));
      b.setAttribute('aria-label', `Number ${l.number}`);
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = () => this.paint(i);
      return b;
    }));
  }
}

const dark = (hex: string): boolean => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]; return r * 0.3 + g * 0.59 + b * 0.11 < 130; };

export class PauseMenu extends ListSheet {
  private readonly title = el('h1');
  private readonly state = el('p', 'state');
  private readonly now: () => { title: string; state: string };

  constructor(parent: HTMLElement, entries: Entry[], now: () => { title: string; state: string }) {
    super(parent, 'paused', entries);
    this.now = now;
    this.hints = [CHOOSE, CONFIRM, ['Esc', 'B', 'Continue']];
    this.root.append(this.title, this.state, this.list, this.about, this.foot);
  }

  protected override refresh(): void { super.refresh(); const { title, state } = this.now(); this.title.textContent = title; this.state.textContent = state; }
}

/** The last picture of the Rally School. */
export class DoneSheet extends ListSheet {
  private readonly state = el('p', 'state');
  constructor(parent: HTMLElement, go: { race: () => void; menu: () => void }) {
    super(parent, 'front graduated', [{ label: 'Race now', run: go.race, big: true }, { label: 'Main menu', run: go.menu }]);
    this.root.append(el('h1', '', 'You can\ndrive'), el('p', 'claim', 'Rally School complete.'), this.state, this.list, this.foot);
  }
  show(text: string): void { this.state.textContent = text; this.toggle(true); }
}

// ---- Settings.

export type Setting = { title: string; text: string | (() => string) } & (
  | { options: string[]; get: () => number; set: (i: number) => void; /** A button that appears while something waits for it. */ more?: { label: string; when: () => boolean; run: () => void } }
  | { button: string; run: () => void });
export interface Tab { name: string; rows?: Setting[]; build?: () => HTMLElement }

export class Settings extends Sheet {
  private readonly tabs: Tab[];
  private readonly bar = el('div', 'tabs');
  private readonly page = el('div', 'page');
  private readonly closed: () => void;
  private readonly key = el('kbd', '', 'Esc');
  private at = 0;

  constructor(parent: HTMLElement, tabs: Tab[], closed: () => void) {
    super(parent, 'settings');
    this.tabs = tabs;
    this.closed = closed;
    this.onBack = () => this.close();
    this.hints = [CHOOSE, ['← →', '← →', 'Change'], ['Q E', 'LB RB', 'Tab'], ['Esc', 'B', 'Close']];
    const panel = el('section', 'panel'), head = el('header'), shut = el('button', 'close');
    shut.append('Close', this.key);
    shut.tabIndex = -1;
    shut.onclick = () => this.close();
    head.append(el('h1', '', 'Settings'), shut);
    this.bar.setAttribute('role', 'tablist');
    tabs.forEach((t, i) => { const b = el('button', '', t.name); b.tabIndex = -1; b.setAttribute('role', 'tab'); b.onclick = () => this.turn(i); this.bar.append(b); });
    panel.append(head, this.bar, this.page, this.foot);
    this.root.append(panel);
    // A click beside the panel closes it.
    this.root.addEventListener('mousedown', (e) => { if (e.target === this.root) this.close(); });
  }

  override keys(device: Hints, force = false): void { super.keys(device, force); const key = device === 'gamepad' ? 'B' : 'Esc'; if (this.key.textContent !== key) this.key.textContent = key; }

  override toggle(on: boolean): void { if (on) this.turn(0, false); super.toggle(on); }

  /** A page behind a row; `null` goes back to the tab. */
  leaf(page: HTMLElement | null): void {
    if (page) { this.page.replaceChildren(page); this.page.scrollTop = 0; } else this.draw();
    this.onBack = page ? () => this.leaf(null) : () => this.close();
    this.first()?.focus({ preventScroll: true });
  }

  close(): void { if (!this.open) return; this.toggle(false); this.closed(); }

  override tab(by: number): void { this.turn((this.at + by + this.tabs.length) % this.tabs.length); }

  override side(by: number): void {
    const row = document.activeElement as HTMLElement | null;
    const s = this.tabs[this.at]!.rows?.[Number(row?.dataset.row)];
    if (!s || !('options' in s)) return;
    const to = s.get() + by;
    if (to >= 0 && to < s.options.length) this.choose(s, to);
  }

  override confirm(): void {
    const row = document.activeElement as HTMLElement | null;
    const s = this.tabs[this.at]!.rows?.[Number(row?.dataset.row)];
    if (s && 'options' in s && row?.contains(document.activeElement)) { if (s.more?.when()) s.more.run(); else this.choose(s, (s.get() + 1) % s.options.length); } else super.confirm();
  }

  private choose(s: Extract<Setting, { options: string[] }>, i: number): void { s.set(i); this.draw(); }

  private turn(i: number, focus = true): void {
    this.at = i;
    this.onBack = () => this.close();
    [...this.bar.children].forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-selected', String(k === i)); });
    this.page.scrollTop = 0;
    this.draw();
    if (focus) this.first()?.focus({ preventScroll: true });
  }

  private draw(): void {
    const { rows, build } = this.tabs[this.at]!;
    const had = this.page.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.row : undefined;
    this.page.replaceChildren(...(rows ?? []).map((s, i) => this.row(s, i)), ...(build ? [build()] : []));
    if (had !== undefined) this.page.querySelector<HTMLElement>(`[data-row="${had}"]`)?.focus({ preventScroll: true });
  }

  private row(s: Setting, i: number): HTMLElement {
    const box = el('div', 'setting'), words = el('div', 'words');
    words.append(el('b', '', s.title), el('p', '', typeof s.text === 'string' ? s.text : s.text()));
    box.append(words);
    if ('button' in s) {
      const b = el('button', 'do', s.button);
      b.dataset.row = String(i);
      b.onclick = s.run;
      box.append(b);
      return box;
    }
    box.dataset.row = String(i);
    box.tabIndex = 0;
    const group = el('div', 'options');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', s.title);
    s.options.forEach((o, k) => {
      const b = el('button', k === s.get() ? 'chosen' : '', o);
      b.tabIndex = -1;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(k === s.get()));
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = (e) => { e.stopPropagation(); box.focus({ preventScroll: true }); this.choose(s, k); };
      group.append(b);
    });
    box.append(group);
    if (s.more?.when()) { const b = el('button', 'do', s.more.label); b.tabIndex = -1; b.onclick = (e) => { e.stopPropagation(); s.more!.run(); }; box.append(b); }
    return box;
  }
}

/** Keys for the keyboard and the gamepad next to each other. */
export function controlsTable(): HTMLElement {
  const table = el('table', 'keys');
  const line = (tag: 'th' | 'td', what: string, keyboard: string[], pad: string[]): void => {
    const tr = el('tr'), a = el(tag), b = el(tag);
    const caps = (cell: HTMLElement, list: string[]): void => { if (tag === 'th') cell.textContent = list[0]!; else for (const k of list) cell.append(el('kbd', '', k), ' '); };
    caps(a, keyboard);
    caps(b, pad);
    tr.append(el(tag, '', what), a, b);
    table.append(tr);
  };
  line('th', '', ['Keyboard'], ['Controller']);
  line('td', 'Throttle', ['W', '↑'], ['RT']);
  line('td', 'Brake, reverse', ['S', '↓'], ['LT']);
  line('td', 'Steer', ['A', 'D', '←', '→'], ['Left stick']);
  line('td', 'Handbrake', ['Space'], ['A']);
  line('td', 'Camera', ['C'], ['Y']);
  line('td', 'Back on the road', ['R'], ['B']);
  line('td', 'Pause', ['Esc'], ['Start']);
  line('td', 'Ghost', ['G'], []);
  line('td', 'Autopilot', ['P'], ['View']);
  line('td', 'Frame rate', ['F'], []);
  line('td', 'Driving values', ['T'], []);
  table.dataset.row = '';
  table.tabIndex = 0;
  return table;
}

const TERMS: Record<string, string> = { CC0: 'https://creativecommons.org/publicdomain/zero/1.0/', 'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/', 'OFL 1.1': 'https://openfontlicense.org' };

export function credits(back: () => void): HTMLElement {
  const box = el('div', 'credits');
  const link = (text: string, url: string): HTMLAnchorElement => { const a = el('a', '', text); a.href = url; a.target = '_blank'; a.rel = 'noreferrer'; a.dataset.row = ''; return a; };
  for (const c of CREDITS) {
    const p = el('p');
    const terms = link(c.license, TERMS[c.license]!);
    delete terms.dataset.row;
    p.append(link(c.title, c.url), el('br'), `${c.author}, `, terms, ...(c.changes ? [el('small', '', c.changes)] : []));
    box.append(p);
  }
  const last = el('p');
  last.append(link('Licences of the software and fonts', `${import.meta.env.BASE_URL}licenses.txt`));
  const b = el('button', 'do', 'Back');
  b.dataset.row = '';
  b.onclick = back;
  box.append(last);
  box.prepend(b);
  return box;
}

/** A slanted panel that passes over the picture while the scene behind it changes. */
export class Curtain {
  private readonly root = el('div', 'curtain');
  private readonly word = el('b');
  private readonly line = el('span');
  private time = -1;
  private hold = HOLD;
  private middle: (() => void) | null = null;
  private shut = false;
  constructor(parent: HTMLElement) { const words = el('div'); words.append(this.line, this.word); this.root.append(el('i'), words); this.root.hidden = true; parent.append(this.root); }

  /** While true nothing answers to the keys. */
  get closing(): boolean { return this.middle !== null; }
  /** Nothing of the scene can be seen. */
  get covered(): boolean { return this.time >= IN && this.time < IN + this.hold; }

  /** `middle` runs when the picture is covered. */
  pass(middle: () => void, word = '', line = ''): void {
    if (this.middle) return;
    this.middle = middle;
    this.shut = false;
    this.time = 0;
    this.hold = word ? READ : HOLD;
    this.word.textContent = word;
    this.line.textContent = line;
    this.root.hidden = false;
    this.place();
  }

  /** With the time of the game, not of the clock: a slow change does not eat the way out. */
  frame(ms: number): void {
    if (this.time < 0) return;
    this.time += Math.min(ms, 40);
    // One picture later: the panel has to be on the screen before the slow work begins.
    if (this.middle && this.time >= IN && !this.shut) { this.shut = true; this.time = IN; } else if (this.middle && this.time >= IN) { const run = this.middle; this.middle = null; this.place(); run(); }
    if (this.time >= IN + this.hold + OUT) { this.time = -1; this.root.hidden = true; return; }
    this.place();
  }

  private place(): void {
    const ease = (t: number): number => t * t * (3 - 2 * t);
    const x = this.time < IN ? -130 + 130 * ease(this.time / IN) : 130 * ease(Math.max(0, (this.time - IN - this.hold) / OUT));
    this.root.style.setProperty('--x', `${x.toFixed(2)}%`);
  }
}
/** Milliseconds; `READ` when there are words on it. */
const IN = 260, HOLD = 160, READ = 900, OUT = 320;
