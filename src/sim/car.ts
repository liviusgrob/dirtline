// One car: Rapier's ray cast vehicle carries the suspension, this file adds the
// tyres, drivetrain, steering and assists. Player and AI go through `CarInput`
// and nothing else.

import type RAPIER from '@dimforge/rapier3d-compat';
import type { CarSpec } from '../cars/index.ts';
import { add, clamp, cross, dot, length, lerp, normalize, rotate, scale, smoothstep, sub, v3, type Q4, type V3 } from './math.ts';
import type { SurfaceId, Track } from './track.ts';
import type { Tuning } from './tuning.ts';

export interface CarInput {
  /** -1 = right, +1 = left. */
  steer: number;
  throttle: number;
  brake: number;
  handbrake: boolean;
}

export interface Assists {
  steering: boolean;
  stability: boolean;
  /** 0..1: more stability and less wheelspin, from the driving help. 0 = the plain game. */
  calm?: number;
}

export interface WheelState {
  /** Suspension length from the hard point to the wheel centre. */
  suspension: number;
  steer: number;
  /** Rotation angle and speed. */
  spin: number;
  omega: number;
  contact: boolean;
  contactPoint: V3;
  /** Speed of the rubber over the ground: along the wheel and across it. */
  slipLong: number;
  slipSide: number;
  load: number;
  surface: SurfaceId;
}

/** What is broken, 0 = fine, 1 = gone. Same rules for player and AI. */
export interface Damage {
  front: number;
  rear: number;
  left: number;
  right: number;
  /** Bent steering: the car pulls to one side (radians, positive = left). */
  bent: number;
  /** Share of the engine power that is lost. */
  engine: number;
  /** Grip lost per wheel, a flat tyre is 0.45. */
  tyres: [number, number, number, number];
}
export const undamaged = (): Damage => ({ front: 0, rear: 0, left: 0, right: 0, bent: 0, engine: 0, tyres: [0, 0, 0, 0] });

export interface CarState {
  position: V3;
  rotation: Q4;
  velocity: V3;
  angular: V3;
  wheels: WheelState[];
  /** Forward speed, m/s. */
  speed: number;
  rpm: number;
  gear: number;
  throttle: number;
  brake: number;
  handbrake: boolean;
  steer: number;
  /** Lock available right now, and what the steering help adds to it (radians). */
  steerRange: number;
  steerAid: number;
  airborne: number;
  /** Strongest hit of this step in m/s of speed change. */
  impact: number;
}

export const NEUTRAL: CarInput = { steer: 0, throttle: 0, brake: 0, handbrake: false };

const WHEEL_INERTIA = 1.3;
const SUBSTEPS = 6;
const SHIFT_TIME = 0.11;

export class Car {
  readonly spec: CarSpec;
  readonly tuning: Tuning;
  readonly assists: Assists;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly state: CarState;
  readonly damage: Damage = undamaged();
  /** Share of the air drag left in the slipstream of another car. */
  wake = 1;
  /** Hard point height above the car origin; the renderer needs it. */
  hardPointY = 0;

  private readonly track: Track;
  private readonly controller: RAPIER.DynamicRayCastVehicleController;
  private shiftLeft = 0;
  private steerInput = 0;
  private reverse = false;

  constructor(rapier: typeof RAPIER, world: RAPIER.World, track: Track, spec: CarSpec, tuning: Tuning, assists: Assists) {
    this.track = track;
    this.spec = spec;
    this.tuning = tuning;
    this.assists = assists;
    this.body = world.createRigidBody(rapier.RigidBodyDesc.dynamic().setCanSleep(false).setCcdEnabled(true));
    const [cx, cy, cz] = spec.boxCentre;
    const [hx, hy, hz] = spec.boxHalf;
    const r = 0.12;
    this.collider = world.createCollider(
      rapier.ColliderDesc.roundCuboid(hx - r, hy - r, hz - r, r)
        .setTranslation(cx, cy, cz)
        .setDensity(0)
        .setFriction(0.35)
        .setRestitution(0.12)
        .setActiveEvents(rapier.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(4000),
      this.body,
    );
    this.controller = world.createVehicleController(this.body);
    this.controller.indexUpAxis = 1;
    this.controller.setIndexForwardAxis = 2;
    for (let i = 0; i < 4; i++) {
      this.controller.addWheel(v3(), v3(0, -1, 0), v3(-1, 0, 0), 0.3, spec.wheelRadius);
      this.controller.setWheelFrictionSlip(i, 0);
      this.controller.setWheelSideFrictionStiffness(i, 0);
    }
    this.state = {
      position: v3(), rotation: { x: 0, y: 0, z: 0, w: 1 }, velocity: v3(), angular: v3(),
      wheels: [0, 1, 2, 3].map(() => ({
        suspension: 0.2, steer: 0, spin: 0, omega: 0, contact: false, contactPoint: v3(),
        slipLong: 0, slipSide: 0, load: 0, surface: 'gravel' as SurfaceId,
      })),
      speed: 0, rpm: spec.idleRpm, gear: 1, throttle: 0, brake: 0, handbrake: false, steer: 0, steerRange: 0.5, steerAid: 0, airborne: 0, impact: 0,
    };
    this.applySetup();
  }

  /** Centre of mass along the car. */
  get massZ(): number { return this.spec.massZ + this.tuning.comForward; }

  place(position: V3, rotation: Q4, speed = 0): void {
    this.body.setTranslation(position, true);
    this.body.setRotation(rotation, true);
    this.body.setLinvel(scale(rotate(rotation, v3(0, 0, 1)), speed), true);
    this.body.setAngvel(v3(), true);
    for (const w of this.state.wheels) { w.omega = speed / this.spec.wheelRadius; w.slipLong = 0; w.slipSide = 0; }
    this.shiftLeft = 0;
    this.steerInput = 0;
    this.reverse = false;
    Object.assign(this.state, { gear: 1, rpm: this.spec.idleRpm, airborne: 0, impact: 0, steer: 0, speed: 0 });
    this.read();
  }

  /** Moves the tuning values into Rapier. Cheap, so the T menu works live. */
  private applySetup(): void {
    const t = this.tuning;
    const s = this.spec;
    const m = t.mass;
    const len = s.boxHalf[2] * 2;
    const wid = s.boxHalf[0] * 2;
    const k = m / 12;
    this.body.setAdditionalMassProperties(
      m, v3(0, t.comHeight, this.massZ),
      v3(k * (len * len + 1.1) * 0.95, k * (len * len + wid * wid) * 0.95 * t.yawInertia, k * (wid * wid + 1.1) * 1.05),
      { x: 0, y: 0, z: 0, w: 1 }, true,
    );
    const w0 = 2 * Math.PI * t.suspensionFrequency;
    const stiffness = (w0 * w0) / 4;
    const sag = t.gravity / (4 * stiffness);
    const rest = t.suspensionTravel;
    this.hardPointY = s.wheelY - t.rideHeight + rest - sag;
    for (let i = 0; i < 4; i++) {
      const x = i % 2 === 0 ? s.halfTrack : -s.halfTrack;
      const z = i < 2 ? s.frontZ : s.rearZ;
      this.controller.setWheelChassisConnectionPointCs(i, v3(x, this.hardPointY, z));
      this.controller.setWheelSuspensionRestLength(i, rest);
      this.controller.setWheelMaxSuspensionTravel(i, rest);
      // Bump stops: the spring gets steeply harder over the last third.
      const deep = clamp((rest - this.state.wheels[i]!.suspension) / rest, 0, 1);
      this.controller.setWheelSuspensionStiffness(i, stiffness * (1 + 2.2 * smoothstep(0.62, 1, deep)));
      this.controller.setWheelSuspensionCompression(i, ((t.suspensionBump * 2 * w0) / 4) * (1 + 0.9 * smoothstep(0.5, 1, deep)));
      this.controller.setWheelSuspensionRelaxation(i, ((t.suspensionRebound * 2 * w0) / 4) * (1 + 1.6 * smoothstep(0.45, 0.9, deep))); // a landing must not throw the car up again
      this.controller.setWheelMaxSuspensionForce(i, m * 45);
    }
  }

  private read(): void {
    const s = this.state;
    s.position = this.body.translation();
    s.rotation = this.body.rotation();
    s.velocity = this.body.linvel();
    s.angular = this.body.angvel();
    s.speed = dot(s.velocity, rotate(s.rotation, v3(0, 0, 1)));
  }

  /** One fixed step, before the Rapier world is stepped. */
  update(input: CarInput, dt: number): void {
    this.applySetup();
    this.read();
    const t = this.tuning;
    const st = this.state;
    const up = rotate(st.rotation, v3(0, 1, 0));
    const fwd = rotate(st.rotation, v3(0, 0, 1));
    const left = rotate(st.rotation, v3(1, 0, 0));
    const speed = Math.abs(st.speed);

    // ---- Pedals. Braking at a standstill selects reverse.
    let throttle = clamp(input.throttle, 0, 1);
    let brake = clamp(input.brake, 0, 1);
    if (!this.reverse && st.speed < 1 && brake > 0.1 && throttle < 0.1) this.reverse = true;
    if (this.reverse && throttle > 0.1 && brake < 0.1 && st.speed > -1.5) this.reverse = false;
    if (this.reverse) [throttle, brake] = [brake, throttle];
    const calm = this.assists.calm ?? 0;

    // ---- Steering.
    const wish = clamp(input.steer, -1, 1);
    const rate = Math.abs(wish) > Math.abs(this.steerInput) || wish * this.steerInput < 0 ? t.steerSpeed : t.steerReturn;
    this.steerInput += clamp(wish - this.steerInput, -rate * dt, rate * dt);
    const lock = (t.steerMax * Math.PI) / 180;
    const wheelbase = this.spec.frontZ - this.spec.rearZ;
    // At speed only as much lock as the front tyres can use.
    const useful = Math.atan((wheelbase * t.gripGravel * t.gravity) / Math.max(speed * speed, 1)) + (t.slipAnglePeak * Math.PI) / 180;
    const range = Math.min(lock, useful * t.steerFast);
    const vLeft = dot(st.velocity, left);
    const drift = speed > 3 && st.speed > 0 ? Math.atan2(vLeft, st.speed) * smoothstep(3, 9, speed) : 0;
    const help = this.assists.steering ? t.steerHelp * clamp(drift, -0.9, 0.9) : 0;
    st.steerRange = range;
    st.steerAid = help;
    st.steer = clamp(this.steerInput * range + help + this.damage.bent, -lock, lock);

    // ---- Suspension.
    this.controller.updateVehicle(dt);
    let grounded = 0;
    for (let i = 0; i < 4; i++) {
      const w = st.wheels[i]!;
      w.contact = this.controller.wheelIsInContact(i);
      w.suspension = clamp(this.controller.wheelSuspensionLength(i) ?? t.suspensionTravel, 0, t.suspensionTravel);
      w.load = w.contact ? (this.controller.wheelSuspensionForce(i) ?? 0) : 0;
      if (w.contact) grounded++;
      const inner = i < 2 ? st.steer : 0;
      // Ackermann: the wheel on the inside of the bend turns further.
      const x = i % 2 === 0 ? this.spec.halfTrack : -this.spec.halfTrack;
      w.steer = inner === 0 ? 0 : Math.atan(wheelbase / (wheelbase / Math.tan(inner) - x));
    }
    st.airborne = grounded === 0 ? st.airborne + dt : 0;

    // ---- Engine and gearbox.
    const { gears, idleRpm, maxRpm } = this.spec;
    const omegas = st.wheels.map((w) => w.omega);
    const driven = Math.abs((omegas[0]! + omegas[1]!) * (1 - t.driveRear) + (omegas[2]! + omegas[3]!) * t.driveRear) / 2;
    if (this.reverse) st.gear = -1;
    else if (st.gear < 1) st.gear = 1;
    const ratio = gears[Math.max(st.gear, 1) - 1]! * t.finalDrive;
    const toRpm = 60 / (2 * Math.PI);
    const wheelRpm = driven * ratio * toRpm;
    // The gearbox follows the road speed, so wheelspin and jumps do not make it hunt.
    const road = Math.min(driven, (speed / this.spec.wheelRadius) * 1.3 + 6);
    this.shiftLeft = Math.max(0, this.shiftLeft - dt);
    if (!this.reverse && this.shiftLeft === 0 && grounded > 2) {
      if (road * ratio * toRpm > maxRpm * 0.955 && st.gear < gears.length) { st.gear++; this.shiftLeft = SHIFT_TIME; }
      else if (st.gear > 1 && road * gears[st.gear - 2]! * t.finalDrive * toRpm < maxRpm * 0.68) { st.gear--; this.shiftLeft = SHIFT_TIME; }
    }
    // The clutch slips at the start and keeps the engine in its torque band.
    const engineRpm = clamp(Math.max(wheelRpm, lerp(idleRpm, maxRpm * 0.58, throttle)), idleRpm, maxRpm);
    st.rpm += (engineRpm - st.rpm) * (1 - Math.exp(-dt * 22));
    const curve = smoothstep(500, 3600, engineRpm) * (1 - 0.3 * smoothstep(maxRpm * 0.86, maxRpm, engineRpm));
    const torque = Math.min(t.engineTorque * curve, (t.enginePower * 1000) / (engineRpm / toRpm));
    let drive = this.shiftLeft > 0 || wheelRpm > maxRpm ? 0 : torque * throttle * ratio * 0.92 * (1 - this.damage.engine);
    if (throttle < 0.05 && driven > 2) drive = -t.engineBrake * ratio * Math.min(1, driven / 15);
    if (this.reverse) drive *= -0.55;
    if (input.handbrake) drive *= 0.35;
    // Driving help: a car that slides with spinning wheels gets less power until it grips again.
    if (calm > 0 && drive > 0) drive *= 1 - 0.85 * calm * smoothstep(0.14, 0.5, Math.abs(drift)) * (input.handbrake ? 0 : 1);
    // In the air the driver lifts, otherwise the wheels race to the limiter.
    if (st.airborne > 0.05 && drive > 0) drive *= 0.12;

    // ---- Tyres.
    const roll = (t.rollResistance * t.gravity * t.mass) / 4;
    const share = t.mass / 4;
    for (let i = 0; i < 4; i++) {
      const w = st.wheels[i]!;
      const front = i < 2;
      let axle = (drive * (front ? 1 - t.driveRear : t.driveRear)) / 2;
      let brakeTorque = (t.brakeTorque * brake * (front ? t.brakeFront : 1 - t.brakeFront)) / 2;

      let vLong = 0;
      let vSide = 0;
      let dirLong = fwd;
      let dirSide = left;
      let grip = 0;
      if (w.contact) {
        const point = this.controller.wheelContactPoint(i)!;
        const normal = normalize(this.controller.wheelContactNormal(i)!);
        w.contactPoint = v3(point.x, point.y, point.z);
        const wheelFwd = add(scale(fwd, Math.cos(w.steer)), scale(left, Math.sin(w.steer)));
        dirLong = normalize(sub(wheelFwd, scale(normal, dot(wheelFwd, normal))));
        dirSide = cross(normal, dirLong);
        const vel = this.body.velocityAtPoint(point);
        vLong = dot(vel, dirLong);
        vSide = dot(vel, dirSide);
        const at = this.track.locate(point.x, point.z);
        w.surface = this.track.surface(at, point.x, point.z);
        grip = this.gripOf(w.surface) * (front ? t.gripFront : t.gripRear) * (1 - this.damage.tyres[i as 0 | 1 | 2 | 3]);
      }

      const radius = this.spec.wheelRadius;
      if (this.assists.stability && w.contact) {
        // Traction and lock-up control, as far as the assist allows slip.
        const rel = (w.omega * radius - vLong) / Math.max(Math.abs(vLong), 5);
        if (axle * rel > 0) { const slip = t.tractionSlip * (1 - 0.62 * calm); axle *= 1 - 0.92 * smoothstep(slip * 0.6, slip * 1.4, Math.abs(rel)); }
        if (rel * Math.sign(vLong) < 0) brakeTorque *= 1 - 0.85 * smoothstep(0.18, 0.45, Math.abs(rel));
      }
      if (input.handbrake && !front) brakeTorque += t.handbrakeTorque / 2;

      let sumLong = 0;
      let sumSide = 0;
      const h = dt / SUBSTEPS;
      for (let n = 0; n < SUBSTEPS; n++) {
        const surfaceSpeed = w.omega * radius;
        const ref = Math.max(Math.abs(vLong), Math.abs(surfaceSpeed), 2.5);
        const sx = (surfaceSpeed - vLong) / ref;
        const sy = -vSide / ref;
        const nx = sx / t.slipRatioPeak;
        const ny = sy / Math.tan((t.slipAnglePeak * Math.PI) / 180);
        const total = Math.hypot(nx, ny);
        const force = total > 1e-6 ? grip * w.load * tyreCurve(total, t.slideGrip) : 0;
        // Force per m/s of slip, used implicitly so nothing can overshoot.
        const kx = total > 1e-6 ? force / total / t.slipRatioPeak / ref : 0;
        const ky = total > 1e-6 ? force / total / Math.tan((t.slipAnglePeak * Math.PI) / 180) / ref : 0;
        const relaxed = (WHEEL_INERTIA * w.omega + h * (axle + kx * radius * vLong)) / (WHEEL_INERTIA + h * kx * radius * radius);
        const bite = (h * brakeTorque) / (WHEEL_INERTIA + h * kx * radius * radius);
        w.omega = Math.abs(relaxed) <= bite ? 0 : relaxed - Math.sign(relaxed) * bite;
        sumLong += (kx * (w.omega * radius - vLong)) / (1 + (kx * dt) / share);
        sumSide += (-ky * vSide) / (1 + (ky * dt) / share);
      }
      const fLong = sumLong / SUBSTEPS - (w.contact ? clamp(vLong * 400, -roll, roll) * (w.surface === 'grass' ? 3 : w.surface === 'loose' ? 1.8 : 1) : 0);
      const fSide = sumSide / SUBSTEPS;
      if (w.contact) {
        const impulse = scale(add(scale(dirLong, fLong), scale(dirSide, fSide)), dt);
        this.body.applyImpulseAtPoint(impulse, w.contactPoint, true);
      }
      w.slipLong = w.contact ? w.omega * radius - vLong : 0;
      w.slipSide = w.contact ? vSide : 0;
      w.spin = (w.spin + w.omega * dt) % (Math.PI * 2);
    }
    this.lockDifferentials(input.handbrake, dt);

    // ---- Air, and the assists that act on the whole car.
    const v = length(st.velocity);
    const q = 0.5 * 1.2 * v;
    this.body.applyImpulse(scale(st.velocity, -q * t.dragArea * this.wake * dt), true);
    if (grounded > 0) this.body.applyImpulse(scale(up, -q * v * t.downforce * dt), true);
    else {
      // The driver balances the car with throttle and brake; keep the nose along the flight path.
      const w = st.angular;
      const yawPart = scale(up, dot(w, up));
      const tumble = sub(w, yawPart);
      const dir = normalize(st.velocity);
      const want = scale(cross(fwd, dir), 1.2);
      const pitchWant = scale(left, dot(want, left));
      const rollWant = scale(fwd, cross(up, v3(0, 1, 0)).x * fwd.x + cross(up, v3(0, 1, 0)).y * fwd.y + cross(up, v3(0, 1, 0)).z * fwd.z);
      const change = scale(sub(add(pitchWant, rollWant), tumble), Math.min(1, t.airLevel * dt));
      this.body.setAngvel(add(w, change), true);
    }
    if (this.assists.stability && grounded >= 2 && st.speed > 4) {
      const limit = ((t.stabilityAngle * Math.PI) / 180) * (1 - 0.6 * calm);
      const excess = Math.abs(drift) - limit * (input.handbrake ? 1.6 + 2 * calm : 1);
      const yaw = dot(st.angular, up);
      // drift > 0: the car slides to its left, the nose has turned too far right.
      if (excess > 0 && yaw * drift < 0) {
        const catching = Math.min(1, t.stabilityYaw * (1 + 2 * calm) * excess * 14 * dt);
        this.body.setAngvel(sub(st.angular, scale(up, yaw * catching)), true);
      }
      // Driving help: like braking single wheels, it also brings the nose back.
      if (excess > 0 && calm > 0 && !input.handbrake) this.body.setAngvel(add(this.body.angvel(), scale(up, Math.sign(drift) * Math.min(excess, 0.5) * 9 * calm * dt)), true);
    }

    st.throttle = throttle;
    st.brake = brake;
    st.handbrake = input.handbrake;
    st.impact = 0;
  }

  /** After the world step: take over the new pose. */
  finish(): void {
    this.read();
  }

  private gripOf(s: SurfaceId): number {
    const t = this.tuning;
    return s === 'gravel' ? t.gripGravel : s === 'loose' ? t.gripLoose : s === 'grass' ? t.gripGrass : t.gripAsphalt;
  }

  private lockDifferentials(handbrake: boolean, dt: number): void {
    const [fl, fr, rl, rr] = this.state.wheels as [WheelState, WheelState, WheelState, WheelState];
    const k = 1 - Math.exp(-this.tuning.diffLock * 30 * dt);
    const pull = (a: WheelState, b: WheelState, amount: number): void => {
      const mean = (a.omega + b.omega) / 2;
      a.omega += (mean - a.omega) * amount;
      b.omega += (mean - b.omega) * amount;
    };
    pull(fl, fr, k * 0.6);
    pull(rl, rr, k);
    if (!handbrake) {
      // Centre coupling; opens with the handbrake so only the rear locks.
      const diff = ((rl.omega + rr.omega - fl.omega - fr.omega) / 4) * k * 0.7;
      fl.omega += diff; fr.omega += diff; rl.omega -= diff; rr.omega -= diff;
    }
  }
}

/** Grip over normalised slip: rises to 1 at slip 1, then falls gently to `slide`. */
export function tyreCurve(x: number, slide: number): number {
  if (x < 1) return x * (1.5 - 0.5 * x * x);
  return slide + (1 - slide) * Math.exp(-(x - 1) * 0.55);
}
