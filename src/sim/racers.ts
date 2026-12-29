// The eight drivers. They differ in how they drive, not in what their cars can do.

import type { CarId } from '../cars/index.ts';
import { clamp, lerp } from './math.ts';

export interface Racer {
  name: string;
  /** Three letters for the timing tower. */
  short: string;
  number: number;
  car: CarId;
  /** One line for the driver card. */
  style: string;
  /** Share of the grip used in bends and under braking. */
  pace: number;
  /** Seconds between the green light and the clutch. */
  reaction: number;
  /** 0..1: how small a gap is enough for an attack. */
  aggression: number;
  /** Chance of a mistake per bend, without pressure. */
  slips: number;
  /** How much pressure from behind adds to that. */
  nerves: number;
  /** Lap planned for the joker: early, late, or when stuck behind someone. */
  joker: 'early' | 'late' | 'free';
}

/** The order matches the liveries. */
export const RACERS: Racer[] = [
  { name: 'Mira Falk', short: 'FAL', number: 7, car: 'delta', style: 'Clean and quick', pace: 0.945, reaction: 0.27, aggression: 0.5, slips: 0.006, nerves: 0.8, joker: 'free' },
  { name: 'Jonas Brandt', short: 'BRA', number: 21, car: 'e30', style: 'Brakes last', pace: 0.95, reaction: 0.29, aggression: 0.95, slips: 0.016, nerves: 0.7, joker: 'free' },
  { name: 'Lena Okafor', short: 'OKA', number: 3, car: 'delta', style: 'Rocket at the start', pace: 0.938, reaction: 0.17, aggression: 0.6, slips: 0.01, nerves: 1.2, joker: 'late' },
  { name: 'Theo Lindqvist', short: 'LIN', number: 44, car: 'e30', style: 'Never makes a mistake', pace: 0.94, reaction: 0.31, aggression: 0.35, slips: 0.002, nerves: 0.4, joker: 'early' },
  { name: 'Sofia Marchetti', short: 'MAR', number: 12, car: 'delta', style: 'Flat out or in the tyres', pace: 0.962, reaction: 0.25, aggression: 0.85, slips: 0.026, nerves: 1.4, joker: 'early' },
  { name: 'Emil Hartwig', short: 'HAR', number: 58, car: 'e30', style: 'Waits for the right moment', pace: 0.943, reaction: 0.28, aggression: 0.45, slips: 0.007, nerves: 0.6, joker: 'free' },
  { name: 'Nora Castell', short: 'CAS', number: 9, car: 'delta', style: 'Fights for every metre', pace: 0.945, reaction: 0.22, aggression: 0.9, slips: 0.013, nerves: 0.9, joker: 'late' },
  { name: 'Viktor Sandahl', short: 'SAN', number: 33, car: 'e30', style: 'Fast, but fragile nerves', pace: 0.955, reaction: 0.26, aggression: 0.6, slips: 0.014, nerves: 2.2, joker: 'free' },
];

/** The same cars and the same grip; slower drivers only use less of it. */
export interface Level {
  /** Added to the share of the grip everyone uses. Never above zero. */
  pace: number;
  /** From the slowest to the fastest: a beginners' race has a mixed field, so there is always somebody to fight with. */
  spread: number;
  aggression: number;
  slips: number;
  reaction: number;
}
export type Difficulty = 'easy' | 'medium' | 'hard';
/** Fixed levels for tests in the terminal and for the television mode. */
export const DIFFICULTY: Record<Difficulty, Level> = {
  easy: { pace: -0.13, spread: 0, aggression: 0.5, slips: 1.5, reaction: 0.25 },
  medium: { pace: -0.06, spread: 0, aggression: 0.8, slips: 1.2, reaction: 0.1 },
  hard: { pace: 0, spread: 0, aggression: 1, slips: 1, reaction: 0 },
};

/** Opponents for a driver rating of 0..1; at 1 they are `hard`. */
export function levelFor(strength: number): Level {
  const s = clamp(strength, 0, 1);
  return { pace: lerp(-0.4, 0, s), spread: lerp(0.32, 0, s), aggression: lerp(0.3, 1, s), slips: lerp(1.5, 1, s), reaction: lerp(0.5, 0, s) };
}
