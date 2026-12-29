// The driver rating, 0..100. It decides how fast the opponents are and how much
// help there is. It changes only between two races, by a few points, and never
// touches the car: the opponents use more or less of the grip they all have.

import type { AidLevel } from './aids.ts';
import { clamp } from './math.ts';
import type { Race } from './race.ts';

/** Where everyone begins. */
export const FIRST = 28;

/** Up to this rating there is at least this much help. */
const STEPS: [AidLevel, number][] = [[4, 42], [3, 56], [2, 70], [1, 85]];
/** Points beyond a step before the help changes back and forth. */
const HOLD = 3;

export function helpFor(skill: number, before: AidLevel | null = null): AidLevel {
  const at = (x: number): AidLevel => STEPS.find(([, limit]) => x < limit)?.[0] ?? 0;
  if (before === null) return at(skill);
  if (at(skill - HOLD) < before) return at(skill - HOLD);
  if (at(skill + HOLD) > before) return at(skill + HOLD);
  return before;
}

export const strengthFor = (skill: number): number => clamp(skill, 0, 100) / 100;

export interface Outcome {
  place: number;
  offs: number;
  spins: number;
  laps: number;
  /** Best lap in seconds. */
  best: number | null;
  /** Broke down or crashed out. */
  out: boolean;
}

/** Best lap of the middle of the field at rating 0 and at 100, measured with `npm run sim:season`. */
const LAP: [number, number] = [60, 50];
/** Points for 1st to 8th place. Between second and third nothing has to change. */
const PLACE = [8, 3, -1, -3.5, -5.5, -7, -8, -9];

export function outcomeOf(race: Race): Outcome | null {
  if (race.player === null) return null;
  const e = race.entries[race.player]!;
  return { place: race.order.indexOf(race.player) + 1, offs: race.judge.offs, spins: race.judge.spins, laps: Math.max(1, e.laps.length), best: e.best, out: e.out !== null };
}

/** The rating after a race. `races` = races driven before this one: the first ones count more. */
export function rate(skill: number, races: number, o: Outcome): number {
  const byPlace = PLACE[o.place - 1] ?? -9;
  const byFaults = -Math.min(4, ((o.offs + 2 * o.spins) / o.laps) * 1.6);
  const byLap = o.best === null ? 0 : clamp((((LAP[0] - o.best) / (LAP[0] - LAP[1])) * 100 - skill) * 0.12, -4, 4);
  let change = byPlace + byFaults + byLap;
  // A win never makes the next race easier, a last place never makes it harder.
  if (o.place === 1) change = Math.max(change, 1.5);
  if (o.place >= 6 || o.out) change = Math.min(change, -1);
  return clamp(skill + clamp(change * (races < 4 ? 1.5 : 1), -9, 12), 0, 100);
}
