// What stands on the screen during a race: timing tower, laps, lights, speed,
// and the result.

import type { Race } from '../sim/race.ts';
import { clock, el } from './hud.ts';
import { Sheet } from './menu.ts';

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
  private readonly counter = el('div', 'counter');
  /** Colour of each car. */
  colors: string[];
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
    this.root.append(tower, this.times, this.gauge, this.lights, this.mode, this.note, this.counter);
    show(this.counter, false);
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

  /** Seconds until the race goes on. */
  count(left: number): void { set(this.counter, left > 0 ? String(Math.ceil(left)) : ''); show(this.counter, left > 0); }

  say(text: string, seconds = 1.6): void {
    set(this.note, text);
    this.note.classList.add('on');
    window.clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => this.note.classList.remove('on'), seconds * 1000);
  }
}

export class ResultPanel extends Sheet {
  constructor(parent: HTMLElement) { super(parent, 'result'); }

  /** `note`: one line on what the next race brings. */
  show(race: Race, me: number | null, choices: { label: string; run: () => void }[], note = ''): void {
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
    const row = el('nav', 'list');
    for (const [i, c] of choices.entries()) { const b = el('button', `entry${i === 0 ? ' big' : ''}`); b.dataset.row = ''; b.append(el('span', '', c.label)); b.onclick = c.run; row.append(b); }
    const place = me === null ? -1 : list.findIndex((e) => e.index === me);
    const title = me === null ? `${lead.racer.name} wins` : list[place]!.out !== null ? 'Out of the race' : place === 0 ? 'You win' : `You finish ${['', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'][place]}`;
    this.root.replaceChildren(el('h1', '', title), table, ...(note ? [el('p', 'next', note)] : []), row, this.foot);
    this.toggle(true);
  }
}
