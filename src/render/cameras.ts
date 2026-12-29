// Cameras. All of them have inertia and stay above the ground.

import { MathUtils, Matrix4, Quaternion, Vector3, type Object3D, type PerspectiveCamera } from 'three';
import type { CarState } from '../sim/car.ts';
import { smoothstep } from '../sim/math.ts';
import { noise2 } from '../sim/rng.ts';
import type { Track } from '../sim/track.ts';
import type { CarView } from './fleet.ts';

export const CAMERAS = ['chase', 'hood', 'cockpit', 'track'] as const;
export type CameraName = (typeof CAMERAS)[number];
/** Two more for the menus: beside a car that drives, and around one that hangs in the air. */
export type View = CameraName | 'tour' | 'still';
export const CAMERA_LABEL: Record<CameraName, string> = { chase: 'Chase', hood: 'Hood', cockpit: 'Onboard', track: 'Trackside' };

/** `from` = where its stretch begins, `d` = metres from the middle of the road (positive = left), `wide` = metres of scene kept in the frame. */
export interface Spot { from: number; s: number; d: number; h: number; wide: number }

/** Fixed cameras around each course, each a good look at the next stretch. */
const SPOTS: Record<string, Spot[]> = { rallycross: [
  { from: 52, s: 152, d: 12.5, h: 1.5, wide: 10 },      // braking for T1
  { from: 142, s: 226, d: 18.5, h: 2.7, wide: 12 },     // out of T1
  { from: 258, s: 322, d: -10.5, h: 1.3, wide: 10 },    // jump 1
  { from: 332, s: 424, d: -18.5, h: 2.8, wide: 12 },    // T2
  { from: 446, s: 528, d: -24, h: 5.5, wide: 13 },      // the long T3 from its middle, over the tyre wall
  { from: 596, s: 662, d: 10.5, h: 1.3, wide: 10 },     // jump 2
  { from: 672, s: 776, d: -18.5, h: 2.8, wide: 12 },    // T4
  { from: 786, s: 858, d: -17, h: 3.4, wide: 15 },      // T5 and the joker lane
  { from: 926, s: 1028, d: 11, h: 1.2, wide: 10 },      // the fast straight
  { from: 1040, s: 1122, d: 18.5, h: 2.7, wide: 12 },   // T6
  { from: 1132, s: 66, d: 13.5, h: 2.6, wide: 12 },     // out of T7 over the line
], training: [
  { from: 0, s: 138, d: 15, h: 1.5, wide: 11 },         // the first straight
  { from: 150, s: 236, d: 17, h: 1.7, wide: 13 },       // the gates, with the hangar behind
  { from: 300, s: 424, d: -16, h: 1.4, wide: 11 },      // up the runway
  { from: 430, s: 520, d: 18, h: 2.6, wide: 12 },       // the bend at its end
  { from: 530, s: 652, d: -15, h: 1.4, wide: 11 },
  { from: 668, s: 752, d: 21, h: 2.8, wide: 13 },       // the hairpin on gravel
  { from: 790, s: 886, d: 15, h: 1.4, wide: 11 },
  { from: 890, s: 978, d: -13, h: 1.2, wide: 12 },      // the jump, against the sun
  { from: 992, s: 1110, d: -16, h: 2.4, wide: 14 },     // the joker lane
] };
export const spotsOf = (track: Track): Spot[] => SPOTS[track.def.id] ?? SPOTS.rallycross!;

/** The picture behind the main menu: compass direction of the look in degrees, the rest in metres. */
export const STILL = { heading: -68, dist: 7, high: 1.3, aim: 0.22, side: 1.05, fov: 35 };

/** Metres from a place to the nearest fixed camera: nothing tall may grow in front of a lens. */
export function toLens(track: Track): (x: number, z: number) => number {
  const at = spotsOf(track).map((p) => track.position(p.s, p.d));
  return (x, z) => at.reduce((least, p) => Math.min(least, Math.hypot(p.x - x, p.z - z)), Infinity);
}

export class CameraRig {
  mode: View = 'chase';
  /** 1 = the picture trembles with speed, 0 = it does not. */
  shakes = 1;
  /** Metres the chase camera sits higher, to see the line on the road past the car. */
  lift = 0;
  /** True right after a cut. */
  cut = true;
  private readonly camera: PerspectiveCamera;
  track: Track;
  private readonly aim = new Vector3();
  private readonly heading = new Vector3(0, 0, 1);
  private readonly speedLag = new Vector3();
  private drift = { ahead: 0, d: 0 };
  private spot = -1;
  private time = 0;

  constructor(camera: PerspectiveCamera, track: Track) {
    this.camera = camera;
    this.track = track;
  }

  set(mode: View): void {
    this.mode = mode;
    this.spot = -1;
    this.cut = true;
  }

  get inside(): boolean {
    return this.mode === 'cockpit';
  }

  update(state: CarState, view: CarView, dt: number): void {
    this.time += dt;
    const car = view.root as Object3D;
    const pos = car.position;
    const speed = Math.hypot(state.velocity.x, state.velocity.z);
    if (this.mode === 'tour') this.tour(pos, state, dt);
    else if (this.mode === 'still') this.still(pos);
    else if (this.mode === 'track') this.trackside(pos, state, speed, dt);
    else if (this.mode === 'chase') this.chase(pos, car.quaternion, state, speed, dt);
    else this.mounted(car, view, speed);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  private chase(pos: Vector3, q: Quaternion, state: CarState, speed: number, dt: number): void {
    const cam = this.camera;
    const nose = new Vector3(0, 0, 1).applyQuaternion(q).setY(0).normalize();
    // Look along the way the car travels, not where the nose points: a drift stays visible.
    const travel = new Vector3(state.velocity.x, 0, state.velocity.z);
    const w = smoothstep(3, 11, speed) * 0.62 * (state.speed > 0 ? 1 : 0);
    const want = nose.clone().multiplyScalar(1 - w);
    if (speed > 0.5) want.addScaledVector(travel.normalize(), w);
    want.normalize();
    const v = new Vector3(state.velocity.x, state.velocity.y, state.velocity.z);
    if (this.cut) { this.heading.copy(want); this.speedLag.copy(v); }
    this.heading.lerp(want, 1 - Math.exp(-dt * 5.2)).normalize();
    this.speedLag.lerp(v, 1 - Math.exp(-dt * 3.2));
    // Under power the car pulls away a little, under braking it comes closer.
    const pull = v.clone().sub(this.speedLag).multiplyScalar(0.055).clampLength(0, 0.75);
    const back = 5.0 + 0.5 * smoothstep(8, 34, speed);
    const target = pos.clone().addScaledVector(this.heading, -back).sub(pull);
    const ground = this.track.height(target.x, target.z);
    const y = Math.max(pos.y + 1.72 + this.lift, ground + 0.75);
    if (this.cut) cam.position.set(target.x, y, target.z);
    cam.position.x = target.x;
    cam.position.z = target.z;
    cam.position.y += (y - cam.position.y) * (1 - Math.exp(-dt * 9));
    const look = pos.clone().addScaledVector(this.heading, 3.4);
    look.y = pos.y + 0.92;
    if (this.cut) this.aim.copy(look);
    this.aim.x = look.x;
    this.aim.z = look.z;
    this.aim.y += (look.y - this.aim.y) * (1 - Math.exp(-dt * 7));
    cam.up.set(0, 1, 0);
    cam.lookAt(this.aim);
    this.shake(0.0016 * smoothstep(8, 34, speed), 9);
    cam.fov = 54 + 13 * smoothstep(5, 38, speed);
    this.cut = false;
  }

  /** Ahead of the car and slowly from one side to the other, always above the road. */
  private tour(pos: Vector3, state: CarState, dt: number): void {
    const cam = this.camera, { track } = this;
    const at = track.locate(pos.x, pos.z);
    const way = this.time * 0.11;
    const want = this.cut ? { ahead: 5.2, d: 0 } : this.drift;
    const ahead = 5.0 + 1.1 * Math.sin(way * 1.3), side = at.d + 2.9 + 0.9 * Math.sin(way);
    const room = track.half(at.s) - 0.9;
    want.ahead += (ahead - want.ahead) * (1 - Math.exp(-dt * 0.8));
    want.d += (MathUtils.clamp(side, -room, room) - want.d) * (this.cut ? 1 : 1 - Math.exp(-dt * 0.9));
    this.drift = want;
    const p = track.position(at.s + want.ahead, want.d);
    const y = track.height(p.x, p.z) + 1.05;
    cam.position.set(p.x, this.cut ? y : cam.position.y + (y - cam.position.y) * (1 - Math.exp(-dt * 5)), p.z);
    this.frame(pos, state.position.y + 0.25, 1.5, 46);
  }

  /** Low, against the sun, with the car on the right of the picture. */
  private still(pos: Vector3): void {
    const { heading, dist, high, side, fov } = STILL;
    const a = MathUtils.degToRad(heading + 2.6 * Math.sin(this.time * 0.13)), far = dist + 0.22 * Math.sin(this.time * 0.09);
    this.camera.position.set(pos.x - Math.sin(a) * far, pos.y + high + 0.06 * Math.sin(this.time * 0.17), pos.z - Math.cos(a) * far);
    this.frame(pos, pos.y + STILL.aim, side, fov);
  }

  /** Looks past the car, `side` metres to its left, so that the writing has the left of the picture. */
  private frame(pos: Vector3, y: number, side: number, fov: number): void {
    const cam = this.camera;
    this.aim.set(pos.x - cam.position.x, 0, pos.z - cam.position.z).normalize();
    // Narrow windows have no room beside the car.
    const room = side * MathUtils.clamp((cam.aspect - 0.9) / 0.88, 0, 1.15);
    cam.up.set(0, 1, 0);
    cam.lookAt(pos.x + this.aim.z * room, y, pos.z - this.aim.x * room);
    cam.fov = fov;
    this.cut = false;
  }

  private mounted(car: Object3D, view: CarView, speed: number): void {
    const cam = this.camera;
    const hood = this.mode === 'hood';
    const seat = hood ? view.mounts.hood : view.mounts.cockpit;
    cam.position.copy(seat).applyMatrix4(car.matrixWorld);
    cam.quaternion.copy(car.quaternion).multiply(new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(new Vector3(), new Vector3(0, hood ? -0.13 : 0.0, 1), new Vector3(0, 1, 0))));
    this.shake((hood ? 0.0022 : 0.0028) * smoothstep(3, 30, speed), 14);
    cam.fov = (hood ? 58 : 60) + 6 * smoothstep(8, 38, speed);
    this.cut = false;
  }

  private trackside(pos: Vector3, state: CarState, speed: number, dt: number): void {
    const cam = this.camera;
    const s = this.track.locate(pos.x, pos.z).s, SPOTS = spotsOf(this.track);
    // Keep a camera a little past its stretch, so it does not flip at the border.
    const into = (i: number): number => this.track.wrap(s - SPOTS[i]!.from);
    const span = (i: number): number => this.track.wrap(SPOTS[(i + 1) % SPOTS.length]!.from - SPOTS[i]!.from);
    const slack = 4;
    if (this.spot < 0 || this.track.wrap(into(this.spot) + slack) > span(this.spot) + 2 * slack) {
      const next = Math.max(0, SPOTS.findIndex((_, i) => into(i) < span(i)));
      if (next !== this.spot) { this.spot = next; this.cut = true; }
    }
    const spot = SPOTS[this.spot]!;
    const p = this.track.position(spot.s, spot.d);
    cam.position.set(p.x, this.track.height(p.x, p.z) + spot.h, p.z);
    // The operator follows with a lag and leads the car a little.
    const lead = new Vector3(state.velocity.x, 0, state.velocity.z).multiplyScalar(0.10);
    const want = pos.clone().add(lead);
    want.y += 0.62;
    const lag = 1 - Math.exp(-dt * 7.5);
    if (this.cut) this.aim.copy(want);
    // Track the speed of the car, otherwise the lag would let it leave the frame.
    this.aim.addScaledVector(new Vector3(state.velocity.x, state.velocity.y * 0.5, state.velocity.z), dt * 0.86);
    this.aim.lerp(want, lag);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.aim);
    const dist = cam.position.distanceTo(pos);
    const fov = MathUtils.clamp(MathUtils.radToDeg(2 * Math.atan(spot.wide / 2 / cam.aspect / Math.max(dist, 2))) * 1.5, 7.5, 58);
    cam.fov = this.cut ? fov : cam.fov + (fov - cam.fov) * (1 - Math.exp(-dt * 3.4));
    // Hand on the tripod, and the ground trembles when the car comes past.
    this.shake(0.0007 + 0.0035 * Math.exp(-dist / 7) * smoothstep(8, 25, speed), 5);
    this.cut = false;
  }

  private shake(amount: number, rate: number): void {
    amount *= this.shakes;
    if (amount <= 0) return;
    const t = this.time * rate;
    this.camera.rotateX(noise2(t, 1.7, 3) * amount * 1.6);
    this.camera.rotateY(noise2(t, 9.1, 4) * amount);
    this.camera.rotateZ(noise2(t * 0.7, 5.5, 5) * amount * 1.2);
  }
}
