// What the game remembers about the player, in one versioned record in the
// browser. Later blocks add their own parts (coins, trophies, unlocked things,
// an account): raise VERSION and add a step to STEPS, old records grow with it.

import type { AidLevel } from './sim/aids.ts';
import { clamp } from './sim/math.ts';
import { FIRST, helpFor } from './sim/skill.ts';

export const HELPS = ['auto', 'full', 'light', 'off'] as const;
export type Help = (typeof HELPS)[number];

export interface Profile {
  version: number;
  driver: {
    /** 0..100, see sim/skill.ts. */
    rating: number;
    /** Step of the help that goes with it. */
    help: AidLevel;
    races: number;
    wins: number;
  };
  school: {
    /** The first visit is over: finished or skipped. */
    seen: boolean;
    done: boolean;
  };
  settings: { help: Help };
}

export interface Store { get: (key: string) => string | null; set: (key: string, value: string) => void }

const VERSION = 1;
const KEY = 'profile';
type Raw = Record<string, unknown>;

/** Step n turns a record of version n into version n + 1. */
const STEPS: ((old: Raw, store: Store) => Raw)[] = [
  // Up to phase 2 there were only loose entries: whoever chose a difficulty keeps about that one.
  (_, store) => {
    const rating = { medium: 50, hard: 75 }[store.get('level') ?? ''] ?? FIRST;
    return { version: 1, driver: { rating, help: helpFor(rating), races: 0, wins: 0 }, school: { seen: false, done: false }, settings: { help: 'auto' } };
  },
];

const record = (v: unknown): Raw => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Raw : {});
const number = (v: unknown, fallback: number, max = Infinity): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, max) : fallback);

/** Fills what is missing or damaged. Parts this version does not know stay as they are. */
function complete(raw: Raw): Profile {
  const driver = record(raw.driver), school = record(raw.school), settings = record(raw.settings);
  const rating = number(driver.rating, FIRST, 100);
  return {
    ...raw,
    version: number(raw.version, VERSION),
    driver: { ...driver, rating, help: Math.round(number(driver.help, helpFor(rating), 4)) as AidLevel, races: Math.floor(number(driver.races, 0)), wins: Math.floor(number(driver.wins, 0)) },
    school: { ...school, seen: school.seen === true, done: school.done === true },
    settings: { ...settings, help: HELPS.includes(settings.help as Help) ? settings.help as Help : 'auto' },
  };
}

export function loadProfile(store: Store): Profile {
  const text = store.get(KEY);
  let raw: Raw = {};
  if (text !== null) {
    try { raw = record(JSON.parse(text)); } catch { store.set(`${KEY}.damaged`, text); }
  }
  let version = number(raw.version, 0);
  while (version < VERSION) { raw = STEPS[version]!(raw, store); version++; }
  return complete(raw);
}

export function saveProfile(store: Store, profile: Profile): void { store.set(KEY, JSON.stringify(profile)); }

/** Help in the next race: chosen by hand, or by the rating. */
export function helpOf(p: Profile): AidLevel {
  return p.settings.help === 'auto' ? p.driver.help : ({ full: 4, light: 1, off: 0 } as const)[p.settings.help];
}
