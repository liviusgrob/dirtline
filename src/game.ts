// Puts simulation, picture and controls together.

import { PCFShadowMap, PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderer } from 'three';
import type { CarInput, CarState } from './sim/car.ts';
import { obstaclesFrom, stageItems } from './sim/layout.ts';
import { lerp } from './sim/math.ts';
import { DT, initPhysics, Sim } from './sim/sim.ts';
import { STAGE_ONE, Track } from './sim/track.ts';
import { applyTuning, defaultTuning } from './sim/tuning.ts';
import { loadAssets } from './render/assets.ts';
import { CAMERAS, CAMERA_LABEL, CameraRig, type CameraName } from './render/cameras.ts';
import { CarView } from './render/carView.ts';
import { Effects } from './render/effects.ts';
import { Ground, noiseTexture } from './render/ground.ts';
import { Lighting } from './render/lighting.ts';
import { LIVERIES } from './render/livery.ts';
import { sunDirection } from './render/look.ts';
import { Plants, treeSpots, wind } from './render/plants.ts';
import { Post } from './render/post.ts';
import { Props } from './render/props.ts';
import { Input, type Action } from './ui/input.ts';
import { Hud, PauseMenu, Stats, TuningMenu } from './ui/hud.ts';

export type Quality = 'high' | 'medium' | 'low';
interface Level { pixelRatio: number; shadow: number; cascades: number; ao: boolean; aoHalf: boolean; blur: number; bloom: boolean; grass: number; stones: number; dust: number }

const LEVELS: Record<Quality, Level> = {
  high: { pixelRatio: 1, shadow: 2048, cascades: 3, ao: true, aoHalf: false, blur: 10, bloom: true, grass: 1, stones: 1, dust: 1100 },
  medium: { pixelRatio: 1, shadow: 1536, cascades: 3, ao: true, aoHalf: true, blur: 7, bloom: true, grass: 0.65, stones: 0.6, dust: 700 },
  low: { pixelRatio: 0.75, shadow: 1024, cascades: 2, ao: false, aoHalf: true, blur: 0, bloom: true, grass: 0.35, stones: 0.3, dust: 380 },
};

export interface Options {
  shot: boolean;
  seed: number;
  time: number;
  camera: CameraName;
  quality: Quality;
  auto: boolean;
  /** Photo mode only: look at the car from yaw°, pitch°, distance m, field of view°. */
  orbit: number[] | null;
}

const store = {
  get(key: string): string | null { try { return localStorage.getItem(`dirtline.${key}`); } catch { return null; } },
  set(key: string, value: string): void { try { localStorage.setItem(`dirtline.${key}`, value); } catch { /* private window: settings last for this visit */ } },
};

export function savedQuality(): Quality {
  const q = store.get('quality');
  return q === 'low' || q === 'medium' || q === 'high' ? q : 'medium';
}

const copyState = (s: CarState): CarState => ({ ...s, position: { ...s.position }, rotation: { ...s.rotation }, velocity: { ...s.velocity }, angular: { ...s.angular }, wheels: s.wheels.map((w) => ({ ...w, contactPoint: { ...w.contactPoint } })) });

function blend(a: CarState, b: CarState, t: number): CarState {
  const out = copyState(b);
  const mix = (k: 'position' | 'velocity'): void => { for (const c of ['x', 'y', 'z'] as const) out[k][c] = lerp(a[k][c], b[k][c], t); };
  mix('position');
  mix('velocity');
  const q = new Quaternion(a.rotation.x, a.rotation.y, a.rotation.z, a.rotation.w).slerp(new Quaternion(b.rotation.x, b.rotation.y, b.rotation.z, b.rotation.w), t);
  out.rotation = { x: q.x, y: q.y, z: q.z, w: q.w };
  out.steer = lerp(a.steer, b.steer, t);
  out.wheels.forEach((w, i) => {
    const p = a.wheels[i]!;
    w.suspension = lerp(p.suspension, w.suspension, t);
    w.steer = lerp(p.steer, w.steer, t);
    w.spin = w.spin - w.omega * DT * (1 - t);
  });
  return out;
}

export async function start(canvas: HTMLCanvasElement, ui: HTMLElement, options: Options, progress: (share: number, text: string) => void): Promise<void> {
  const level = LEVELS[options.quality];
  const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.info.autoReset = false;
  const size = (): [number, number] => [window.innerWidth, window.innerHeight];
  const ratio = (): number => Math.min(window.devicePixelRatio, 1.5) * level.pixelRatio;
  renderer.setPixelRatio(options.shot ? window.devicePixelRatio : ratio());
  renderer.setSize(...size(), false);

  const [assets] = await Promise.all([loadAssets(renderer, (p) => progress(p * 0.8, 'Loading the stage')), initPhysics()]);
  progress(0.85, 'Building the stage');
  await new Promise((r) => setTimeout(r, 20));

  const track = new Track(STAGE_ONE);
  const items = stageItems(track);
  const trees = treeSpots(track, options.seed, sunDirection(assets.skyInfo));
  const tuning = defaultTuning();
  const assists = { steering: store.get('steering') !== 'off', stability: store.get('stability') !== 'off' };
  if (!options.shot) {
    try { applyTuning(tuning, JSON.parse(store.get('tuning') ?? '{}') as Record<string, unknown>); } catch { /* damaged entry: defaults */ }
  } else assists.steering = assists.stability = true;
  const sim = new Sim({ track, tuning, assists, obstacles: obstaclesFrom(items, trees, track) });

  const scene = new Scene();
  const camera = new PerspectiveCamera(60, size()[0] / size()[1], 0.12, 1000);
  const lighting = new Lighting(renderer, scene, camera, assets.skyInfo, assets.skyImage, assets.skyEnv, level.shadow, level.cascades);
  const noise = noiseTexture();
  scene.add(new Ground(track, lighting, assets.groundA, assets.groundB, noise).group);
  scene.add(new Plants(track, lighting, trees, assets, assets, { grass: level.grass }).group);
  scene.add(new Props(track, lighting, items, assets, level.stones).group);
  const view = new CarView(assets.car, sim.car.spec, LIVERIES[0]!, lighting, noise);
  view.addTo(scene);
  const effects = new Effects(track, lighting, noise, assets.stones, options.seed, level.dust);
  scene.add(effects.group);
  const rig = new CameraRig(camera, track);
  rig.set(options.camera);
  const post = new Post(renderer, scene, camera, ...size(), { ao: level.ao, aoHalf: level.aoHalf, motionBlur: level.blur, bloom: level.bloom });

  const draw = (state: CarState, dt: number, shutter: number): void => {
    view.update(state, sim.car.hardPointY, track);
    rig.update(state, view, dt);
    if (options.orbit) {
      const [yaw = 0, pitch = 10, dist = 6, fov = 40] = options.orbit;
      const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180;
      camera.position.set(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)).multiplyScalar(dist).add({ x: 0, y: 0.55, z: 0 } as Vector3).applyMatrix4(view.root.matrixWorld);
      camera.lookAt(view.root.localToWorld(new Vector3(0, 0.55, 0)));
      camera.fov = fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      post.cut();
    }
    view.setInside(rig.inside && !options.orbit);
    lighting.update(camera);
    effects.render(camera);
    renderer.info.reset();
    post.render(view.root.matrixWorld, view.half, shutter);
  };

  const debug = {
    sim, camera, view, rig, scene, renderer,
    /** Distance of the first body part before the lens, for the free-view check. */
    parts: view.body, post, draw: () => draw(sim.car.state, 0, 0.5),
  };
  (window as unknown as { dirtline: typeof debug }).dirtline = debug;

  // ---- Photo mode: run the simulation to time t, render exactly one picture.
  if (options.shot) {
    const ticks = Math.max(2, Math.round(options.time / DT));
    for (let i = 0; i < ticks; i++) {
      const state = sim.step(sim.autoInput());
      effects.step(state, sim.car.spec.wheelWidth, DT);
      wind.value += DT;
      view.dirt.value = Math.min(0.95, view.dirt.value + 0.00012);
      // The camera needs its run-up too: lag, zoom and the previous frame for the blur.
      if (i > ticks - 200) { view.update(state, sim.car.hardPointY, track); rig.update(state, view, DT); }
      if (i === ticks - 2) post.remember(view.root.matrixWorld);
    }
    if (rig.cut) post.cut();
    draw(sim.car.state, 0, 0.5);
    ui.hidden = true;
    document.title = 'shot ready';
    return;
  }

  // ---- Playing.
  let auto = options.auto;
  let paused = false;
  let previous = copyState(sim.car.state);
  let current = copyState(sim.car.state);
  let owed = 0;
  let last = performance.now();
  let settle = 0;
  const hud = new Hud(ui);
  const stats = new Stats(ui, () => {
    const [w, h] = size();
    const r = renderer.getPixelRatio();
    return `quality  ${options.quality}   ${Math.round(w * r)} × ${Math.round(h * r)}\ndraws    ${renderer.info.render.calls}   ${(renderer.info.render.triangles / 1e6).toFixed(2)} M triangles\ngpu      ${gpuName(renderer)}`;
  });
  const saveTuning = (): void => store.set('tuning', JSON.stringify(tuning));
  const tune = new TuningMenu(ui, tuning, saveTuning, (t) => hud.say(t));
  const flip = (key: 'steering' | 'stability', label: string): void => { assists[key] = !assists[key]; store.set(key, assists[key] ? 'on' : 'off'); hud.say(`${label} ${assists[key] ? 'on' : 'off'}`); };
  const nextQuality = (): void => {
    const all: Quality[] = ['low', 'medium', 'high'];
    store.set('quality', all[(all.indexOf(savedQuality()) + 1) % 3]!);
    const url = new URL(location.href);
    url.searchParams.delete('q');
    location.href = url.href;
  };
  const snap = (): void => { previous = copyState(sim.car.state); current = copyState(sim.car.state); rig.set(rig.mode); effects.clear(); post.cut(); };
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
  window.addEventListener('resize', () => {
    const [w, h] = size();
    renderer.setPixelRatio(ratio());
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    post.setSize(w, h);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && !paused) setPause(true); });

  progress(0.95, 'Warming up');
  draw(current, DT, 0);
  progress(1, '');

  const tick = (now: number): void => {
    requestAnimationFrame(tick);
    const ms = now - last;
    last = now;
    input.poll();
    if (paused) return;
    stats.frame(ms, now);
    // After a long hitch the game continues instead of catching up.
    owed = Math.min(owed + ms / 1000, 0.1);
    while (owed >= DT) {
      owed -= DT;
      previous = current;
      const player: CarInput = input.read();
      if (auto && (player.throttle > 0.2 || player.brake > 0.2 || player.steer !== 0)) { auto = false; hud.say('You drive'); }
      if (player.throttle > 0) hud.hideHint();
      const wasRunning = sim.running;
      const state = sim.step(auto ? sim.autoInput() : player);
      effects.step(state, sim.car.spec.wheelWidth, DT);
      current = copyState(state);
      wind.value += DT;
      view.dirt.value = Math.min(0.95, view.dirt.value + 0.00006 * Math.min(1, Math.abs(state.speed) / 15));
      if (state.impact > 0.25) input.rumble(Math.min(1, state.impact * 0.5), 180);
      else if (state.wheels.some((w) => w.contact && Math.hypot(w.slipLong, w.slipSide) > 5)) input.rumble(0.12, 90);
      if (wasRunning && !sim.running && sim.lastRun !== null) hud.say(sim.lastRun === sim.bestRun ? `Best run  ${sim.lastRun.toFixed(2)} s` : `${sim.lastRun.toFixed(2)} s`);
      // The autopilot starts again after it has stopped behind the finish.
      settle = auto && !sim.running && sim.lastRun !== null && Math.abs(state.speed) < 0.4 ? settle + DT : 0;
      if (settle > 2.5) { settle = 0; sim.reset(); snap(); }
    }
    draw(blend(previous, current, owed / DT), Math.min(ms / 1000, 0.05), Math.min(0.5, (0.5 * 16.7) / Math.max(ms, 4)));
    hud.update({ speed: current.speed, gear: current.gear, rpm: current.rpm, maxRpm: sim.car.spec.maxRpm, time: sim.runTime, running: sim.running, last: sim.lastRun, best: sim.bestRun, auto, camera: rig.mode });
  };
  requestAnimationFrame(tick);
}

function gpuName(r: WebGLRenderer): string {
  const gl = r.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).slice(0, 60);
}
