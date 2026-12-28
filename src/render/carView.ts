// The visible car: paint with clear coat, livery and dirt, moving wheels,
// rally parts, driver, brake lights.

import {
  BoxGeometry, CapsuleGeometry, Color, CylinderGeometry, DoubleSide, Group, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial,
  PlaneGeometry, Quaternion, SRGBColorSpace, SphereGeometry, CanvasTexture, Vector2, Vector3, type BufferGeometry, type Material, type Object3D, type Texture,
} from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CarState } from '../sim/car.ts';
import type { CarSpec } from '../sim/cars.ts';
import type { Track } from '../sim/track.ts';
import type { Lighting } from './lighting.ts';
import { LOOK } from './look.ts';
import { plain } from './plants.ts';
import { sideTexture, topTexture, type Livery } from './livery.ts';

const dirtGlsl = /* glsl */`
  float dirtMask(vec3 p, float amount) {
    vec2 a = p.zy * 0.55 + p.x * 0.13;
    float n = texture2D(tNoise, a * 0.11).r * 0.5 + texture2D(tNoise, a * 0.33).g * 0.3 + texture2D(tNoise, a * 1.3).b * 0.2;
    float low = 1.0 - smoothstep(0.12, 0.78, p.y);
    // Wheels throw the dirt at the sills behind them and at the tail.
    float front = exp(-pow((p.z - 0.72) / 0.55, 2.0));
    float rear = 1.0 - smoothstep(-2.2, -1.35, p.z);
    float m = low * 0.85 + front * low * 0.7 + rear * 0.55 + 0.10;
    return smoothstep(0.42, 0.98, m * amount * 1.25 + (n - 0.5) * 0.85) ;
  }`;

/** Gravel wheels are small, the tyre has a high side wall. */
const RIM = 0.235;

export interface CameraMounts { hood: Vector3; cockpit: Vector3 }

export class CarView {
  readonly root = new Group();
  readonly body = new Group();
  readonly wheels: Group[] = [];
  /** Local seats of the cameras, checked by `clearView`. */
  readonly mounts: CameraMounts = { hood: new Vector3(0, 1.13, 1.22), cockpit: new Vector3(0, 0.99, 0.36) };
  /** Half size of the box that motion blur treats as "moves with the car". */
  readonly half = new Vector3(1.25, 0.8, 2.45);
  readonly dirt = { value: 0.62 };

  private readonly spinners: Group[] = [];
  private readonly blurDiscs: Mesh[] = [];
  private readonly steering: Object3D;
  private readonly brakeLight: MeshStandardMaterial;
  private readonly contact: Mesh;
  private readonly spec: CarSpec;
  private readonly driver = new Group();
  private readonly glass: Mesh[] = [];
  private readonly arms: { hand: Object3D; sleeve: Mesh; elbow: Vector3 }[] = [];
  private readonly display = document.createElement('canvas');
  private readonly displayMap = new CanvasTexture(this.display);
  private shown = '';

  constructor(gltf: GLTF, spec: CarSpec, livery: Livery, lighting: Lighting, noise: Texture) {
    this.spec = spec;
    const get = (name: string): Object3D => {
      const o = gltf.scene.getObjectByName(name);
      if (!o) throw new Error(`car part missing: ${name}`);
      return o;
    };
    const right = sideTexture(livery, false);
    const left = sideTexture(livery, true);
    const top = topTexture(livery);
    const uniforms = { tNoise: { value: noise }, tRight: { value: right }, tLeft: { value: left }, tTop: { value: top }, uDirt: this.dirt, uDust: { value: LOOK.dustColor } };

    const dirty = (key: string, painted: boolean) => ({
      key: `car-${key}`,
      apply(shader: { uniforms: Record<string, unknown>; vertexShader: string; fragmentShader: string }): void {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vCar; varying vec3 vCarN;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCar = position; vCarN = objectNormal; // parts are in car space already');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying vec3 vCar; varying vec3 vCarN; uniform sampler2D tNoise, tRight, tLeft, tTop; uniform float uDirt; uniform vec3 uDust; float gDirt;\n${dirtGlsl}`)
          .replace('#include <map_fragment>', /* glsl */`
            #include <map_fragment>
            ${painted ? /* glsl */`{
              // Livery projected from the side and from above. Both sides read forwards.
              vec2 us = vec2(0.5 + (vCar.z + 0.2) / 4.6, (vCar.y - 0.05) / 1.3);
              vec2 ut = vec2(0.5 - vCar.x / 2.2, 0.5 + (vCar.z + 0.2) / 4.6);
              vec3 cs = vCarN.x < 0.0 ? texture2D(tRight, us).rgb : texture2D(tLeft, vec2(1.0 - us.x, us.y)).rgb;
              vec3 ct = texture2D(tTop, ut).rgb;
              diffuseColor.rgb = mix(ct, cs, smoothstep(0.42, 0.52, abs(vCarN.x)));
            }` : ''}
            gDirt = dirtMask(vCar, uDirt);
            diffuseColor.rgb = mix(diffuseColor.rgb, uDust * 0.62, gDirt * ${painted ? '0.86' : '0.6'});`)
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.92, gDirt);')
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - gDirt;')
          .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - gDirt; material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.7, gDirt);\n#endif');
      },
    });
    const flat = (color: number, roughness: number, metalness = 0): Material => lighting.setup(new MeshStandardMaterial({ color, roughness, metalness }), dirty('trim', false));
    const inside = (color: number, roughness: number): Material => lighting.setup(new MeshStandardMaterial({ color, roughness }));
    const paint = lighting.setup(new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.035, side: DoubleSide }), dirty('paint', true));
    const trim = flat(0x0c0d0e, 0.62);
    const carbon = flat(0x101214, 0.4, 0.2);
    this.brakeLight = new MeshStandardMaterial({ color: 0x300404, emissive: new Color(1, 0.03, 0.01), emissiveIntensity: 0.4 });
    lighting.setup(this.brakeLight);
    const glass = lighting.setup(new MeshPhysicalMaterial({ color: 0x0a0f11, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.38, clearcoat: 0, specularIntensity: 1, envMapIntensity: 1.2, depthWrite: false }));
    const table: Record<string, Material> = {
      'Paint 1 Carmine': paint, 'Paint 2 Carmine': trim, Glass: glass, Black: trim, Mechanical: flat(0x1b1c1d, 0.7, 0.3), Brakelight: this.brakeLight,
      Mirror: lighting.setup(new MeshStandardMaterial({ color: 0xcfd4d8, roughness: 0.05, metalness: 1 })),
      Headlight: lighting.setup(new MeshStandardMaterial({ color: 0x222222, emissive: new Color(1, 0.94, 0.82), emissiveIntensity: 7 })),
      Signallight: flat(0x4a2606, 0.4), Rim1: flat(0xd8d3c8, 0.42, 0.25), Rim2: flat(0x8c8f92, 0.35, 0.9), Disc: flat(0x77716a, 0.45, 0.9), Brake: flat(0xb02010, 0.45, 0.2),
      Tireside: flat(0x15140f, 0.92), 'Interior 1': inside(0x2b2d30, 0.92), 'Interior 2': inside(0x303338, 0.95), 'Interior 3 Carmine': inside(0x35383c, 0.9),
      'Panel Sides': inside(0x232527, 0.9), Floormat: inside(0x0e0e0e, 0.95), Hardware: flat(0x8a8d90, 0.4, 0.9),
    };
    const adopt = (from: Object3D, to: Object3D): void => {
      from.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        const name = (m.material as Material).name;
        const geometry = plain(m.geometry).applyMatrix4(m.matrix);
        const mesh = new Mesh(geometry, table[name] ?? trim);
        mesh.name = name;
        mesh.castShadow = name !== 'Glass';
        mesh.receiveShadow = true;
        if (name === 'Glass') { mesh.renderOrder = 5; this.glass.push(mesh); }
        to.add(mesh);
      });
    };
    gltf.scene.updateMatrixWorld(true);
    adopt(dequantise(get('body')), this.body);
    const steering = dequantise(get('steering'));
    const wheelRoot = new Group();
    steering.matrix.decompose(wheelRoot.position, wheelRoot.quaternion, wheelRoot.scale);
    const turner = new Group();
    adopt(steering, turner);
    wheelRoot.add(turner);
    this.steering = turner;
    this.body.add(wheelRoot);
    this.root.add(this.body);

    // ---- Wheels: one model, turned around for the right side.
    const wheel = dequantise(get('wheel'));
    const caliper = dequantise(get('caliper'));
    const treadMat = lighting.setup(new MeshStandardMaterial({ color: 0x191611, roughness: 0.96, bumpMap: treadTexture(), bumpScale: 5 }), dirty('tread', false));
    const discMat = new MeshBasicMaterial({ map: spinTexture(), transparent: true, opacity: 0, depthWrite: false });
    for (let i = 0; i < 4; i++) {
      const hub = new Group();
      const facing = new Group();
      facing.rotation.y = i % 2 === 0 ? 0 : Math.PI;
      const spin = new Group();
      adopt(wheel, spin);
      for (const m of [...spin.children] as Mesh[]) if (m.name === 'Tiretread' || m.name === 'Tireside') spin.remove(m);
      const tyre = new Mesh(gravelTyre(spec.wheelRadius, spec.wheelWidth, RIM), treadMat);
      tyre.castShadow = tyre.receiveShadow = true;
      spin.add(tyre);
      for (const m of spin.children) m.scale.set(1, RIM / 0.3, RIM / 0.3);
      facing.add(spin);
      const pads = new Group();
      adopt(caliper, pads);
      pads.scale.set(1, RIM / 0.3, RIM / 0.3);
      facing.add(pads);
      const disc = new Mesh(new CylinderGeometry(RIM, RIM, 0.001, 40), discMat.clone());
      disc.rotation.z = Math.PI / 2;
      disc.position.x = 0.118;
      facing.add(disc);
      this.blurDiscs.push(disc);
      hub.add(facing);
      this.root.add(hub);
      this.wheels.push(hub);
      this.spinners.push(spin);
    }

    this.addCockpit(turner, lighting);
    this.addRallyParts(trim, carbon, lighting, flat);

    // Contact shadow: the light that no sun and no sky reaches under the car.
    this.contact = new Mesh(new PlaneGeometry(2.7, 5.3), new MeshBasicMaterial({ map: contactTexture(), transparent: true, depthWrite: false, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.contact.renderOrder = 1;
  }

  addTo(scene: Object3D): void {
    scene.add(this.root, this.contact);
  }

  private addRallyParts(trim: Material, carbon: Material, lighting: Lighting, flat: (c: number, r: number, m?: number) => Material): void {
    const add = (g: BufferGeometry, m: Material, p: [number, number, number], r: [number, number, number] = [0, 0, 0]): Mesh => {
      g.applyMatrix4(new Matrix4().compose(new Vector3(...p), new Quaternion().setFromEuler(new Group().rotation.set(...r)), new Vector3(1, 1, 1)));
      const mesh = new Mesh(g, m);
      mesh.castShadow = mesh.receiveShadow = true;
      this.body.add(mesh);
      return mesh;
    };
    const { frontZ, rearZ } = this.spec;
    const flap = flat(0x8e1f0c, 0.8);
    for (const s of [-1, 1]) {
      add(new BoxGeometry(0.3, 0.27, 0.014), flap, [s * 0.95, 0.2, frontZ - 0.47], [0.12, 0, 0]);
      add(new BoxGeometry(0.32, 0.27, 0.014), flap, [s * 0.95, 0.2, rearZ - 0.47], [0.12, 0, 0]);
      // Rear wing on two stays.
      add(new BoxGeometry(0.03, 0.26, 0.2), carbon, [s * 0.55, 1.06, -1.72], [-0.25, 0, 0]);
      add(new BoxGeometry(0.02, 0.2, 0.42), trim, [s * 0.92, 1.2, -1.84]);
    }
    add(new BoxGeometry(1.84, 0.028, 0.34), carbon, [0, 1.2, -1.84], [0.14, 0, 0]);
    // Roof vent and aerial.
    add(new BoxGeometry(0.34, 0.07, 0.36), trim, [0, 1.165, 0.12], [0.1, 0, 0]);
    add(new CylinderGeometry(0.004, 0.006, 0.42, 6), trim, [-0.35, 1.34, -0.5], [-0.25, 0, 0]);
    const strap = flat(0xb0140a, 0.7);
    add(new BoxGeometry(0.05, 0.16, 0.012), strap, [0.45, 0.32, 2.36]);
    add(new BoxGeometry(0.05, 0.16, 0.012), strap, [-0.45, 0.36, -2.0]);

    // Driver: helmet and shoulders behind the glass.
    const suit = lighting.setup(new MeshStandardMaterial({ color: 0x1c3640, roughness: 0.9 }));
    const shell = lighting.setup(new MeshPhysicalMaterial({ color: 0xe8e4da, roughness: 0.3, clearcoat: 1 }));
    const visor = lighting.setup(new MeshPhysicalMaterial({ color: 0x050607, roughness: 0.08, clearcoat: 1 }));
    const torso = new Mesh(new CapsuleGeometry(0.19, 0.3, 4, 12), suit);
    torso.scale.set(1.2, 1, 0.75);
    torso.position.set(0, 0.52, 0.2);
    const head = new Mesh(new SphereGeometry(0.145, 24, 18), shell);
    head.scale.set(0.92, 1, 1.12);
    head.position.set(0, 0.925, 0.24);
    const eyes = new Mesh(new SphereGeometry(0.147, 20, 10, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.36, Math.PI * 0.2), visor);
    eyes.scale.set(0.94, 1, 1.13);
    eyes.position.copy(head.position);
    this.driver.add(torso, head, eyes);
    this.driver.traverse((o) => { o.castShadow = true; });
    this.body.add(this.driver);
  }

  /** What the onboard camera sees: gloves on the wheel, arms, a digital dash. */
  private addCockpit(turner: Object3D, lighting: Lighting): void {
    const suit = lighting.setup(new MeshStandardMaterial({ color: 0x24505f, roughness: 0.92 }));
    const glove = lighting.setup(new MeshStandardMaterial({ color: 0xc9421a, roughness: 0.85 }));
    for (const s of [-1, 1]) {
      const hand = new Group();
      hand.position.set(s * 0.152, 0.25, 0.012);
      const palm = new Mesh(new CapsuleGeometry(0.03, 0.05, 6, 12), glove);
      palm.rotation.x = Math.PI / 2;
      palm.scale.set(0.85, 1, 1.25);
      hand.add(palm);
      for (let i = 0; i < 4; i++) {
        const finger = new Mesh(new CapsuleGeometry(0.0115, 0.042, 4, 8), glove);
        finger.rotation.z = Math.PI / 2;
        finger.position.set(-s * 0.012, 0.03, -0.036 + i * 0.024);
        hand.add(finger);
      }
      const thumb = new Mesh(new CapsuleGeometry(0.012, 0.035, 4, 8), glove);
      thumb.position.set(-s * 0.03, -0.012, 0.036);
      thumb.rotation.z = s * 0.9;
      hand.add(thumb);
      turner.add(hand);
      const sleeve = new Mesh(new CylinderGeometry(0.036, 0.055, 1, 14).translate(0, 0.5, 0), suit);
      sleeve.castShadow = true;
      this.body.add(sleeve);
      this.arms.push({ hand, sleeve, elbow: new Vector3(s * 0.3, 0.56, 0.5) });
    }
    this.display.width = 512;
    this.display.height = 192;
    this.displayMap.colorSpace = SRGBColorSpace;
    const screen = new Mesh(new PlaneGeometry(0.27, 0.1), lighting.setup(new MeshStandardMaterial({ color: 0x000000, roughness: 0.3, emissive: 0xffffff, emissiveMap: this.displayMap, emissiveIntensity: 1.1 })));
    screen.position.set(0, 0.752, 1.2);
    screen.rotation.set(0, Math.PI, 0);
    screen.rotateX(-0.25);
    screen.name = 'screen';
    this.body.add(screen);
  }

  private updateCockpit(state: CarState): void {
    const to = new Vector3();
    for (const { hand, sleeve, elbow } of this.arms) {
      hand.getWorldPosition(to);
      this.body.worldToLocal(to);
      sleeve.position.copy(elbow);
      const d = to.sub(elbow);
      sleeve.scale.set(1, d.length() - 0.02, 1);
      sleeve.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d.normalize());
    }
    const speed = Math.round(Math.abs(state.speed) * 3.6);
    const lit = Math.round((Math.min(1, state.rpm / this.spec.maxRpm) ** 1.6) * 14);
    const key = `${speed}/${state.gear}/${lit}`;
    if (key === this.shown) return;
    this.shown = key;
    const g = this.display.getContext('2d')!;
    g.fillStyle = '#05080a';
    g.fillRect(0, 0, 512, 192);
    for (let i = 0; i < 14; i++) {
      g.fillStyle = i >= lit ? '#152026' : i < 7 ? '#48d06a' : i < 11 ? '#f0b323' : '#ff3a20';
      g.fillRect(16 + i * 34.5, 12, 28, 22);
    }
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.font = '900 130px Arial, sans-serif';
    g.fillText(state.gear < 0 ? 'R' : String(state.gear), 256, 122);
    g.textAlign = 'right';
    g.font = '700 74px Arial, sans-serif';
    g.fillText(String(speed), 480, 108);
    g.font = '400 26px Arial, sans-serif';
    g.fillText('km/h', 480, 164);
    g.textAlign = 'left';
    g.font = '700 38px Arial, sans-serif';
    g.fillText(String(Math.round(state.rpm / 100) * 100), 28, 108);
    g.font = '400 26px Arial, sans-serif';
    g.fillText('rpm', 28, 164);
    this.displayMap.needsUpdate = true;
  }

  /** `inside` hides what a camera in the car must not see: the driver's head and the pane before the lens. */
  setInside(inside: boolean): void {
    this.driver.visible = !inside;
    for (const g of this.glass) g.visible = !inside;
  }

  /** `state` is already interpolated. */
  update(state: CarState, hardPointY: number, track: Track): void {
    this.root.position.set(state.position.x, state.position.y, state.position.z);
    this.root.quaternion.set(state.rotation.x, state.rotation.y, state.rotation.z, state.rotation.w);
    this.root.updateMatrixWorld(true);
    const p = new Vector3();
    const up = new Vector3(0, 1, 0).applyQuaternion(this.root.quaternion);
    state.wheels.forEach((w, i) => {
      const x = (i % 2 === 0 ? 1 : -1) * this.spec.halfTrack;
      const z = i < 2 ? this.spec.frontZ : this.spec.rearZ;
      let y = hardPointY - w.suspension;
      if (w.contact) {
        // Stand the tyre on the drawn ground: into the ruts, onto the ripples.
        p.set(x, y, z).applyMatrix4(this.root.matrixWorld);
        const at = track.locate(p.x, p.z);
        y += Math.max(-0.05, Math.min(0.03, track.detail(p.x, p.z, at))) * up.y;
      }
      const hub = this.wheels[i]!;
      hub.position.set(x, y, z);
      hub.rotation.y = w.steer;
      const left = i % 2 === 0;
      this.spinners[i]!.rotation.x = left ? w.spin : -w.spin;
      const blur = Math.min(1, Math.max(0, (Math.abs(w.omega) - 14) / 40));
      (this.blurDiscs[i]!.material as MeshBasicMaterial).opacity = blur * 0.82;
    });
    this.steering.rotation.y = -state.steer * 3.2;
    this.root.updateMatrixWorld(true);
    this.updateCockpit(state);
    this.brakeLight.emissiveIntensity = state.brake > 0.05 || state.handbrake ? 26 : 1.2;

    // Contact shadow lies on the ground, not on the car.
    const g = track.height(state.position.x, state.position.z);
    const gap = Math.max(0, state.position.y - g - 0.05);
    this.contact.position.set(state.position.x, g + 0.035, state.position.z);
    const e = 1.2;
    const n = new Vector3(track.height(state.position.x - e, state.position.z) - track.height(state.position.x + e, state.position.z), 2 * e, track.height(state.position.x, state.position.z - e) - track.height(state.position.x, state.position.z + e)).normalize();
    const fwd = new Vector3(0, 0, 1).applyQuaternion(this.root.quaternion);
    fwd.addScaledVector(n, -fwd.dot(n)).normalize();
    const right = new Vector3().crossVectors(fwd, n);
    this.contact.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(right, fwd, n));
    (this.contact.material as MeshBasicMaterial).opacity = 0.8 * Math.exp(-gap * 3.2);
  }
}

/** Meshopt files store quantised parts under node transforms; make them plain. */
function dequantise(o: Object3D): Object3D {
  o.updateMatrix();
  o.traverse((c) => c.updateMatrix());
  return o;
}

/** Gravel tyre: high side wall, square shoulders. Axis along x. */
function gravelTyre(radius: number, width: number, rim: number): BufferGeometry {
  const w = width / 2;
  const profile = [
    [rim - 0.012, w * 0.78], [rim + 0.01, w * 0.94], [radius - 0.075, w * 1.0], [radius - 0.03, w * 0.99], [radius - 0.008, w * 0.9], [radius, w * 0.72],
    [radius + 0.003, w * 0.3], [radius + 0.003, -w * 0.3], [radius, -w * 0.72], [radius - 0.008, -w * 0.9], [radius - 0.03, -w * 0.99], [radius - 0.075, -w * 1.0], [rim + 0.01, -w * 0.94], [rim - 0.012, -w * 0.78],
  ].map(([r, x]) => new Vector2(r!, x!)).reverse();
  const g = new LatheGeometry(profile, 48);
  g.rotateZ(-Math.PI / 2);
  return g;
}

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  return new CanvasTexture(c);
}

function treadTexture(): Texture {
  const t = canvas(1024, 256, (g) => {
    g.fillStyle = '#555';
    g.fillRect(0, 0, 1024, 256);
    // v runs over the profile; the blocks cover the running surface.
    const blocks = 32;
    for (let i = 0; i < blocks; i++) {
      const x = (i / blocks) * 1024;
      g.fillStyle = '#fff';
      g.fillRect(x + 3, 78, 24, 28);
      g.fillRect(x + 16 - 12, 112, 24, 32);
      g.fillRect(x + 3, 150, 24, 28);
      g.fillStyle = '#999';
      g.fillRect(x + 4, 52, 12, 22);
      g.fillRect(x + 4, 182, 12, 22);
    }
  });
  t.anisotropy = 4;
  return t;
}

function spinTexture(): Texture {
  return canvas(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    r.addColorStop(0, 'rgba(40,38,34,1)');
    r.addColorStop(0.18, 'rgba(120,114,104,0.9)');
    r.addColorStop(0.5, 'rgba(96,90,82,0.62)');
    r.addColorStop(0.86, 'rgba(120,113,102,0.8)');
    r.addColorStop(1, 'rgba(60,56,50,1)');
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
  });
}

function contactTexture(): Texture {
  return canvas(128, 256, (g) => {
    const d = g.createImageData(128, 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 128; x++) {
      const u = Math.abs(x / 127 - 0.5) * 2;
      const v = Math.abs(y / 255 - 0.5) * 2;
      const e = Math.max(0, 1 - Math.hypot(Math.max(0, u - 0.52) / 0.48, Math.max(0, v - 0.68) / 0.32));
      d.data[(y * 128 + x) * 4 + 3] = 255 * e * e * (3 - 2 * e);
    }
    g.putImageData(d, 0, 0);
  });
}
