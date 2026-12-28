// Development car, built from assets/raw/car-e30.glb by tools/build-cars.mjs.
import { TEAMS } from './teams.ts';
import { gearing, type CarSpec } from './types.ts';

export const e30: CarSpec = {
  id: 'e30', name: 'Solvar C2', model: 'cars/e30',
  frontZ: 1.35, rearZ: -1.241, halfTrack: 0.705, wheelY: 0.335, wheelRadius: 0.311, wheelWidth: 0.246, rimRadius: 0.212,
  massZ: -0.026, boxCentre: [0, 0.61, -0.06], boxHalf: [0.86, 0.35, 2.17],
  gears: gearing(0.311), idleRpm: 1400, maxRpm: 7800,
  cameras: { hood: [0, 1.07, 1.0], cockpit: [0.314, 1.04, -0.08] },
  body: [2.12, -2.22, 0.85, 0.85],
  steering: { at: [0.314, 0.823, 0.312], tilt: 32, radius: 0.18 }, display: [0.314, 0.893, 0.44],
  vent: [0, 1.345, 0.02], aerial: [-0.35, 1.52, -0.75],
  letters: [0.16, 0.515, 0.72], liveries: TEAMS,
};
