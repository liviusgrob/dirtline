// Cameras. All of them have inertia and stay above the ground.

import { MathUtils, Matrix4, Quaternion, Vector3, type Object3D, type PerspectiveCamera } from 'three';
import type { CarState } from '../sim/car.ts';
import { smoothstep } from '../sim/math.ts';
import { noise2 } from '../sim/rng.ts';
import type { Track } from '../sim/track.ts';
import type { CarView } from './carView.ts';

export const CAMERAS = ['chase', 'hood', 'cockpit', 'track'] as const;
export type CameraName = (typeof CAMERAS)[number];
export const CAMERA_LABEL: Record<CameraName, string> = { chase: 'Chase', hood: 'Hood', cockpit: 'Onboard', track: 'Trackside' };

interface Spot { from: number; to: number; s: number; d: number; h: number; wide: number }

/** Fixed cameras beside the track. `wide` = metres of scene kept in the frame. */
const SPOTS: Spot[] = [
  { from: -10, to: 44, s: 40, d: 9.2, h: 1.0, wide: 8.5 },
  { from: 44, to: 100, s: 88, d: 8.6, h: 0.75, wide: 9.5 },
  { from: 100, to: 163, s: 139, d: 17.5, h: 2.6, wide: 11 },
  { from: 163, to: 214, s: 192, d: -8.6, h: 0.9, wide: 9 },
  { from: 214, to: 400, s: 224, d: 8.4, h: 1.15, wide: 10 },
];

export class CameraRig {
  mode: CameraName = 'chase';
  /** True right after a cut. */
  cut = true;
  private readonly camera: PerspectiveCamera;
  private readonly track: Track;
  private readonly aim = new Vector3();
  private readonly heading = new Vector3(0, 0, 1);
  private readonly speedLag = new Vector3();
  private spot = -1;
  private time = 0;

  constructor(camera: PerspectiveCamera, track: Track) {
    this.camera = camera;
    this.track = track;
  }

  set(mode: CameraName): void {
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
    if (this.mode === 'track') this.trackside(pos, state, speed, dt);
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
    const y = Math.max(pos.y + 1.72, ground + 0.75);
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

  private mounted(car: Object3D, view: CarView, speed: number): void {
    const cam = this.camera;
    const hood = this.mode === 'hood';
    const seat = hood ? view.mounts.hood : view.mounts.cockpit;
    cam.position.copy(seat).applyMatrix4(car.matrixWorld);
    cam.quaternion.copy(car.quaternion).multiply(new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(new Vector3(), new Vector3(0, hood ? -0.05 : -0.09, 1), new Vector3(0, 1, 0))));
    this.shake((hood ? 0.0022 : 0.0028) * smoothstep(3, 30, speed), 14);
    cam.fov = (hood ? 58 : 66) + 6 * smoothstep(8, 38, speed);
    this.cut = false;
  }

  private trackside(pos: Vector3, state: CarState, speed: number, dt: number): void {
    const cam = this.camera;
    const s = this.track.locate(pos.x, pos.z).s;
    const current = SPOTS[this.spot];
    // Keep a camera a little past its zone, so it does not flip at the border.
    if (!current || s < current.from - 4 || s > current.to + 4) {
      const next = SPOTS.findIndex((p) => s >= p.from && s < p.to);
      if (next !== this.spot) { this.spot = next; this.cut = true; }
    }
    const spot = SPOTS[this.spot] ?? SPOTS[0]!;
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
    if (amount <= 0) return;
    const t = this.time * rate;
    this.camera.rotateX(noise2(t, 1.7, 3) * amount * 1.6);
    this.camera.rotateY(noise2(t, 9.1, 4) * amount);
    this.camera.rotateZ(noise2(t * 0.7, 5.5, 5) * amount * 1.2);
  }
}
