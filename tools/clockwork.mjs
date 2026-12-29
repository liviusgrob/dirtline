// A visitor made of code: opens the game in Chrome with a clock that is turned by
// hand and draws only the pictures that are wanted. Used by the picture scripts.

/** Runs in the page before anything else. */
function clockwork(pad) {
  const w = window.clockwork = { draw: true, time: 0, queue: [], slowest: 0 };
  performance.now = () => w.time;
  window.requestAnimationFrame = (f) => w.queue.push(f);
  w.frame = () => { w.time += 1000 / 60; for (const f of w.queue.splice(0)) f(w.time); };
  const p = WebGL2RenderingContext.prototype;
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
    const real = p[name];
    p[name] = function (...a) { if (w.draw) real.apply(this, a); };
  }
  // ---- Fingers on the keys.
  const down = new Set();
  const button = () => ({ pressed: false, value: 0 });
  const stick = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, button) };
  if (pad) navigator.getGamepads = () => [stick];
  const squeeze = (code, on) => {
    if (code === 'KeyA' || code === 'KeyD') { stick.axes[0] = on ? (code === 'KeyA' ? -1 : 1) : 0; return; }
    const b = stick.buttons[{ KeyW: 7, KeyS: 6, Space: 0 }[code]];
    b.pressed = on; b.value = on ? 1 : 0;
  };
  const press = (code, on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, bubbles: true, cancelable: true }));
  w.key = (code, on) => { if (pad && /^(Key[WASD]|Space)$/.test(code)) { squeeze(code, on); return; } if (on === down.has(code)) return; if (on) down.add(code); else down.delete(code); press(code, on); };
  /** One short press. In a menu it goes to the mark, and Enter presses it as a browser would. */
  w.tap = (code) => { press(code, true); if (code === 'Enter' && document.activeElement?.matches('#ui button')) document.activeElement.click(); press(code, false); };
  w.release = () => { for (const c of [...down]) w.key(c, false); if (pad) for (const c of ['KeyA', 'KeyW', 'KeyS', 'Space']) squeeze(c, false); };
  w.only = (codes) => { for (const c of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space']) w.key(c, codes.includes(c)); };
  /** Goes on until `until` is true; at most `limit` seconds. `hands`: keys, 'race' to drive well, 'lit' to press what lights up. */
  let owe = 0;
  const wait = [];
  const hands = (how) => {
    const { race, school } = window.dirtline;
    if (Array.isArray(how)) { w.only(how); return; }
    if (how === 'lit') {
      // A quarter of a second late, like somebody who reads the picture.
      const codes = { gas: 'KeyW', brake: 'KeyS', left: 'KeyA', right: 'KeyD', hand: 'Space' };
      wait.push(school && school.state !== 'passed' ? school.now.map((c) => codes[c]) : ['KeyW']);
      w.only(wait.length > 15 ? wait.shift() : []);
      return;
    }
    if (race.phase !== 'race' || !race.aids) return;
    const { driver } = race.aids, before = driver.joker, at = race.entries[0].at;
    const joker = !race.free && race.entries[0].jokerLap === null;
    if (joker) driver.joker = 1;
    const wish = driver.drive(race.sim.cars[0], { limit: Infinity, shift: 0, late: 0, pace: 1 });
    driver.joker = before;
    // The joker lane needs the key held, not tapped.
    if (joker && at.s > 775 && at.s < 830 && at.d < 5) wish.steer = 1;
    // Keys know only on and off: short presses add up to what is wanted.
    owe = Math.max(-1.5, Math.min(1.5, owe + wish.steer));
    const steer = Math.abs(owe) > 0.5 ? Math.sign(owe) : 0;
    owe -= steer;
    if (pad) stick.axes[0] = -steer; else { w.key('KeyA', steer > 0); w.key('KeyD', steer < 0); }
    w.key('KeyW', wish.throttle > 0.4); w.key('KeyS', wish.brake > 0.3);
  };
  w.run = (how, until, limit) => {
    w.draw = false;
    const stop = new Function('d', `return ${until}`);
    for (let i = 0; i < limit * 60; i++) {
      if (stop(window.dirtline)) return i / 60;
      if (how) hands(how);
      w.frame();
    }
    return -1;
  };
  // Nothing may be made on the graphics card once the visitor drives.
  w.driving = false; w.made = {};
  for (const name of ['linkProgram', 'texStorage2D', 'texStorage3D', 'texImage2D', 'texImage3D', 'bufferData', 'renderbufferStorage']) {
    const real = p[name];
    p[name] = function (...a) { if (w.driving) w.made[name] = (w.made[name] ?? 0) + 1; return real.apply(this, a); };
  }
  /** Two real frames: the second has its predecessor for the motion blur. */
  w.shoot = () => { w.draw = true; w.frame(); w.frame(); w.draw = false; };
}

export class Visitor {
  constructor(page, out, only) { this.page = page; this.out = out; this.only = only; this.failed = false; this.counts = []; }

  static async open(browser, url, { width, height, scale = 1, pad = false, out, only = [] }) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
    const v = new Visitor(page, out, only);
    page.on('pageerror', (e) => { v.failed = true; console.log('error:', e.message); });
    page.on('console', (m) => { if (m.type() === 'error') { v.failed = true; console.log('error:', m.text().slice(0, 400)); } });
    await page.addInitScript(clockwork, pad);
    await page.goto(url);
    // Nothing turns the clock while the page is loading; a few frames help the loading screen away.
    // Drawing stays on until the stage is built: the light of the sky is drawn once, then.
    for (let i = 0; i < 500; i++) {
      if (await page.evaluate(() => { const w = window.clockwork; w.draw = !window.dirtline?.renderer; for (let k = 0; k < 4; k++) w.frame(); return !!window.dirtline?.started && !document.getElementById('loading'); })) return v;
      await page.waitForTimeout(150);
    }
    throw new Error('the game did not start');
  }

  async run(hands, until, limit = 60) {
    const took = await this.page.evaluate(([h, u, l]) => window.clockwork.run(h, u, l), [hands, until, limit]);
    if (took < 0) throw new Error(`never happened: ${until} (${await this.page.evaluate(() => { const { school, race } = window.dirtline; return school ? `${school.lesson.id}, ${school.tries} tries, ${school.message}` : `s ${race.entries[0].at.s.toFixed(0)}, ${race.time.toFixed(1)} s`; })})`);
    return took;
  }

  wait(seconds) { return this.page.evaluate((n) => { window.clockwork.draw = false; for (let i = 0; i < n; i++) window.clockwork.frame(); }, Math.round(seconds * 60)); }
  async tap(...codes) { for (const code of codes) { await this.page.evaluate((c) => window.clockwork.tap(c), code); } }
  release() { return this.page.evaluate(() => window.clockwork.release()); }

  async press(text) {
    await this.page.evaluate((t) => { const b = [...document.querySelectorAll('#ui button')].find((x) => x.offsetParent && x.textContent.startsWith(t)); if (!b) throw new Error(`no button ${t}`); b.click(); }, text);
    await this.wait(0.9);
  }

  async shoot(name) {
    if (this.only.length && !this.only.some((o) => name.includes(o))) return;
    await this.page.evaluate(() => window.clockwork.shoot());
    await this.page.waitForTimeout(350);
    await this.page.screenshot({ path: `${this.out}/${name}.png`, timeout: 120000 });
    const n = await this.page.evaluate(() => { const r = window.dirtline.renderer.info.render; return { calls: r.calls, triangles: r.triangles }; });
    this.counts.push({ name, ...n });
    console.log(name, `${n.calls} draws, ${(n.triangles / 1e6).toFixed(2)} M triangles`);
  }

  /** From here on nothing may be made on the graphics card. */
  watch(on) { return this.page.evaluate((x) => { window.clockwork.driving = x; }, on); }
  async calm() { const made = await this.page.evaluate(() => window.clockwork.made); if (Object.keys(made).length) { this.failed = true; console.log('made while driving:', made); } }
}
