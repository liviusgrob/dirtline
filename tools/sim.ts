// Races without graphics:  npm run sim [-- --races 200 --from 1 --level hard]
// Splits the races over all processor cores and checks the goals of phase 2.
import os from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { circuitItems, obstaclesFrom } from '../src/sim/layout.ts';
import { Race } from '../src/sim/race.ts';
import { RACERS, type Difficulty } from '../src/sim/racers.ts';
import { initPhysics } from '../src/sim/sim.ts';
import { RALLYCROSS, Track } from '../src/sim/track.ts';

interface Row { seed: number; order: number[]; out: { car: number; reason: string }[]; leads: number; contacts: number; heavy: number; gap: number; time: number; mistakes: number; spins: number; fights: number; gifts: number; swaps: number; best: number; jokers: number[]; stuck: boolean }
const arg = (name: string, fallback: string): string => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1]! : fallback; };

if (isMainThread) {
  const races = Number(arg('races', '200')), from = Number(arg('from', '1'));
  const level = arg('level', 'hard') as Difficulty;
  const seeds = Array.from({ length: races }, (_, i) => from + i);
  const rows: Row[] = [];
  const began = Date.now();
  await Promise.all(Array.from({ length: Math.min(os.cpus().length, races) }, () => new Promise<void>((done, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { level } });
    const next = (): void => { const s = seeds.shift(); if (s === undefined) { void w.terminate(); done(); } else w.postMessage(s); };
    w.on('message', (row: Row | 'ready') => { if (row !== 'ready') { rows.push(row); if (rows.length % 50 === 0) console.log(`${rows.length} of ${races}`); } next(); });
    w.on('error', fail);
  })));
  rows.sort((a, b) => a.seed - b.seed);
  const mean = (f: (r: Row) => number): number => rows.reduce((s, r) => s + f(r), 0) / rows.length;
  const share = (f: (r: Row) => boolean): number => rows.filter(f).length / rows.length;
  console.log(`\n${races} races, ${level}, ${((Date.now() - began) / 1000).toFixed(0)} s`);
  console.table(RACERS.map((d, i) => ({
    driver: d.name, style: d.style, wins: rows.filter((r) => r.order[0] === i).length, 'wins %': +(100 * share((r) => r.order[0] === i)).toFixed(1),
    podiums: rows.filter((r) => r.order.indexOf(i) < 3).length, 'mean place': +mean((r) => r.order.indexOf(i) + 1).toFixed(1), out: rows.filter((r) => r.out.some((o) => o.car === i)).length,
  })));
  const reasons: Record<string, number> = {};
  for (const r of rows) for (const o of r.out) reasons[o.reason] = (reasons[o.reason] ?? 0) + 1;
  const wins = RACERS.map((_, i) => rows.filter((r) => r.order[0] === i).length);
  const gaps = rows.map((r) => r.gap).sort((a, b) => a - b);
  const goals: [string, string, boolean][] = [
    ['no driver wins more than 30 %', `${((100 * Math.max(...wins)) / races).toFixed(1)} %`, Math.max(...wins) <= 0.3 * races],
    ['every driver wins at least once', `${Math.min(...wins)} wins at least`, Math.min(...wins) >= 1],
    ['2 or more lead changes per race', mean((r) => r.leads).toFixed(1), mean((r) => r.leads) >= 2],
    ['8 or fewer contacts per race', mean((r) => r.contacts).toFixed(1), mean((r) => r.contacts) <= 8],
    ['2 or fewer heavy contacts', mean((r) => r.heavy).toFixed(2), mean((r) => r.heavy) <= 2],
    ['a retirement in 30 % of the races', `${(100 * share((r) => r.out.length > 0)).toFixed(0)} %`, share((r) => r.out.length > 0) >= 0.3],
    ['first to second mostly under 2 s', `${(100 * share((r) => r.gap < 2)).toFixed(0)} %, median ${gaps[gaps.length >> 1]!.toFixed(2)} s`, share((r) => r.gap < 2) > 0.5],
  ];
  console.table(goals.map(([goal, value, ok]) => ({ goal, value, ok: ok ? 'yes' : 'NO' })));
  console.log(`per race: ${mean((r) => r.fights).toFixed(1)} places won in a fight, ${mean((r) => r.gifts).toFixed(1)} after a mistake, ${mean((r) => r.swaps).toFixed(1)} by the joker lane; ${mean((r) => r.mistakes).toFixed(1)} mistakes, ${mean((r) => r.spins).toFixed(1)} spins, ${mean((r) => r.out.length).toFixed(2)} retirements; length ${mean((r) => r.time).toFixed(0)} s, best lap ${Math.min(...rows.map((r) => r.best)).toFixed(2)} s`);
  console.log(`races with 8 or fewer contacts ${(100 * share((r) => r.contacts <= 8)).toFixed(0)} %, with 2 or fewer heavy ones ${(100 * share((r) => r.heavy <= 2)).toFixed(0)} %`);
  console.log(`most in one race: ${Math.max(...rows.map((r) => r.contacts))} contacts, ${Math.max(...rows.map((r) => r.heavy))} heavy, ${Math.max(...rows.map((r) => r.out.length))} retirements; unfinished ${rows.filter((r) => r.stuck).length}; joker missing ${rows.reduce((s, r) => s + r.jokers.filter((j) => j === 0).length, 0)}`);
  console.log('retirements', reasons, ' jokers per lap', [1, 2, 3, 4, 5, 6].map((l) => rows.reduce((s, r) => s + r.jokers.filter((j) => j === l).length, 0)));
  if (goals.some((g) => !g[2])) process.exitCode = 1;
} else {
  const { level } = workerData as { level: Difficulty };
  await initPhysics();
  const track = new Track(RALLYCROSS);
  const obstacles = obstaclesFrom(circuitItems(track), [], track);
  parentPort!.on('message', (seed: number) => {
    const race = new Race({ track, seed, obstacles, difficulty: level });
    while (!race.over && race.time < 480) race.step();
    const result = race.result();
    const count = (type: string): number => race.events.filter((e) => e.type === type).length;
    const how = (kind: string): number => race.events.filter((e) => e.type === 'pass' && e.how === kind).length;
    const [a, b] = result;
    parentPort!.postMessage({
      seed, order: result.map((e) => e.index), out: result.filter((e) => e.out !== null).map((e) => ({ car: e.index, reason: e.out! })),
      leads: count('lead'), contacts: count('contact'), heavy: race.events.filter((e) => e.type === 'contact' && e.heavy).length,
      gap: a!.finished !== null && b!.finished !== null ? b!.finished - a!.finished : 99, time: a!.finished ?? race.time, mistakes: count('mistake'), spins: count('spin'), fights: how('fight'), gifts: how('mistake'), swaps: how('joker'),
      best: Math.min(...result.map((e) => e.best ?? 99)), jokers: result.filter((e) => e.finished !== null).map((e) => e.jokerLap ?? 0), stuck: !race.over,
    } satisfies Row);
    race.sim.world.free();
  });
  parentPort!.postMessage('ready');
}
