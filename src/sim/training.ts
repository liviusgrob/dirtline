// The training ground of the Rally School: an old airfield. It is used nowhere
// else. Every lesson has its own stretch, built for that one thing.

import type { TrackDef, TrackSegment } from './track.ts';

const arc = (turn: number, radius: number): TrackSegment => ({ length: (Math.abs(turn) * Math.PI * radius) / 180, turn });
const straight = (length: number): TrackSegment => ({ length, turn: 0 });

/** Lengths and closing of the lap: tools/plan-school.ts. */
export const TRAINING: TrackDef = {
  id: 'training',
  name: 'Falkenried',
  seed: 23,
  // The low sun stands to the side of the first two lessons.
  startHeading: (134 * Math.PI) / 180,
  closed: true,
  segments: [
    straight(157.636), arc(-90, 32), straight(266), arc(-90, 24), straight(108), arc(50, 48), straight(60), arc(-140, 27), straight(337.461), arc(-90, 30), straight(36),
  ],
  // Flat like an airfield; the only real rise is the ramp of the jump.
  elevation: [
    [0, 0], [200, 0], [500, 0.2], [615, 0.9], [705, 1.4], [785, 1.2], [860, 0.6], [917, 0.4], [938, 2.4], [964, 1.1], [987, 0.5], [1060, 0.2], [1208, 0],
  ],
  halfWidth: 8,
  widths: [[0, 9], [155, 9], [206, 10], [430, 10], [480, 8], [605, 8], [694, 9], [728, 10], [882, 10], [907, 7.5], [1002, 7.5], [1044, 7], [1178, 7], [1204, 9]],
  padRadius: 9,
  startAt: 8,
  finishAt: 8,
  asphalt: [[-2, 668], [1102, 1210]],
  bumps: [[688, 728]],
  joker: { from: 1083, to: 1206, out: 15, leave: 32, join: 34, halfWidth: 4.5 },
};

/** Where on the ground each lesson is driven, in metres along the course. */
export const STRETCHES = {
  gas: [8, 152], steer: [204, 338], brake: [360, 516], lift: [523, 666], drift: [672, 794], catch: [798, 892], jump: [868, 992], joker: [1038, 1196],
} as const satisfies Record<string, readonly [number, number]>;
