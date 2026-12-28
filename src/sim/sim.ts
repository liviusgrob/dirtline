// The race simulation: fixed 60 Hz, deterministic, no graphics. The browser
// interpolates between the last two snapshots, the terminal just steps.

import RAPIER from '@dimforge/rapier3d-compat';
import { CARS, type CarId } from '../cars/index.ts';
import { Car, NEUTRAL, type Assists, type CarInput, type CarState } from './car.ts';
import { Driver, following, NO_ORDERS } from './driver.ts';
import { dot, rotate, smoothstep, sub, v3, yawQuat } from './math.ts';
import { Track, type TrackDef } from './track.ts';
import { defaultTuning, type Tuning } from './tuning.ts';

export const DT = 1 / 60;

export interface Obstacle {
  kind: 'box' | 'post';
  x: number;
  z: number;
  yaw: number;
  /** Box: half size x/y/z. Post: radius, half height. */
  size: [number, number, number];
  y: number;
}

export interface Hit {
  car: number;
  /** The other car, or -1 for something solid. */
  other: number;
  /** Change of speed in m/s within this step. */
  power: number;
  /** Direction of the push in the frame of the car: x = from the right, z = from behind. */
  side: number;
  along: number;
}

export interface SimOptions {
  track: Track | TrackDef;
  tuning?: Tuning;
  assists?: Assists;
  obstacles?: Obstacle[];
  /** Cars on the track. The first one belongs to the player. */
  cars?: number;
  /** Model of each car. */
  models?: CarId[];
}

/** Size of the physics ground mesh cells in metres. */
const GROUND_CELL = 0.5;

let ready: Promise<void> | undefined;
export function initPhysics(): Promise<void> {
  return (ready ??= RAPIER.init());
}

const known = new WeakMap<Track, Float32Array>();

/** Fine heights near the road, coarse ones in the country. Shared by all races on a track. */
function groundHeights(track: Track, minX: number, minZ: number, nx: number, nz: number): Float32Array {
  const ready = known.get(track);
  if (ready) return ready;
  const out = new Float32Array((nx + 1) * (nz + 1));
  const STEP = 8;
  const mx = Math.ceil(nx / STEP), mz = Math.ceil(nz / STEP);
  const at = (ix: number, iz: number): [number, number] => [minX + ix * GROUND_CELL, minZ + iz * GROUND_CELL];
  const h = new Float64Array((mx + 1) * (mz + 1)), e = new Float64Array(h.length);
  for (let i = 0; i <= mx; i++) for (let k = 0; k <= mz; k++) {
    const [x, z] = at(i * STEP, k * STEP);
    const p = track.locate(x, z);
    h[k + i * (mz + 1)] = track.height(x, z, p);
    e[k + i * (mz + 1)] = p.edge;
  }
  for (let ix = 0; ix <= nx; ix++) {
    const i = Math.min(Math.floor(ix / STEP), mx - 1), u = ix / STEP - i;
    for (let iz = 0; iz <= nz; iz++) {
      const k = Math.min(Math.floor(iz / STEP), mz - 1), w = iz / STEP - k;
      const a = k + i * (mz + 1), b = a + mz + 1;
      if (track.closed && Math.min(e[a]!, e[a + 1]!, e[b]!, e[b + 1]!) > 18) out[iz + ix * (nz + 1)] = (h[a]! * (1 - w) + h[a + 1]! * w) * (1 - u) + (h[b]! * (1 - w) + h[b + 1]! * w) * u;
      else out[iz + ix * (nz + 1)] = track.height(...at(ix, iz));
    }
  }
  known.set(track, out);
  return out;
}

export class Sim {
  readonly track: Track;
  readonly tuning: Tuning;
  readonly assists: Assists;
  readonly world: RAPIER.World;
  readonly cars: Car[] = [];
  readonly drivers: Driver[] = [];
  tick = 0;
  /** Run timing: from the start line to the finish line. */
  runTime = 0;
  running = false;
  lastRun: number | null = null;
  bestRun: number | null = null;

  /** Hits of the last step, for damage, sparks and sound. */
  readonly hits: Hit[] = [];
  private readonly events = new RAPIER.EventQueue(true);
  private readonly byCollider = new Map<number, Car>();
  private previousS = 0;

  constructor(opts: SimOptions) {
    this.track = opts.track instanceof Track ? opts.track : new Track(opts.track);
    this.tuning = opts.tuning ?? defaultTuning();
    this.assists = opts.assists ?? { steering: true, stability: true };
    this.world = new RAPIER.World(v3(0, -this.tuning.gravity, 0));
    this.world.timestep = DT;
    this.buildGround();
    for (const o of opts.obstacles ?? []) this.buildObstacle(o);
    const count = opts.cars ?? 1;
    for (let i = 0; i < count; i++) {
      this.cars.push(new Car(RAPIER, this.world, this.track, CARS[opts.models?.[i] ?? 'delta'], this.tuning, i === 0 ? this.assists : { steering: true, stability: true }));
      // In a field everyone keeps a little to one side and does not brake at the same spot.
      this.drivers.push(new Driver(this.track, this.tuning, count > 1 ? 0.92 - 0.01 * i : 0.92));
      this.byCollider.set(this.cars[i]!.collider.handle, this.cars[i]!);
    }
    this.reset();
  }

  get car(): Car {
    return this.cars[0]!;
  }

  get driver(): Driver {
    return this.drivers[0]!;
  }

  get time(): number {
    return this.tick * DT;
  }

  /** Back to the start line. */
  reset(): void {
    const front = this.track.def.startAt - 4;
    // The first car starts last and has the whole field in view.
    if (this.cars.length === 1) this.placeAt(front, 0);
    else this.cars.forEach((_, i) => this.put(i, front + 7.5 * i, i % 2 === 0 ? 1.9 : -1.9));
    this.running = false;
    this.runTime = 0;
  }

  /** Puts the car back on the track where it is, pointing along the course. */
  recover(): void {
    const p = this.car.state.position;
    const at = this.track.locate(p.x, p.z);
    this.placeAt(Math.max(4, Math.min(this.track.length - 6, at.s)), this.track.sample(this.track.line, at.s));
  }

  private placeAt(s: number, d: number): void {
    this.put(0, s, d);
    this.previousS = s;
  }

  /** Stands a car on the track, pointing along the course, rolling at `speed` m/s. */
  put(index: number, s: number, d: number, speed = 0): void {
    const p = this.track.position(s, d);
    this.cars[index]!.place(v3(p.x, this.track.height(p.x, p.z) + 0.12, p.z), yawQuat(p.heading), speed);
  }

  autoInput(index = 0): CarInput {
    const car = this.cars[index]!;
    return this.drivers[index]!.drive(car, this.cars.length > 1 ? { ...NO_ORDERS, limit: following(car, this.cars) } : NO_ORDERS);
  }

  /** One input per car; cars without one roll out. */
  step(input: CarInput | CarInput[] = NEUTRAL): CarState {
    const inputs = Array.isArray(input) ? input : [input];
    this.world.gravity = v3(0, -this.tuning.gravity, 0);
    if (this.cars.length > 1) this.slipstream();
    this.cars.forEach((c, i) => c.update(inputs[i] ?? NEUTRAL, DT));
    this.world.step(this.events);
    this.hits.length = 0;
    this.events.drainContactForceEvents((e) => {
      const power = (e.totalForceMagnitude() * DT) / this.tuning.mass;
      const f = e.totalForce();
      const [a, b] = [e.collider1(), e.collider2()].map((h) => this.byCollider.get(h));
      for (const [c, o] of [[a, b], [b, a]] as const) {
        if (!c) continue;
        c.state.impact = Math.max(c.state.impact, power);
        // The reported force has no fixed sign: point it from the other body to this one.
        const q = c.state.rotation;
        const left = rotate(q, v3(1, 0, 0)), fwd = rotate(q, v3(0, 0, 1));
        let side = dot(v3(f.x, f.y, f.z), left), along = dot(v3(f.x, f.y, f.z), fwd);
        const size = Math.hypot(side, along) || 1;
        const v = c.state.velocity;
        const towards = o ? dot(sub(c.state.position, o.state.position), v3(f.x, 0, f.z)) : -(f.x * v.x + f.z * v.z);
        const sign = towards < 0 ? -1 : 1;
        side = (sign * side) / size; along = (sign * along) / size;
        this.hits.push({ car: this.cars.indexOf(c), other: o ? this.cars.indexOf(o) : -1, power, side, along });
      }
    });
    for (const c of this.cars) c.finish();
    this.tick++;
    this.time_run();
    return this.car.state;
  }

  /** Behind another car the air is already moving: less drag, for everyone. */
  private slipstream(): void {
    for (const c of this.cars) {
      const p = c.state.position;
      const f = rotate(c.state.rotation, v3(0, 0, 1));
      let shelter = 0;
      if (c.state.speed > 15) for (const o of this.cars) {
        if (o === c || o.state.speed < 12) continue;
        const dx = o.state.position.x - p.x, dz = o.state.position.z - p.z;
        const ahead = dx * f.x + dz * f.z;
        if (ahead < 3 || ahead > 28) continue;
        const beside = Math.abs(dx * f.z - dz * f.x);
        shelter = Math.max(shelter, (1 - smoothstep(9, 28, ahead)) * (1 - smoothstep(0.8, 2.4, beside)));
      }
      c.wake = 1 - 0.55 * shelter;
    }
  }

  private time_run(): void {
    const { x, z } = this.car.state.position;
    const at = this.track.locate(x, z);
    const { startAt, finishAt } = this.track.def;
    if (this.running) this.runTime += DT;
    if (!this.running && this.previousS < startAt && at.s >= startAt && this.car.state.speed > 0) {
      this.running = true;
      this.runTime = 0;
    }
    if (this.running && this.previousS < finishAt && at.s >= finishAt) {
      this.running = false;
      this.lastRun = this.runTime;
      this.bestRun = Math.min(this.bestRun ?? Infinity, this.runTime);
    }
    // Driving back over the start line cancels the run.
    if (this.running && at.s < startAt - 1) this.running = false;
    this.previousS = at.s;
  }

  private buildGround(): void {
    const b = this.track.bounds;
    // Only the drivable part gets a fine mesh.
    const inset = 60;
    const minX = b.minX + inset, minZ = b.minZ + inset;
    const nx = Math.ceil((b.maxX - inset - minX) / GROUND_CELL);
    const nz = Math.ceil((b.maxZ - inset - minZ) / GROUND_CELL);
    const heights = groundHeights(this.track, minX, minZ, nx, nz);
    const w = nx * GROUND_CELL;
    const l = nz * GROUND_CELL;
    this.world.createCollider(
      RAPIER.ColliderDesc.heightfield(nz, nx, heights, v3(w, 1, l)).setTranslation(minX + w / 2, 0, minZ + l / 2).setFriction(0.5),
    );
    // Invisible fence at the edge of the fine mesh.
    for (const [x, z, hx, hz] of [
      [minX + 1, minZ + l / 2, 1, l / 2], [minX + w - 1, minZ + l / 2, 1, l / 2],
      [minX + w / 2, minZ + 1, w / 2, 1], [minX + w / 2, minZ + l - 1, w / 2, 1],
    ] as const) {
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, 40, hz).setTranslation(x, 0, z).setFriction(0.1));
    }
  }

  private buildObstacle(o: Obstacle): void {
    const desc = o.kind === 'box' ? RAPIER.ColliderDesc.cuboid(o.size[0], o.size[1], o.size[2]) : RAPIER.ColliderDesc.cylinder(o.size[1], o.size[0]);
    this.world.createCollider(desc.setTranslation(o.x, o.y, o.z).setRotation(yawQuat(o.yaw)).setFriction(0.4).setRestitution(0.1));
  }
}
