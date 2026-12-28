// Puts simulation, picture and controls together.

import { SMAAPreset } from 'postprocessing';
import { PCFShadowMap, PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderer, type Object3D } from 'three';
import type { CarInput, CarState } from './sim/car.ts';
import { obstaclesFrom, stageItems } from './sim/layout.ts';
import { lerp } from './sim/math.ts';
import { Parade } from './sim/parade.ts';
import { DT, initPhysics, Sim } from './sim/sim.ts';
import { STAGE_ONE, Track } from './sim/track.ts';
import { applyTuning, defaultTuning } from './sim/tuning.ts';
import { loadAssets } from './render/assets.ts';
import { CAMERAS, CAMERA_LABEL, CameraRig, type CameraName } from './render/cameras.ts';
import { Effects } from './render/effects.ts';
import { Fields } from './render/field.ts';
import { Fleet } from './render/fleet.ts';
import { StartGate } from './render/gate.ts';
import { Ground, noiseTexture } from './render/ground.ts';
import { Lighting } from './render/lighting.ts';
import { LIVERIES } from './render/livery.ts';
import { sunDirection } from './render/look.ts';
import { Plants, treeSpots, wind } from './render/plants.ts';
import { Post } from './render/post.ts';
import { Props } from './render/props.ts';
import { AutoResolution, GpuClock } from './render/resolution.ts';
import { Bench } from './ui/bench.ts';
import { Input, type Action } from './ui/input.ts';
import { Hud, PauseMenu, Stats, TuningMenu } from './ui/hud.ts';

export const QUALITIES = ['auto', 'low', 'medium', 'high'] as const;
/** `auto` is the picture of `medium` with a resolution that follows the frame rate. */
export type Quality = (typeof QUALITIES)[number];
interface Level {
  pixelRatio: number; shadow: number; cascades: number; ao: boolean; aoHalf: boolean; aoSamples: number; blur: number; bloom: boolean; smaa: SMAAPreset;
  grass: number; stones: number; dust: number; anisotropy: number;
  /** Stretches the distances at which things get coarser. */
  detail: number;
}

const MEDIUM: Level = { pixelRatio: 1, shadow: 1536, cascades: 3, ao: true, aoHalf: true, aoSamples: 9, blur: 7, bloom: true, smaa: SMAAPreset.LOW, grass: 0.65, stones: 0.6, dust: 700, anisotropy: 4, detail: 1 };
const LEVELS: Record<Quality, Level> = {
  auto: MEDIUM,
  high: { pixelRatio: 1, shadow: 2048, cascades: 3, ao: true, aoHalf: false, aoSamples: 12, blur: 10, bloom: true, smaa: SMAAPreset.MEDIUM, grass: 1, stones: 1, dust: 1100, anisotropy: 8, detail: 1.7 },
  medium: MEDIUM,
  low: { pixelRatio: 0.75, shadow: 1024, cascades: 2, ao: false, aoHalf: true, aoSamples: 6, blur: 0, bloom: true, smaa: SMAAPreset.LOW, grass: 0.35, stones: 0.3, dust: 380, anisotropy: 2, detail: 0.7 },
};

export interface Options {
  shot: boolean;
  seed: number;
  time: number;
  camera: CameraName;
  quality: Quality;
  auto: boolean;
  /** Performance test: eight cars for 30 seconds. */
  bench: boolean;
  /** Photo mode and test only. */
  cars: number;
  /** Photo mode only: look at the car from yaw°, pitch°, distance m, field of view°. */
  orbit: number[] | null;
}

const store = {
  get(key: string): string | null { try { return localStorage.getItem(`dirtline.${key}`); } catch { return null; } },
  set(key: string, value: string): void { try { localStorage.setItem(`dirtline.${key}`, value); } catch { /* private window: settings last for this visit */ } },
};

export function savedQuality(): Quality {
  const q = store.get('picture') as Quality | null;
  return q && QUALITIES.includes(q) ? q : 'auto';
}

const copyState = (s: CarState): CarState => ({ ...s, position: { ...s.position }, rotation: { ...s.rotation }, velocity: { ...s.velocity }, angular: { ...s.angular }, wheels: s.wheels.map((w) => ({ ...w, contactPoint: { ...w.contactPoint } })) });

/** Copies without making new objects: nothing to clean up between two frames. */
function assign(to: CarState, from: CarState): void {
  const { position, rotation, velocity, angular, wheels } = to;
  Object.assign(position, from.position);
  Object.assign(velocity, from.velocity);
  Object.assign(angular, from.angular);
  rotation.x = from.rotation.x; rotation.y = from.rotation.y; rotation.z = from.rotation.z; rotation.w = from.rotation.w;
  for (let i = 0; i < 4; i++) {
    const point = wheels[i]!.contactPoint;
    Object.assign(point, from.wheels[i]!.contactPoint);
    Object.assign(wheels[i]!, from.wheels[i]!);
    wheels[i]!.contactPoint = point;
  }
  Object.assign(to, from);
  to.position = position; to.rotation = rotation; to.velocity = velocity; to.angular = angular; to.wheels = wheels;
}

const qa = new Quaternion(), qb = new Quaternion();

/** The state between two steps. */
function blend(out: CarState, a: CarState, b: CarState, t: number): void {
  assign(out, b);
  for (const k of ['position', 'velocity'] as const) {
    out[k].x = lerp(a[k].x, b[k].x, t);
    out[k].y = lerp(a[k].y, b[k].y, t);
    out[k].z = lerp(a[k].z, b[k].z, t);
  }
  qa.copy(a.rotation as Quaternion).slerp(qb.copy(b.rotation as Quaternion), t);
  out.rotation.x = qa.x; out.rotation.y = qa.y; out.rotation.z = qa.z; out.rotation.w = qa.w;
  out.steer = lerp(a.steer, b.steer, t);
  for (let i = 0; i < 4; i++) {
    const w = out.wheels[i]!;
    const p = a.wheels[i]!;
    w.suspension = lerp(p.suspension, w.suspension, t);
    w.steer = lerp(p.steer, w.steer, t);
    w.spin -= w.omega * DT * (1 - t);
  }
}

export async function start(canvas: HTMLCanvasElement, ui: HTMLElement, options: Options, progress: (share: number, text: string) => void, uncover: () => Promise<void>): Promise<void> {
  const level = LEVELS[options.quality];
  const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.info.autoReset = false;
  const size = (): [number, number] => [window.innerWidth, window.innerHeight];
  const dynamic = options.quality === 'auto' && !options.shot ? new AutoResolution(Number(store.get('scale') ?? 1) || 1, (scale) => { store.set('scale', scale.toFixed(2)); resize(); }) : null;
  const ratio = (): number => Math.min(window.devicePixelRatio, 1.5) * level.pixelRatio * (dynamic?.scale ?? 1);
  renderer.setPixelRatio(options.shot ? window.devicePixelRatio : ratio());
  renderer.setSize(...size(), false);

  const [assets] = await Promise.all([loadAssets(renderer, (p) => progress(p * 0.7, 'Loading the stage'), level.anisotropy), initPhysics()]);
  progress(0.75, 'Building the stage');
  await new Promise((r) => setTimeout(r, 20));

  const track = new Track(STAGE_ONE);
  const items = stageItems(track);
  const trees = treeSpots(track, options.seed, sunDirection(assets.skyInfo));
  const tuning = defaultTuning();
  const assists = { steering: store.get('steering') !== 'off', stability: store.get('stability') !== 'off' };
  if (!options.shot) {
    try { applyTuning(tuning, JSON.parse(store.get('tuning') ?? '{}') as Record<string, unknown>); } catch { /* damaged entry: defaults */ }
  } else assists.steering = assists.stability = true;
  const sim = new Sim({ track, tuning, assists, obstacles: obstaclesFrom(items, trees, track), cars: options.cars });
  const parade = options.cars > 1 ? new Parade(sim) : null;

  const scene = new Scene();
  const camera = new PerspectiveCamera(60, size()[0] / size()[1], 0.12, 1000);
  const lighting = new Lighting(renderer, scene, camera, assets.skyInfo, assets.skyImage, assets.skyEnv, level.shadow, level.cascades);
  const noise = noiseTexture();
  const ground = new Ground(track, lighting, assets.groundA, assets.groundB, noise);
  scene.add(ground.group);
  const fields = new Fields(level.detail);
  scene.add(new Plants(track, lighting, fields, trees, assets, assets, { grass: level.grass }).group);
  scene.add(new Props(track, lighting, fields, items, assets, level.stones).group);
  const fleet = new Fleet(assets.car, sim.car.spec, LIVERIES, lighting, noise, options.cars, renderer);
  scene.add(fleet.group);
  const hero = fleet.cars[0]!;
  const effects = new Effects(track, lighting, noise, assets.stones, options.seed, level.dust, options.cars);
  scene.add(effects.group);
  const rig = new CameraRig(camera, track);
  rig.set(options.camera);
  const post = new Post(renderer, scene, camera, ...size(), { ao: level.ao, aoHalf: level.aoHalf, aoSamples: level.aoSamples, motionBlur: level.blur, bloom: level.bloom, smaa: level.smaa });
  const resize = (): void => {
    const [w, h] = size();
    renderer.setPixelRatio(ratio());
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    post.setSize(w, h);
  };

  const focus = new Vector3();
  const place = (states: CarState[]): void => states.forEach((s, i) => fleet.cars[i]!.update(s, sim.cars[i]!.hardPointY, track));
  const draw = (states: CarState[], dt: number, shutter: number): void => {
    place(states);
    rig.update(states[0]!, hero, dt);
    if (options.orbit) {
      const [yaw = 0, pitch = 10, dist = 6, fov = 40] = options.orbit;
      const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180;
      camera.position.set(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)).multiplyScalar(dist).add(focus.set(0, 0.55, 0)).applyMatrix4(hero.root.matrixWorld);
      camera.lookAt(focus.set(0, 0.55, 0).applyMatrix4(hero.root.matrixWorld));
      camera.fov = fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      post.cut();
    }
    lighting.update(camera);
    fields.update(camera, lighting.shadows);
    fleet.update(camera, fields.frustum, lighting.shadows, hero, rig.inside && !options.orbit, dt);
    ground.update(camera, level.detail);
    effects.render(camera);
    renderer.info.reset();
    post.render(fleet.cars, shutter);
  };

  const debug = {
    /** True once the cars are free to move. */
    started: false,
    sim, camera, rig, scene, renderer, fleet, hero, post, sheets: LIVERIES,
    draw: () => draw(sim.cars.map((c) => c.state), 0, 0.5),
    /** Photo mode: lets time pass without drawing. */
    run: (_seconds: number): void => {},
  };
  (window as unknown as { dirtline: typeof debug }).dirtline = debug;

  const dirty = (): void => { for (const c of fleet.cars) c.dirt = Math.min(0.95, c.dirt + 0.00006 * Math.min(1, Math.abs(sim.cars[c.index]!.state.speed) / 15) * (options.shot ? 2 : 1)); };

  // ---- Photo mode: run the simulation to time t, render exactly one picture.
  if (options.shot) {
    const states = sim.cars.map((c) => c.state);
    const run = (seconds: number): void => {
      const ticks = Math.max(2, Math.round(seconds / DT));
      for (let i = 0; i < ticks; i++) {
        if (parade) { parade.step(); for (const m of parade.moved) effects.jumped(m); } else sim.step(sim.autoInput());
        effects.step(states, sim.car.spec.wheelWidth, DT);
        wind.value += DT;
        dirty();
        // The camera needs its run-up too: lag, zoom and the previous frame for the blur.
        if (i > ticks - 200) { if (parade?.moved.includes(0)) rig.set(rig.mode); place(states); rig.update(states[0]!, hero, DT); }
        if (i === ticks - 2) post.remember(fleet.cars);
      }
    };
    run(options.time);
    debug.run = run;
    if (rig.cut) post.cut();
    draw(states, 0, 0.5);
    ui.hidden = true;
    document.title = 'shot ready';
    return;
  }

  // ---- Every shader, buffer and picture is made now, not in the middle of a bend.
  const warmUp = async (states: CarState[]): Promise<void> => {
    place(states);
    rig.update(states[0]!, hero, DT);
    lighting.update(camera);
    const hidden: Object3D[] = [];
    fields.warm();
    fleet.warm(hero);
    effects.warm();
    scene.traverse((o) => { if (o.frustumCulled) { o.frustumCulled = false; hidden.push(o); } });
    renderer.setRenderTarget(post.composer.inputBuffer);
    await renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    progress(0.93, 'Warming up');
    await new Promise((r) => setTimeout(r, 20));
    post.render(fleet.cars, 0.5);
    for (const o of hidden) o.frustumCulled = true;
    const wanted = rig.mode;
    for (const mode of CAMERAS) {
      rig.set(mode);
      post.cut();
      for (let i = 0; i < 2; i++) draw(states, DT, 0.5);
      // Waits until the graphics card is really done.
      const gl = renderer.getContext();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      progress(0.93 + 0.015 * (CAMERAS.indexOf(mode) + 1), 'Warming up');
      await new Promise((r) => setTimeout(r, 0));
    }
    rig.set(wanted);
    post.cut();
  };

  // ---- Playing.
  let auto = options.auto;
  let paused = false;
  const previous = sim.cars.map((c) => copyState(c.state));
  const current = sim.cars.map((c) => copyState(c.state));
  const shown = sim.cars.map((c) => copyState(c.state));
  let owed = 0;
  let last = performance.now();
  let settle = 0;
  const hud = new Hud(ui);
  hud.root.hidden = options.bench;
  const clock = new GpuClock(renderer);
  const arrived: number[] = [];
  let cpu = 0;
  const pixels = (): string => {
    const [w, h] = size();
    const r = renderer.getPixelRatio();
    return `${Math.round(w * r)} × ${Math.round(h * r)}`;
  };
  const stats = new Stats(ui, () => {
    return `quality  ${options.quality}   ${pixels()}${dynamic ? `   ${Math.round(dynamic.scale * 100)} %` : ''}\ntimes    cpu ${cpu.toFixed(1)} ms   gpu ${clock.last === null ? '–' : `${clock.last.toFixed(1)} ms`}\ndraws    ${renderer.info.render.calls}   ${(renderer.info.render.triangles / 1e6).toFixed(2)} M triangles\ngpu      ${gpuName(renderer)}`;
  });
  const saveTuning = (): void => store.set('tuning', JSON.stringify(tuning));
  const tune = new TuningMenu(ui, tuning, saveTuning, (t) => hud.say(t));
  const flip = (key: 'steering' | 'stability', label: string): void => { assists[key] = !assists[key]; store.set(key, assists[key] ? 'on' : 'off'); hud.say(`${label} ${assists[key] ? 'on' : 'off'}`); };
  const nextQuality = (): void => {
    store.set('picture', QUALITIES[(QUALITIES.indexOf(savedQuality()) + 1) % QUALITIES.length]!);
    const url = new URL(location.href);
    url.searchParams.delete('q');
    location.href = url.href;
  };
  const snap = (): void => { sim.cars.forEach((c, i) => { assign(previous[i]!, c.state); assign(current[i]!, c.state); }); rig.set(rig.mode); effects.clear(); post.cut(); };
  const restart = (): void => { sim.reset(); snap(); setPause(false); };
  const setPause = (on: boolean): void => { paused = on; menu.toggle(on); if (!on) { last = performance.now(); stats.restart(); } };
  const menu = new PauseMenu(ui, [
    { label: 'Continue', run: () => setPause(false) },
    { label: 'Restart run', run: restart },
    { label: 'Steering help', run: () => flip('steering', 'Steering help'), state: () => (assists.steering ? 'on' : 'off') },
    { label: 'Stability help', run: () => flip('stability', 'Stability help'), state: () => (assists.stability ? 'on' : 'off') },
    { label: 'Picture quality', run: nextQuality, state: () => `${savedQuality()} (reloads)` },
  ]);
  const act = (a: Action): void => {
    if (a === 'pause') setPause(!paused);
    else if (a === 'stats') stats.toggle();
    else if (a === 'tuning') tune.toggle();
    else if (paused) return;
    else if (a === 'camera') { rig.set(CAMERAS[(CAMERAS.indexOf(rig.mode) + 1) % CAMERAS.length]!); post.cut(); hud.say(CAMERA_LABEL[rig.mode]); }
    else if (a === 'reset') { if (sim.running) { sim.recover(); snap(); } else restart(); }
    else if (a === 'auto') { auto = !auto; hud.say(auto ? 'Autopilot drives' : 'You drive'); }
    else if (a === 'steerHelp') flip('steering', 'Steering help');
    else if (a === 'stability') flip('stability', 'Stability help');
  };
  const input = new Input(act);
  window.addEventListener('resize', resize);

  progress(0.85, 'Preparing the graphics');
  await new Promise((r) => setTimeout(r, 20));
  await warmUp(current);
  progress(1, 'Get ready');
  const bench = options.bench ? new Bench(ui, { quality: options.quality, resolution: `${pixels()}, window ${size().join(' × ')}, pixel ratio ${window.devicePixelRatio}`, gpu: gpuName(renderer), programs: () => renderer.info.programs?.length ?? 0, scale: () => dynamic?.scale ?? null }) : null;
  document.addEventListener('visibilitychange', () => { if (!document.hidden || !gate.open) { gate.again(); return; } if (bench) bench.hidden(); else if (!paused) setPause(true); });
  last = performance.now();
  // The cars wait until the loading screen has gone and the picture runs smoothly.
  const gate = new StartGate(uncover);
  let waiting = 0;

  const tick = (now: number): void => {
    requestAnimationFrame(tick);
    const ms = now - last;
    last = now;
    input.poll();
    if (paused || bench?.done) return;
    const began = performance.now();
    if (!gate.open) {
      dynamic?.frame(ms, arrived, clock.available);
      if (gate.frame(ms)) { rig.set(options.camera); post.cut(); debug.started = true; if (bench) bench.waited = gate; owed = 0; } else {
        // Every camera has its turn, so nothing is drawn for the first time in the race.
        if (++waiting % 6 === 0) { rig.set(CAMERAS[(waiting / 6) % CAMERAS.length]!); post.cut(); }
        arrived.length = 0;
        if (dynamic) clock.begin();
        draw(current, 0, 0);
        clock.end(arrived);
        return;
      }
    }
    if (!bench) dynamic?.frame(ms, arrived, clock.available);
    stats.frame(ms, now);
    // After a long hitch the game continues instead of catching up.
    owed = Math.min(owed + ms / 1000, 0.1);
    while (owed >= DT) {
      owed -= DT;
      for (let i = 0; i < current.length; i++) assign(previous[i]!, current[i]!);
      wind.value += DT;
      dirty();
      if (parade) {
        parade.step();
        sim.cars.forEach((c, i) => assign(current[i]!, c.state));
        for (const m of parade.moved) { assign(previous[m]!, current[m]!); effects.jumped(m); if (m === 0) { rig.set(rig.mode); post.cut(); } }
        effects.step(current, sim.car.spec.wheelWidth, DT);
        continue;
      }
      const player: CarInput = input.read();
      if (auto && (player.throttle > 0.2 || player.brake > 0.2 || player.steer !== 0)) { auto = false; hud.say('You drive'); }
      if (player.throttle > 0) hud.hideHint();
      const wasRunning = sim.running;
      const state = sim.step(auto ? sim.autoInput() : player);
      assign(current[0]!, state);
      effects.step(current, sim.car.spec.wheelWidth, DT);
      if (state.impact > 0.25) input.rumble(Math.min(1, state.impact * 0.5), 180);
      else if (state.wheels.some((w) => w.contact && Math.hypot(w.slipLong, w.slipSide) > 5)) input.rumble(0.12, 90);
      if (wasRunning && !sim.running && sim.lastRun !== null) hud.say(sim.lastRun === sim.bestRun ? `Best run  ${sim.lastRun.toFixed(2)} s` : `${sim.lastRun.toFixed(2)} s`);
      // The autopilot starts again after it has stopped behind the finish.
      settle = auto && !sim.running && sim.lastRun !== null && Math.abs(state.speed) < 0.4 ? settle + DT : 0;
      if (settle > 2.5) { settle = 0; sim.reset(); snap(); }
    }
    if (bench && bench.camera !== rig.mode) { rig.set(bench.camera); post.cut(); }
    for (let i = 0; i < shown.length; i++) blend(shown[i]!, previous[i]!, current[i]!, owed / DT);
    arrived.length = 0;
    if (dynamic || bench || stats.shown) clock.begin();
    draw(shown, Math.min(ms / 1000, 0.05), Math.min(0.5, (0.5 * 16.7) / Math.max(ms, 4)));
    clock.end(arrived);
    const me = current[0]!;
    if (!bench) hud.update({ speed: me.speed, gear: me.gear, rpm: me.rpm, maxRpm: sim.car.spec.maxRpm, time: sim.runTime, running: sim.running, last: sim.lastRun, best: sim.bestRun, auto, camera: rig.mode });
    cpu = performance.now() - began;
    bench?.frame(ms, cpu, arrived, renderer.info.render.calls, renderer.info.render.triangles);
  };
  requestAnimationFrame(tick);
}

function gpuName(r: WebGLRenderer): string {
  const gl = r.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).slice(0, 60);
}
