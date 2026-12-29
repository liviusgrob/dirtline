// Puts simulation, picture and controls together.

import { SMAAPreset } from 'postprocessing';
import { Matrix4, PCFShadowMap, PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderer, type Object3D } from 'three';
import { NEUTRAL, type CarInput, type CarState, type Damage } from './sim/car.ts';
import { ghostAt, Recorder, type GhostLap } from './sim/ghost.ts';
import { LESSONS, School } from './sim/lessons.ts';
import { Driver } from './sim/driver.ts';
import { lerp } from './sim/math.ts';
import { lastBend, Practice } from './sim/practice.ts';
import { RACERS } from './sim/racers.ts';
import { Race, type RaceOptions } from './sim/race.ts';
import { CARS, isCar, type CarId } from './cars/index.ts';
import { DT, initPhysics } from './sim/sim.ts';
import { helpFor, outcomeOf, rate, strengthFor } from './sim/skill.ts';
import { RALLYCROSS } from './sim/track.ts';
import { TRAINING } from './sim/training.ts';
import { applyTuning, defaultTuning } from './sim/tuning.ts';
import { HELPS, helpOf, loadProfile, saveProfile } from './profile.ts';
import { AIDS, type AidLevel } from './sim/aids.ts';
import { loadAssets } from './render/assets.ts';
import { CAMERAS, CAMERA_LABEL, CameraRig, STILL, type CameraName, type View } from './render/cameras.ts';
import { Effects } from './render/effects.ts';
import { Fleet } from './render/fleet.ts';
import { StartGate } from './render/gate.ts';
import { noiseTexture } from './render/ground.ts';
import { Gates } from './render/gates.ts';
import { Lighting } from './render/lighting.ts';
import { sunDirection } from './render/look.ts';
import { wind } from './render/plants.ts';
import { Post } from './render/post.ts';
import { AutoResolution, GpuClock } from './render/resolution.ts';
import { Stage } from './render/stage.ts';
import { Bench } from './ui/bench.ts';
import { Input, type Action } from './ui/input.ts';
import { Stats, TuningMenu } from './ui/hud.ts';
import { controlsTable, credits, Curtain, DoneSheet, MainMenu, PauseMenu, Settings, StartScreen, type Look, type Setting, type Sheet } from './ui/menu.ts';
import { RaceHud, ResultPanel } from './ui/raceui.ts';
import { SchoolBoard } from './ui/school.ts';

export const QUALITIES = ['auto', 'low', 'medium', 'high'] as const;
/** `auto` is the picture of `medium` with a resolution that follows the frame rate. */
export type Quality = (typeof QUALITIES)[number];
interface Level {
  pixelRatio: number; shadow: number; cascades: number; ao: boolean; aoHalf: boolean; aoSamples: number; blur: number; bloom: boolean; smaa: SMAAPreset;
  grass: number; stones: number; dust: number; anisotropy: number;
  /** Largest side of the ground and tree textures in pixels. The files have 2048 and 1024. */
  texture: number;
  /** Number of bushes, 1 = all. */
  bushes: number;
  /** Stretches the distances at which things get coarser. */
  detail: number;
}

const MEDIUM: Level = { pixelRatio: 1, shadow: 1536, cascades: 3, ao: true, aoHalf: true, aoSamples: 9, blur: 7, bloom: true, smaa: SMAAPreset.LOW, texture: 2048, grass: 0.65, bushes: 0.65, stones: 0.6, dust: 700, anisotropy: 4, detail: 1 };
const LEVELS: Record<Quality, Level> = {
  auto: MEDIUM,
  high: { pixelRatio: 1, shadow: 2048, cascades: 3, ao: true, aoHalf: false, aoSamples: 12, blur: 10, bloom: true, smaa: SMAAPreset.MEDIUM, texture: 2048, grass: 1, bushes: 1, stones: 1, dust: 1100, anisotropy: 8, detail: 1.7 },
  medium: MEDIUM,
  low: { pixelRatio: 0.75, shadow: 1024, cascades: 2, ao: false, aoHalf: true, aoSamples: 6, blur: 0, bloom: true, smaa: SMAAPreset.LOW, texture: 1024, grass: 0.35, bushes: 0.35, stones: 0.3, dust: 380, anisotropy: 2, detail: 0.7 },
};

export interface Options {
  shot: boolean;
  seed: number;
  time: number;
  /** Photo mode on the ground of the Rally School. */
  school: boolean;
  camera: CameraName;
  quality: Quality;
  auto: boolean;
  /** Performance test: the first 30 seconds of a race. */
  bench: boolean;
  /** Photo mode: place in the race of the car to look at. */
  place: number;
  /** Photo mode only: look at the car from yaw°, pitch°, distance m, field of view°. */
  orbit: number[] | null;
}

/** `?guest=1`: like somebody who has never been here; nothing is read or kept. */
const guest = new URLSearchParams(location.search).get('guest') === '1';
const loose = new Map<string, string>();
const store = {
  get(key: string): string | null { if (guest) return loose.get(key) ?? null; try { return localStorage.getItem(`dirtline.${key}`); } catch { return null; } },
  set(key: string, value: string): void { loose.set(key, value); if (guest) return; try { localStorage.setItem(`dirtline.${key}`, value); } catch { /* private window: settings last for this visit */ } },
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

const qa = new Quaternion(), qb = new Quaternion(), ONE = new Vector3(1, 1, 1);
/** Seconds from the pause back into the race. */
const COUNT = 2.4;
const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];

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

  const [assets] = await Promise.all([loadAssets(renderer, (p) => progress(p * 0.7, 'Loading the stage'), level.anisotropy, level.texture), initPhysics()]);
  progress(0.75, 'Building the stage');
  await new Promise((r) => setTimeout(r, 20));

  const scene = new Scene();
  const camera = new PerspectiveCamera(60, size()[0] / size()[1], 0.12, 1000);
  const lighting = new Lighting(renderer, scene, camera, assets.skyInfo, assets.skyImage, assets.skyEnv, level.shadow, level.cascades);
  const noise = noiseTexture();
  const build = (def: typeof RALLYCROSS): Stage => { const s = new Stage(def, lighting, sunDirection(assets.skyInfo), noise, assets, level); scene.add(s.group); return s; };
  /** Lindenhof, where everybody races, and the ground of the Rally School. The performance test needs only the first. */
  const home = build(RALLYCROSS);
  progress(0.8, 'Building the stage');
  await new Promise((r) => setTimeout(r, 20));
  const ground = options.bench || (options.shot && !options.school) ? null : build(TRAINING);
  /** The one in the picture. */
  let stage = ground && options.shot ? ground : home;
  const { track, obstacles } = options.shot ? stage : home;
  const tuning = defaultTuning();
  const assists = { steering: store.get('steering') !== 'off', stability: store.get('stability') !== 'off', calm: 0 };
  const profile = loadProfile(store);
  if (!options.shot) {
    try { applyTuning(tuning, JSON.parse(store.get('tuning') ?? '{}') as Record<string, unknown>); } catch { /* damaged entry: defaults */ }
  } else assists.steering = assists.stability = true;
  /** Counts up with every race, so no two in a row are the same. */
  let seed = options.shot || options.bench ? options.seed : options.seed + (Number(store.get('races') ?? 0) || 0);
  const makeRace = (o: Partial<RaceOptions> = {}): Race => new Race({ track, seed, tuning, obstacles, assists: (o.player ?? null) === null ? { steering: true, stability: true } : assists, ...o });
  let race = makeRace();
  const count = RACERS.length;

  const fleet = new Fleet(assets.cars, race.sim.cars.map((c) => c.spec), lighting, noise, renderer);
  scene.add(fleet.group);
  const wheelWidth = race.sim.car.spec.wheelWidth;
  /** The car the cameras belong to. */
  let hero = fleet.cars[0]!;
  const effects = new Effects(track, lighting, noise, assets.stones, options.seed, level.dust, count);
  scene.add(effects.group);
  const gates = new Gates((ground ?? home).track, lighting, assets.tyre);
  scene.add(gates.group);
  const rig = new CameraRig(camera, track);
  /** Puts one of the two places into the picture. */
  const enter = (next: Stage): void => {
    stage = next;
    for (const s of [home, ground]) if (s) s.group.visible = s === next;
    rig.track = effects.track = next.track;
    lighting.open.value = next.track.def.open ? 1 : 0;
  };
  enter(stage);
  rig.shakes = !options.shot && store.get('shake') === 'off' ? 0 : 1;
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
  const near = (states: CarState[]): CarState[] => states.filter((_, i) => !race.entries[i]!.gone);
  const place = (states: CarState[]): void => states.forEach((s, i) => { const v = fleet.cars[i]!; v.gone = race.entries[i]!.gone; if (!v.gone) v.update(s, race.sim.cars[i]!.hardPointY, stage.track, race.sim.cars[i]!.damage); });
  let ghost: Matrix4 | null = null;
  /** Chase camera with driving help: high enough to see the line past the roof. */
  const LIFT = 0.75;
  /** The line on the road belongs to the player's car, and only while they drive. */
  const showLine = (states: CarState[]): void => {
    const { aids, player } = race;
    const e = player === null ? null : race.entries[player]!;
    rig.lift = aids && aids.level > 0 ? LIFT : 0;
    const on = aids && e && hero.index === player && ['chase', 'hood', 'cockpit'].includes(rig.mode) && !race.autopilot && e.finished === null && e.out === null;
    stage.guide.update(on ? { line: aids.spec.line, speed: states[player!]!.speed, s: stage.track.locate(states[player!]!.position.x, states[player!]!.position.z).s, joker: aids.driver.joker, lift: school?.lesson.lift, inside: rig.inside } : null);
  };
  const draw = (states: CarState[], dt: number, shutter: number): void => {
    place(states);
    rig.update(states[hero.index]!, hero, dt);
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
    stage.fields.update(camera, lighting.shadows);
    fleet.update(camera, stage.fields.frustum, lighting.shadows, hero, rig.inside && !options.orbit, dt, ghost);
    stage.ground.update(camera, level.detail);
    showLine(states);
    effects.render(camera, near(states));
    renderer.info.reset();
    post.render(fleet.cars, shutter);
  };

  /** At most one of the two: the tutorial, or one bend alone. */
  let school: School | null = null;
  let practice: Practice | null = null;

  const debug = {
    /** True once the cars are free to move. */
    started: false,
    get race() { return race; }, get stage() { return stage; }, get school() { return school; }, get practice() { return practice; }, profile, still: STILL, get sim() { return race.sim; }, get hero() { return hero; }, camera, rig, scene, effects, renderer, fleet, post,
    draw: () => draw(race.sim.cars.map((c) => c.state), 0, 0.5),
    /** Photo mode: lets time pass without drawing. */
    run: (_seconds: number): void => {},
  };
  (window as unknown as { dirtline: typeof debug }).dirtline = debug;

  for (const c of fleet.cars) c.dirt = 0.3;
  const damages = (): Damage[] => race.sim.cars.map((c) => c.damage);
  const dirty = (): void => { for (const c of fleet.cars) c.dirt = Math.min(0.95, c.dirt + 0.00006 * Math.min(1, Math.abs(race.sim.cars[c.index]!.state.speed) / 15)); };

  // ---- Photo mode: run the simulation to time t, render exactly one picture.
  if (options.shot) {
    const states = race.sim.cars.map((c) => c.state);
    const run = (seconds: number): void => {
      const ticks = Math.max(2, Math.round(seconds / DT));
      for (let i = 0; i < ticks; i++) {
        race.step();
        dirty();
        // Marks and dust of the last seconds are all that is left to see.
        if (i > ticks - 900) { effects.step(states, wheelWidth, DT, damages()); wind.value += DT; }
        if (i === ticks - 200) hero = fleet.cars[race.order[Math.min(options.place, count) - 1]!]!;
        // The camera needs its run-up too: lag, zoom and the previous frame for the blur.
        if (i > ticks - 200) { place(states); rig.update(states[hero.index]!, hero, DT); }
        if (i === ticks - 2) post.remember(fleet.cars);
      }
    };
    hero = fleet.cars[race.order[Math.min(options.place, count) - 1]!]!;
    run(options.time - race.time);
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
    rig.update(states[hero.index]!, hero, DT);
    lighting.update(camera);
    const hidden: Object3D[] = [];
    for (const s of [home, ground]) if (s) { s.group.visible = true; s.fields.warm(); s.guide.lay(new Driver(s.track, tuning, AIDS[4].pace)); s.guide.warm(); }
    fleet.warm(hero);
    effects.warm();
    gates.warm();
    scene.traverse((o) => { if (o.frustumCulled) { o.frustumCulled = false; hidden.push(o); } });
    renderer.setRenderTarget(post.composer.inputBuffer);
    await renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    progress(0.93, 'Warming up');
    await new Promise((r) => setTimeout(r, 20));
    post.render(fleet.cars, 0.5);
    for (const o of hidden) o.frustumCulled = true;
    gates.set([], []);
    // One look at the school as well, so that its first picture is not the first one.
    if (ground) { enter(ground); draw(states, DT, 0.5); }
    enter(home);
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
  /** Seconds left of the countdown after a pause. */
  let counting = 0;
  /** The window changed while the picture stood still. */
  let stale = false;
  /** Index of the car a person drives, or null while watching. */
  let me: number | null = null;
  /** The menu picture that is open: a car on its lap, or one that hangs in the air. */
  let front: 'start' | 'main' | null = options.bench ? null : 'start';
  let done = false;
  let after = 0;
  /** The result has been shown with everybody home. */
  let told = false;
  const previous = race.sim.cars.map((c) => copyState(c.state));
  const current = race.sim.cars.map((c) => copyState(c.state));
  const shown = race.sim.cars.map((c) => copyState(c.state));
  let owed = 0;
  let last = performance.now();
  /** The car the player has chosen. */
  const look: Look = { car: isCar(store.get('car')) ? store.get('car') as CarId : 'delta', paint: 0 };
  look.paint = Math.min(CARS[look.car].liveries.length - 1, Math.max(0, Math.floor(Number(store.get('paint')) || 0)));
  /** Whoever wears the colours of the player drives in the free ones. */
  const wears = (i: number, mine: number | null): number => (mine === null ? i : i === 0 ? mine : i === mine ? 0 : i);
  const hud = new RaceHud(ui, race.sim.cars.map(() => '#fff'));
  hud.root.hidden = options.bench;
  const recorder = new Recorder();
  let best: GhostLap | null = null;
  try { best = JSON.parse(store.get('ghost.rallycross') ?? 'null') as GhostLap | null; } catch { /* damaged entry: no ghost */ }
  let showGhost = store.get('ghost') !== 'off';
  const ghostPlace = { p: [0, 0, 0], q: [0, 0, 0, 1] };
  const ghostMatrix = new Matrix4();
  let seen = 0;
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
  const reload = (): void => {
    const url = new URL(location.href);
    url.searchParams.delete('q');
    location.href = url.href;
  };
  const snap = (i: number): void => { const c = race.sim.cars[i]!.state; assign(previous[i]!, c); assign(current[i]!, c); effects.jumped(i); if (i === hero.index) { rig.set(rig.mode); post.cut(); } };
  const follow = (i: number): void => { if (hero === fleet.cars[i]) return; hero = fleet.cars[i]!; rig.set(rig.mode); post.cut(); };
  /** Puts another race under the picture. The old one is thrown away unless `keep` is set. */
  const change = (next: Race, player: number | null, keep = false, paint = player === null ? null : look.paint): void => {
    const old = race;
    me = player;
    race = next;
    race.sim.cars.forEach((c, i) => fleet.change(i, c.spec, wears(i, paint)));
    hud.colors = race.sim.cars.map((c, i) => c.spec.liveries[wears(i, paint) % c.spec.liveries.length]!).map((l) => (l.base === '#26282b' ? l.second : l.base));
    if (!keep) old.sim.world.free();
    enter(ground && next.track === ground.track ? ground : home);
    if (race.aids && race.aids.spec.line !== 'none' && stage.laid !== race.aids.driver.commitment) { stage.laid = race.aids.driver.commitment; stage.guide.lay(race.aids.driver); }
    ghost = null;
    effects.clear();
    hero = fleet.cars[player ?? race.order[0]!]!;
    race.sim.cars.forEach((_, i) => snap(i));
    rig.set(player === null ? 'track' : isDriving(rig.mode) ? rig.mode : 'chase');
    post.cut();
  };
  const isDriving = (v: View): boolean => v === 'chase' || v === 'hood' || v === 'cockpit';
  const fresh = (): void => { stage.laid = 0; done = told = aided = rated = false; after = 0; seen = 0; note = ''; recorder.begin(false); for (const c of fleet.cars) c.dirt = 0.3; };
  /** Leaves whatever is running: lessons, practice with the race behind it, menus. */
  const clear = (): void => {
    if (held) { held.race.sim.world.free(); held = null; }
    school = practice = null;
    finale = false;
    front = null;
    frozen = null;
    counting = 0;
    hud.count(0);
    board.hide();
    gates.set([], []);
    for (const s of sheets) s.toggle(false);
    paused = false;
    input.menu = false;
    last = performance.now();
    stats.restart();
  };
  const begin = (player: number | null): void => {
    seed++;
    store.set('races', String(seed - options.seed));
    clear();
    const help = helpOf(profile);
    // The first race begins in the middle of the grid: somebody ahead, somebody behind.
    change(player === null ? makeRace() : makeRace({ player, car: look.car, strength: strengthFor(profile.driver.rating), help, slot: profile.driver.races === 0 ? 5 : undefined }), player);
    race.autopilot = auto;
    aided = auto;
    fresh();
  };
  // ---- The pictures behind the menus.
  /** Drives the lonely car of the start screen. */
  let chauffeur: Driver | null = null;
  /** The car behind the main menu; it hangs in the air until something is chosen. */
  let frozen: CarState | null = null;
  const alone = (car: CarId): Race => new Race({ track, seed: 1, obstacles, car, player: 0, field: [0], free: true, assists: { steering: true, stability: true, calm: 0 } });
  /** Start screen: one car on its lap, and a camera in no hurry. */
  const toStart = (): void => {
    clear();
    auto = false;
    front = 'start';
    // A newcomer has no car yet and sees one of the field.
    const fresher = !profile.school.seen && profile.driver.races === 0;
    change(alone(fresher ? 'e30' : look.car), null, false, fresher ? 5 : look.paint);
    race.place(0, 1010, 0, 20);
    chauffeur = new Driver(track, race.sim.tuning, 0.72);
    snap(0);
    rig.set('tour');
    post.cut();
    startScreen.toggle(true);
    input.menu = true;
  };
  /** Main menu: the chosen car over the second jump, against the sun. */
  const leap = (): void => {
    change(alone(look.car), null, false, look.paint);
    const driver = new Driver(track, race.sim.tuning, 1), car = race.sim.cars[0]!;
    hero.dirt = 0.12;
    race.place(0, 560, driver.offsetAt(560), 25);
    let air = 0;
    for (let i = 0; i < 480 && air < 0.3; i++) {
      race.step(driver.drive(car, { limit: Infinity, shift: 0, late: 0, pace: 1 }));
      const state = race.sim.cars[0]!.state;
      effects.step(race.sim.cars.map((c) => c.state), wheelWidth, DT, damages());
      air = race.entries[0]!.at.s > 600 && state.wheels.every((w) => !w.contact) ? air + DT : 0;
    }
    frozen = copyState(car.state);
    // A photograph: the wheels stand still.
    for (const w of frozen.wheels) w.omega = 0;
    for (const list of [previous, current]) assign(list[0]!, frozen);
    for (let i = 0; i < 200; i++) effects.breeze(frozen, DT);
    rig.set('still');
    post.cut();
  };
  const toMenu = (): void => {
    clear();
    auto = false;
    hud.say('', 0);
    front = 'main';
    leap();
    menu.toggle(true);
    input.menu = true;
  };
  const again = (): void => { if (finale) finalRace(); else begin(me); };

  // ---- The tutorial: eight lessons, then a short race.
  /** The race at the end of the tutorial. */
  let finale = false;
  const learn = (): void => {
    auto = false;
    clear();
    school = new School({ track: ground!.track, seed: 1, tuning, obstacles: ground!.obstacles, car: look.car });
    school.patient = true;
    change(school.race, 0);
    fresh();
    cuts = school.cuts;
    setOut();
  };
  const finalRace = (): void => {
    clear();
    finale = true;
    change(makeRace({ player: 0, car: look.car, laps: 1, field: [0, 3, 5, 6], strength: 0, help: 4, slot: 3 }), 0);
    fresh();
    hud.say('One lap against three drivers. The joker lane is on the left.', 5);
  };
  /** Leaves out a lesson that will not work out. */
  const nextLesson = (): void => { if (school?.skippable) turnPage(() => school!.skip()); };
  /** From one lesson to the next, behind a curtain that says what comes. */
  const turnPage = (move: () => void): void => {
    const now = school!, next = LESSONS[now.index + 1];
    curtain.pass(() => { if (school !== now) return; move(); if (now.finished) finalRace(); else moved(now.cuts); }, next?.title ?? 'Your first race', `Lesson ${now.index + 2} of ${LESSONS.length + 1}`);
  };
  const graduate = (finished: boolean): void => { profile.school.seen = true; if (finished) profile.school.done = true; saveProfile(store, profile); };
  const skip = (): void => { graduate(false); toMenu(); hud.say('You find the Rally School under Settings, Game', 5); };

  // ---- One bend alone, while the race waits.
  let held: { race: Race; seen: number; hero: number; aided: boolean } | null = null;
  const drill = (): void => {
    if (me === null || held) return;
    const e = race.entries[me]!;
    held = { race, seen, hero: hero.index, aided };
    practice = new Practice({ track, seed: 1, bend: lastBend(track, e.at.s), help: race.aids!.level, assists, tuning, obstacles, car: look.car });
    change(practice.race, 0, true);
    cuts = practice.cuts;
    setPause(false);
  };
  const back = (): void => {
    if (!held) return;
    const { race: wait, seen: news, hero: at, aided: help } = held;
    held = null;
    practice = null;
    board.hide();
    change(wait, 0);
    seen = news;
    aided = help;
    follow(at);
    // The race goes on where it stopped, once the player is ready.
    setPause(true);
  };
  /** Moves of the car by the lesson or the practice: the picture has to cut. */
  let cuts = 0;
  const moved = (now: number): void => { if (now === cuts) return; cuts = now; snap(0); setOut(); };
  /** Gates and cones of the lesson. */
  const setOut = (): void => { if (school) gates.set(school.lesson.gates ?? [], school.lesson.cones ?? []); };

  /** Autopilot has driven a part of this race: it says nothing about the player. */
  let aided = false;
  let rated = false;
  /** What the rating changes, said openly on the result. */
  let note = '';
  const review = (): void => {
    const o = outcomeOf(race);
    if (rated || !o || race.free || finale || aided) return;
    rated = true;
    const { driver } = profile;
    const before = driver.rating, help = helpOf(profile);
    driver.rating = rate(before, driver.races, o);
    driver.help = helpFor(driver.rating, driver.help as AidLevel);
    driver.races++;
    if (o.place === 1) driver.wins++;
    saveProfile(store, profile);
    const pace = driver.rating > before + 1 ? 'faster opponents' : driver.rating < before - 1 ? 'slower opponents' : 'opponents like today';
    const less = helpOf(profile) - help;
    note = `Next race: ${pace}${less < 0 ? ', a little less driving help' : less > 0 ? ', a little more driving help' : ''}`;
  };

  const result = new ResultPanel(ui);
  const board = new SchoolBoard(ui, () => nextLesson());
  const curtain = new Curtain(ui);
  /** Changes the scene behind a curtain. */
  const go = (run: () => void): (() => void) => () => curtain.pass(run);
  const startScreen = new StartScreen(ui, 6, () => !profile.school.seen && profile.driver.races === 0, { school: go(() => learn()), menu: go(() => { profile.school.seen = true; saveProfile(store, profile); toMenu(); }) });
  const menu = new MainMenu(ui, [
    { label: 'Race', big: true, text: 'Six laps at Lindenhof against seven drivers.', run: go(() => { begin(0); hud.say(input.hints === 'gamepad' ? 'RT throttle, LT brake, A handbrake, Y camera, B reset' : 'W A S D or arrows, Space handbrake, C camera, R reset', 6); }) },
    { label: 'Watch', text: 'Eight drivers race, you choose the camera and whom to follow.', run: go(() => { begin(null); hud.say(input.hints === 'gamepad' ? 'Y changes the camera, up and down the driver' : 'C changes the camera, arrow up and down the driver', 5); }) },
  ], look, () => { store.set('car', look.car); store.set('paint', String(look.paint)); const puffs = effects.puffs.slice(); leap(); effects.puffs.splice(0, Infinity, ...puffs); }, () => settings.toggle(true));
  menu.onBack = go(() => toStart());
  const racing = (): boolean => me !== null && !held && !finale && !race.free;
  const unpause = (): void => { pause.toggle(false); input.menu = false; if (race.phase === 'race' && me !== null) counting = COUNT; else setPause(false); };
  const pause = new PauseMenu(ui, [
    { label: 'Continue', text: 'Back to the race after a short countdown.', run: unpause },
    { label: 'Practice this bend', text: 'The race waits while you drive the last bend again and again.', run: go(() => drill()), when: () => racing() && race.phase === 'race' && race.entries[me!]!.out === null && race.entries[me!]!.total > 60 },
    { label: 'Back to the race', text: 'Your race waits where you left it.', run: go(() => back()), when: () => held !== null },
    { label: 'Restart race', text: 'A new race from the grid.', run: go(() => again()), when: () => held === null },
    { label: 'Settings', text: 'Driving, picture and controls.', run: () => settings.toggle(true) },
    { label: 'Leave race', text: 'To the main menu. This race does not count.', run: go(() => toMenu()) },
  ], () => {
    if (held) return { title: 'Practice', state: practice ? `Turn ${practice.bend + 1}, ${practice.clean} of ${practice.tries} clean` : '' };
    if (race.phase === 'grid') return { title: 'Paused', state: 'On the grid' };
    const lead = race.entries[race.order[0]!]!, e = me === null ? null : race.entries[me]!;
    const lap = `Lap ${Math.min(race.laps, Math.max(1, (e ?? lead).lap))} of ${race.laps}`;
    return { title: 'Paused', state: e === null ? `${lap}, ${lead.racer.name} leads` : e.out !== null ? 'Out of the race' : e.position === 1 ? `${lap}, you are leading` : `${lap}, you are ${ORDINAL[e.position - 1]}` };
  });
  pause.onBack = unpause;
  const setPause = (on: boolean): void => {
    if (on && (paused && counting <= 0)) return;
    paused = on;
    counting = 0;
    hud.count(0);
    pause.toggle(on);
    input.menu = on || front !== null || done;
    if (!on) { last = performance.now(); stats.restart(); }
  };
  const onOff = (title: string, text: string, get: () => boolean, set: (on: boolean) => void): Setting => ({ title, text, options: ['On', 'Off'], get: () => (get() ? 0 : 1), set: (i) => set(i === 0) });
  const assist = (key: 'steering' | 'stability', on: boolean): void => { assists[key] = on; store.set(key, on ? 'on' : 'off'); };
  const running = options.quality;
  const settings: Settings = new Settings(ui, [
    { name: 'Driving', rows: [
      { title: 'Driving help', text: () => (profile.settings.help === 'auto' ? 'Follows how you drive and changes between races.' : 'Stays like this. Counts from the next race.'), options: ['Auto', 'Full', 'Light', 'Off'], get: () => HELPS.indexOf(profile.settings.help), set: (i) => { profile.settings.help = HELPS[i]!; saveProfile(store, profile); } },
      onOff('Countersteer assist', 'Catches the car when the rear steps out.', () => assists.steering, (on) => assist('steering', on)),
      onOff('Stability assist', 'Stops a slide from turning into a spin.', () => assists.stability, (on) => assist('stability', on)),
      onOff('Ghost of the best lap', 'Your fastest lap drives ahead of you.', () => showGhost, (on) => { showGhost = on; store.set('ghost', on ? 'on' : 'off'); }),
    ] },
    { name: 'Picture', rows: [
      { title: 'Picture quality', text: () => (savedQuality() === running ? 'Auto lowers the resolution when the picture gets slow.' : 'Needs a restart of the game. A running race is lost.'), options: ['Auto', 'Low', 'Medium', 'High'], get: () => QUALITIES.indexOf(savedQuality()), set: (i) => store.set('picture', QUALITIES[i]!), more: { label: 'Restart now', when: () => savedQuality() !== running, run: reload } },
      onOff('Camera shake', 'The picture trembles at speed.', () => rig.shakes > 0, (on) => { rig.shakes = on ? 1 : 0; store.set('shake', on ? 'on' : 'off'); }),
      onOff('Frame rate display', 'Shows how many pictures per second the game reaches.', () => stats.shown, (on) => { stats.toggle(on); store.set('fps', on ? 'on' : 'off'); }),
    ] },
    { name: 'Controls', build: controlsTable },
    { name: 'Game', rows: [
      { title: 'Rally School', text: 'Learn to drive in two minutes, as often as you like.', button: 'Start', run: go(() => learn()) },
      { title: 'Credits', text: 'Who made the models, textures and software.', button: 'Show', run: () => settings.leaf(credits(() => settings.leaf(null))) },
    ] },
  ], () => (paused ? pause : menu).resume());
  if (store.get('fps') === 'on') stats.toggle(true);
  const doneSheet = new DoneSheet(ui, { race: go(() => begin(0)), menu: go(() => toMenu()) });
  const sheets: Sheet[] = [settings, startScreen, menu, pause, result, doneSheet];
  const drivers = (by: number): void => {
    const open = race.order.filter((i) => !race.entries[i]!.gone);
    const i = open[(open.indexOf(hero.index) + by + open.length) % open.length]!;
    follow(i);
    picked = 12;
    hud.say(`${race.entries[i]!.racer.name}, ${race.entries[i]!.racer.style.toLowerCase()}`, 3);
  };
  /** Seconds a viewer's own choice of driver stays. */
  let picked = 0;
  const act = (a: Action): void => {
    if (curtain.closing) return;
    const open = sheets.find((s) => s.open);
    if (open) {
      if (a === 'up' || a === 'down') open.move(a === 'up' ? -1 : 1);
      else if (a === 'left' || a === 'right') open.side(a === 'left' ? -1 : 1);
      else if (a === 'tabLeft' || a === 'tabRight') open.tab(a === 'tabLeft' ? -1 : 1);
      else if (a === 'confirm') open.confirm();
      else if (a === 'pause' || a === 'reset') open.onBack?.();
      else if (a === 'stats') stats.toggle();
      return;
    }
    if (a === 'confirm') { if (input.hints !== 'gamepad') nextLesson(); }
    else if (a === 'pause') { if (school || finale) curtain.pass(skip); else setPause(!paused || counting > 0); }
    else if (a === 'stats') stats.toggle();
    else if (a === 'tuning') tune.toggle();
    else if (paused) return;
    else if (a === 'camera') { const to = CAMERAS[(CAMERAS.indexOf(rig.mode as CameraName) + 1) % CAMERAS.length]!; rig.set(to); post.cut(); hud.say(CAMERA_LABEL[to]); }
    else if (a === 'up' || a === 'down') { if (me === null) drivers(a === 'up' ? -1 : 1); }
    else if (me === null) return;
    else if (a === 'reset') { if (race.free) return; race.recover(me); snap(me); }
    else if (a === 'ghost') { showGhost = !showGhost; store.set('ghost', showGhost ? 'on' : 'off'); hud.say(`Ghost ${showGhost ? 'on' : 'off'}`); }
    else if (a === 'auto') { if (school) nextLesson(); if (race.free || finale) return; auto = race.autopilot = !auto; if (auto) { aided = true; recorder.spoil(); } hud.say(auto ? 'Autopilot drives' : 'You drive'); }
    else if (a === 'steerHelp') flip('steering', 'Countersteer assist');
    else if (a === 'stability') flip('stability', 'Stability assist');
  };
  const input = new Input(act);
  input.menu = front !== null;
  window.addEventListener('resize', () => { resize(); stale = true; });

  if (options.bench) { while (race.phase === 'grid') race.step(); hero = fleet.cars[race.order[4]!]!; race.sim.cars.forEach((_, i) => snap(i)); }
  progress(0.85, 'Preparing the graphics');
  await new Promise((r) => setTimeout(r, 20));
  await warmUp(current);
  if (!options.bench) toStart();
  progress(1, 'Get ready');
  const bench = options.bench ? new Bench(ui, { quality: options.quality, resolution: `${pixels()}, window ${size().join(' × ')}, pixel ratio ${window.devicePixelRatio}`, gpu: gpuName(renderer), programs: () => renderer.info.programs?.length ?? 0, scale: () => dynamic?.scale ?? null }) : null;
  document.addEventListener('visibilitychange', () => { if (!document.hidden || !gate.open) { gate.again(); return; } if (bench) bench.hidden(); else if (front === null && !done && !paused) setPause(true); });
  last = performance.now();
  // The cars wait until the loading screen has gone and the picture runs smoothly.
  const gate = new StartGate(uncover);
  let waiting = 0;

  const finish = (): void => {
    done = true;
    told = race.over;
    review();
    if (finale) graduate(true);
    if (finale) {
      const e = race.entries[me!]!;
      doneSheet.show(e.out !== null ? 'The race is over, but you know everything you need. The real one has eight drivers and six laps.' : `You came ${ORDINAL[race.order.filter((i) => !race.entries[i]!.absent).indexOf(me!)]} in your first race. The real one has eight drivers and six laps.`);
      rig.set('tour');
      post.cut();
    } else result.show(race, me, [
      { label: me === null ? 'Next race' : 'Race again', run: go(again) },
      { label: 'Main menu', run: go(toMenu) },
    ], note);
    input.menu = true;
  };
  /** Watching: the closest fight near the front. */
  const battle = (): number => {
    const run = race.order.map((i) => race.entries[i]!).filter((e) => e.out === null && e.finished === null);
    if (run.length < 2) return run[0]?.index ?? race.order[0]!;
    let pick = run[1]!, score = Infinity;
    for (let k = 1; k < run.length; k++) { const v = run[k - 1]!.total - run[k]!.total + 4 * k; if (v < score) { score = v; pick = run[k]!; } }
    return pick.index;
  };
  /** What has happened since the last tick. */
  const news = (): void => {
    for (; seen < race.events.length; seen++) {
      const n = race.events[seen]!;
      if (!('car' in n)) continue;
      if (n.car !== me) continue;
      if (n.type === 'lap') {
        const lap = recorder.finish(n.time);
        const record = lap !== null && (best === null || n.time < best.time);
        if (record) { best = lap; store.set('ghost.rallycross', JSON.stringify(best)); }
        hud.say(record ? `New record  ${n.time.toFixed(2)} s` : `Lap ${n.lap}  ${n.time.toFixed(2)} s`, 2.6);
        recorder.begin(!auto);
      } else if (n.type === 'joker') hud.say('Joker lap done', 2);
      else if (n.type === 'rescue') { snap(me); hud.say('Back on the road', 1.5); }
      else if (n.type === 'out') hud.say(`Out of the race: ${n.reason.toLowerCase()}`, 3);
    }
    const e = me === null ? null : race.entries[me]!;
    if (e && e.lap === 1 && race.time - e.lapStart < DT * 1.5) recorder.begin(!auto);
  };

  /** The board with the task: lesson, or one bend alone. */
  const lesson = (): void => {
    if (school && !school.finished) {
      const l = school.lesson, good = school.state === 'passed';
      board.show({
        place: 'Rally School', title: l.title, text: school.ease > 0 && !good ? l.hint : l.text, keys: l.keys, now: good ? [] : school.now,
        letGo: l.lift === true && !good && school.race.entries[0]!.at.s > l.moment!.s - 6 && !school.now.includes('gas'),
        progress: school.progress, message: school.message, said: school.said, mood: good ? 'good' : school.message ? 'bad' : '',
        steps: { done: school.index, of: LESSONS.length + 1 }, gates: l.gates ? { done: good ? l.gates.length : school.gates, of: l.gates.length } : null, leave: 'Skip school', next: school.skippable,
      }, input.hints);
    } else if (practice) {
      const clean = /^(Clean|Your best)/.test(practice.message);
      board.show({
        place: practice.tries === 0 ? 'Practice' : `Practice, ${practice.clean} of ${practice.tries} clean`, title: `Turn ${practice.bend + 1}`, text: practice.best === null ? 'The race waits. Drive this bend as often as you like.' : `Your best ${practice.best.toFixed(2)} s`, keys: [], now: [], letGo: false,
        progress: practice.progress, message: practice.message, said: 1000 + practice.tries, mood: clean ? 'good' : practice.message ? 'bad' : '', steps: null, gates: null, leave: 'Menu', next: false,
      }, input.hints);
    }
  };

  const tick = (now: number): void => {
    requestAnimationFrame(tick);
    // The first picture may carry a stamp from just before the clock was read.
    const ms = Math.max(0, now - last);
    last = now;
    input.poll();
    curtain.frame(ms);
    for (const s of sheets) if (s.open) s.keys(input.hints);
    if (paused && counting > 0) { counting -= ms / 1000; hud.count(counting); if (counting <= 0) setPause(false); }
    if (paused && stale) { stale = false; draw(shown, 0, 0); }
    if (paused || bench?.done) return;
    stale = false;
    const began = performance.now();
    if (!gate.open) {
      dynamic?.frame(ms, arrived, clock.available);
      if (gate.frame(ms)) { rig.set(options.bench ? options.camera : 'tour'); post.cut(); debug.started = true; if (bench) bench.waited = gate; owed = 0; } else {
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
    // A new lesson begins in slow motion: time to read, and time to react.
    const pace = school?.pace ?? 1;
    owed = curtain.covered ? 0 : Math.min(owed + (ms / 1000) * pace, 0.1);
    while (owed >= DT) {
      owed -= DT;
      for (let i = 0; i < current.length; i++) assign(previous[i]!, current[i]!);
      wind.value += DT;
      if (frozen) { effects.breeze(frozen, DT); continue; }
      dirty();
      const player: CarInput = front === 'start' ? chauffeur!.drive(race.sim.cars[0]!, { limit: Infinity, shift: 0, late: 0, pace: 1 }) : me === null ? NEUTRAL : input.read();
      if (auto && me !== null && (player.throttle > 0.2 || player.brake > 0.2 || player.steer !== 0)) { auto = race.autopilot = false; hud.say('You drive'); }
      if (school) school.step(player); else if (practice) practice.step(player); else race.step(player);
      race.sim.cars.forEach((c, i) => assign(current[i]!, c.state));
      effects.step(current, wheelWidth, DT, damages());
      if (bench || front) continue;
      if (school) { gates.passed(school.state === 'passed' ? 99 : school.gates); gates.step(current[0]!, DT); if (school.ready && !curtain.closing) turnPage(() => school!.advance()); }
      if (school || practice) moved((school ?? practice)!.cuts); else news();
      if (me !== null) {
        const state = current[me]!;
        const e = race.entries[me]!;
        if (race.phase === 'race' && e.finished === null && e.lap > 0) recorder.sample(state, race.time - e.lapStart);
        if (state.impact > 0.25) input.rumble(Math.min(1, state.impact * 0.5), 180);
        else if (state.wheels.some((w) => w.contact && Math.hypot(w.slipLong, w.slipSide) > 5)) input.rumble(0.12, 90);
        // The result comes a moment after the finish; the others drive on behind it.
        if (race.free) continue;
        if (!done && (e.finished !== null || e.out !== null) && (after += DT) > 3.5) finish();
        else if (done && race.over && !told && !finale) finish();
      } else {
        if ((picked -= DT) <= 0) { picked = 6; follow(battle()); }
        if (!done && race.over && (after += DT) > 3) finish();
      }
    }
    if (bench && bench.camera !== rig.mode) { rig.set(bench.camera); post.cut(); }
    for (let i = 0; i < shown.length; i++) blend(shown[i]!, previous[i]!, current[i]!, owed / DT);
    ghost = null;
    if (best && showGhost && me !== null && race.phase === 'race' && !race.free && !finale) {
      const e = race.entries[me]!;
      if (e.lap > 0 && e.finished === null && e.out === null && ghostAt(best, race.time - e.lapStart, ghostPlace)) {
        qa.fromArray(ghostPlace.q);
        ghost = ghostMatrix.compose(focus.fromArray(ghostPlace.p), qa, ONE);
      }
    }
    arrived.length = 0;
    if (dynamic || bench || stats.shown) clock.begin();
    draw(shown, Math.min(ms / 1000, 0.05), pace * Math.min(0.5, (0.5 * 16.7) / Math.max(ms, 4)));
    clock.end(arrived);
    if (!bench) {
      hud.root.classList.toggle('quiet', front !== null);
      hud.root.classList.toggle('lesson', school !== null || practice !== null);
      const c = me === null ? null : current[me]!;
      const e = me === null ? null : race.entries[me]!;
      const joker = e && e.jokerLap === null && e.finished === null && e.lap === race.laps ? 'JOKER LAP NOW: keep left before turn 5' : '';
      hud.update(race, me ?? hero.index, c && !done ? { speed: c.speed, gear: c.gear, rpm: c.rpm, maxRpm: race.sim.car.spec.maxRpm } : null, finale ? null : best?.time ?? null, front ? '' : auto && me !== null ? 'Autopilot, press P to drive' : joker, ms / 1000);
    }
    if (!bench) lesson();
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
