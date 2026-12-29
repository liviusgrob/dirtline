// Walks through every menu of the built game with the keys and takes a picture of each:
//   npm run build && npm run shots:menus [-- --size 1920x1080 --scale 1 --only main,pause]
import fs from 'node:fs';
import { launch, ROOT, serve } from './chrome.mjs';
import { Visitor } from './clockwork.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const [width, height] = opt('size', '1280x720').split('x').map(Number);
const out = opt('out', `${ROOT}.shots/menus-${height}`), port = Number(opt('port', 4194));
const how = { width, height, scale: Number(opt('scale', 1)), out, only: opt('only', '').split(',').filter(Boolean) };
const url = `http://localhost:${port}/?guest=1&q=${opt('q', 'medium')}`;
fs.mkdirSync(out, { recursive: true });
const server = await serve(port);
let failed = false;
try {
  const browser = await launch();
  const visits = [
    async () => {
      const v = await Visitor.open(browser, url, how);
      await v.wait(4);
      await v.shoot('1-start-first');
      await v.tap('ArrowDown', 'Enter');
      await v.wait(2);
      await v.shoot('3-main-delta');
      await v.tap('ArrowRight');
      await v.wait(1);
      await v.tap('ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight');
      await v.wait(1);
      await v.shoot('4-main-e30');
      await v.tap('Escape');
      await v.wait(4);
      await v.shoot('2-start-later');
      return v;
    },
    async () => {
      const v = await Visitor.open(browser, url, how);
      await v.press('Main menu');
      await v.tap('ArrowUp', 'Enter');
      await v.wait(1);
      await v.shoot('6-settings-driving');
      await v.tap('KeyE'); await v.shoot('7-settings-picture');
      await v.tap('KeyE'); await v.shoot('8-settings-controls');
      await v.tap('KeyE'); await v.shoot('9-settings-game');
      await v.tap('ArrowDown', 'Enter'); await v.shoot('10-credits');
      await v.tap('Escape', 'Escape', 'ArrowDown', 'Enter');
      await v.wait(0.9);
      await v.watch(true);
      await v.run('race', "d.race.phase === 'race' && d.race.time > 14 && d.race.entries[0].at.s > 440", 90);
      await v.shoot('11-race');
      await v.release();
      await v.tap('Escape');
      await v.shoot('5-pause');
      await v.tap('Escape');
      await v.wait(0.5);
      await v.shoot('12-countdown');
      await v.wait(4);
      await v.watch(false);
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
