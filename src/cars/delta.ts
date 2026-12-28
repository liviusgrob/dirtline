// Development car, built from assets/raw/car-delta by tools/build-cars.mjs.
import { TEAMS } from './teams.ts';
import { gearing, type CarSpec } from './types.ts';

export const delta: CarSpec = {
  id: 'delta', name: 'Ravik R4', model: 'cars/delta',
  frontZ: 1.231, rearZ: -1.246, halfTrack: 0.7, wheelY: 0.319, wheelRadius: 0.295, wheelWidth: 0.236, rimRadius: 0.205,
  massZ: -0.086, boxCentre: [0, 0.61, 0.07], boxHalf: [0.85, 0.35, 1.95],
  gears: gearing(0.295), idleRpm: 1400, maxRpm: 7800,
  cameras: { hood: [0, 1.06, 0.98], cockpit: [0.322, 1.035, 0.1] },
  body: [2.03, -1.88, 0.84, 0.85],
  steering: { at: [0.322, 0.802, 0.505], tilt: 34, radius: 0.18 }, display: [0.322, 0.868, 0.612],
  vent: [0, 1.375, 0.02], aerial: null,
  letters: [0.16, 0.515, 0.72], liveries: TEAMS,
};
