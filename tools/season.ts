// Simulated newcomers drive race after race, and the driver rating follows them:
//   npm run sim:season [-- --people 16 --races 8 --who beginner --help auto|0..4 --hold 0.2]
// Goal of block 1: third to fifth in the first race, a win after a few.
import os from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import type { AidLevel } from '../src/sim/aids.ts';
import { circuitItems, obstaclesFrom } from '../src/sim/layout.ts';
import { BEGINNER, CASUAL, Novice } from '../src/sim/novice.ts';
import { Race } from '../src/sim/race.ts';
import { makeRng } from '../src/sim/rng.ts';
import { initPhysics } from '../src/sim/sim.ts';
import { FIRST, helpFor, outcomeOf, rate, strengthFor } from '../src/sim/skill.ts';
import { RALLYCROSS, Track } from '../src/sim/track.ts';

interface Setup { races: number; who: string; help: string; hold: number }
interface Row { race: number; place: number; skill: number; help: AidLevel; offs: number; spins: number; best: number; field: number; rescues: number; out: boolean }
const arg = (name: string, fallback: string): string => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1]! : fallback; };

if (isMainThread) {
  const people = Number(arg('people', '16'));
  const setup: Setup = { races: Number(arg('races', '8')), who: arg('who', 'beginner'), help: arg('help', 'auto'), hold: Number(arg('hold', '-1')) };
  const jobs = Array.from({ length: people }, (_, i) => i + 1);
  const all: Row[][] = [];
  await Promise.all(Array.from({ length: Math.min(os.cpus().length, people) }, () => new Promise<void>((done, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: setup });
    const next = (): void => { const j = jobs.shift(); if (j) w.postMessage(j); else { void w.terminate(); done(); } };
    w.on('message', (rows: Row[] | 'ready') => { if (rows !== 'ready') all.push(rows); next(); });
    w.on('error', fail);
  })));
  const mean = (rows: Row[], f: (r: Row) => number): string => (rows.reduce((a, r) => a + f(r), 0) / rows.length).toFixed(1);
  console.log(`${people} people (${setup.who}), help ${setup.help}`);
  console.table(Array.from({ length: setup.races }, (_, i) => {
    const rows = all.map((a) => a[i]!);
    const places = Array.from({ length: 8 }, (_, p) => rows.filter((r) => r.place === p + 1).length);
    return { race: i + 1, 'how often 1st to 8th': places.join(' '), 'mean place': mean(rows, (r) => r.place), rating: mean(rows, (r) => r.skill), help: mean(rows, (r) => r.help), offs: mean(rows, (r) => r.offs), spins: mean(rows, (r) => r.spins), 'put back': mean(rows, (r) => r.rescues), 'best lap': mean(rows, (r) => r.best), 'field best lap': mean(rows, (r) => r.field), out: rows.filter((r) => r.out).length };
  }));
  const first = all.map((a) => a.findIndex((r) => r.place === 1) + 1).sort((a, b) => (a || 99) - (b || 99));
  console.log(`first race 3rd to 5th: ${all.filter((a) => a[0]!.place >= 3 && a[0]!.place <= 5).length} of ${people}; first win in race ${first.map((f) => f || '–').join(' ')}`);
} else {
  const { races, who, help, hold } = workerData as Setup;
  await initPhysics();
  const track = new Track(RALLYCROSS);
  const obstacles = obstaclesFrom(circuitItems(track), [], track);
  parentPort!.on('message', (person: number) => {
    const rows: Row[] = [];
    let skill = FIRST, level: AidLevel | null = null;
    for (let n = 0; n < races; n++) {
      level = help === 'auto' ? helpFor(skill, level) : Number(help) as AidLevel;
      const race = new Race({ track, seed: person * 100 + n, player: 0, obstacles, strength: hold < 0 ? strengthFor(skill) : hold, help: level, slot: n === 0 ? 5 : undefined, assists: { steering: true, stability: true } });
      const novice = new Novice(track, race.sim.tuning, makeRng(person * 7717 + n * 31), who === 'casual' ? CASUAL : BEGINNER);
      const me = race.entries[0]!;
      while (me.finished === null && me.out === null && race.time < 600) {
        novice.joker = me.jokerLap === null && me.lap >= 2;
        const own = novice.drive(race.sim.cars[0]!, me.at, race.time > 0 ? race.entries.slice(1) : []);
        race.step(own);
        if (Math.max(race.judge.offFor, race.judge.stuckFor, race.judge.turnedFor) > 3) race.recover(0);
      }
      const o = outcomeOf(race)!;
      const field = race.entries.filter((e) => e.index !== 0 && e.best !== null).map((e) => e.best!).sort((a, b) => a - b);
      rows.push({ race: n + 1, place: o.place, skill, help: level, offs: o.offs, spins: o.spins, best: o.best ?? 99, field: field[field.length >> 1] ?? 99, rescues: race.events.filter((e) => e.type === 'rescue').length, out: o.out });
      skill = rate(skill, n, o);
      race.sim.world.free();
    }
    parentPort!.postMessage(rows);
  });
  parentPort!.postMessage('ready');
}
