// Geometry of the car models as the physics sees it. Car space: +Z forward,
// +Y up, +X left, origin on the ground below the middle of the car.

export interface CarSpec {
  id: string;
  name: string;
  /** Wheel centres with the model at its designed height: FL, FR, RL, RR. */
  frontZ: number;
  rearZ: number;
  halfTrack: number;
  wheelY: number;
  wheelRadius: number;
  wheelWidth: number;
  /** Collision box: centre and half size. */
  boxCentre: [number, number, number];
  boxHalf: [number, number, number];
  /** Ratio of engine to wheel speed per gear, final drive included. */
  gears: number[];
  idleRpm: number;
  maxRpm: number;
}

export const CARS: Record<string, CarSpec> = {
  concept: {
    id: 'concept',
    name: 'Car Concept',
    frontZ: 1.485,
    rearZ: -1.314,
    halfTrack: 0.94,
    wheelY: 0.384,
    wheelRadius: 0.36,
    wheelWidth: 0.28,
    boxCentre: [0, 0.62, 0.2],
    boxHalf: [1.02, 0.36, 2.1],
    gears: [15.2, 10.6, 8.0, 6.3, 5.2],
    idleRpm: 1400,
    maxRpm: 7800,
  },
};
