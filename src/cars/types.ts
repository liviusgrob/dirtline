// What the game has to know about a car. Each car has one file next to this
// one: to swap a car, write such a file, build its GLB and list it in index.ts.
// Car space: +Z forward, +Y up, +X left, origin on the ground below the middle.

export type XYZ = [number, number, number];

export type Pattern = 'sweep' | 'blocks' | 'split' | 'hoops';
export interface Livery { base: string; second: string; accent: string; number: number; pattern: Pattern; sponsors: [string, string, string] }

export interface CarSpec {
  id: string;
  /** Name in the game, invented. The makers of the models are only named in the credits. */
  name: string;
  /** File below public/assets, without `.glb`. */
  model: string;

  // ---- Wheels with the model at its designed height.
  frontZ: number;
  rearZ: number;
  halfTrack: number;
  wheelY: number;
  wheelRadius: number;
  wheelWidth: number;
  rimRadius: number;

  // ---- Physics.
  /** Where the centre of mass lies without tuning, so that the axles share the weight like 48 to 52. */
  massZ: number;
  /** Collision box: centre and half size. */
  boxCentre: XYZ;
  boxHalf: XYZ;
  /** Ratio of engine to wheel speed per gear, final drive included. */
  gears: number[];
  idleRpm: number;
  maxRpm: number;

  // ---- Cameras, checked by `npm run check:view`. The driver sits at `cockpit`.
  cameras: { hood: XYZ; cockpit: XYZ };

  // ---- Picture.
  /** Front, tail, half width, lower edge of the windows. */
  body: [number, number, number, number];
  /** Middle of the steering wheel, its tilt in degrees and its radius. */
  steering: { at: XYZ; tilt: number; radius: number };
  /** Digital dash behind the steering wheel. */
  display: XYZ;
  /** Parts the game adds: roof vent, and the aerial if the model has none. */
  vent: XYZ;
  aerial: XYZ | null;
  /** Lettering on the side, 0 = tail, 1 = nose: rear sponsor, door number, front sponsor. */
  letters: [number, number, number];
  /** One paint per starting number. */
  liveries: Livery[];
}

/** Same speed and pull in every gear, whatever the size of the wheel. */
export const gearing = (radius: number): number[] => [15.2, 10.6, 8.0, 6.3, 5.2].map((g) => (g * radius) / 0.36);
