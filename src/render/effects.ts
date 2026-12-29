// Dust, stones and tyre marks. They step with the simulation at 60 Hz and use
// a seeded generator, so a photo at time t looks the same every time.

import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial,
  PlaneGeometry, Quaternion, ShaderMaterial, Vector3, type PerspectiveCamera, type Texture,
} from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CarState, Damage } from '../sim/car.ts';
import { clamp, lerp, rotate, smoothstep, v3 } from '../sim/math.ts';
import { makeRng, type Rng } from '../sim/rng.ts';
import type { Track } from '../sim/track.ts';
import { castIn } from './field.ts';
import { keepId } from './fleet.ts';
import { hazeGlsl, type Lighting } from './lighting.ts';
import { LOOK } from './look.ts';
import { plain } from './plants.ts';

export interface Puff { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; grow: number; alpha: number; turn: number; spin: number; seed: number; ground: number; thin: number }
interface Stone { x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; spin: number; axis: Vector3; life: number; rest: boolean }

/** Dust between the lens and a car never swallows more than this share of the car. */
const VEIL = 0.62;
/** Seeds from here on are smoke: grey instead of ochre. */
const SMOKE = 1;
const WIND = { x: 1.1, z: 0.45 };
/** Tyre marks per wheel and per car. */
const MARKS = [900, 620, 420] as const;
/** What each car carries from step to step. */
interface Trail { carry: number[]; stones: number[]; head: number[]; last: ({ x: number; z: number } | null)[] }

export class Effects {
  readonly group = new Group();
  private readonly rnd: Rng;
  private readonly track: Track;
  /** Open for `npm run check:dust`. */
  readonly puffs: Puff[] = [];
  private readonly maxPuffs: number;
  private readonly stones: Stone[] = [];
  private readonly maxStones = 220;
  private readonly dust: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly place: InstancedBufferAttribute;
  private readonly look: InstancedBufferAttribute;
  private readonly stoneMesh: InstancedMesh;
  private readonly trails: Trail[];
  /** Quads of marks per wheel. */
  private readonly marks: number;
  /** Share of dust per car: a full field raises one cloud, not eight. */
  private readonly share: number;
  private readonly order: { p: Puff; d: number }[] = [];
  private readonly markPos: Float32Array;
  private readonly markInfo: Float32Array;
  private readonly markGeometry = new BufferGeometry();
  private readonly fresh: number[] = [];
  private nextStone = 0;

  constructor(track: Track, lighting: Lighting, noise: Texture, stones: GLTF, seed: number, maxPuffs: number, cars: number) {
    this.track = track;
    this.rnd = makeRng(seed * 77 + 3);
    this.maxPuffs = maxPuffs;
    this.trails = Array.from({ length: cars }, () => ({ carry: [0, 0, 0, 0], stones: [0, 0, 0, 0], head: [0, 0, 0, 0], last: [null, null, null, null] }));
    this.marks = cars > 4 ? MARKS[2] : cars > 1 ? MARKS[1] : MARKS[0];
    this.share = Math.min(1, 2.4 / cars);

    // ---- Dust.
    const g = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(1, 1);
    g.setAttribute('position', quad.getAttribute('position'));
    g.setAttribute('uv', quad.getAttribute('uv'));
    g.setIndex(quad.index);
    this.place = new InstancedBufferAttribute(new Float32Array(maxPuffs * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.look = new InstancedBufferAttribute(new Float32Array(maxPuffs * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute('aPlace', this.place);
    g.setAttribute('aLook', this.look);
    const sun = lighting.sun;
    const sc = lighting.sunColor;
    this.dust = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { tN: { value: noise }, uSun: { value: sun }, uSunColor: { value: new Color(sc.r, sc.g, sc.b) }, uDust: { value: LOOK.dustColor }, uAmbient: { value: new Color(0.40, 0.42, 0.46) } },
      vertexShader: /* glsl */`
        attribute vec4 aPlace; attribute vec4 aLook;
        varying vec2 vUv; varying vec4 vLook; varying vec3 vPos; varying vec3 vRight; varying vec3 vUp; varying float vGround;
        void main() {
          vUv = uv; vLook = aLook;
          float c = cos(aLook.y), s = sin(aLook.y);
          vec2 q = mat2(c, s, -s, c) * position.xy;
          vRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vPos = aPlace.xyz + (vRight * q.x + vUp * q.y) * aPlace.w;
          vGround = vPos.y - aLook.w;
          vec3 toCam = cameraPosition - aPlace.xyz;
          // Never fill the lens with one puff.
          vLook.x *= smoothstep(0.7, 3.2, length(toCam) - aPlace.w * 0.12);
          gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D tN; uniform vec3 uSun, uSunColor, uDust, uAmbient;
        varying vec2 vUv; varying vec4 vLook; varying vec3 vPos; varying vec3 vRight; varying vec3 vUp; varying float vGround;
        ${hazeGlsl()}
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          if (r > 1.0) discard;
          vec2 nUv = vUv * 0.055 + vec2(vLook.z, vLook.z * 1.7);
          float n = texture2D(tN, nUv).r * 0.5 + texture2D(tN, nUv * 2.3 + 0.31).g * 0.3 + texture2D(tN, nUv * 5.1).b * 0.2;
          float body = smoothstep(1.0, 0.15, r + (n - 0.5) * 1.05);
          float a = body * body * vLook.x * smoothstep(-0.05, 0.45, vGround);
          if (a < 0.004) discard;
          // Round shading from a made-up normal, bright rim towards the sun.
          vec3 view = normalize(cameraPosition - vPos);
          vec3 nrm = normalize(vRight * (p.x + (n - 0.5)) + vUp * (p.y + (n - 0.5)) + view * sqrt(max(0.05, 1.0 - r * r)));
          float ndl = dot(nrm, uSun) * 0.5 + 0.5;
          float c = dot(-view, uSun);
          float g = 0.62;
          float hg = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5) * 0.25;
          float thin = 1.0 - 0.55 * body * vLook.x;
          vec3 light = uSunColor * (0.05 + 0.075 * ndl + 0.125 * hg * thin) + uAmbient * (0.75 + 0.25 * nrm.y);
          bool smoke = vLook.z >= 1.0;
          vec3 col = (smoke ? vec3(0.62, 0.61, 0.60) : uDust) * light;
          float d = distance(cameraPosition, vPos);
          col = mix(col, hazeColor(-view), hazeAmount(d));
          gl_FragColor = vec4(col, a);
        }`,
    }));
    keepId(this.dust.material);
    this.dust.frustumCulled = false;
    this.dust.renderOrder = 8;
    this.group.add(this.dust);

    // ---- Stones.
    const src: Mesh[] = [];
    stones.scene.updateMatrixWorld(true);
    stones.scene.traverse((o) => { if ((o as Mesh).isMesh) src.push(o as Mesh); });
    const stone = plain(src[0]!.geometry).applyMatrix4(src[0]!.matrixWorld);
    stone.center();
    stone.computeBoundingSphere();
    stone.scale(0.5 / stone.boundingSphere!.radius, 0.5 / stone.boundingSphere!.radius, 0.5 / stone.boundingSphere!.radius);
    this.stoneMesh = new InstancedMesh(stone, lighting.setup(new MeshStandardMaterial({ map: (src[0]!.material as MeshStandardMaterial).map, color: 0xd8c4a6, roughness: 0.95 })), this.maxStones);
    this.stoneMesh.count = 0;
    castIn(this.stoneMesh, [0]);
    for (let i = 0; i < this.maxStones; i++) this.stones.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, spin: 0, axis: new Vector3(), life: 0, rest: false });
    this.stoneMesh.frustumCulled = false;
    this.group.add(this.stoneMesh);

    // ---- Tyre marks: one ring of quads per wheel.
    const quads = cars * 4 * this.marks;
    this.markPos = new Float32Array(quads * 4 * 3);
    this.markInfo = new Float32Array(quads * 4 * 2);
    const nor = new Float32Array(quads * 4 * 3);
    for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
    const idx = new Uint32Array(quads * 6);
    for (let i = 0; i < quads; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
    this.markGeometry.setAttribute('position', new BufferAttribute(this.markPos, 3).setUsage(DynamicDrawUsage));
    this.markGeometry.setAttribute('normal', new BufferAttribute(nor, 3));
    this.markGeometry.setAttribute('aMark', new BufferAttribute(this.markInfo, 2).setUsage(DynamicDrawUsage));
    this.markGeometry.setIndex(new BufferAttribute(idx, 1));
    const markMaterial = lighting.setup(new MeshStandardMaterial({ color: 0x5b452f, roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: 2, forceSinglePass: true }), {
      key: 'marks',
      apply(shader) {
        shader.uniforms.tN = { value: noise };
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aMark; varying vec2 vMark; varying vec3 vMw;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMark = aMark; vMw = position;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vMark; varying vec3 vMw; uniform sampler2D tN;')
          .replace('#include <map_fragment>', /* glsl */`
            float across = abs(vMark.y);
            float n = texture2D(tN, vMw.xz * 0.055).r * 0.5 + texture2D(tN, vMw.xz * 0.021).g * 0.5;
            float ridge = 0.72 + 0.28 * sin(across * 14.0);
            float wet = 1.0 - smoothstep(-0.02, 0.0, vMark.x);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.018), wet); // rubber on tarmac
            float force = abs(vMark.x);
            diffuseColor.a *= force * (1.0 - smoothstep(0.62, 1.0, across + (n - 0.5) * 0.5)) * ridge * smoothstep(0.1, 0.55, n + force * 0.35);`)
          .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
      },
    });
    keepId(markMaterial);
    const marks = new Mesh(this.markGeometry, markMaterial);
    marks.frustumCulled = false;
    marks.receiveShadow = true;
    marks.renderOrder = 2;
    this.group.add(marks);
  }

  clear(): void {
    this.puffs.length = 0;
    for (const s of this.stones) s.life = 0;
    for (const t of this.trails) t.last.fill(null);
  }

  /** A car was moved by hand: its marks must not follow. */
  jumped(index: number): void {
    this.trails[index]!.last.fill(null);
  }

  /** One fixed step, after the cars have moved. */
  step(cars: CarState[], tyreWidth: number, dt: number, damage: Damage[] = []): void {
    cars.forEach((c, i) => { this.raise(c, this.trails[i]!, i, tyreWidth, dt); if ((damage[i]?.engine ?? 0) > 0.25) this.steam(c, damage[i]!.engine, dt); });
    this.move(dt);
  }

  /** Dust that keeps drifting behind a car that hangs in the air, for the picture behind the menu. */
  breeze(car: CarState, dt: number): void {
    const { rnd } = this;
    if (rnd() < 26 * dt * (this.maxPuffs / 1100)) {
      const back = 1.6 + rnd() * 9, at = rotate(car.rotation, v3((rnd() - 0.5) * (1.6 + back * 0.25), 0, -back));
      const x = car.position.x + at.x, z = car.position.z + at.z, ground = this.track.height(x, z);
      const fwd = rotate(car.rotation, v3(0, 0, 1));
      this.puffs.push({
        x, y: ground + 0.15 + rnd() * 0.5, z, vx: fwd.x * 0.8 + rnd() - 0.5, vy: 0.35 + rnd() * 0.7, vz: fwd.z * 0.8 + rnd() - 0.5,
        age: 0, life: 3.4 + rnd() * 3.4, size: 0.5 + rnd() * 0.6, grow: 0.9 + rnd() * 0.8, alpha: 0.16 + 0.14 * rnd(), turn: rnd() * 6.28, spin: (rnd() - 0.5) * 0.35, seed: rnd() * 0.99, ground, thin: 1,
      });
      if (this.puffs.length > this.maxPuffs) this.puffs.shift();
    }
    this.move(dt);
  }

  /** A broken engine trails smoke. */
  private steam(car: CarState, engine: number, dt: number): void {
    const { rnd } = this;
    if (rnd() > (6 + 16 * engine) * dt) return;
    const at = rotate(car.rotation, v3((rnd() - 0.5) * 0.7, 0.85, 1.5));
    this.puffs.push({
      x: car.position.x + at.x, y: car.position.y + at.y, z: car.position.z + at.z, vx: car.velocity.x * 0.35 + rnd() - 0.5, vy: 0.9 + rnd() * 0.8, vz: car.velocity.z * 0.35 + rnd() - 0.5,
      age: 0, life: 1.6 + rnd() * 2, size: 0.25 + rnd() * 0.2, grow: 1.1 + rnd(), alpha: 0.1 + 0.2 * engine, turn: rnd() * 6.28, spin: rnd() - 0.5, seed: SMOKE + rnd(), ground: car.position.y - 1, thin: 1,
    });
    if (this.puffs.length > this.maxPuffs) this.puffs.shift();
  }

  private raise(car: CarState, trail: Trail, index: number, tyreWidth: number, dt: number): void {
    const rnd = this.rnd;
    const fwd = rotate(car.rotation, v3(0, 0, 1));
    const left = rotate(car.rotation, v3(1, 0, 0));
    const speed = Math.hypot(car.velocity.x, car.velocity.z);
    car.wheels.forEach((w, i) => {
      if (!w.contact) { trail.last[i] = null; return; }
      const slip = Math.hypot(w.slipLong, w.slipSide);
      const soil = w.surface === 'gravel' ? 1 : w.surface === 'loose' ? 1.45 : w.surface === 'grass' ? 0.3 : 0.05;
      const hard = w.surface === 'asphalt';
      const load = clamp(w.load / 3200, 0.2, 2.2);
      const front = i < 2;

      // Dust grows with sliding, and a little with plain rolling speed.
      // On tarmac only sliding tyres smoke.
      const rate = hard ? 5 * Math.min(load, 1.6) * Math.max(0, Math.min(slip, 12) - 3.5) : soil * Math.min(load, 1.6) * (front ? 0.55 : 1) * (1.05 * speed * smoothstep(3, 22, speed) + 7.0 * Math.min(slip, 11));
      trail.carry[i]! += rate * dt * (this.maxPuffs / 1100) * this.share;
      while (trail.carry[i]! >= 1) {
        trail.carry[i]! -= 1;
        if (this.puffs.length >= this.maxPuffs) this.puffs.shift();
        // Wheelspin throws backwards, sliding throws outwards.
        const throwBack = clamp(w.slipLong, -6, 10) * 0.32;
        const strong = clamp(slip / 9, 0, 1);
        this.puffs.push({
          x: w.contactPoint.x - fwd.x * (0.25 + rnd() * 0.3) + (rnd() - 0.5) * 0.3, y: w.contactPoint.y + 0.1 + rnd() * 0.12, z: w.contactPoint.z - fwd.z * (0.25 + rnd() * 0.3) + (rnd() - 0.5) * 0.3,
          vx: car.velocity.x * 0.26 - fwd.x * throwBack + left.x * w.slipSide * 0.22 + (rnd() - 0.5) * 1.9,
          vy: 0.5 + rnd() * 1.25 + 0.9 * strong,
          vz: car.velocity.z * 0.26 - fwd.z * throwBack + left.z * w.slipSide * 0.22 + (rnd() - 0.5) * 1.9,
          age: 0, life: lerp(1.7, 4.6, rnd()) * lerp(0.75, 1.25, strong), size: (0.42 + rnd() * 0.4) * lerp(1.25, 1, this.share), grow: lerp(1.3, 2.7, rnd()) * (0.7 + 0.6 * strong),
          alpha: clamp(0.09 + 0.24 * strong + 0.05 * smoothstep(8, 28, speed), 0, 0.4) * lerp(1.3, 1, this.share) * (0.65 + 0.5 * rnd()) * Math.min(1, soil + (hard ? 0.55 : 0.25)), turn: rnd() * 6.28, spin: (rnd() - 0.5) * 0.7, seed: (hard ? SMOKE : 0) + rnd() * 0.99, ground: w.contactPoint.y, thin: 1,
        });
      }

      const stoneRate = soil * (9 * smoothstep(1.5, 9, slip) + 2.2 * smoothstep(10, 30, speed)) * (front ? 0.5 : 1);
      trail.stones[i]! += stoneRate * dt * 2.4 * this.share;
      while (trail.stones[i]! >= 1) {
        trail.stones[i]! -= 1;
        const s = this.stones[this.nextStone++ % this.maxStones]!;
        const kick = 1.5 + rnd() * 3.4 + clamp(w.slipLong, 0, 10) * 0.42;
        s.x = w.contactPoint.x - fwd.x * 0.3 + left.x * (rnd() - 0.5) * tyreWidth;
        s.y = w.contactPoint.y + 0.06;
        s.z = w.contactPoint.z - fwd.z * 0.3 + left.z * (rnd() - 0.5) * tyreWidth;
        s.vx = car.velocity.x * 0.45 - fwd.x * kick + left.x * (w.slipSide * 0.35 + (rnd() - 0.5) * 2.6);
        s.vy = 1 + rnd() * 3.6;
        s.vz = car.velocity.z * 0.45 - fwd.z * kick + left.z * (w.slipSide * 0.35 + (rnd() - 0.5) * 2.6);
        s.size = 0.012 + 0.036 * rnd() ** 2.2;
        s.spin = 8 + rnd() * 20;
        s.axis.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
        s.life = 2.6;
        s.rest = false;
      }
      this.mark(trail, index, i, w.contactPoint, hard ? -clamp((slip - 1.6) / 6, 0, 1) * 0.8 : clamp((slip - 0.7) / 6, 0, 1) * 0.72 + (w.surface === 'grass' ? 0.25 : 0.1), tyreWidth);
    });
  }

  private move(dt: number): void {
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i]!;
      p.age += dt;
      if (p.age > p.life) { this.puffs.splice(i, 1); continue; }
      const drag = Math.exp(-dt * 1.7);
      p.vx = WIND.x + (p.vx - WIND.x) * drag;
      p.vz = WIND.z + (p.vz - WIND.z) * drag;
      p.vy = 0.12 + (p.vy - 0.12) * Math.exp(-dt * 1.5);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.size += p.grow * dt * Math.exp(-p.age * 0.42);
      p.turn += p.spin * dt;
    }
    for (const s of this.stones) {
      s.life -= dt;
      if (s.life <= 0 || s.rest) continue;
      s.vy -= 9.81 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      if (s.vy < 0) {
        const h = this.track.height(s.x, s.z) + s.size * 0.4;
        if (s.y < h) {
          s.y = h;
          s.vy *= -0.32;
          s.vx *= 0.55;
          s.vz *= 0.55;
          s.spin *= 0.6;
          if (Math.hypot(s.vx, s.vz) < 0.5) s.rest = true;
        }
      }
    }
  }

  private mark(trail: Trail, index: number, i: number, p: { x: number; y: number; z: number }, strength: number, width: number): void {
    const last = trail.last[i];
    if (!last) { trail.last[i] = { x: p.x, z: p.z }; return; }
    const dx = p.x - last.x;
    const dz = p.z - last.z;
    const l = Math.hypot(dx, dz);
    if (l < 0.28) return;
    if (l > 4) { trail.last[i] = { x: p.x, z: p.z }; return; }
    const n = (index * 4 + i) * this.marks + trail.head[i]!;
    const prev = (index * 4 + i) * this.marks + ((trail.head[i]! + this.marks - 1) % this.marks);
    const rx = ((dz / l) * width) / 2;
    const rz = ((-dx / l) * width) / 2;
    const corner = (k: number, x: number, z: number, a: number, side: number): void => {
      const at = this.track.locate(x, z);
      this.markPos.set([x, this.track.height(x, z, at) + this.track.detail(x, z, at) + 0.022, z], (n * 4 + k) * 3);
      this.markInfo.set([a, side], (n * 4 + k) * 2);
    };
    // Continue from the previous quad so the band has no gaps.
    const joined = Math.hypot((this.markPos[(prev * 4 + 2) * 3]! + this.markPos[(prev * 4 + 3) * 3]!) / 2 - last.x, (this.markPos[(prev * 4 + 2) * 3 + 2]! + this.markPos[(prev * 4 + 3) * 3 + 2]!) / 2 - last.z) < 0.05;
    corner(0, last.x - rx, last.z - rz, joined ? this.markInfo[(prev * 4 + 2) * 2]! : 0, -1);
    corner(1, last.x + rx, last.z + rz, joined ? this.markInfo[(prev * 4 + 3) * 2]! : 0, 1);
    if (joined) {
      for (const k of [0, 1]) for (let c = 0; c < 3; c++) this.markPos[(n * 4 + k) * 3 + c] = this.markPos[(prev * 4 + 2 + k) * 3 + c]!;
    }
    corner(2, p.x - rx, p.z - rz, strength, -1);
    corner(3, p.x + rx, p.z + rz, strength, 1);
    trail.head[i] = (trail.head[i]! + 1) % this.marks;
    trail.last[i] = { x: p.x, z: p.z };
    this.fresh.push(n);
  }

  private opacity(p: Puff): number {
    const t = p.age / p.life;
    return p.alpha * smoothstep(0, 0.05, t) * (1 - t) ** 1.45;
  }

  /**
   * Thins out the dust between the lens and each car, so that a car in front
   * stays readable. The cloud behind and beside the cars keeps its full body.
   */
  private reveal(c: Vector3, cars: CarState[]): void {
    const { puffs } = this;
    for (const p of puffs) p.thin = Math.min(1, p.thin + 0.05);
    for (const car of cars) {
      for (const along of BODY) {
        const at = rotate(car.rotation, v3(0, 0.6, along));
        const dx = car.position.x + at.x - c.x, dy = car.position.y + at.y - c.y, dz = car.position.z + at.z - c.z;
        const l = Math.hypot(dx, dy, dz);
        if (l > 90 || l < 1) continue;
        between.length = 0;
        let clear = 0;
        for (const p of puffs) {
          const ox = p.x - c.x, oy = p.y + p.size * 0.22 - c.y, oz = p.z - c.z;
          const way = (ox * dx + oy * dy + oz * dz) / l;
          if (way < 0.3 || way > l - 0.4) continue;
          const r = Math.sqrt(Math.max(0, ox * ox + oy * oy + oz * oz - way * way)) / p.size;
          if (r >= 1) continue;
          const body = 1 - smoothstep(0.15, 1, r);
          const a = this.opacity(p) * body * body;
          if (a < 0.002) continue;
          clear += Math.log(1 - Math.min(a, 0.95));
          between.push(p);
        }
        const most = Math.log(1 - VEIL);
        if (clear < most) for (const p of between) p.thin = Math.min(p.thin, most / clear);
      }
    }
  }

  /** Uploads the current state. Dust is sorted from far to near. */
  render(camera: PerspectiveCamera, cars: CarState[]): void {
    const c = camera.position;
    const { order, puffs } = this;
    this.reveal(c, cars);
    while (order.length < puffs.length) order.push({ p: puffs[0]!, d: 0 });
    order.length = puffs.length;
    for (let i = 0; i < puffs.length; i++) {
      const p = puffs[i]!;
      order[i]!.p = p;
      order[i]!.d = (p.x - c.x) ** 2 + (p.y - c.y) ** 2 + (p.z - c.z) ** 2;
    }
    order.sort((a, b) => b.d - a.d);
    for (let i = 0; i < order.length; i++) {
      const p = order[i]!.p;
      this.place.setXYZW(i, p.x, p.y + p.size * 0.22, p.z, p.size * 2);
      this.look.setXYZW(i, this.opacity(p) * p.thin, p.turn, p.seed, p.ground);
    }
    this.dust.geometry.instanceCount = order.length;
    this.dust.visible = order.length > 0;
    upload(this.place, 0, order.length * 4);
    upload(this.look, 0, order.length * 4);

    let count = 0;
    for (const s of this.stones) {
      if (s.life <= 0) continue;
      turn.setFromAxisAngle(s.axis, s.rest ? s.spin : s.life * s.spin);
      this.stoneMesh.setMatrixAt(count++, matrix.compose(where.set(s.x, s.y, s.z), turn, big.setScalar(s.size * 2)));
    }
    this.stoneMesh.count = count;
    this.stoneMesh.visible = count > 0;
    upload(this.stoneMesh.instanceMatrix, 0, count * 16);

    // Only the new quads go to the graphics card, not the whole ring.
    if (this.fresh.length) {
      const position = this.markGeometry.getAttribute('position') as BufferAttribute;
      const info = this.markGeometry.getAttribute('aMark') as BufferAttribute;
      position.clearUpdateRanges();
      info.clearUpdateRanges();
      for (const n of this.fresh) { position.addUpdateRange(n * 12, 12); info.addUpdateRange(n * 8, 8); }
      position.needsUpdate = info.needsUpdate = true;
      this.fresh.length = 0;
    }
  }

  /** One puff and one stone, so that shaders and buffers exist before the start. */
  warm(): void {
    this.dust.geometry.instanceCount = 1;
    this.stoneMesh.count = 1;
    this.dust.visible = this.stoneMesh.visible = true;
  }
}

const between: Puff[] = [];
/** Points along a car that have to stay visible. */
const BODY = [-1.7, 0, 1.7];
const matrix = new Matrix4(), turn = new Quaternion(), where = new Vector3(), big = new Vector3();

function upload(a: BufferAttribute, from: number, count: number): void {
  if (count === 0) return;
  a.clearUpdateRanges();
  a.addUpdateRange(from, count);
  a.needsUpdate = true;
}
