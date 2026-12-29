// What stands on the screen during a race: timing tower, laps, lights, speed,
// the result, and the start menu over a race that is already running.

import { CARS, CAR_IDS, type CarId } from '../cars/index.ts';
import type { Race } from '../sim/race.ts';
import { HELPS, type Help } from '../profile.ts';
import { clock, el } from './hud.ts';

const set = (e: HTMLElement, text: string): void => { if (e.textContent !== text) e.textContent = text; };
const show = (e: HTMLElement, on: boolean): void => { if (e.hidden === on) e.hidden = !on; };

export interface GaugeState { speed: number; gear: number; rpm: number; maxRpm: number }

interface Row { box: HTMLElement; place: HTMLElement; bar: HTMLElement; name: HTMLElement; gap: HTMLElement; joker: HTMLElement }

export class RaceHud {
  readonly root = el('div', 'hud');
  private readonly head = el('div', 'laps');
  private readonly tower = el('div', 'tower');
  private readonly rows: Row[] = [];
  private readonly times = el('div', 'times');
  private readonly now = el('b');
  private readonly best = el('span');
  private readonly record = el('span');
  private readonly gauge = el('div', 'gauge');
  private readonly speed = el('span', 'kmh');
  private readonly gear = el('span', 'gear');
  private readonly revs = el('i');
  private readonly lights = el('div', 'lights');
  private readonly mode = el('div', 'mode');
  private readonly note = el('div', 'note');
  private readonly colors: string[];
  private noteTimer = 0;
  private stale = 0;

  constructor(parent: HTMLElement, colors: string[]) {
    this.colors = colors;
    const { tower } = this;
    tower.append(this.head);
    for (let i = 0; i < colors.length; i++) {
      const row: Row = { box: el('div', 'row'), place: el('span', 'place'), bar: el('i'), name: el('b'), gap: el('span', 'gap'), joker: el('em', '', 'J') };
      row.box.append(row.place, row.bar, row.name, row.gap, row.joker);
      this.rows.push(row);
      tower.append(row.box);
    }
    this.times.append(this.now, this.best, this.record);
    const line = el('div', 'line');
    line.append(this.gear, this.speed, el('small', '', 'km/h'));
    const bar = el('div', 'revs');
    bar.append(this.revs);
    this.gauge.append(line, bar);
    for (let i = 0; i < 3; i++) this.lights.append(el('i'));
    this.root.append(tower, this.times, this.gauge, this.lights, this.mode, this.note);
    parent.append(this.root);
  }

  update(race: Race, me: number, gauge: GaugeState | null, record: number | null, mode: string, dt: number): void {
    const order = race.result();
    const lead = order[0]!;
    [...this.lights.children].forEach((l, i) => l.classList.toggle('on', race.phase === 'grid' && i < race.lights));
    this.lights.classList.toggle('go', race.phase !== 'grid');
    show(this.lights, race.time < 1.4 && !race.free);
    show(this.tower, !race.free);
    set(this.mode, mode);
    // The tower is written four times a second, like on television.
    this.stale -= dt;
    if (this.stale <= 0) {
      this.stale = 0.25;
      set(this.head, race.phase === 'grid' ? `${race.laps} LAP${race.laps > 1 ? 'S' : ''}` : lead.finished !== null ? 'FINISH' : lead.lap >= race.laps && race.laps > 1 ? 'FINAL LAP' : `LAP ${Math.max(1, lead.lap)}/${race.laps}`);
      order.forEach((e, i) => {
        const r = this.rows[i]!;
        show(r.box, !e.absent);
        set(r.place, e.out === null ? String(i + 1) : '');
        set(r.name, e.racer.short);
        set(r.gap, e.out !== null ? 'OUT' : race.phase === 'grid' || race.time < 4 ? '' : i === 0 ? 'Leader' : `+${race.gap(e, lead).toFixed(1)}`);
        const color = this.colors[e.index]!;
        if (r.bar.style.background !== color) r.bar.style.background = color;
        r.box.classList.toggle('me', e.index === me);
        r.box.classList.toggle('out', e.out !== null);
        r.joker.classList.toggle('done', e.jokerLap !== null);
      });
    }
    show(this.times, gauge !== null && !race.free);
    show(this.gauge, gauge !== null);
    if (!gauge) return;
    const e = race.entries[me]!;
    set(this.now, clock(e.finished !== null || e.lap === 0 ? (e.laps[e.laps.length - 1] ?? 0) : race.time - e.lapStart));
    set(this.best, `BEST ${clock(e.best)}`);
    set(this.record, `RECORD ${clock(record)}`);
    set(this.speed, String(Math.round(Math.abs(gauge.speed) * 3.6)));
    set(this.gear, gauge.gear < 0 ? 'R' : String(gauge.gear));
    this.revs.style.transform = `scaleX(${Math.min(1, gauge.rpm / gauge.maxRpm).toFixed(3)})`;
    this.revs.classList.toggle('red', gauge.rpm > gauge.maxRpm * 0.93);
  }

  say(text: string, seconds = 1.6): void {
    set(this.note, text);
    this.note.classList.add('on');
    window.clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => this.note.classList.remove('on'), seconds * 1000);
  }
}

/** Moves the focus through the buttons of a menu; there is no need for a mouse. */
export function walk(panel: HTMLElement, by: number): void {
  const all = [...panel.querySelectorAll<HTMLElement>('button, summary')].filter((b) => b.offsetParent !== null);
  const at = all.indexOf(document.activeElement as HTMLElement);
  all[(at + by + all.length) % all.length]?.focus();
}

export const HELP_LABEL: Record<Help, string> = { auto: 'Auto', full: 'Full', light: 'Light', off: 'Off' };
export const nextHelp = (h: Help): Help => HELPS[(HELPS.indexOf(h) + 1) % HELPS.length]!;

export interface StartChoices { race: () => void; watch: () => void; school: () => void; help: () => Help; helped: (h: Help) => void; car: CarId; chosen: (c: CarId) => void }

export class StartMenu {
  readonly panel = el('div', 'start');
  private readonly help = el('button', 'quiet');
  private readonly model = el('button', 'quiet');
  private readonly first = el('button', 'main', 'Race');
  private readonly choices: StartChoices;
  car: CarId;

  constructor(parent: HTMLElement, laps: number, choices: StartChoices) {
    this.choices = choices;
    this.car = choices.car;
    this.first.onclick = choices.race;
    const look = el('button', '', 'Watch'), learn = el('button', '', 'How to drive');
    look.onclick = choices.watch;
    learn.onclick = choices.school;
    this.model.onclick = () => { this.car = CAR_IDS[(CAR_IDS.indexOf(this.car) + 1) % CAR_IDS.length]!; choices.chosen(this.car); this.label(); };
    this.help.onclick = () => { choices.helped(nextHelp(choices.help())); this.label(); };
    const row = el('div', 'choices');
    row.append(this.first, look, learn, this.model, this.help);
    this.panel.append(el('h1', '', 'DIRTLINE'), el('p', '', `Rallycross at Lindenhof, eight drivers, ${laps} laps, one joker lap`), row);
    this.label();
    parent.append(this.panel);
  }

  private label(): void { this.help.textContent = `Driving help: ${HELP_LABEL[this.choices.help()]}`; this.model.textContent = `Car: ${CARS[this.car].name}`; }

  toggle(on: boolean): void {
    this.panel.hidden = !on;
    if (on) { this.label(); this.first.focus(); }
  }
}

export class ResultPanel {
  readonly panel = el('div', 'pause result');
  constructor(parent: HTMLElement) { this.panel.hidden = true; parent.append(this.panel); }

  /** `note`: one line on what the next race brings. */
  open(race: Race, me: number | null, choices: { label: string; run: () => void }[], note = ''): void {
    const list = race.result().filter((e) => !e.absent);
    const lead = list[0]!;
    const table = el('table');
    const line = (tag: 'th' | 'td', cells: string[], cls = ''): void => { const tr = el('tr', cls); for (const c of cells) tr.append(el(tag, '', c)); table.append(tr); };
    line('th', ['', 'Driver', 'Time', 'Best lap', 'Joker']);
    list.forEach((e, i) => line('td', [
      e.out === null ? String(i + 1) : '–', e.racer.name,
      e.out !== null ? `Out, ${e.out.toLowerCase()}` : e.finished === null ? 'Still driving' : i === 0 ? clock(e.finished) : `+${(e.finished - lead.finished!).toFixed(2)}`,
      e.best === null ? '–' : e.best.toFixed(2), e.jokerLap === null ? (e.penalty ? `none, +${e.penalty} s` : '–') : `lap ${e.jokerLap}`,
    ], e.index === me ? 'me' : ''));
    const row = el('div');
    for (const c of choices) { const b = el('button', '', c.label); b.onclick = c.run; row.append(b); }
    const place = me === null ? -1 : list.findIndex((e) => e.index === me);
    const title = me === null ? `${lead.racer.name} wins` : list[place]!.out !== null ? 'Out of the race' : place === 0 ? 'You win' : `You finish ${['', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'][place]}`;
    this.panel.replaceChildren(el('h1', '', title), table, ...(note ? [el('p', 'next', note)] : []), row);
    this.panel.hidden = false;
    row.querySelector('button')?.focus();
  }

  close(): void { this.panel.hidden = true; }
}
