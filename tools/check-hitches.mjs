// Nothing may be created on the graphics card while driving: counts shader
// programs, texture allocations and new vertex buffers after the loading screen
// has gone, with eight cars through all cameras. Also reads the test report.
//   npm run build && npm run check:hitches
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const port = 4189;
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort', '--bypass-lock'], { stdio: 'ignore', cwd: new URL('..', import.meta.url).pathname });
let bad = false;
try {
  for (let i = 0; i < 60; i++) { try { await fetch(`http://localhost:${port}/`); break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 256, height: 144 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    window.made = {};
    const p = WebGL2RenderingContext.prototype;
    for (const name of ['linkProgram', 'texStorage2D', 'texStorage3D', 'texImage2D', 'compressedTexSubImage2D', 'compressedTexSubImage3D', 'bufferData', 'renderbufferStorage']) {
      const real = p[name];
      p[name] = function (...a) { window.made[name] = (window.made[name] ?? 0) + 1; return real.apply(this, a); };
    }
  });
  await page.goto(`http://localhost:${port}/?bench=1`);
  await page.waitForFunction(() => document.querySelector('.note.on')?.textContent.includes('Performance'), null, { timeout: 90000 });
  await page.evaluate(() => { window.made = {}; });
  await page.waitForSelector('.result pre', { timeout: 100000 });
  const { made, text } = await page.evaluate(() => ({ made: window.made, text: document.querySelector('.result pre').textContent }));
  console.log(text);
  console.log('\ncreated while driving:', made);
  if (errors.length) console.log('errors:', errors);
  bad = errors.length > 0 || Object.values(made).some((n) => n > 0);
  await browser.close();
} finally {
  server.kill();
}
process.exit(bad ? 1 : 0);
