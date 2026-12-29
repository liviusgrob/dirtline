// Shared by the scripts that look at the built game in Chrome.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Serves `dist` and answers when it can be reached. Call `kill` on the result. */
export async function serve(port) {
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', ...(process.env.DIST ? ['--outDir', process.env.DIST] : []), '--port', String(port), '--strictPort', '--bypass-lock'], { stdio: ['ignore', 'ignore', 'inherit'], cwd: ROOT });
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw new Error(`no server on port ${port}`);
    try { await fetch(`http://localhost:${port}/`); return server; } catch { await new Promise((r) => setTimeout(r, 250)); }
  }
  server.kill();
  throw new Error(`no answer on port ${port}`);
}

/** Chrome with software rendering, so the pictures are the same on every computer. */
export function launch(...more) {
  let playwright;
  try { playwright = createRequire(import.meta.url)('playwright'); } catch { throw new Error('Playwright is missing, see docs/SETUP-WINDOWS.md'); }
  return playwright.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', ...more] });
}
