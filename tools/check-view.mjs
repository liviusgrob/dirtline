// Free view for the cameras in the car: 105 rays per camera and model against
// every visible triangle of the body. Run after `npm run build`: node tools/check-view.mjs
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const port = 4187;
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort', '--bypass-lock'], { stdio: 'ignore', cwd: new URL('..', import.meta.url).pathname });
let blocked = 0;
try {
  for (let i = 0; i < 60; i++) { try { await fetch(`http://localhost:${port}/`); break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  await page.goto(`http://localhost:${port}/?shot=1&t=0.1&cam=hood&q=low`);
  await page.waitForFunction(() => document.title === 'shot ready', null, { timeout: 90000 });
  const result = await page.evaluate(() => {
    const { fleet, camera } = window.dirtline;
    const V = camera.position.constructor;
    const out = {};
    const models = fleet.cars.filter((c, i) => fleet.cars.findIndex((o) => o.spec === c.spec) === i);
    for (const car of models) for (const mount of ['hood', 'cockpit']) {
      const o = car.mounts[mount];
      const tris = [];
      for (const { geometry, matrix, names } of fleet.parts(car)) {
        const p = geometry.getAttribute('position'), ix = geometry.index, kind = geometry.getAttribute('aSurf');
        for (const { name, start, count } of names) for (let i = start; i < start + count; i += 3) {
          // The driver is not drawn from the inside.
          if (kind.getZ(ix.getX(i)) === 6) continue;
          tris.push([...[0, 1, 2].map((k) => new V().fromBufferAttribute(p, ix.getX(i + k)).applyMatrix4(matrix)), name]);
        }
      }
      if (tris.length < 20000) throw new Error(`only ${tris.length} triangles to test against`);
      const hits = {};
      let rays = 0;
      for (let ax = -28; ax <= 28; ax += 4) for (let ay = -2; ay <= 16; ay += 3) {
        const dir = new V(Math.tan(ax / 57.3), Math.tan(ay / 57.3), 1).normalize();
        rays++;
        for (const [a, b, c, name] of tris) {
          const e1 = b.clone().sub(a), e2 = c.clone().sub(a), h = dir.clone().cross(e2), det = e1.dot(h);
          if (Math.abs(det) < 1e-9) continue;
          const s = o.clone().sub(a), u = s.dot(h) / det;
          if (u < 0 || u > 1) continue;
          const q = s.cross(e1), w = dir.dot(q) / det;
          if (w < 0 || u + w > 1 || e2.dot(q) / det < 1e-4) continue;
          hits[name || 'unnamed'] = (hits[name || 'unnamed'] ?? 0) + 1;
          break;
        }
      }
      out[`${car.spec.name}, ${mount}`] = { rays, hits };
    }
    return out;
  });
  if (Object.keys(result).length < 4) throw new Error('expected two models with two cameras each');
  for (const [mount, { rays, hits }] of Object.entries(result)) {
    const n = Object.values(hits).reduce((a, b) => a + b, 0);
    blocked += n;
    console.log(`${mount}: ${rays - n} of ${rays} rays free`, n ? hits : '');
  }
  await browser.close();
} finally {
  server.kill();
}
process.exit(blocked ? 1 : 0);
