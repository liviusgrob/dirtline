// What stands beside the course. Physics and graphics read the same list, so
// everything that looks solid is solid.

import type { Obstacle } from './sim.ts';
import { bendsOf, type Track } from './track.ts';

export type ItemType = 'tyres' | 'barrier' | 'board' | 'gantry' | 'post' | 'joker';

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

/** Everything beside the circuit, placed from its bends and straights. */
export function circuitItems(track: Track): Item[] {
  const items: Item[] = [];
  let n = 0;
  /** `out` = metres outside the road edge on the given side (1 = left). */
  const put = (type: ItemType, s: number, side: number, out: number, turn = 0): boolean => {
    const d = side * (track.sample(track.width, s) + out);
    const p = track.position(s, d);
    // Never on the joker lane or on another part of the lap.
    if (track.locate(p.x, p.z).edge < Math.min(0.75, out - 0.3)) return false;
    items.push({ type, x: p.x, z: p.z, y: track.height(p.x, p.z), yaw: p.heading + turn, n: n++ });
    return true;
  };
  /** Even spacing on the ground, however tight the bend is. */
  const row = (type: ItemType, from: number, to: number, side: number, out: number, gap: number, turn = 0): void => {
    for (let s = from; s < to;) {
      put(type, s, side, out, turn);
      s += gap / Math.max(0.25, 1 - track.sample(track.curvature, s) * side * (track.sample(track.width, s) + out));
    }
  };
  const bends = bendsOf(track.def);
  const joker = track.def.joker;
  for (const b of bends) {
    const inside = Math.sign(b.turn);
    // Tyres at the apex: nobody cuts here.
    const trim = Math.min(8, (b.to - b.from) * 0.2);
    row('tyres', b.from + trim, b.to - trim, inside, 1.6, 0.82);
    // Concrete behind the run-off, where cars drift wide.
    const nearJoker = joker && b.to > joker.from && b.from < joker.to;
    if (!nearJoker) row('barrier', b.from + 6, b.to + 26, -inside, b.radius > 40 ? 7.5 : 9, 1.46);
    row('post', b.from + 2, b.to + 30, -inside, nearJoker ? 26 : 14.5, 4);
  }
  if (joker) {
    const side = Math.sign(joker.out);
    // The island between the main road and the joker lane.
    for (let s = joker.from + joker.leave + 2; s < joker.to - joker.join - 1; s += 0.6) {
      const d = (track.sample(track.width, s) * side + (track.sample(track.jokerOffset, s) - side * joker.halfWidth)) / 2;
      const p = track.position(s, d);
      const last = items[items.length - 1];
      if (last && last.type === 'tyres' && Math.hypot(last.x - p.x, last.z - p.z) < 0.8) continue;
      items.push({ type: 'tyres', x: p.x, z: p.z, y: track.height(p.x, p.z), yaw: p.heading, n: n++ });
    }
    // The sign above its tip. The tyres stand all around, so it needs no body of its own.
    const tip = items.find((it) => it.type === 'tyres' && Math.abs(track.locate(it.x, it.z).s - joker.from - joker.leave - 4) < 1);
    if (tip) items.push({ ...tip, type: 'joker', yaw: tip.yaw + Math.PI, n: side });
    for (let s = joker.from + 20; s < joker.to - 4;) {
      const d = track.sample(track.jokerOffset, s) + side * (joker.halfWidth + 6.5);
      const p = track.position(s, d);
      items.push({ type: 'barrier', x: p.x, z: p.z, y: track.height(p.x, p.z), yaw: p.heading, n: n++ });
      s += 1.46 / Math.max(0.25, 1 - track.sample(track.curvature, s) * d);
    }
  }
  // Pit wall along the start, boards in front of the spectators.
  row('barrier', 12, 108, -1, 3.4, 1.6);
  row('board', 14, 128, 1, 4.6, 3.25, -Math.PI / 2);
  row('board', 226, 262, -1, 5, 3.25, Math.PI / 2);
  row('board', 310, 346, 1, 7.5, 3.25, -Math.PI / 2);
  row('board', 436, 470, 1, 5, 3.25, -Math.PI / 2);
  row('board', 580, 612, 1, 7, 3.25, -Math.PI / 2);
  row('board', 936, 1010, -1, 5, 3.25, Math.PI / 2);
  row('board', 1128, 1160, 1, 5, 3.25, -Math.PI / 2);
  for (const [s, k] of [[track.def.startAt, 0], [604, 1]] as const) {
    const p = track.position(s, 0);
    items.push({ type: 'gantry', x: p.x, z: p.z, y: track.height(p.x, p.z), yaw: p.heading, n: k });
  }
  return items;
}

export const GANTRY_HALF = 7.6;
/** The gantry over the circuit is wider. */
export const gantryHalf = (track: Track): number => (track.closed ? 9.4 : GANTRY_HALF);

export function obstaclesFrom(items: Item[], trees: { x: number; z: number; trunk: number; edge: number }[], track: Track): Obstacle[] {
  const out: Obstacle[] = [];
  const box = (it: Item, hx: number, hy: number, hz: number): void => { out.push({ kind: 'box', x: it.x, y: it.y + hy - 0.05, z: it.z, yaw: it.yaw, size: [hx, hy, hz] }); };
  for (const it of items) {
    if (it.type === 'tyres') box(it, 0.32, 0.42, 0.42);
    else if (it.type === 'barrier') box(it, 0.3, 0.42, 0.76);
    else if (it.type === 'board') box(it, 1.55, 0.5, 0.06);
    else if (it.type === 'gantry') {
      for (const s of [-1, 1]) out.push({ kind: 'box', x: it.x + Math.cos(it.yaw) * s * gantryHalf(track), z: it.z - Math.sin(it.yaw) * s * gantryHalf(track), y: it.y + 2, yaw: it.yaw, size: [0.3, 2.4, 0.3] });
    }
  }
  for (const t of trees) if (t.edge < 60) out.push({ kind: 'post', x: t.x, z: t.z, y: track.height(t.x, t.z) + 2, yaw: 0, size: [t.trunk + 0.04, 2.5, 0] });
  return out;
}
