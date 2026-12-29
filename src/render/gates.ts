// What stands on the road in the Rally School: gates with a number and arrows to
// the next one, flags and painted tyres beside them, and rows of cones that fall
// over when they are hit. All shapes are made here.

import {
  BoxGeometry, BufferAttribute, CanvasTexture, Color, CylinderGeometry, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, PlaneGeometry,
  Quaternion, Shape, ShapeGeometry, SRGBColorSpace, Vector3, type BufferGeometry, type Material, type Mesh,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CarState } from '../sim/car.ts';
import type { Gate } from '../sim/lessons.ts';
import { rotate, v3 } from '../sim/math.ts';
import { makeRng } from '../sim/rng.ts';
import type { Track } from '../sim/track.ts';
import { castIn } from './field.ts';
import type { Lighting } from './lighting.ts';
import { plain, wind } from './plants.ts';

/** Room for this many of each. */
const GATES = 4, CONES = 60;
/** Half the opening, and the middle of the posts. */
const HALF = 2.45, POST = HALF + 0.2;
const TOP = 3.35;
/** Kinds of surface: fixed colour, colour of the state, stripes of white and that colour, banner. */
const FIXED = 0, STATE = 1, STRIPES = 2, BANNER = 3;
const UP = new Vector3(0, 1, 0);
type Way = 'left' | 'right' | 'ahead';
const WAYS: Way[] = ['left', 'right', 'ahead'];

function part(g: BufferGeometry, kind: number, color = 0xffffff): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  const n = flat.getAttribute('position').count;
  const c = new Color(color), look = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) look.set([c.r, c.g, c.b, kind], i * 4);
  flat.setAttribute('aLook', new BufferAttribute(look, 4));
  return flat;
}

function gateShape(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const STEEL = 0x9aa0a2;
  const tube = (a: Vector3, b: Vector3, r: number): void => {
    const l = a.distanceTo(b);
    parts.push(part(new CylinderGeometry(r, r, l, r > 0.015 ? 6 : 4, 1, true).applyQuaternion(new Quaternion().setFromUnitVectors(UP, b.clone().sub(a).normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), FIXED, STEEL));
  };
  const truss = (from: Vector3, to: Vector3, u: Vector3, v: Vector3): void => {
    const n = Math.round(from.distanceTo(to) / 0.42);
    const corner = (t: number, i: number): Vector3 => from.clone().lerp(to, t).addScaledVector(u, i === 0 || i === 3 ? -0.17 : 0.17).addScaledVector(v, i < 2 ? -0.17 : 0.17);
    for (let i = 0; i < 4; i++) {
      tube(corner(0, i), corner(1, i), 0.024);
      for (let k = 0; k < n; k++) tube(corner(k / n, i), corner((k + 1) / n, (i + 1) % 4), 0.011);
    }
  };
  const X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1);
  for (const s of [-1, 1]) {
    truss(new Vector3(s * POST, 0, 0), new Vector3(s * POST, TOP + 0.17, 0), X, Z);
    parts.push(part(new BoxGeometry(0.27, TOP - 0.55, 0.27).translate(s * POST, (TOP - 0.55) / 2 + 0.06, 0), STRIPES));
    parts.push(part(new BoxGeometry(0.75, 0.12, 0.75).translate(s * POST, 0.04, 0), FIXED, 0x2a3134));
    // A feather flag on a pole.
    const pole = s * (POST + 1.05);
    tube(new Vector3(pole, 0, 0.1), new Vector3(pole, 3.75, 0.1), 0.02);
    const cloth = new Shape();
    cloth.moveTo(0, 0.75);
    cloth.lineTo(0, 3.55);
    cloth.quadraticCurveTo(0.02, 3.95, 0.34, 3.9);
    cloth.quadraticCurveTo(0.7, 3.8, 0.66, 3.2);
    cloth.lineTo(0.52, 0.95);
    cloth.lineTo(0, 0.75);
    parts.push(part(new ShapeGeometry(cloth, 6).scale(s, 1, 1).translate(pole, 0, 0.1), STATE));
  }
  truss(new Vector3(-POST, TOP, 0), new Vector3(POST, TOP, 0), UP, Z);
  // The banner is read from both sides. The driver comes from -Z.
  const wide = POST * 2 - 0.42, high = 0.86;
  parts.push(part(new PlaneGeometry(wide, high).rotateY(Math.PI).translate(0, TOP - 0.12, -0.23), BANNER), part(new PlaneGeometry(wide, high).translate(0, TOP - 0.12, 0.23), BANNER));
  parts.push(part(new BoxGeometry(wide + 0.06, high + 0.06, 0.4).translate(0, TOP - 0.12, 0), FIXED, 0x0b171c));
  return mergeGeometries(parts)!;
}

/** One row per number and direction. The first fifth is the field with the number. */
function banners(): CanvasTexture {
  const c = document.createElement('canvas'), W = 1024, H = 184;
  c.width = W;
  c.height = H * GATES * WAYS.length;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, c.width, c.height);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let n = 0; n < GATES; n++) for (const [k, way] of WAYS.entries()) {
    const y = (n * WAYS.length + k) * H;
    g.fillStyle = '#fff';
    g.font = 'italic 800 176px "Barlow Condensed", "Arial Narrow", sans-serif';
    g.fillText(String(n + 1), 100, y + H / 2 + 12);
    for (let i = 0; i < 5; i++) {
      const x = 330 + i * 128, u = way === 'left' ? -1 : 1;
      g.save();
      g.translate(x + 40, y + H / 2);
      if (way === 'ahead') g.rotate(-Math.PI / 2);
      g.scale(u, 1);
      g.beginPath();
      for (const [px, py] of [[-46, -52], [-4, -52], [42, 0], [-4, 52], [-46, 52], [0, 0]] as const) g.lineTo(px, py);
      g.fill();
      g.restore();
    }
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function coneShape(): BufferGeometry {
  const orange = 0xe8480a, white = 0xf4f1e8;
  const slice = (from: number, to: number, color: number): BufferGeometry => {
    const r = (y: number): number => 0.155 * (1 - y / 0.74);
    return part(new CylinderGeometry(r(to), r(from), to - from, 14, 1, to < 0.6).translate(0, (from + to) / 2, 0), FIXED, color);
  };
  return mergeGeometries([part(new BoxGeometry(0.42, 0.04, 0.42).translate(0, 0.02, 0), FIXED, 0x1c1f20), slice(0.04, 0.24, orange), slice(0.24, 0.4, white), slice(0.4, 0.5, orange), slice(0.5, 0.58, white), slice(0.58, 0.66, orange)])!;
}

interface Cone { p: Vector3; q: Quaternion; v: Vector3; turn: Vector3; state: 'up' | 'flying' | 'lying' }

export class Gates {
  readonly group = new Group();
  private readonly track: Track;
  private readonly gate: InstancedMesh;
  private readonly info = new InstancedBufferAttribute(new Float32Array(GATES * 2), 2);
  private readonly tyres: InstancedMesh;
  private readonly coneMesh: InstancedMesh;
  private readonly cones: Cone[] = [];
  private readonly rnd = makeRng(41);
  private count = 0;

  constructor(track: Track, lighting: Lighting, tyre: GLTF) {
    this.track = track;
    const patch = (moving: boolean) => ({ key: moving ? 'gate' : 'cone', apply(shader: { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string }): void {
      shader.uniforms.uWind = wind;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 aLook; varying vec4 vLook; varying vec3 vAt; ${moving ? 'attribute vec2 aGate; varying vec2 vGate; varying vec2 vBanner; uniform float uWind;' : ''}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvLook = aLook; vAt = position; ${moving ? `vGate = aGate; vBanner = uv;
          if (aLook.w == ${STATE}.0) { float free = clamp((abs(position.x) - ${(POST + 1.05).toFixed(2)}) * 1.6, 0.0, 1.0); transformed.z += free * (0.13 * sin(uWind * 5.0 + position.y * 1.7 + aGate.y) + 0.07 * sin(uWind * 8.3 - position.y * 2.9)); }` : ''}`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vLook; varying vec3 vAt; ${moving ? 'varying vec2 vGate; varying vec2 vBanner;' : ''}`)
        .replace('#include <map_fragment>', moving ? /* glsl */`
          // 0 = the next one, 1 = later, 2 = done.
          vec3 mood = vGate.x < 0.5 ? vec3(0.90, 0.13, 0.008) : vGate.x < 1.5 ? vec3(0.035, 0.06, 0.07) : vec3(0.03, 0.42, 0.11);
          float glow = 0.0;
          diffuseColor.rgb = vLook.rgb;
          if (vLook.w > ${BANNER - 0.5}) {
            float ink = texture2D(map, vec2(vBanner.x, 1.0 - (vGate.y + 1.0 - vBanner.y) / ${(GATES * WAYS.length).toFixed(1)})).r;
            // The field with the number leans like the lettering of the game.
            float field = 1.0 - step(0.17 + (vBanner.y - 0.5) * 0.035, vBanner.x);
            diffuseColor.rgb = mix(mix(vec3(0.003, 0.006, 0.0075), mood, field), vec3(0.93, 0.89, 0.80), ink * (vGate.x < 0.5 ? 1.0 : 0.55));
            glow = vGate.x < 0.5 ? 0.55 * max(ink, field) : 0.12;
          } else if (vLook.w > ${STRIPES - 0.5}) diffuseColor.rgb = fract(vAt.y * 1.55 + (vAt.x + vAt.z) * 0.9) < 0.5 ? vec3(0.86, 0.83, 0.76) : mood;
          else if (vLook.w > ${STATE - 0.5}) { diffuseColor.rgb = mood; glow = 0.5; }` : 'diffuseColor.rgb = vLook.rgb;')
        // Cloth, not enamel: the bright sky would turn the dark parts grey.
        .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectSpecular *= 0.25; reflectedLight.directSpecular *= 0.3;')
        .replace('#include <emissivemap_fragment>', moving ? 'totalEmissiveRadiance = diffuseColor.rgb * glow;' : '');
    } });
    const shape = gateShape();
    shape.setAttribute('aGate', this.info);
    this.gate = this.many(shape, lighting.setup(new MeshStandardMaterial({ map: banners(), roughness: 0.62, side: DoubleSide }), patch(true)), GATES);
    this.coneMesh = this.many(coneShape(), lighting.setup(new MeshStandardMaterial({ roughness: 0.6 }), patch(false)), CONES);

    // Tyres painted orange and white at the feet.
    const files: Mesh[] = [];
    tyre.scene.updateMatrixWorld(true);
    tyre.scene.traverse((o) => { if ((o as Mesh).isMesh) files.push(o as Mesh); });
    const from = files.find((m) => /_l1$/.test(m.name)) ?? files[0]!;
    const g = plain(from.geometry).applyMatrix4(from.matrixWorld);
    g.computeBoundingBox();
    const middle = g.boundingBox!.getCenter(new Vector3());
    g.translate(-middle.x, -middle.y, -middle.z).rotateX(Math.PI / 2).scale(1.1, 1.3, 1.1);
    const old = files[0]!.material as MeshStandardMaterial;
    this.tyres = this.many(g, lighting.setup(new MeshStandardMaterial({ map: old.map, roughness: 0.9 }), undefined, 2), GATES * 12);
    for (let i = 0; i < GATES * 12; i++) this.tyres.setColorAt(i, i % 3 === 1 ? new Color(8, 7.6, 6.8) : new Color(8.5, 1.5, 0.22));
  }

  private many(g: BufferGeometry, m: Material, n: number): InstancedMesh {
    const mesh = new InstancedMesh(g, m, n);
    for (let i = 0; i < n; i++) mesh.setMatrixAt(i, new Matrix4());
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.renderOrder = 2;
    mesh.count = 0;
    mesh.visible = false;
    castIn(mesh, [0, 1]);
    this.group.add(mesh);
    return mesh;
  }

  private stand(s: number, d: number, sink = 0): Vector3 {
    const { track } = this, p = track.position(track.wrap(s), d), at = track.locate(p.x, p.z);
    return new Vector3(p.x, track.height(p.x, p.z, at) + track.detail(p.x, p.z, at) - sink, p.z);
  }

  /** Puts up the gates and cones of a lesson; empty lists clear the road. */
  set(gates: readonly Gate[], cones: readonly Gate[]): void {
    const { track } = this;
    const m = new Matrix4(), one = new Vector3(1, 1, 1);
    let tyres = 0;
    gates.forEach((g, i) => {
      const here = this.stand(g.s, g.d, 0.03), a = track.position(track.wrap(g.s - 1), 0), b = track.position(track.wrap(g.s + 1), 0);
      const turn = new Quaternion().setFromAxisAngle(UP, Math.atan2(b.x - a.x, b.z - a.z));
      this.gate.setMatrixAt(i, m.compose(here, turn, one));
      const next = gates[i + 1], way = !next || Math.abs(next.d - g.d) < 0.5 ? 'ahead' : next.d > g.d ? 'left' : 'right';
      this.info.setXY(i, i === 0 ? 0 : 1, i * WAYS.length + WAYS.indexOf(way));
      for (const side of [-1, 1]) for (const [x, z] of [[POST + 0.42, -0.5], [POST + 0.1, -0.78]] as const) for (let k = 0; k < 3; k++) {
        const at = new Vector3(side * x, 0, z).applyQuaternion(turn).add(here);
        at.y += 0.12 + k * 0.2;
        this.tyres.setMatrixAt(tyres++, m.compose(at, new Quaternion().setFromAxisAngle(UP, tyres * 1.7), one));
      }
    });
    this.count = gates.length;
    this.cones.length = 0;
    for (const c of cones.slice(0, CONES)) this.cones.push({ p: this.stand(c.s, c.d), q: new Quaternion().setFromAxisAngle(UP, this.rnd() * 6.28), v: new Vector3(), turn: new Vector3(), state: 'up' });
    this.show(this.gate, this.count);
    this.show(this.tyres, tyres);
    this.info.needsUpdate = true;
    this.write();
  }

  private show(mesh: InstancedMesh, n: number): void { mesh.count = n; mesh.visible = n > 0; mesh.instanceMatrix.needsUpdate = true; }

  /** How many gates are done: they turn green, and the next one orange. */
  passed(n: number): void {
    for (let i = 0; i < this.count; i++) {
      const state = i < n ? 2 : i === n ? 0 : 1;
      if (this.info.getX(i) !== state) { this.info.setX(i, state); this.info.needsUpdate = true; }
    }
  }

  /** One fixed step: cones in the way of the car fly off, tumble and stay where they land. */
  step(car: CarState, dt: number): void {
    let moved = false;
    const x = rotate(car.rotation, v3(1, 0, 0)), z = rotate(car.rotation, v3(0, 0, 1)), { rnd } = this;
    for (const c of this.cones) {
      const dx = c.p.x - car.position.x, dz = c.p.z - car.position.z;
      if (dx * dx + dz * dz < 9 && Math.abs(c.p.y - car.position.y) < 1.2) {
        const side = dx * x.x + dz * x.z, along = dx * z.x + dz * z.z;
        const vx = car.velocity.x - c.v.x, vz = car.velocity.z - c.v.z, speed = Math.hypot(vx, vz);
        if (Math.abs(side) < 0.98 && along > -2.1 && along < 2.25 && speed > 1.5 && c.v.y <= 0.5) {
          const out = (side >= 0 ? 1 : -1) * (0.8 + 0.1 * speed);
          c.v.set(car.velocity.x * (0.75 + 0.35 * rnd()) + x.x * out, 0.9 + Math.min(3.2, speed * 0.11) * (0.7 + 0.6 * rnd()), car.velocity.z * (0.75 + 0.35 * rnd()) + x.z * out);
          c.turn.set(z.z, 0, -z.x).multiplyScalar(-(3 + speed * 0.45)).addScaledVector(UP, (rnd() - 0.5) * 6);
          c.state = 'flying';
        }
      }
      if (c.state !== 'flying') continue;
      moved = true;
      c.v.y -= 9.81 * dt;
      c.p.addScaledVector(c.v, dt);
      const w = c.turn.length();
      if (w > 0.01) c.q.premultiply(spin.setFromAxisAngle(axis.copy(c.turn).divideScalar(w), w * dt));
      const ground = this.track.height(c.p.x, c.p.z) + 0.13;
      if (c.p.y < ground) {
        c.p.y = ground;
        c.v.y = Math.abs(c.v.y) * 0.3;
        c.v.x *= 0.9; c.v.z *= 0.9;
        c.turn.multiplyScalar(0.82);
        // It comes to rest on its side: the axis settles level with the ground.
        axis.set(0, 1, 0).applyQuaternion(c.q);
        flat.copy(axis).setY(-0.16);
        if (flat.x * flat.x + flat.z * flat.z < 0.01) flat.x = 1;
        c.q.premultiply(spin.identity().slerp(tip.setFromUnitVectors(axis, flat.normalize()), 0.3));
        if (Math.hypot(c.v.x, c.v.z) < 0.35 && c.v.y < 0.3) { c.q.premultiply(tip.setFromUnitVectors(axis.set(0, 1, 0).applyQuaternion(c.q), flat)); c.state = 'lying'; c.v.set(0, 0, 0); }
      }
    }
    if (moved) this.write();
  }

  private write(): void {
    const m = new Matrix4(), one = new Vector3(1, 1, 1);
    this.cones.forEach((c, i) => this.coneMesh.setMatrixAt(i, m.compose(c.p, c.q, one)));
    this.show(this.coneMesh, this.cones.length);
  }

  /** Everything once in the picture, so that shaders and buffers exist before the start. */
  warm(): void { for (const m of [this.gate, this.tyres, this.coneMesh]) { m.count = 1; m.visible = true; } }
}

const spin = new Quaternion(), tip = new Quaternion(), axis = new Vector3(), flat = new Vector3();
