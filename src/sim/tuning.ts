// EVERY driving value of the game lives in this file.
//
// The T menu shows these entries live, and its export writes the same keys, so
// an exported file can be copied back in here one to one. Player and AI read the
// same object: there is no second, faster set of values for the AI.
//
// Entry: [default, min, max, step, unit, group, label]

const SPEC = {
  mass: [1300, 900, 1800, 10, 'kg', 'Chassis', 'Mass'],
  comHeight: [0.44, 0.2, 0.8, 0.01, 'm', 'Chassis', 'Centre of mass height'],
  comForward: [0.02, -0.4, 0.4, 0.01, 'm', 'Chassis', 'Centre of mass forward'],
  yawInertia: [1.0, 0.5, 2, 0.05, '×', 'Chassis', 'Yaw inertia'],

  suspensionFrequency: [1.75, 1, 3.5, 0.05, 'Hz', 'Suspension', 'Spring frequency'],
  suspensionBump: [0.42, 0.1, 1.2, 0.02, '×', 'Suspension', 'Bump damping'],
  suspensionRebound: [0.62, 0.1, 1.2, 0.02, '×', 'Suspension', 'Rebound damping'],
  suspensionTravel: [0.24, 0.1, 0.4, 0.01, 'm', 'Suspension', 'Travel'],
  rideHeight: [0.07, 0, 0.2, 0.01, 'm', 'Suspension', 'Extra ride height'],

  enginePower: [290, 100, 500, 5, 'kW', 'Drivetrain', 'Engine power'],
  engineTorque: [520, 200, 900, 10, 'Nm', 'Drivetrain', 'Engine torque'],
  finalDrive: [1.0, 0.7, 1.5, 0.02, '×', 'Drivetrain', 'Gearing (higher = shorter)'],
  driveRear: [0.56, 0, 1, 0.02, '', 'Drivetrain', 'Drive to rear axle'],
  diffLock: [0.55, 0, 1, 0.05, '', 'Drivetrain', 'Differential lock'],
  engineBrake: [70, 0, 250, 5, 'Nm', 'Drivetrain', 'Engine braking'],

  brakeTorque: [5200, 1500, 9000, 100, 'Nm', 'Brakes', 'Brake torque'],
  brakeFront: [0.6, 0.3, 0.85, 0.01, '', 'Brakes', 'Brake bias to front'],
  handbrakeTorque: [4200, 1000, 9000, 100, 'Nm', 'Brakes', 'Handbrake torque'],

  gripGravel: [0.86, 0.4, 1.4, 0.01, 'µ', 'Grip', 'Packed gravel'],
  gripLoose: [0.68, 0.3, 1.2, 0.01, 'µ', 'Grip', 'Loose edge'],
  gripGrass: [0.55, 0.2, 1.2, 0.01, 'µ', 'Grip', 'Grass'],
  gripAsphalt: [1.12, 0.6, 1.6, 0.01, 'µ', 'Grip', 'Asphalt'],
  gripFront: [1.0, 0.7, 1.3, 0.01, '×', 'Grip', 'Front axle grip'],
  gripRear: [1.0, 0.7, 1.3, 0.01, '×', 'Grip', 'Rear axle grip'],
  slipAnglePeak: [9, 3, 20, 0.5, '°', 'Grip', 'Slip angle at peak grip'],
  slipRatioPeak: [0.16, 0.05, 0.4, 0.01, '', 'Grip', 'Wheel slip at peak grip'],
  slideGrip: [0.86, 0.5, 1, 0.01, '×', 'Grip', 'Grip left while sliding'],
  rollResistance: [0.018, 0, 0.08, 0.002, '', 'Grip', 'Rolling resistance'],

  steerMax: [34, 15, 50, 1, '°', 'Steering', 'Lock at low speed'],
  steerFast: [1.5, 0.6, 3, 0.05, '×', 'Steering', 'Lock at high speed'],
  steerSpeed: [3.6, 1, 10, 0.1, '1/s', 'Steering', 'Turn-in speed'],
  steerReturn: [6, 1, 14, 0.2, '1/s', 'Steering', 'Return speed'],

  steerHelp: [0.75, 0, 1, 0.05, '', 'Assists', 'Steering help (counter-steer)'],
  stabilityYaw: [0.55, 0, 2, 0.05, '', 'Assists', 'Stability: catch the spin'],
  stabilityAngle: [32, 5, 70, 1, '°', 'Assists', 'Stability: drift angle allowed'],
  tractionSlip: [0.55, 0.15, 3, 0.05, '', 'Assists', 'Traction: wheelspin allowed'],

  dragArea: [1.0, 0.2, 2.5, 0.05, 'm²', 'Air', 'Air drag'],
  downforce: [1.2, 0, 4, 0.1, 'm²', 'Air', 'Downforce'],
  airLevel: [1.6, 0, 6, 0.1, '1/s', 'Air', 'Self-levelling in jumps'],
  gravity: [9.81, 7, 16, 0.1, 'm/s²', 'Air', 'Gravity'],
} as const;

export type TuningKey = keyof typeof SPEC;
export type Tuning = Record<TuningKey, number>;

export interface TuningEntry {
  key: TuningKey;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  group: string;
  label: string;
}

export const TUNING_ENTRIES: TuningEntry[] = (Object.keys(SPEC) as TuningKey[]).map((key) => {
  const [value, min, max, step, unit, group, label] = SPEC[key];
  return { key, value, min, max, step, unit, group, label };
});

export function defaultTuning(): Tuning {
  const t = {} as Tuning;
  for (const e of TUNING_ENTRIES) t[e.key] = e.value;
  return t;
}

/** Copies known, finite keys from `source` (a menu export) and clamps them. */
export function applyTuning(target: Tuning, source: Record<string, unknown>): void {
  for (const e of TUNING_ENTRIES) {
    const v = source[e.key];
    if (typeof v === 'number' && Number.isFinite(v)) target[e.key] = Math.min(e.max, Math.max(e.min, v));
  }
}
