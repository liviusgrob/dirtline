import assert from 'node:assert/strict';
import { test } from 'node:test';
import { helpOf, loadProfile, saveProfile, type Store } from '../src/profile.ts';
import { FIRST } from '../src/sim/skill.ts';

const memory = (start: Record<string, string> = {}): Store & { data: Record<string, string> } => {
  const data = { ...start };
  return { data, get: (k) => data[k] ?? null, set: (k, v) => { data[k] = v; } };
};

test('a new visitor starts with the first rating, full help and an unseen tutorial', () => {
  const p = loadProfile(memory());
  assert.equal(p.version, 1);
  assert.equal(p.driver.rating, FIRST);
  assert.equal(helpOf(p), 4);
  assert.deepEqual([p.school.seen, p.settings.help], [false, 'auto']);
});

test('who chose a difficulty before keeps about that one', () => {
  assert.equal(loadProfile(memory({ level: 'hard' })).driver.rating, 75);
  assert.equal(loadProfile(memory({ level: 'easy' })).driver.rating, FIRST);
});

test('the profile survives saving, with parts a later version has added', () => {
  const store = memory();
  const p = loadProfile(store);
  p.driver.rating = 61;
  p.settings.help = 'light';
  saveProfile(store, { ...p, coins: 120 } as typeof p);
  const back = loadProfile(store) as typeof p & { coins: number };
  assert.deepEqual([back.driver.rating, helpOf(back), back.coins], [61, 1, 120]);
});

test('damaged records do no harm and are kept aside', () => {
  const store = memory({ profile: '{"version":1,"driver":' });
  assert.equal(loadProfile(store).driver.rating, FIRST);
  assert.equal(store.data['profile.damaged'], '{"version":1,"driver":');
  const odd = loadProfile(memory({ profile: '{"version":1,"driver":{"rating":"x","help":99,"races":-3},"settings":{"help":"max"}}' }));
  assert.deepEqual([odd.driver.rating, odd.driver.help, odd.driver.races, odd.settings.help], [FIRST, 4, 0, 'auto']);
});
