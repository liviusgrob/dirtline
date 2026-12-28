// Dust may hide a car in front of the camera for at most one second. Drives the
// first 32 seconds of a race with each car camera in turn, draws only every
// tenth moment's lists, and measures on 45 points of every car how much of it
// the drawn dust lets through, with the same falloff as the shader.
//   npm run build && npm run check:dust
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const port = 4186;
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort', '--bypass-lock'], { stdio: 'ignore', cwd: new URL('..', import.meta.url).pathname });
let bad = false;
try {
  for (let i = 0; i < 60; i++) { try { await fetch(`http://localhost:${port}/`); break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const rows = await Promise.all([['chase', 1], ['chase', 4], ['chase', 8], ['cockpit', 6], ['track', 2]].map(async ([cam, place]) => {
    const page = await browser.newPage({ viewport: { width: 256, height: 144 } });
    await page.goto(`http://localhost:${port}/?shot=1&t=0&cam=${cam}&place=${place}&q=high`);
    await page.waitForFunction(() => document.title !== 'DIRTLINE', null, { timeout: 90000 });
    return page.evaluate(([cam, place]) => {
      const d = window.dirtline;
      const V = d.camera.position.constructor;
      const STEP = 0.1;
      const hidden = {}, longest = {};
      let least = 1, seen = 0, thickest = 0;
      const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
      for (let t = 0; t < 32; t += STEP) {
        d.run(STEP);
        const cam = d.camera, states = d.sim.cars.map((c) => c.state);
        d.effects.render(cam, states);
        const g = d.effects.group.children[0].geometry;
        const place = g.getAttribute('aPlace'), look = g.getAttribute('aLook'), n = g.instanceCount;
        states.forEach((s, i) => {
          if (i === d.hero.index) return;
          const root = d.fleet.cars[i].root;
          let through = 0, points = 0;
          for (const x of [-0.8, 0, 0.8]) for (const y of [0.3, 0.7, 1.1]) for (const z of [-2, -1, 0, 1, 2]) {
            const p = new V(x, y, z).applyMatrix4(root.matrixWorld);
            const ndc = p.clone().project(cam);
            const way = p.clone().sub(cam.position), l = way.length();
            if (Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1 || ndc.z > 1 || l > 80) continue;
            way.divideScalar(l);
            let light = 1;
            for (let k = 0; k < n; k++) {
              const ox = place.getX(k) - cam.position.x, oy = place.getY(k) - cam.position.y, oz = place.getZ(k) - cam.position.z;
              const along = ox * way.x + oy * way.y + oz * way.z;
              if (along < 0 || along > l) continue;
              const r = Math.sqrt(Math.max(0, ox * ox + oy * oy + oz * oz - along * along)) / (place.getW(k) / 2);
              if (r >= 1) continue;
              const body = 1 - smooth(0.15, 1, r);
              light *= 1 - body * body * look.getX(k);
            }
            through += light;
            points++;
          }
          if (points < 8) { hidden[i] = 0; return; }
          const share = through / points;
          seen++;
          least = Math.min(least, share);
          thickest = Math.max(thickest, n);
          // Below a tenth of its contrast a car can no longer be made out.
          hidden[i] = share < 0.1 ? (hidden[i] ?? 0) + STEP : 0;
          longest[i] = Math.max(longest[i] ?? 0, hidden[i]);
        });
      }
      return { camera: `${cam}, place ${place}`, 'cars seen (moments)': seen, 'most puffs': thickest, 'least visible': `${(100 * least).toFixed(0)} %`, 'longest hidden (s)': +Math.max(0, ...Object.values(longest)).toFixed(1) };
    }, [cam, place]);
  }));
  console.table(rows);
  bad = rows.some((r) => r['longest hidden (s)'] > 1 || r['cars seen (moments)'] < 100);
  await browser.close();
} finally {
  server.kill();
}
process.exit(bad ? 1 : 0);
