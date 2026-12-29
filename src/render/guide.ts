// The ideal line on the road, coloured by what the player should do right now:
// green = throttle, yellow = lift, red = brake. The three also differ in shape,
// so nobody has to tell red from green. And the gates of the steering lesson.

import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, ShaderMaterial,
} from 'three';
import type { AidSpec } from '../sim/aids.ts';
import type { Driver } from '../sim/driver.ts';
import type { Track } from '../sim/track.ts';
import { castIn } from './field.ts';
import { keepId } from './fleet.ts';
import type { Lighting } from './lighting.ts';

/** Half the width of the band in metres, and the length of one piece. */
const HALF = 0.8;
const STEP = 1;
const POSTS = 8;

export class Guide {
  readonly group = new Group();
  private readonly track: Track;
  private readonly line: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly posts: InstancedMesh;
  private readonly count: number;

  constructor(track: Track, lighting: Lighting) {
    this.track = track;
    this.count = Math.ceil(track.length / STEP);
    const n = (this.count + 1) * 2;
    const g = new BufferGeometry();
    for (const [name, size] of [['position', 3], ['aJoker', 3], ['aWay', 2], ['aPlan', 2]] as const) g.setAttribute(name, new BufferAttribute(new Float32Array(n * size), size));
    const index = new Uint32Array(this.count * 6);
    for (let i = 0; i < this.count; i++) index.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2], i * 6);
    g.setIndex(new BufferAttribute(index, 1));
    const material = new ShaderMaterial({
      transparent: true, depthWrite: false, side: 2, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      uniforms: { uSpeed: { value: 0 }, uAt: { value: 0 }, uLength: { value: track.length }, uJoker: { value: 0 }, uGreen: { value: 1 }, uRed: { value: 1 }, uNear: { value: 2 } },
      vertexShader: /* glsl */`
        attribute vec3 aJoker; attribute vec2 aWay; attribute vec2 aPlan;
        uniform float uJoker;
        varying vec2 vWay; varying float vPlan;
        void main() {
          vWay = aWay;
          vPlan = mix(aPlan.x, aPlan.y, uJoker);
          gl_Position = projectionMatrix * viewMatrix * vec4(mix(position, aJoker, uJoker), 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform float uSpeed, uAt, uLength, uGreen, uRed, uNear;
        varying vec2 vWay; varying float vPlan;
        // A row of shapes; far away, where they get too small, an even tone.
        float row(float x, float share) {
          float w = fwidth(x);
          float f = abs(fract(x) - 0.5) * 2.0;
          return mix(1.0 - smoothstep(share - w * 2.0, share + w * 2.0, f), share, smoothstep(0.25, 0.7, w));
        }
        void main() {
          float ahead = mod(vWay.x - uAt + uLength * 0.5, uLength) - uLength * 0.5;
          float seen = smoothstep(uNear, uNear + 4.0, ahead) * (1.0 - smoothstep(70.0, 115.0, ahead));
          if (seen <= 0.0) discard;
          float u = abs(vWay.y), edge = fwidth(vWay.y);
          float over = uSpeed - vPlan;
          float lift = smoothstep(-1.0, -0.4, over), brake = smoothstep(1.0, 1.8, over) * uRed;
          float go = row(vWay.x / 3.0, 0.66) * (1.0 - smoothstep(0.46, 0.46 + edge * 1.5, u));
          float ease = row((vWay.x + u * 0.8) / 1.8, 0.6) * (1.0 - smoothstep(0.72, 0.72 + edge * 1.5, u));
          float stop = row(vWay.x / 1.1, 0.7) * (1.0 - smoothstep(0.86 - edge * 1.5, 0.86, u));
          float shape = mix(mix(go * uGreen, ease, lift), stop, brake);
          // A dark bed below the shapes: pale gravel and dust are as bright as the colours themselves.
          float half_ = mix(mix(0.6, 0.86, lift), 1.0, brake);
          float bed = (1.0 - smoothstep(half_ - 0.14 - edge, half_, u)) * mix(uGreen, 1.0, max(lift, brake));
          vec3 c = mix(mix(vec3(0.03, 1.15, 0.30), vec3(1.7, 0.92, 0.03), lift), vec3(1.7, 0.07, 0.03), brake);
          float a = max(shape * 0.94, bed * 0.42);
          gl_FragColor = vec4(mix(vec3(0.012, 0.02, 0.022), c, shape * 0.94 / max(a, 0.001)), a * seen);
        }`,
    });
    keepId(material);
    this.line = new Mesh(g, material);
    this.line.frustumCulled = false;
    // After the dust: whoever drives in a cloud needs the line most.
    this.line.renderOrder = 9;
    this.line.visible = false;
    this.group.add(this.line);

    const post = new BoxGeometry(0.22, 2.1, 0.22);
    post.translate(0, 1.05, 0);
    this.posts = new InstancedMesh(post, lighting.setup(new MeshStandardMaterial({ roughness: 0.6 })), POSTS);
    // Named colours go in before the first picture, so the shader never changes.
    for (let i = 0; i < POSTS; i++) { this.posts.setMatrixAt(i, new Matrix4()); this.posts.setColorAt(i, new Color(0xe2530f)); }
    this.posts.frustumCulled = false;
    this.posts.count = 0;
    this.posts.visible = false;
    castIn(this.posts, [0]);
    this.group.add(this.posts);
  }

  /** Lays the line where this driver would go. Call before the start, not while driving. */
  lay(driver: Driver): void {
    const { track, count } = this;
    const g = this.line.geometry;
    const get = (name: string): BufferAttribute => g.getAttribute(name) as BufferAttribute;
    const way = get('aWay'), plan = get('aPlan');
    const before = driver.joker;
    ([['position', 0], ['aJoker', 1]] as const).forEach(([name, joker]) => {
      const to = get(name);
      driver.joker = joker;
      for (let i = 0; i <= count; i++) {
        const s = Math.min(i * STEP, track.length);
        const d = driver.offsetAt(s % track.length);
        for (const [k, side] of [[0, -1], [1, 1]] as const) {
          const p = track.position(s % track.length, d + side * HALF);
          const at = track.locate(p.x, p.z);
          to.setXYZ(i * 2 + k, p.x, track.height(p.x, p.z, at) + track.detail(p.x, p.z, at) + 0.035, p.z);
          way.setXY(i * 2 + k, s, side);
          if (joker === 0) plan.setX(i * 2 + k, driver.speedAt(s % track.length)); else plan.setY(i * 2 + k, driver.speedAt(s % track.length));
        }
      }
      to.needsUpdate = true;
    });
    way.needsUpdate = plan.needsUpdate = true;
    driver.joker = before;
  }

  /** What the player sees this frame; `null` hides it. */
  update(view: { line: AidSpec['line']; speed: number; s: number; joker: number; /** Without the red part: the task is only to lift. */ lift?: boolean; /** Seen from the seat: begins further away, past the bonnet. */ inside?: boolean } | null): void {
    this.line.visible = view !== null && view.line !== 'none';
    if (!view) return;
    const u = this.line.material.uniforms;
    u.uSpeed!.value = view.speed;
    u.uAt!.value = view.s;
    u.uJoker!.value = view.joker > 0.5 ? 1 : 0;
    u.uRed!.value = view.lift ? 0 : 1;
    u.uNear!.value = view.inside ? 5 : 2;
    u.uGreen!.value = view.line === 'full' ? 1 : 0;
  }

  /** Two posts for every gate. */
  gates(list: readonly { s: number; d: number }[] | null, half = 2.3): void {
    let n = 0;
    for (const g of list ?? []) for (const side of [-half, half]) {
      const p = this.track.position(g.s, g.d + side);
      this.posts.setMatrixAt(n++, new Matrix4().makeTranslation(p.x, this.track.height(p.x, p.z) - 0.05, p.z));
    }
    this.posts.count = n;
    this.posts.visible = n > 0;
    this.posts.instanceMatrix.needsUpdate = true;
  }

  /** Everything once in the picture, so that shaders and buffers exist before the start. */
  warm(): void { this.line.visible = true; this.posts.count = 1; this.posts.visible = true; }
}
