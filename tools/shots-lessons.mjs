// Plays the tutorial in Chrome like a visitor, with real key presses, and takes a
// picture of every lesson, of a mistake, of the menus and of practising a bend:
//   npm run build && npm run shots:lessons [-- --size 1280x720 --scale 1 --only drift,menu --pad 1]
// `--pad 1` drives with a gamepad instead of the keyboard.
// Time is virtual and only the pictures are really drawn, so it takes a few minutes
// without a graphics card. It fails if a lesson cannot be finished with the keys.
import fs from 'node:fs';
import { launch, ROOT, serve } from './chrome.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const [width, height] = opt('size', '1280x720').split('x').map(Number);
const only = opt('only', '').split(',').filter(Boolean);
const out = opt('out', `${ROOT}.shots/lessons`);
const query = opt('query', '');
fs.mkdirSync(out, { recursive: true });

/** Runs in the page before anything else: a clock we turn by hand, and drawing on demand. */
function clockwork(pad) {
  const w = window.clockwork = { draw: true, time: 0, queue: [] };
  performance.now = () => w.time;
  window.requestAnimationFrame = (f) => w.queue.push(f);
  w.frame = () => { w.time += 1000 / 60; for (const f of w.queue.splice(0)) f(w.time); };
  const p = WebGL2RenderingContext.prototype;
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
    const real = p[name];
    p[name] = function (...a) { if (w.draw) real.apply(this, a); };
  }
  // ---- Fingers on the keys.
  const down = new Set();
  const button = () => ({ pressed: false, value: 0 });
  const stick = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, button) };
  if (pad) navigator.getGamepads = () => [stick];
  const squeeze = (code, on) => {
    if (code === 'KeyA' || code === 'KeyD') { stick.axes[0] = on ? (code === 'KeyA' ? -1 : 1) : 0; return; }
    const b = stick.buttons[{ KeyW: 7, KeyS: 6, Space: 0 }[code]];
    b.pressed = on; b.value = on ? 1 : 0;
  };
  const key = (code, on) => { if (pad && /^(Key[WASD]|Space)$/.test(code)) { squeeze(code, on); return; } if (on === down.has(code)) return; if (on) down.add(code); else down.delete(code); window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, bubbles: true, cancelable: true })); };
  w.tap = (code) => { key(code, true); key(code, false); };
  w.release = () => { for (const c of [...down]) key(c, false); };
  let owe = 0, cuts = -1, hand = 0;
  /** What somebody presses who does what the lesson says. */
  w.pupil = () => {
    const { race, school } = window.dirtline;
    if (race.phase !== 'race') return;
    const car = race.sim.cars[0], { at } = race.entries[0], id = school?.lesson.id;
    if (school && school.cuts !== cuts) { cuts = school.cuts; owe = 0; hand = 0; }
    const { driver } = race.aids;
    const before = driver.joker;
    if (id === 'joker' || (!school && race.entries[0].jokerLap === null)) driver.joker = 1;
    const wish = driver.drive(car, { limit: Infinity, shift: 0, late: 0, pace: 1 });
    driver.joker = before;
    if (id === 'steer') {
      // Points the nose at the next gate.
      const g = school.lesson.gates.find((x) => x.s > at.s + 2) ?? { s: 1030, d: 0 };
      const p = race.track.position(g.s + 3, g.d), { position: c, rotation: q, angular } = car.state;
      const nose = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
      const a = Math.atan2(p.x - c.x, p.z - c.z) - nose - angular.y * 0.25;
      const turn = Math.atan2(Math.sin(a), Math.cos(a));
      wish.steer = Math.abs(turn) > 0.04 ? Math.sign(turn) : 0;
    }
    // The joker lane needs the key held, not tapped.
    if (id !== 'steer' && race.entries[0].jokerLap === null && (!school || id === 'joker') && at.s > 775 && at.s < 830 && at.d < 5) wish.steer = 1;
    if (id === 'gas' || id === 'jump') wish.throttle = 1;
    if (id === 'lift') { wish.throttle = at.s > 1026 && at.s < 1085 ? 0 : 1; wish.brake = 0; }
    let space = false;
    if (id === 'drift' && at.s > 488 && hand < 22) { hand++; space = true; wish.steer = -1; wish.brake = 0; }
    if (id === 'catch') wish.steer = at.s < 988 ? 0 : race.judge.turned > 0.2 ? -1 : wish.steer;
    // Keys know only on and off: short presses add up to what is wanted.
    owe = Math.max(-1.5, Math.min(1.5, owe + wish.steer));
    const steer = Math.abs(owe) > 0.5 ? Math.sign(owe) : 0;
    owe -= steer;
    if (pad) stick.axes[0] = -steer; else { key('KeyA', steer > 0); key('KeyD', steer < 0); }
    key('KeyW', wish.throttle > 0.4); key('KeyS', wish.brake > 0.3); key('Space', space);
  };
  w.only = (codes) => { for (const c of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space']) key(c, codes.includes(c)); };
  /** Goes on until `until` is true; at most `limit` seconds. */
  w.run = (hands, until, limit) => {
    w.draw = false;
    const stop = new Function('d', `return ${until}`);
    for (let i = 0; i < limit * 60; i++) {
      if (stop(window.dirtline)) return i / 60;
      if (hands === 'pupil') w.pupil(); else if (hands) w.only(hands);
      w.frame();
    }
    return -1;
  };
  // Nothing may be made on the graphics card once the visitor drives.
  w.driving = false; w.made = {};
  for (const name of ['linkProgram', 'texStorage2D', 'texStorage3D', 'texImage2D', 'texImage3D', 'bufferData', 'renderbufferStorage']) {
    const real = p[name];
    p[name] = function (...a) { if (w.driving) w.made[name] = (w.made[name] ?? 0) + 1; return real.apply(this, a); };
  }
  /** Two real frames: the second has its predecessor for the motion blur. */
  w.shoot = () => { w.draw = true; w.frame(); w.frame(); w.draw = false; };
}

const s = (n) => `d.race.entries[0].at.s >= ${n}`;
const at = (id, more) => `d.school?.lesson.id === '${id}' && ${more}`;
const LESSONS = [
  ['1-gas', at('gas', 'd.school.progress > 0.45')],
  ['2-steer', at('steer', s(950))],
  ['3-brake', at('brake', s(128))],
  ['4-lift', at('lift', s(1052))],
  ['5-drift', at('drift', 'd.school.progress > 0.6')],
  ['6-catch', at('catch', 'Math.abs(d.race.judge.slide) > 0.25')],
  ['7-jump', at('jump', 'd.race.sim.cars[0].state.airborne > 0.12')],
  ['8-joker', at('joker', s(822))],
];

const server = await serve(4193);
let failed = false;
try {
  const browser = await launch();
  const open = async (more) => {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(opt('scale', 1)) });
    page.on('pageerror', (e) => { failed = true; console.log('error:', e.message); });
    page.on('console', (m) => { if (m.type() === 'error') { failed = true; console.log('error:', m.text().slice(0, 400)); } });
    await page.addInitScript(clockwork, opt('pad', '') === '1');
    await page.goto(`http://localhost:4193/?guest=1&q=${opt('q', 'medium')}&${more}`);
    // Nothing turns the clock while the page is loading; a few frames help the loading screen away.
    for (let i = 0; i < 400; i++) {
      if (await page.evaluate(() => { window.clockwork.draw = false; for (let k = 0; k < 4; k++) window.clockwork.frame(); return window.clockwork.driving = !!window.dirtline?.started && !document.getElementById('loading'); })) return page;
      await page.waitForTimeout(150);
    }
    throw new Error('the game did not start');
  };
  const run = async (page, hands, until, limit = 60) => {
    const took = await page.evaluate(([h, u, l]) => window.clockwork.run(h, u, l), [hands, until, limit]);
    if (took < 0) throw new Error(`never happened: ${until} (${await page.evaluate(() => { const { school } = window.dirtline; return school ? `${school.lesson.id}, ${school.tries} tries, ${school.message}` : ''; })})`);
    return took;
  };
  const shoot = async (page, name) => {
    if (only.length && !only.some((o) => name.includes(o))) return;
    await page.evaluate(() => window.clockwork.shoot());
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}/${name}.png`, timeout: 120000 });
    console.log(name, await page.evaluate(() => { const r = window.dirtline.renderer.info.render; return `${r.calls} draws, ${(r.triangles / 1e6).toFixed(2)} M triangles`; }));
  };
  const calm = async (page) => { const made = await page.evaluate(() => window.clockwork.made); if (Object.keys(made).length) { failed = true; console.log('made while driving:', made); } };
  const button = (page, text) => page.evaluate((t) => { const b = [...document.querySelectorAll('#ui button')].find((x) => x.offsetParent && x.textContent.startsWith(t)); if (!b) throw new Error(`no button ${t}`); b.click(); }, text);

  await Promise.all([
    // The whole way through the lessons.
    (async () => {
      const page = await open(query);
      let clock = 0;
      for (const [name, when] of LESSONS) { clock += Math.max(0, await run(page, 'pupil', when)); await shoot(page, name); }
      clock += await run(page, 'pupil', "!d.school && d.race.field.length === 4 && d.race.phase === 'race'");
      console.log(`lessons done after ${clock.toFixed(0)} s`);
      clock += await run(page, 'pupil', 'd.race.time > 5');
      await shoot(page, '9-race');
      clock += await run(page, 'pupil', "document.querySelector('.result:not([hidden])')", 150);
      await shoot(page, '10-result');
      console.log(`tutorial with race: ${clock.toFixed(0)} s, ${await page.evaluate(() => JSON.stringify(window.dirtline.profile))}`);
      await button(page, 'Main menu');
      await page.evaluate(() => window.clockwork.release());
      await run(page, null, 'd.race.time > 9');
      await shoot(page, '11-menu');
      await calm(page);
    })(),
    // Mistakes, skipping, a race with full help, and one bend alone.
    (async () => {
      const page = await open(query);
      await run(page, 'pupil', "d.school.lesson.id === 'brake'");
      await run(page, ['KeyW'], 'd.school.tries === 1');
      await run(page, ['KeyW'], s(80));
      await shoot(page, '12-mistake');
      await run(page, ['KeyW'], 'd.school.tries === 3');
      await run(page, ['KeyW'], s(100));
      await shoot(page, '13-more-help');
      await page.evaluate(() => { window.clockwork.release(); window.clockwork.tap('Escape'); });
      await run(page, null, "!d.school && document.querySelector('.start:not([hidden])')", 5);
      await button(page, 'Race');
      await run(page, 'pupil', `d.race.phase === 'race' && d.race.time > 20 && ${s(445)}`, 90);
      await shoot(page, '14-race-line');
      await page.evaluate(() => { window.clockwork.tap('KeyC'); window.clockwork.tap('KeyC'); });
      await run(page, 'pupil', s(462), 30);
      await shoot(page, '17-onboard-line');
      await page.evaluate(() => { window.clockwork.tap('KeyC'); window.clockwork.tap('KeyC'); });
      await run(page, 'pupil', s(590), 30);
      await page.evaluate(() => { window.clockwork.release(); window.clockwork.tap('Escape'); });
      await shoot(page, '15-pause');
      const before = await page.evaluate(() => [window.dirtline.race.time, window.dirtline.race.entries[0].total]);
      await button(page, 'Practice this bend');
      await run(page, 'pupil', 'd.practice.tries === 2');
      await run(page, 'pupil', s(500));
      await shoot(page, '16-practice');
      await page.evaluate(() => { window.clockwork.release(); window.clockwork.tap('Escape'); });
      await button(page, 'Back to the race');
      const after = await page.evaluate(() => [window.dirtline.race.time, window.dirtline.race.entries[0].total]);
      if (JSON.stringify(before) !== JSON.stringify(after)) { failed = true; console.log('the race did not wait:', before, after); }
      await button(page, 'Continue');
      await run(page, 'pupil', `d.race.time > ${after[0] + 3}`, 10);
      await calm(page);
    })(),
  ]);
  await browser.close();
} finally {
  server.kill();
}
process.exit(failed ? 1 : 0);
