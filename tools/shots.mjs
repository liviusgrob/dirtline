// Photographs the built game in Chrome (software rendering):
//   npm run build && node tools/shots.mjs [--size 960x540] [--scale 1] [--q high] [cam:t ...]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args.splice(i, 2)[1]; };
const [width, height] = opt('size', '1920x1080').split('x').map(Number);
const scale = Number(opt('scale', 1));
const quality = opt('q', 'high');
const out = opt('out', new URL('../.shots', import.meta.url).pathname);
const port = Number(opt('port', 4179));
const seed = opt('seed', 1);
const list = args.length ? args : ['chase:4.6', 'chase:9.6', 'hood:9.6', 'cockpit:9.6', 'track:4.6', 'track:9.6', 'track:13'];
fs.mkdirSync(out, { recursive: true });

const server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore', detached: true });
let failed = 0;
try {
  for (let i = 0; ; i++) { try { await fetch(`http://localhost:${port}/`); break; } catch (e) { if (i > 50) throw e; await new Promise((r) => setTimeout(r, 200)); } }
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const queue = [...list];
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const [cam, t] = job.split(':');
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
      const log = [];
      page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log.push(m.text().slice(0, 1500)); });
      page.on('pageerror', (e) => log.push(String(e)));
      const began = Date.now();
      await page.goto(`http://localhost:${port}/?shot=1&seed=${seed}&t=${t}&cam=${cam}&q=${quality}`);
      await page.waitForFunction(() => document.title === 'shot ready' || document.title === 'failed', null, { timeout: 280000, polling: 500 }).catch(() => log.push('timeout'));
      if ((await page.title()) !== 'shot ready') failed++;
      const file = `${out}/${cam}-${t}.png`;
      await page.screenshot({ path: file, timeout: 120000 });
      const info = await page.evaluate(() => { const r = window.dirtline?.renderer; return r ? `${r.info.render.calls} draws, ${(r.info.render.triangles / 1e6).toFixed(2)} M triangles` : ''; });
      console.log(file, `${((Date.now() - began) / 1000).toFixed(0)} s`, info, [...new Set(log)].slice(0, 4).join('\n'));
      await page.close();
    }
  };
  await Promise.all(Array.from({ length: Number(opt('jobs', 1)) }, worker));
  await browser.close();
} finally {
  process.kill(-server.pid);
}
process.exit(failed ? 1 : 0);
