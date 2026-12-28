// All cars of the game. A new car needs its own file and a line here.
import { delta } from './delta.ts';
import { e30 } from './e30.ts';
import type { CarSpec } from './types.ts';

export const CARS = { delta, e30 } satisfies Record<string, CarSpec>;
export type CarId = keyof typeof CARS;
export const CAR_IDS = Object.keys(CARS) as CarId[];
export const isCar = (id: string | null): id is CarId => id !== null && id in CARS;

export type { CarSpec, Livery, XYZ } from './types.ts';
