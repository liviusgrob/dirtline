// Draw calls and triangles of whole frames, shadows and post-processing included,
// with eight cars at many moments and from every camera. Fails above the budget.
//   npm run build && npm run check:budget [-- --q medium --calls 400 --triangles 1500000]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const quality = opt('q', 'medium');
const limit = { calls: Number(opt('calls', 400)), triangles: Number(opt('triangles', 1.5e6)) };
const port = 4188;
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort', '--bypass-lock'], { stdio: 'ignore', cwd: new URL('..', import.meta.url).pathname });
let bad = false;
try {
  for (let i = 0; i < 60; i++) { try { await fetch(`http://localhost:${port}/`); break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const rows = await Promise.all(['chase', 'track', 'hood', 'cockpit'].map(async (cam) => {
    const page = await browser.newPage({ viewport: { width: 256, height: 144 } });
    await page.goto(`http://localhost:${port}/?shot=1&t=3&cars=8&cam=${cam}&q=${quality}`);
    await page.waitForFunction(() => document.title !== 'DIRTLINE', null, { timeout: 90000 });
    return page.evaluate((cam) => {
      const { run, draw, renderer } = window.dirtline;
      const calls = [], triangles = [];
      for (let i = 0; i < 15; i++) { run(1.7); draw(); calls.push(renderer.info.render.calls); triangles.push(renderer.info.render.triangles); }
      const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
      return { camera: cam, frames: calls.length, 'calls mean': Math.round(mean(calls)), 'calls max': Math.max(...calls), 'triangles mean': Math.round(mean(triangles)), 'triangles max': Math.max(...triangles) };
    }, cam);
  }));
  console.log(`quality ${quality}, eight cars, 15 moments over 25 s`);
  console.table(rows);
  bad = rows.some((r) => r['calls max'] > limit.calls || r['triangles max'] > limit.triangles);
  console.log(bad ? 'over the budget' : `within ${limit.calls} draw calls and ${limit.triangles / 1e6} M triangles`);
  await browser.close();
} finally {
  server.kill();
}
process.exit(bad ? 1 : 0);
