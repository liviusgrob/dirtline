// Records the laps of a car and keeps the best one for the ghost.

import type { CarState } from './car.ts';

/** Seconds between two samples. */
export const GHOST_STEP = 0.1;
export interface GhostLap { time: number; /** x, y, z and the rotation, seven numbers per sample. */ data: number[] }

export class Recorder {
  private data: number[] = [];
  private clean = false;

  /** At the line. `clean` = a person drives this lap from its beginning. */
  begin(clean: boolean): void { this.data = []; this.clean = clean; }
  spoil(): void { this.clean = false; }

  /** Call every tick with the time of the lap. */
  sample(state: CarState, time: number): void {
    if (this.data.length / 7 > time / GHOST_STEP) return;
    const { position: p, rotation: q } = state;
    for (const v of [p.x, p.y, p.z]) this.data.push(Math.round(v * 1000) / 1000);
    for (const v of [q.x, q.y, q.z, q.w]) this.data.push(Math.round(v * 10000) / 10000);
  }

  finish(time: number): GhostLap | null { return this.clean && this.data.length > 70 ? { time, data: this.data } : null; }
}

/** Place of the ghost at a time of the lap, or null when it is home. */
export function ghostAt(lap: GhostLap, time: number, out: { p: number[]; q: number[] }): boolean {
  const n = lap.data.length / 7;
  const f = time / GHOST_STEP;
  const i = Math.floor(f);
  if (time < 0 || i >= n - 1) return false;
  const t = f - i;
  const a = i * 7, b = a + 7;
  const d = lap.data;
  let dot = 0;
  for (let k = 3; k < 7; k++) dot += d[a + k]! * d[b + k]!;
  for (let k = 0; k < 3; k++) out.p[k] = d[a + k]! * (1 - t) + d[b + k]! * t;
  let l = 0;
  for (let k = 0; k < 4; k++) { out.q[k] = d[a + 3 + k]! * (1 - t) + (dot < 0 ? -1 : 1) * d[b + 3 + k]! * t; l += out.q[k]! ** 2; }
  for (let k = 0; k < 4; k++) out.q[k]! /= Math.sqrt(l);
  return true;
}
