// What stands beside the course. Physics and graphics read the same list, so
// everything that looks solid is solid.

import type { Obstacle } from './sim.ts';
import { bendsOf, type Track } from './track.ts';
import { SIGNS } from './training.ts';

export type ItemType = 'tyres' | 'barrier' | 'board' | 'gantry' | 'post' | 'joker' | 'block' | 'chevron' | 'sign' | 'flag' | 'hangar' | 'tower' | 'tent' | 'truck' | 'windsock';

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

/** Half sizes in metres: across, height, depth. The hangar opens towards its -z. */
export const HANGAR = { across: 18, high: 11, deep: 16, wall: 0.4 };
export const TRUCK = { across: 1.27, high: 1.95, deep: 4.6 };
export const TENT = 2.5;

/** The old airfield: the hangar with its tower, the paddock on the apron, and what the lessons need. */
export function trainingItems(track: Track): Item[] {
  const items: Item[] = [];
  let n = 0;
  const at = (type: ItemType, s: number, d: number, turn = 0, k = n): void => {
    const p = track.position(track.wrap(s), d);
    items.push({ type, x: p.x, z: p.z, y: track.height(p.x, p.z), yaw: p.heading + turn, n: k });
    n++;
  };
  /** `out` = metres outside the road edge on the given side (1 = left). */
  const beside = (type: ItemType, s: number, side: number, out: number, turn = 0, k = n): void => {
    const d = side * (track.sample(track.width, track.wrap(s)) + out), p = track.position(track.wrap(s), d);
    if (track.locate(p.x, p.z).edge >= Math.min(0.75, out - 0.3)) at(type, s, d, turn, k);
  };
  const row = (type: ItemType, from: number, to: number, side: number, out: number, gap: number, turn = 0, k?: number): void => {
    for (let s = from; s < to; s += gap / Math.max(0.25, 1 - track.sample(track.curvature, s) * side * (track.sample(track.width, s) + out))) beside(type, s, side, out, turn, k);
  };
  const joker = track.def.joker!;
  for (const b of bendsOf(track.def)) {
    const inside = Math.sign(b.turn);
    row('tyres', b.from + 7, b.to - 7, inside, 1.6, 0.82);
    // Arrows on the outside: the way the bend goes, seen from the car that comes.
    if (b.to < joker.from || b.from > joker.to) row('chevron', b.from + 3, b.to - 2, -inside, 8, b.radius > 40 ? 9 : 7.5, inside * 0.35, inside);
  }
  // The island in front of the joker lane, and the sign above its tip.
  const side = Math.sign(joker.out);
  for (let s = joker.from + joker.leave + 2; s < joker.to - joker.join - 1; s += 0.6) {
    const d = (track.sample(track.width, s) * side + (track.sample(track.jokerOffset, s) - side * joker.halfWidth)) / 2;
    const p = track.position(s, d), last = items[items.length - 1]!;
    if (last.type === 'tyres' && Math.hypot(last.x - p.x, last.z - p.z) < 0.8) continue;
    if (s > joker.from + joker.leave + 6 && items[items.length - 1]!.type !== 'joker' && !items.some((i) => i.type === 'joker')) items.push({ ...last, type: 'joker', yaw: last.yaw + Math.PI, n: side });
    at('tyres', s, d);
  }
  for (let s = joker.from + 30; s < joker.to - 24;) {
    const d = track.sample(track.jokerOffset, s) + side * (joker.halfWidth + 8);
    at('chevron', s, d, -side * 0.35, -side);
    s += 8 / Math.max(0.25, 1 - track.sample(track.curvature, s) * d);
  }
  // A sign with number and name where every lesson begins, and two flags beside it.
  SIGNS.forEach(({ s, side: on }, i) => {
    beside('sign', s, on, 2.7, 0, i);
    for (const out of [5.4, 6.6]) beside('flag', s + 0.4, on, out);
  });
  // The hangar turns its lit front to whoever comes up the runway; the tower stands beside it.
  at('hangar', 362, -80);
  at('tower', 352, -45);
  at('windsock', 392, -40);
  // Paddock: tents in two rows, transporters behind them.
  for (let i = 0; i < 4; i++) at('tent', 286 + i * 5.6, -98, 0, i);
  for (let i = 0; i < 3; i++) at('tent', 268, -60 - i * 5.6, 0, i + 1);
  for (let i = 0; i < 3; i++) at('truck', 252 - (i % 2) * 1.2, -62 - i * 6.2, Math.PI / 2 - 0.5, i);
  at('truck', 316, -108, 0.06, 3);
  // Red and white blocks keep the cars out of the paddock and mark the way off the apron.
  for (let s = 240; s < 284; s += 1.75) at('block', s, -42, 0);
  for (let d = -43; d > -100; d -= 1.75) at('block', 239, d, Math.PI / 2);
  row('block', 1016, 1034, -1, 6, 1.75);
  // Boards along the first straight and behind the jump.
  row('board', 60, 96, -1, 6, 3.25, Math.PI / 2);
  row('board', 540, 570, 1, 7, 3.25, -Math.PI / 2);
  row('board', 956, 986, -1, 7, 3.25, Math.PI / 2);
  for (const s of [30, 60, 90, 120]) beside('flag', s, 1, 4);
  for (const s of [900, 938]) for (const on of [-1, 1]) beside('flag', s, on, 3);
  at('gantry', 100, 0, 0, 2);
  return items;
}

/** Room under a gantry, from the middle of the road to a post. */
export const gantryHalf = (track: Track, s = track.def.startAt): number => (track.closed ? track.half(s) + 2.4 : 7.6);

export function obstaclesFrom(items: Item[], trees: { x: number; z: number; trunk: number; edge: number }[], track: Track): Obstacle[] {
  const out: Obstacle[] = [];
  const box = (it: Item, hx: number, hy: number, hz: number): void => { out.push({ kind: 'box', x: it.x, y: it.y + hy - 0.05, z: it.z, yaw: it.yaw, size: [hx, hy, hz] }); };
  for (const it of items) {
    if (it.type === 'tyres') box(it, 0.32, 0.42, 0.42);
    else if (it.type === 'barrier') box(it, 0.3, 0.42, 0.76);
    else if (it.type === 'board') box(it, 1.55, 0.5, 0.06);
    else if (it.type === 'gantry') {
      const half = gantryHalf(track, track.locate(it.x, it.z).s);
      for (const s of [-1, 1]) out.push({ kind: 'box', x: it.x + Math.cos(it.yaw) * s * half, z: it.z - Math.sin(it.yaw) * s * half, y: it.y + 2, yaw: it.yaw, size: [0.3, 2.4, 0.3] });
    } else if (it.type === 'block') box(it, 0.24, 0.42, 0.82);
    else if (it.type === 'chevron') box(it, 0.6, 0.7, 0.05);
    else if (it.type === 'sign') box(it, 1.9, 1.3, 0.08);
    else if (it.type === 'hangar') box(it, HANGAR.across, HANGAR.high / 2, HANGAR.deep);
    else if (it.type === 'tower') box(it, 3.6, 5, 3.6);
    else if (it.type === 'tent') box(it, TENT, 1.4, TENT);
    else if (it.type === 'truck') box(it, TRUCK.across, TRUCK.high, TRUCK.deep);
  }
  for (const t of trees) if (t.edge < 60) out.push({ kind: 'post', x: t.x, z: t.z, y: track.height(t.x, t.z) + 2, yaw: 0, size: [t.trunk + 0.04, 2.5, 0] });
  return out;
}
