// Draw calls and triangles of whole frames, shadows and post-processing included,
// with eight cars at many moments and from every camera. Fails above the budget.
// The window has the shape of the laptop of Livius: a wider picture shows more.
//   npm run build && npm run check:budget [-- --q medium --calls 400 --triangles 1500000 --size 480x252 --school 1]
// `--school 1`: the same on the ground of the Rally School.
import { launch, serve } from './chrome.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const quality = opt('q', 'medium');
const limit = { calls: Number(opt('calls', 400)), triangles: Number(opt('triangles', 1.5e6)) };
const [width, height] = opt('size', '480x252').split('x').map(Number);
const school = opt('school', '') === '1' ? '&school=1' : '';
const port = Number(opt('port', 4188));
const server = await serve(port);
let bad = false;
try {
  const browser = await launch();
  // The first car sees the empty road, the fifth has the field in front of it.
  const views = [['chase', 5], ['track', 5], ['track', 2], ['track', 1], ['hood', 5], ['cockpit', 5]];
  const rows = await Promise.all(views.map(async ([cam, place]) => {
    const page = await browser.newPage({ viewport: { width, height } });
    // Only counted, not drawn: there is no graphics card here, and the numbers come from three.js.
    await page.addInitScript(() => { for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[f] = () => {}; });
    await page.goto(`http://localhost:${port}/?shot=1&t=1&cam=${cam}&place=${place}&q=${quality}${school}`);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
    await page.waitForFunction(() => document.title === 'shot ready' || document.title === 'failed', null, { timeout: 120000 });
    if (await page.title() !== 'shot ready' || await page.evaluate(() => window.dirtline.renderer.getContext().isContextLost())) throw new Error(`${cam} ${place}: nothing to count. ${errors.join(' ')}`);
    return page.evaluate(({ cam, place, moments }) => {
      const { run, draw, renderer } = window.dirtline;
      const calls = [], triangles = [];
      for (let i = 0; i < moments; i++) { run(54 / moments); draw(); calls.push(renderer.info.render.calls); triangles.push(renderer.info.render.triangles); }
      const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
      return { camera: cam, place, frames: calls.length, 'calls mean': Math.round(mean(calls)), 'calls max': Math.max(...calls), 'triangles mean': Math.round(mean(triangles)), 'triangles max': Math.max(...triangles) };
    }, { cam, place, moments: cam === 'track' ? 36 : 18 });
  }));
  console.log(`${school ? 'Falkenried' : 'Lindenhof'}, quality ${quality}, eight cars, one lap, ${width} × ${height}`);
  console.table(rows);
  // A camera that counted nothing has not passed.
  if (rows.some((r) => !(r['calls mean'] > 20))) throw new Error('a view without draw calls');
  bad = rows.some((r) => r['calls max'] > limit.calls || r['triangles max'] > limit.triangles);
  console.log(bad ? 'over the budget' : `within ${limit.calls} draw calls and ${limit.triangles / 1e6} M triangles`);
  await browser.close();
} finally {
  server.kill();
}
process.exit(bad ? 1 : 0);
