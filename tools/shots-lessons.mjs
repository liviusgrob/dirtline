// Plays the Rally School in Chrome like a visitor who presses only what lights up,
// a quarter of a second late, and takes a picture of every lesson, of a mistake,
// of the race at the end and of practising a bend:
//   npm run build && npm run shots:lessons [-- --size 1280x720 --scale 1 --only drift,mistake --pad 1]
// `--pad 1` drives with a gamepad instead of the keyboard.
// Time is virtual and only the pictures are really drawn, so it takes a few minutes
// without a graphics card. It fails if a lesson cannot be finished with the keys.
import fs from 'node:fs';
import { launch, ROOT, serve } from './chrome.mjs';
import { Visitor } from './clockwork.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const [width, height] = opt('size', '1280x720').split('x').map(Number);
const out = opt('out', `${ROOT}.shots/lessons-${height}`), port = Number(opt('port', 4193));
const how = { width, height, scale: Number(opt('scale', 1)), pad: opt('pad', '') === '1', out, only: opt('only', '').split(',').filter(Boolean) };
const url = `http://localhost:${port}/?guest=1&q=${opt('q', 'medium')}`;
fs.mkdirSync(out, { recursive: true });

const at = (id, more) => `d.school?.lesson.id === '${id}' && d.school.state === 'drive' && ${more}`;
const past = (id, way) => at(id, `d.race.track.ahead(d.school.lesson.from, d.race.entries[0].at.s) > ${way} && d.race.track.ahead(d.school.lesson.from, d.race.entries[0].at.s) < 400`);
const LESSONS = [
  ['1-gas', at('gas', 'd.school.progress > 0.45')],
  ['2-steer', past('steer', 14)],
  ['2b-steer-second', at('steer', 'd.school.gates === 1')],
  ['3-brake', at('brake', "d.school.now.includes('brake')")],
  ['4-lift', at('lift', "d.school.progress > 0.2 && !d.school.now.includes('gas')")],
  ['5-drift', at('drift', 'd.school.progress > 0.6')],
  ['6-catch', at('catch', 'Math.abs(d.race.judge.slide) > 0.2')],
  ['7-jump', at('jump', 'd.race.sim.cars[0].state.airborne > 0.12')],
  ['8-joker', at('joker', 'd.school.progress > 0.55')],
];

const server = await serve(port);
let failed = false;
try {
  const browser = await launch();
  const visits = [
    // The whole way through.
    async () => {
      const v = await Visitor.open(browser, url, how);
      await v.press('Start Rally School');
      await v.watch(true);
      let clock = 0;
      for (const [name, when] of LESSONS) {
        clock += await v.run('lit', when);
        await v.shoot(name);
        if (name === '2b-steer-second') { clock += await v.run('lit', "d.school.state === 'passed' && d.school.lesson.id === 'steer'"); await v.shoot('2c-passed'); clock += await v.run('lit', "document.querySelector('.curtain:not([hidden])')"); await v.wait(0.5); await v.shoot('2d-curtain'); }
      }
      clock += await v.run('lit', "!d.school && d.race.field.length === 4 && d.race.phase === 'race'");
      console.log(`lessons done after ${clock.toFixed(0)} s`);
      clock += await v.run('race', 'd.race.time > 5');
      await v.shoot('9-race');
      clock += await v.run('race', "document.querySelector('.graduated:not([hidden])')", 150);
      await v.release();
      await v.wait(1);
      await v.shoot('10-done');
      console.log(`school with race: ${clock.toFixed(0)} s, ${await v.page.evaluate(() => JSON.stringify(window.dirtline.profile))}`);
      await v.calm();
      return v;
    },
    // Mistakes, more help, leaving out, a race with full help, and one bend alone.
    async () => {
      const v = await Visitor.open(browser, url, how);
      await v.press('Start Rally School');
      await v.watch(true);
      await v.run('lit', at('steer', 'd.school.progress >= 0'));
      await v.run(['KeyW', 'KeyA'], 'd.school.tries === 1');
      await v.run([], at('steer', "d.race.entries[0].at.s > d.school.lesson.from + 4"));
      await v.shoot('12-mistake');
      await v.run(['KeyD'], 'd.school.tries === 5');
      await v.wait(2.4);
      await v.shoot('13-next-lesson');
      await v.tap('Enter');
      await v.run('lit', "d.school.lesson.id === 'brake'", 5);
      await v.release();
      await v.tap('Escape');
      await v.run(null, "!d.school && document.querySelector('.main:not([hidden])')", 5);
      await v.press('Race');
      await v.run('race', "d.race.phase === 'race' && d.race.time > 20 && d.race.entries[0].at.s > 445", 90);
      await v.shoot('14-race-line');
      await v.tap('KeyC', 'KeyC');
      await v.run('race', 'd.race.entries[0].at.s > 462', 30);
      await v.shoot('17-onboard-line');
      await v.tap('KeyC', 'KeyC');
      await v.run('race', 'd.race.entries[0].at.s > 590', 30);
      await v.release();
      await v.tap('Escape');
      const before = await v.page.evaluate(() => [window.dirtline.race.time, window.dirtline.race.entries[0].total]);
      await v.press('Practice this bend');
      await v.run('race', 'd.practice.tries === 2');
      await v.run('race', 'd.race.entries[0].at.s > 500');
      await v.shoot('16-practice');
      await v.release();
      await v.tap('Escape');
      await v.press('Back to the race');
      const after = await v.page.evaluate(() => [window.dirtline.race.time, window.dirtline.race.entries[0].total]);
      if (JSON.stringify(before) !== JSON.stringify(after)) { v.failed = true; console.log('the race did not wait:', before, after); }
      await v.press('Continue');
      await v.run('race', `d.race.time > ${after[0] + 3}`, 10);
      await v.calm();
      return v;
    },
  ];
  for (const v of await Promise.all(visits.map((f) => f()))) failed ||= v.failed;
  await browser.close();
} finally {
  server.kill();
}
process.exit(failed ? 1 : 0);
