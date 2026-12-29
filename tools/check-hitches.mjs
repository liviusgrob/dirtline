// Nothing may be made on the graphics card while driving. Runs the whole
// performance test at 60 frames per second in virtual time, with an empty
// browser profile and no shader cache. Drawing itself is skipped (there is no
// graphics card here), every command around it is real. After the loading
// screen has gone it reports
//   - new shader programs, textures and buffers
//   - new pairs of shader and vertex layout or target: the Windows driver
//     translates a shader again for each of them, at the moment of drawing
// The same for a visit from the start screen through the Rally School, over to the
// other track for its last race, to the menu, a race and the practice of a bend.
// `slowest` is the real time the processor spent on one frame, without drawing:
// `open` while the picture can be seen, `behind` while the curtain covers it.
//   npm run build && npm run check:hitches [-- "bench=1&q=high"]
import { launch, serve } from './chrome.mjs';

const queries = process.argv.slice(2).length ? process.argv.slice(2) : ['bench=1', 'guest=1&q=medium&visit=1'];
const port = 4189;
const server = await serve(port);

/** Runs in the page before anything else. */
function spy() {
  const log = window.spy = { driving: false, made: {}, seen: new Set(), late: {}, frames: 0, slowest: { open: 0, behind: 0 }, marks: {}, startedCovered: null };
  let time = 0;
  const clock = performance.now.bind(performance);
  performance.now = () => time;
  const queue = [];
  window.requestAnimationFrame = (f) => queue.push(f);
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    setTimeout(() => channel.port2.postMessage(0), window.spy.driving ? 0 : 10);
    // Time stands still while the page is loading.
    if (!queue.length) return;
    time += 1000 / 60;
    if (log.driving) log.frames++;
    const now = queue.splice(0);
    const began = clock(), curtain = document.querySelector('.curtain:not([hidden])');
    // As the player last saw it, not as this frame leaves it.
    const kind = curtain && parseFloat(curtain.style.getPropertyValue('--x')) === 0 ? 'behind' : 'open';
    for (const f of now) f(time);
    const took = clock() - began;
    if (log.driving && took > log.slowest[kind]) { log.slowest[kind] = Math.round(took); log.marks[kind] = `at ${(time / 1000).toFixed(1)} s`; }
  };
  channel.port2.postMessage(0);

  const p = WebGL2RenderingContext.prototype;
  const wrap = (name, before, skip = false) => {
    const real = p[name];
    p[name] = function (...a) { before.call(this, a); return skip ? undefined : real.apply(this, a); };
  };
  for (const name of ['linkProgram', 'texStorage2D', 'texStorage3D', 'texImage2D', 'texImage3D', 'compressedTexSubImage2D', 'compressedTexSubImage3D', 'bufferData', 'renderbufferStorage']) {
    wrap(name, () => { if (log.driving) log.made[name] = (log.made[name] ?? 0) + 1; });
  }
  let vao = null, program = null, target = null;
  const layouts = new Map(), targets = new Map([[null, 'screen']]);
  const layout = () => { let l = layouts.get(vao); if (!l) layouts.set(vao, l = {}); return l; };
  const vertexArray = p.bindVertexArray;
  p.bindVertexArray = function (v) { vao = v; return vertexArray.call(this, v); };
  wrap('vertexAttribPointer', ([i, size, type, norm]) => { layout()[i] = `${size}.${type}.${norm ? 1 : 0}`; });
  wrap('vertexAttribIPointer', ([i, size, type]) => { layout()[i] = `${size}.${type}.i`; });
  wrap('useProgram', ([x]) => { program = x; });
  wrap('bindFramebuffer', ([, f]) => { target = f; });
  wrap('drawBuffers', ([list]) => { targets.set(target, list.join()); });
  let ids = 0;
  const id = new WeakMap();
  const draw = function () {
    if (!id.has(program)) id.set(program, ++ids);
    const l = layout();
    const key = `${id.get(program)}|${Object.keys(l).map((k) => `${k}:${l[k]}`).join(' ')}|${targets.get(target) ?? 'default'}`;
    if (log.seen.has(key)) return;
    log.seen.add(key);
    if (log.driving) {
      const known = window.dirtline?.renderer.info.programs.find((q) => q.program === program);
      log.late[`${known?.name ?? '?'} #${id.get(program)} at ${(time / 1000).toFixed(1)} s | ${key.split('|').slice(1).join('|')}`] = this.getShaderSource(this.getAttachedShaders(program)[1]).split('\n').filter((l) => /uniform|SHADER_NAME/.test(l)).slice(0, 40).join(' ').replace(/\s+/g, ' ').slice(-500);
    }
  };
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) wrap(name, draw, true);
}

/** The way of a new player: school, menu, other car and paint, a race, pause and practice. */
async function visit(page) {
  const wait = async (n) => { const to = await page.evaluate((n) => window.spy.frames + n, n); await page.waitForFunction((to) => window.spy.frames >= to, to, { timeout: 100000, polling: 20 }); };
  const press = async (...keys) => { for (const k of keys) { await page.keyboard.down(k); await wait(4); await page.keyboard.up(k); await wait(8); } };
  await wait(60);
  await press('Enter');
  await page.waitForFunction(() => window.dirtline.school, null, { timeout: 60000 });
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.dirtline.school.lesson.id === 'steer', null, { timeout: 60000 });
  await page.keyboard.down('KeyA');
  await wait(400);
  await page.keyboard.up('KeyA');
  await page.keyboard.up('KeyW');
  // On to the last race of the school, which is on the other track.
  await page.evaluate(() => { const s = window.dirtline.school; while (s.index < 7) s.skip(); s.tries = 5; });
  await press('Enter');
  await page.waitForFunction(() => !window.dirtline.school && window.dirtline.race.field.length === 4 && window.dirtline.race.phase === 'race', null, { timeout: 60000 });
  await page.keyboard.down('KeyW');
  await wait(200);
  await page.keyboard.up('KeyW');
  await press('Escape');
  await wait(90);
  await press('ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowUp', 'ArrowUp', 'Enter');
  await page.waitForFunction(() => window.dirtline.race.phase === 'race', null, { timeout: 60000 });
  await page.keyboard.down('KeyW');
  await wait(500);
  for (let i = 0; i < 4; i++) await press('KeyC');
  await page.keyboard.up('KeyW');
  await press('Escape', 'ArrowDown', 'Enter');
  await wait(300);
  const { school, practice } = await page.evaluate(() => ({ school: !!window.dirtline.school, practice: !!window.dirtline.practice }));
  if (school || !practice) throw new Error('the visit did not get to the practice');
}

let bad = false;
try {
  await Promise.all(queries.map(async (query) => {
    // A new process with a new profile: no cache of any kind.
    const browser = await launch('--disable-gpu-shader-disk-cache', '--disk-cache-size=1');
    const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.addInitScript(spy);
    await page.goto(`http://localhost:${port}/?${query}`);
    await page.waitForFunction(() => {
      if (!window.dirtline?.started) return false;
      const cover = document.getElementById('loading');
      window.spy.startedCovered = !!cover && getComputedStyle(cover).visibility !== 'hidden' && Number(getComputedStyle(cover).opacity) > 0;
      return window.spy.driving = true;
    }, null, { timeout: 60000, polling: 5 });
    if (query.includes('bench')) await page.waitForSelector('.result pre', { timeout: 80000 });
    else if (query.includes('visit')) await visit(page);
    else await page.waitForFunction(() => window.spy.frames > 2400, null, { timeout: 100000 });
    const { made, late, frames, startedCovered, slowest, marks } = await page.evaluate(() => window.spy);
    console.log(`\n${query}: ${frames} frames; created while driving:`, made, 'first drawn while driving:', late, `loading screen still visible at the start: ${startedCovered}; slowest frame in ms:`, slowest, marks);
    if (errors.length) console.log('errors:', errors);
    bad ||= errors.length > 0 || startedCovered || Object.keys(made).length > 0 || Object.keys(late).length > 0;
    await browser.close();
  }));
} finally {
  server.kill();
}
process.exit(bad ? 1 : 0);
