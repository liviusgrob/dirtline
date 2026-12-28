// What stands beside the course. Physics and graphics read the same list, so
// everything that looks solid is solid.

import type { Obstacle } from './sim.ts';
import type { Track } from './track.ts';

export type ItemType = 'tyres' | 'barrier' | 'board' | 'gantry' | 'post';

export interface Item {
  type: ItemType;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Running number, for picking colours and texts. */
  n: number;
}

export function stageItems(track: Track): Item[] {
  const items: Item[] = [];
  const put = (type: ItemType, s: number, d: number, n: number, turn = 0): void => {
    const p = track.position(s, d);
    items.push({ type, x: p.x, z: p.z, y: track.height(p.x, p.z), yaw: p.heading + turn, n });
  };
  const edge = (s: number): number => track.sample(track.width, s);
  let n = 0;
  // Tyre wall on the inside of the bend: nobody cuts here.
  for (let s = 116; s < 158; s += 0.82) put('tyres', s, -(edge(s) + 1.15), n++);
  // Concrete where the cars drift wide.
  for (let s = 128; s < 186; s += 1.42) put('barrier', s, edge(s) + 5.4, n++);
  for (let s = 22; s < 40; s += 1.62) put('barrier', s, -(edge(s) + 2.6), n++);
  // Advertising boards along the straights.
  for (let s = 26; s < 56; s += 3.25) put('board', s, edge(s) + 4.2, n++, -Math.PI / 2);
  for (let s = 206; s < 246; s += 3.25) put('board', s, -(edge(s) + 4.4), n++, Math.PI / 2);
  for (let s = 92; s < 112; s += 3.25) put('board', s, edge(s) + 5.0, n++, -Math.PI / 2);
  put('gantry', track.def.startAt, 0, 0);
  put('gantry', track.def.finishAt, 0, 1);
  for (let s = 104; s < 200; s += 4) put('post', s, edge(s) + 11.5, n++);
  for (let s = 170; s < 204; s += 4) put('post', s, -(edge(s) + 6), n++);
  return items;
}

export const GANTRY_HALF = 7.6;

export function obstaclesFrom(items: Item[], trees: { x: number; z: number; scale: number; edge: number }[], track: Track): Obstacle[] {
  const out: Obstacle[] = [];
  const box = (it: Item, hx: number, hy: number, hz: number): void => { out.push({ kind: 'box', x: it.x, y: it.y + hy - 0.05, z: it.z, yaw: it.yaw, size: [hx, hy, hz] }); };
  for (const it of items) {
    if (it.type === 'tyres') box(it, 0.32, 0.42, 0.42);
    else if (it.type === 'barrier') box(it, 0.3, 0.42, 0.76);
    else if (it.type === 'board') box(it, 1.55, 0.5, 0.06);
    else if (it.type === 'gantry') {
      for (const s of [-1, 1]) out.push({ kind: 'box', x: it.x + Math.cos(it.yaw) * s * GANTRY_HALF, z: it.z - Math.sin(it.yaw) * s * GANTRY_HALF, y: it.y + 2, yaw: it.yaw, size: [0.3, 2.4, 0.3] });
    }
  }
  for (const t of trees) if (t.edge < 60) out.push({ kind: 'post', x: t.x, z: t.z, y: track.height(t.x, t.z) + 2, yaw: 0, size: [0.2 * t.scale + 0.05, 2.5, 0] });
  return out;
}
