// A simulated beginner drives single laps with and without help:
//   npm run sim:novice [-- --laps 100 --levels 4,0]
// Late reaction, only full key presses, brakes too late before every second bend.
// Goal of block 1: with full help 90 of 100 laps without leaving the road or spinning.
import os from 'node:os';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { AIDS, Aids, type AidLevel } from '../src/sim/aids.ts';
import { Judge } from '../src/sim/judge.ts';
import { circuitItems, obstaclesFrom } from '../src/sim/layout.ts';
import { makeRng } from '../src/sim/rng.ts';
import { DT, initPhysics, Sim } from '../src/sim/sim.ts';
import { RALLYCROSS, Track } from '../src/sim/track.ts';
import { defaultTuning } from '../src/sim/tuning.ts';
import { Novice } from '../src/sim/novice.ts';

interface Job { level: AidLevel; seed: number }
interface Row extends Job { offs: number; spins: number; crashes: number; time: number }
const arg = (name: string, fallback: string): string => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1]! : fallback; };

if (isMainThread) {
  const laps = Number(arg('laps', '100'));
  const levels = arg('levels', '4,0').split(',').map(Number) as AidLevel[];
  const jobs: Job[] = levels.flatMap((level) => Array.from({ length: laps }, (_, i) => ({ level, seed: i + 1 })));
  const rows: Row[] = [];
  await Promise.all(Array.from({ length: Math.min(os.cpus().length, jobs.length) }, () => new Promise<void>((done, fail) => {
    const w = new Worker(new URL(import.meta.url));
    const next = (): void => { const j = jobs.shift(); if (j) w.postMessage(j); else { void w.terminate(); done(); } };
    w.on('message', (row: Row | 'ready') => { if (row !== 'ready') rows.push(row); next(); });
    w.on('error', fail);
  })));
  const clean = (l: AidLevel): number => rows.filter((r) => r.level === l && r.offs + r.spins === 0).length / laps;
  console.table(levels.map((l) => {
    const own = rows.filter((r) => r.level === l);
    const mean = (f: (r: Row) => number): string => (own.reduce((a, r) => a + f(r), 0) / laps).toFixed(2);
    const times = own.map((r) => r.time).sort((a, b) => a - b);
    return { help: AIDS[l].name, laps, 'without a mistake': `${(100 * clean(l)).toFixed(0)} %`, 'off the road per lap': mean((r) => r.offs), 'spins per lap': mean((r) => r.spins), 'tyre stacks hit per lap': mean((r) => r.crashes), 'median lap': `${times[laps >> 1]!.toFixed(1)} s` };
  }));
  if (levels.includes(4) && clean(4) < 0.9) { console.log('goal missed: 90 % with full help'); process.exitCode = 1; }
} else {
  await initPhysics();
  const track = new Track(RALLYCROSS), tuning = defaultTuning();
  const obstacles = obstaclesFrom(circuitItems(track), [], track);
  parentPort!.on('message', ({ level, seed }: Job) => {
    const aids = new Aids(track, tuning, level);
    const sim = new Sim({ track, tuning, obstacles, assists: { steering: true, stability: true, calm: aids.spec.calm } });
    const novice = new Novice(track, tuning, makeRng(seed * 991 + 7));
    const judge = new Judge();
    const { car } = sim;
    const where = (): ReturnType<Track['locate']> => track.locate(car.state.position.x, car.state.position.z);
    let time = 0, total = 0, s = where().s;
    while (total < track.length && time < 180) {
      const at = where();
      total += track.ahead(s, at.s);
      s = at.s;
      sim.step(aids.apply(car, at, novice.drive(car, at), DT));
      judge.step(track, car, at, sim.hits, 0, time > 3);
      time += DT;
      // Lost for three seconds: he presses R, with every kind of help.
      if (judge.offFor > 3 || judge.stuckFor > 3 || judge.turnedFor > 3) { sim.recover(); aids.reset(); judge.settle(); }
    }
    sim.world.free();
    parentPort!.postMessage({ level, seed, offs: judge.offs, spins: judge.spins, crashes: judge.crashes, time } satisfies Row);
  });
  parentPort!.postMessage('ready');
}
