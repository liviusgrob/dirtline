// What stands on Falkenried: the hangar with an old aeroplane in it, the tower, the
// paddock, signs, arrows, flags and blocks. All shapes and pictures are made here.

import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Group, LatheGeometry, LinearMipmapLinearFilter, Matrix4, Mesh, MeshStandardMaterial,
  Path, PlaneGeometry, Quaternion, RepeatWrapping, Shape, ShapeGeometry, SphereGeometry, SRGBColorSpace, Vector2, Vector3, type Texture,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HANGAR, TENT, TRUCK, type Item } from '../sim/layout.ts';
import { LESSONS } from '../sim/lessons.ts';
import { makeRng } from '../sim/rng.ts';
import { castIn } from './field.ts';
import type { Lighting } from './lighting.ts';
import { wind } from './plants.ts';

const UP = new Vector3(0, 1, 0);
const ONE = new Vector3(1, 1, 1);
const DEEP = '#0b171c', INK = '#f6f2e8', HOT = '#d94a0b', SUN = '#ffc247';

/** A rectangle of the picture in pixels from the top left. */
type Area = readonly [number, number, number, number];
const W = 2048, H = 1536;
const AREA = {
  white: [8, 8, 8, 8], name: [0, 40, 2048, 280], arrow: [0, 340, 256, 200], flagHot: [280, 340, 160, 700], flagDeep: [450, 340, 160, 700], flagWhite: [620, 340, 160, 700],
  checker: [800, 340, 512, 128], number: [1330, 340, 300, 200],
  truck0: [800, 560, 1040, 230], truck1: [800, 800, 1040, 230], truck2: [800, 1060, 1040, 230], truck3: [800, 1300, 1040, 230], school: [0, 1060, 760, 200],
} as const satisfies Record<string, Area>;

function shown(c: HTMLCanvasElement): CanvasTexture {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 8;
  return t;
}

/** All words and stripes of the airfield, except the signs of the lessons. */
function atlas(): Texture {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const box = ([x, y, w, h]: Area, color: string): void => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  // The name over the hangar doors: painted long ago.
  box(AREA.name, '#33474a');
  g.fillStyle = '#e9dfc8';
  g.font = '800 236px "Barlow Condensed", "Arial Narrow", sans-serif';
  g.letterSpacing = '46px';
  g.fillText('FALKENRIED', 1047, 196);
  g.letterSpacing = '0px';
  const rnd = makeRng(5);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(51,71,74,${0.2 + 0.6 * rnd()})`; g.fillRect(rnd() * W, 40 + rnd() * 280, 1 + rnd() * 5, 4 + rnd() * 46); }
  // An arrow, for the outside of the bends.
  const [ax, ay, aw, ah] = AREA.arrow;
  box(AREA.arrow, '#121a1d');
  g.fillStyle = SUN;
  g.beginPath();
  for (const [x, y] of [[0.70, 0.08], [0.36, 0.08], [0.10, 0.5], [0.36, 0.92], [0.70, 0.92], [0.44, 0.5]] as const) g.lineTo(ax + 0.08 * aw + x * aw, ay + y * ah);
  g.fill();
  for (const [area, back, ink] of [[AREA.flagHot, HOT, INK], [AREA.flagDeep, DEEP, SUN], [AREA.flagWhite, INK, HOT]] as const) {
    box(area, back);
    g.save();
    g.translate(area[0] + 78, area[1] + 370);
    g.rotate(-Math.PI / 2);
    g.fillStyle = ink;
    g.font = 'italic 800 104px "Barlow Condensed", "Arial Narrow", sans-serif';
    g.fillText('RALLY SCHOOL', 0, 4, 600);
    g.restore();
  }
  for (let i = 0; i < 16; i++) for (let k = 0; k < 4; k++) box([AREA.checker[0] + i * 32, AREA.checker[1] + k * 32, 32, 32], (i + k) % 2 ? '#ece6d8' : '#c9420c');
  box(AREA.number, '#ece6d8');
  // The sides of the transporters: teams that do not exist.
  ([['truck0', INK, HOT, 'NORDHANG', 'Rallycross'], ['truck1', '#123743', SUN, 'KORVA TYRES', 'Racing Service'], ['truck2', HOT, INK, 'RALLY SCHOOL', 'Falkenried'], ['truck3', '#e9b521', '#15191b', 'HELMRA', 'Motorsport']] as const).forEach(([key, back, ink, word, line]) => {
    const [x, y, w, h] = AREA[key];
    box(AREA[key], back);
    g.fillStyle = ink;
    g.beginPath();
    for (const [px, py] of [[0, 0], [150, 0], [70, h], [0, h]] as const) g.lineTo(x + px, y + py);
    g.fill();
    g.beginPath();
    for (const [px, py] of [[190, 0], [220, 0], [140, h], [110, h]] as const) g.lineTo(x + px, y + py);
    g.fill();
    g.font = 'italic 800 142px "Barlow Condensed", "Arial Narrow", sans-serif';
    g.fillText(word, x + w / 2 + 80, y + 92, w - 260);
    g.font = '600 52px "Barlow Condensed", "Arial Narrow", sans-serif';
    g.fillText(line, x + w / 2 + 80, y + 186, w - 260);
  });
  return shown(c);
}

/** One field per lesson: number and name. */
function signs(): Texture {
  const c = document.createElement('canvas'), w = 1024, h = 448;
  c.width = w * 2; c.height = h * 4;
  const g = c.getContext('2d')!;
  g.textBaseline = 'middle';
  LESSONS.forEach(({ title }, i) => {
    const x = (i % 2) * w, y = Math.floor(i / 2) * h;
    g.fillStyle = DEEP;
    g.fillRect(x, y, w, h);
    g.fillStyle = HOT;
    g.beginPath();
    for (const [px, py] of [[0, 0], [330, 0], [250, h], [0, h]] as const) g.lineTo(x + px, y + py);
    g.fill();
    g.fillStyle = INK;
    g.textAlign = 'center';
    g.font = 'italic 800 430px "Barlow Condensed", "Arial Narrow", sans-serif';
    g.fillText(String(i + 1), x + 136, y + h / 2 + 26);
    g.textAlign = 'left';
    g.font = '600 62px "Barlow Condensed", "Arial Narrow", sans-serif';
    g.fillStyle = SUN;
    g.fillText('LESSON', x + 350, y + 74);
    g.fillStyle = INK;
    // Two lines, as large as the longer one allows.
    const words = title.toUpperCase().split(' ');
    let cut = 1;
    for (let k = 1; k < words.length; k++) if (Math.abs(words.slice(0, k).join(' ').length - words.slice(k).join(' ').length) < Math.abs(words.slice(0, cut).join(' ').length - words.slice(cut).join(' ').length)) cut = k;
    const lines = [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
    g.font = 'italic 800 158px "Barlow Condensed", "Arial Narrow", sans-serif';
    lines.forEach((l, k) => g.fillText(l, x + 338 - k * 26, y + 186 + k * 150, w - 368 + k * 20));
  });
  return shown(c);
}

/** Painted sheet metal: ribs, and rust that runs down from the seams. One tile is 4 m. */
function metalPicture(): Texture {
  const n = 512, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!, rnd = makeRng(12);
  g.fillStyle = '#8d9a94';
  g.fillRect(0, 0, n, n);
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '196,198,184' : '92,106,102'},${0.05 + 0.1 * rnd()})`; g.fillRect(rnd() * n - 30, rnd() * n - 30, 20 + rnd() * 90, 10 + rnd() * 120); }
  for (const seam of [0, 256]) {
    for (let i = 0; i < 60; i++) {
      const x = rnd() * n, l = 20 + 190 * rnd() ** 3, k = g.createLinearGradient(0, seam, 0, seam + l);
      k.addColorStop(0, `rgba(122,62,28,${0.25 + 0.45 * rnd()})`);
      k.addColorStop(1, 'rgba(122,62,28,0)');
      g.fillStyle = k;
      g.fillRect(x, seam, 2 + rnd() * 9, l);
    }
    g.fillStyle = 'rgba(50,48,44,.55)';
    g.fillRect(0, seam, n, 3);
  }
  const rib = 16;
  for (let x = 0; x < n; x += rib) {
    const k = g.createLinearGradient(x, 0, x + rib, 0);
    k.addColorStop(0, 'rgba(20,24,24,.42)'); k.addColorStop(0.3, 'rgba(255,255,255,.10)'); k.addColorStop(0.6, 'rgba(255,255,255,.16)'); k.addColorStop(1, 'rgba(20,24,24,.42)');
    g.fillStyle = k;
    g.fillRect(x, 0, rib, n);
  }
  const t = shown(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

const flat = (g: BufferGeometry): BufferGeometry => (g.index ? g.toNonIndexed() : g);

/** Colour for every corner, and the part of the picture it shows. */
function skin(src: BufferGeometry, color: string | number, area: Area = AREA.white, mirror = false): BufferGeometry {
  const g = flat(src), n = g.getAttribute('position').count, c = new Color(color), colors = new Float32Array(n * 3), uv = g.getAttribute('uv'), low = new Float32Array(n), pos = g.getAttribute('position');
  for (let i = 0; i < n; i++) {
    c.toArray(colors, i * 3);
    low[i] = pos.getY(i);
    const u = mirror ? 1 - uv.getX(i) : uv.getX(i);
    uv.setXY(i, (area[0] + u * area[2]) / W, 1 - (area[1] + (1 - uv.getY(i)) * area[3]) / H);
  }
  g.setAttribute('color', new BufferAttribute(colors, 3));
  g.setAttribute('aLow', new BufferAttribute(low, 1));
  for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color', 'aLow'].includes(name)) g.deleteAttribute(name);
  return g;
}

/** Longer than wide, between two points. */
function rod(a: Vector3, b: Vector3, r: number, sides = 6): BufferGeometry {
  return new CylinderGeometry(r, r, a.distanceTo(b), sides, 1).applyQuaternion(new Quaternion().setFromUnitVectors(UP, b.clone().sub(a).normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}
const v = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

/** Dust on the lower parts; the picture is multiplied by the colour of the corner. */
const dusty = (amount: number) => ({ key: `airfield-${amount}`, apply(shader: { vertexShader: string; fragmentShader: string }): void {
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLow; varying float vLow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLow = aLow;');
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLow;')
    .replace('#include <map_fragment>', `#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36,0.285,0.205), ${amount.toFixed(3)} + ${(amount * 4).toFixed(3)} * (1.0 - smoothstep(0.0, 0.7, vLow)));`);
} });

export class Airfield {
  readonly group = new Group();
  private readonly solid: BufferGeometry[] = [];
  private readonly glass: BufferGeometry[] = [];
  private readonly metal: BufferGeometry[] = [];
  private readonly cloth: BufferGeometry[] = [];
  private readonly boards: BufferGeometry[] = [];

  constructor(lighting: Lighting, items: Item[]) {
    for (const it of items) {
      const place = new Matrix4().compose(v(it.x, it.y, it.z), new Quaternion().setFromAxisAngle(UP, it.yaw), ONE);
      const from = [this.solid, this.glass, this.metal, this.cloth, this.boards].map((l) => l.length);
      if (it.type === 'hangar') this.hangar();
      else if (it.type === 'tower') this.tower();
      else if (it.type === 'tent') this.tent(it.n);
      else if (it.type === 'truck') this.truck(it.n);
      else if (it.type === 'windsock') this.windsock();
      else if (it.type === 'flag') this.flag(it.n);
      else if (it.type === 'chevron') this.chevron(it.n);
      else if (it.type === 'sign') this.sign(it.n);
      else if (it.type === 'block') this.block(it.n);
      else continue;
      [this.solid, this.glass, this.metal, this.cloth, this.boards].forEach((l, i) => l.slice(from[i]).forEach((g) => g.applyMatrix4(place)));
    }
    const map = atlas();
    const add = (parts: BufferGeometry[], material: MeshStandardMaterial): void => {
      const mesh = new Mesh(mergeGeometries(parts)!, material);
      castIn(mesh, [0, 1, 2]);
      mesh.receiveShadow = true;
      mesh.renderOrder = 2;
      this.group.add(mesh);
    };
    add(this.solid, lighting.setup(new MeshStandardMaterial({ map, vertexColors: true, roughness: 0.72 }), dusty(0.08)));
    add(this.glass, lighting.setup(new MeshStandardMaterial({ color: 0x0d1a20, roughness: 0.12, metalness: 0.25 })));
    add(this.metal, lighting.setup(new MeshStandardMaterial({ map: metalPicture(), vertexColors: true, roughness: 0.62, side: DoubleSide }), dusty(0.08)));
    add(this.boards, lighting.setup(new MeshStandardMaterial({ map: signs(), vertexColors: true, roughness: 0.75 }), { key: 'lesson-signs', apply(shader) { dusty(0.015).apply(shader); shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectSpecular *= 0.25; reflectedLight.directSpecular *= 0.3;'); } }, 1.6));
    add(this.cloth, lighting.setup(new MeshStandardMaterial({ map, vertexColors: true, roughness: 0.8, side: DoubleSide }), { key: 'cloth', apply(shader) {
      shader.uniforms.uWind = wind;
      // aLow: metres from the pole. The far end flutters.
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLow; uniform float uWind;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          transformed.z += aLow * (0.12 * sin(uWind * 5.0 - aLow * 2.2 + position.x * 0.7) + 0.06 * sin(uWind * 8.3 + position.z + position.y * 2.0));
          transformed.y += aLow * 0.05 * sin(uWind * 3.1 + position.x);`);
    } }));
  }

  private put(g: BufferGeometry, color: string | number, area?: Area, mirror?: boolean): void { this.solid.push(skin(g, color, area, mirror)); }
  private box(w: number, h: number, d: number, x: number, y: number, z: number, color: string | number): void { this.put(new BoxGeometry(w, h, d).translate(x, y, z), color); }
  private pane(w: number, h: number, d: number, x: number, y: number, z: number): void { this.glass.push(skin(new BoxGeometry(w, h, d).translate(x, y, z), 0xffffff)); }
  /** Sheet metal: `uv` in tiles of 4 m. */
  private sheet(g: BufferGeometry, color: string | number): void {
    const f = flat(g), n = f.getAttribute('position').count, c = new Color(color), colors = new Float32Array(n * 3), low = new Float32Array(n), p = f.getAttribute('position');
    for (let i = 0; i < n; i++) { c.toArray(colors, i * 3); low[i] = p.getY(i); }
    f.setAttribute('color', new BufferAttribute(colors, 3));
    f.setAttribute('aLow', new BufferAttribute(low, 1));
    this.metal.push(f);
  }

  private hangar(): void {
    const { across: A, high, deep: D } = HANGAR, WALL = 3.6, N = 22;
    // Side walls that run into a round roof.
    const line: Vector2[] = [new Vector2(-A, -0.3)];
    for (let i = 0; i <= N; i++) { const a = Math.PI * (1 - i / N); line.push(new Vector2(Math.cos(a) * A, WALL + Math.sin(a) * (high - WALL))); }
    line.push(new Vector2(A, -0.3));
    const pos: number[] = [], uv: number[] = [];
    let run = 0;
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i]!, b = line[i + 1]!, l = a.distanceTo(b);
      for (const [p, z, t] of [[a, -D, run], [a, D, run], [b, D, run + l], [a, -D, run], [b, D, run + l], [b, -D, run + l]] as const) { pos.push(p.x, p.y, z); uv.push(z / 4, t / 4); }
      run += l;
    }
    const shell = new BufferGeometry();
    shell.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    shell.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    shell.computeVertexNormals();
    // Round, not in facets: normals of the ellipse.
    const p = shell.getAttribute('position'), nor = shell.getAttribute('normal');
    for (let i = 0; i < p.count; i++) if (p.getY(i) > WALL) { const q = v(p.getX(i) / A ** 2, (p.getY(i) - WALL) / (high - WALL) ** 2, 0).normalize(); nor.setXYZ(i, q.x, q.y, q.z); }
    this.sheet(shell, 0xffffff);
    // Gables: the front one with the opening for the doors.
    const DOOR = 12, TALL = 6.6;
    for (const front of [true, false]) {
      const s = new Shape(line);
      if (front) s.holes.push(new Path([[-DOOR, -0.3], [DOOR, -0.3], [DOOR, TALL], [-DOOR, TALL]].map(([x, y]) => new Vector2(x, y))));
      const g = new ShapeGeometry(s, 1), t = g.getAttribute('uv');
      for (let i = 0; i < t.count; i++) t.setXY(i, t.getX(i) / 4, t.getY(i) / 4);
      if (front) g.rotateY(Math.PI);
      this.sheet(g.translate(0, 0, front ? -D : D), 0xf4efe2);
    }
    // Sliding doors on rails: two leaves shut, two pushed behind them, one stands half open.
    const leaf = (x: number, z: number, color: number): void => {
      const g = new PlaneGeometry(5.9, TALL + 0.1), t = g.getAttribute('uv');
      for (let i = 0; i < t.count; i++) t.setXY(i, t.getX(i) * 1.5, t.getY(i) * 1.65);
      this.sheet(g.clone().rotateY(Math.PI).translate(x, TALL / 2, -D + z - 0.06), color);
      this.sheet(g.translate(x, TALL / 2, -D + z + 0.06), color);
      for (const [w, h, px, py] of [[5.9, 0.16, 0, 0.1], [5.9, 0.16, 0, TALL], [5.9, 0.14, 0, 3.3], [0.16, TALL, -2.9, TALL / 2], [0.16, TALL, 2.9, TALL / 2]] as const) this.box(w, h, 0.17, x + px, py, -D + z, 0x55615e);
    };
    leaf(9.0, 0.35, 0xd9826a); leaf(3.4, 0.6, 0xd9826a); leaf(8.6, 0.85, 0xd9826a); leaf(-10.4, 0.35, 0xd9826a);
    this.box(DOOR * 2 + 0.8, 0.35, 0.9, 0, TALL + 0.2, -D + 0.3, 0x46524f);
    this.put(new PlaneGeometry(15.4, 2.1).rotateY(Math.PI).translate(0, 8.35, -D - 0.09), '#ffffff', AREA.name);
    // Steel arches and a strip of light under the roof.
    for (const z of [-10, -4, 2, 8, 13]) for (let i = 1; i + 2 < line.length; i += 2) {
      const a = line[i]!, b = line[Math.min(i + 2, line.length - 2)]!;
      this.put(rod(v(a.x * 0.97, a.y * 0.97, z), v(b.x * 0.97, b.y * 0.97, z), 0.12, 4), 0x6a716e);
    }
    for (let z = -11; z < 14; z += 4.5) for (const s of [-1, 1]) this.pane(1.6, 0.08, 2.8, s * 8.4, WALL + (high - WALL) * Math.sqrt(1 - (8.4 / A) ** 2) + 0.05, z);
    this.plane();
    for (const [x, z, h] of [[13, -3, 1.2], [14, -1, 0.9], [-13, -8, 1.1], [-14.5, -5, 1.4], [15, 4, 1.3]] as const) this.box(1.3, h, 1.2, x, h / 2, z, 0x7d5f3c);
    for (const [x, z] of [[-15.2, -17.2], [-14.4, -17.4], [-14.9, -18.0]] as const) this.put(new CylinderGeometry(0.3, 0.3, 0.88, 12).translate(x, 0.44, z), x < -15 ? 0xb8400f : 0x2c5560);
  }

  /** A small high-wing aeroplane, just inside the doors. */
  private plane(): void {
    const parts: [BufferGeometry, number][] = [];
    const body = new LatheGeometry([[0.02, -1.0], [0.34, -0.9], [0.55, -0.55], [0.62, 0.3], [0.62, 1.6], [0.5, 2.6], [0.26, 4.6], [0.1, 5.8], [0.01, 5.9]].map(([r, z]) => new Vector2(r, z)), 14).rotateX(Math.PI / 2);
    parts.push([body.translate(0, 1.55, 0), 0xf1ede2], [new BoxGeometry(10.4, 0.16, 1.5).translate(0, 2.42, 0.85), 0xf1ede2]);
    for (const s of [-1, 1]) parts.push([new BoxGeometry(1.7, 0.17, 1.52).translate(s * 4.36, 2.42, 0.85), 0xd94a0b], [rod(v(s * 0.55, 1.1, 0.8), v(s * 2.8, 2.36, 0.8), 0.04), 0x8f9593], [new CylinderGeometry(0.3, 0.3, 0.16, 14).rotateZ(Math.PI / 2).translate(s * 1.15, 0.3, 0.7), 0x1d2021], [rod(v(s * 0.45, 1.1, 0.7), v(s * 1.1, 0.32, 0.7), 0.05), 0x8f9593]);
    parts.push([new BoxGeometry(3.3, 0.09, 0.85).translate(0, 1.72, 5.3), 0xf1ede2], [new BoxGeometry(0.09, 1.5, 0.95).translate(0, 2.35, 5.35), 0xd94a0b]);
    parts.push([new BoxGeometry(0.17, 2.0, 0.05).rotateZ(0.5).translate(0, 1.55, -1.06), 0x2a2622], [new SphereGeometry(0.17, 10, 6).translate(0, 1.55, -1.06), 0xd94a0b], [new CylinderGeometry(0.22, 0.22, 0.14, 12).rotateZ(Math.PI / 2).translate(0, 0.22, -0.5), 0x1d2021]);
    const turn = new Matrix4().compose(v(-3.4, 0, -11.2), new Quaternion().setFromAxisAngle(UP, 0.42), ONE);
    for (const [g, c] of parts) this.put(g.applyMatrix4(turn), c);
    this.glass.push(skin(new BoxGeometry(1.1, 0.62, 1.5).translate(0, 2.05, 0.45).applyMatrix4(turn), 0xffffff));
  }

  private tower(): void {
    const wall = 0xd8cfbb, trim = 0x46585a;
    this.box(6.2, 7.0, 6.2, 0, 3.3, 0, wall);
    this.box(6.6, 0.3, 6.6, 0, 3.55, 0, trim);
    // Checked band under the cab, as airfields have it.
    for (let i = 0; i < 4; i++) this.put(new PlaneGeometry(6.5, 1.3).translate(0, 7.3, 3.26).rotateY((i * Math.PI) / 2), '#ffffff', AREA.checker);
    this.box(6.46, 1.3, 6.46, 0, 7.3, 0, 0xc9c0ac);
    this.box(8.0, 0.22, 8.0, 0, 8.05, 0, trim);
    // The cab: glass that leans outwards.
    const ring = (r0: number, r1: number, y0: number, y1: number, open = false): BufferGeometry => new CylinderGeometry(r1, r0, y1 - y0, 8, 1, open).rotateY(Math.PI / 8).translate(0, (y0 + y1) / 2, 0);
    this.put(ring(2.95, 3.0, 8.1, 8.95), wall);
    this.glass.push(skin(ring(3.0, 3.42, 8.95, 11.0, true), 0xffffff));
    for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4 + Math.PI / 8; this.put(rod(v(Math.sin(a) * 3.0, 8.95, Math.cos(a) * 3.0), v(Math.sin(a) * 3.44, 11.0, Math.cos(a) * 3.44), 0.09, 4), 0xe7e1d2); }
    this.put(ring(3.95, 3.7, 11.0, 11.35), 0xe7e1d2);
    this.put(ring(1.3, 1.1, 11.35, 11.7), trim);
    // Railing.
    for (let i = 0; i < 4; i++) {
      const turn = new Quaternion().setFromAxisAngle(UP, (i * Math.PI) / 2);
      for (const y of [8.6, 9.1]) this.put(rod(v(-3.9, y, 3.9), v(3.9, y, 3.9), 0.03, 4).applyQuaternion(turn), 0xc9420c);
      for (let k = -2; k < 2; k++) this.put(rod(v(k * 1.95, 8.1, 3.9), v(k * 1.95, 9.1, 3.9), 0.03, 4).applyQuaternion(turn), 0xc9420c);
      for (const y of [1.6, 5.0]) for (const x of [-1.9, 0, 1.9]) {
        const g = new BoxGeometry(1.15, 1.25, 0.1).translate(x, y, 3.12).applyQuaternion(turn);
        if (!(i === 2 && y < 2 && x === 0)) this.glass.push(skin(g, 0xffffff));
        this.put(new BoxGeometry(1.35, 0.1, 0.24).translate(x, y - 0.68, 3.15).applyQuaternion(turn), 0xe7e1d2);
      }
    }
    this.box(1.2, 2.2, 0.14, 0, 1.1, -3.13, 0x7c3a1d);
    for (const [x, z, h] of [[0.7, 0.5, 4.2], [-0.8, 0.2, 3.0], [0.1, -0.9, 2.2]] as const) this.put(rod(v(x, 11.5, z), v(x, 11.5 + h, z), 0.035, 5), 0xd8d8d2);
    this.put(new SphereGeometry(0.17, 8, 6).translate(0.7, 15.8, 0.5), 0xe0310c);
    this.put(new CylinderGeometry(0.75, 0.75, 0.1, 14).rotateX(1.2).translate(-1.4, 12.2, -1.0), 0xe7e1d2);
    // The flat house beside it.
    this.box(9, 3.0, 6, -7.4, 1.35, 0.4, 0xcfc4ad);
    this.box(9.5, 0.28, 6.5, -7.4, 2.98, 0.4, trim);
    for (const x of [-10.2, -8.0, -5.6]) for (const z of [-2.62, 3.42]) this.pane(1.3, 1.1, 0.1, x, 1.7, z);
  }

  /** Four poles, a pointed roof with a sagging slope, a valance and two walls. */
  private tent(n: number): void {
    const [roof, edge] = ([[0xf4f0e6, 0xd94a0b], [0xd94a0b, 0xf4f0e6], [0xf4f0e6, 0x17414e], [0x17414e, 0xffc247]] as const)[n % 4]!;
    const R = TENT, pos: number[] = [];
    const h = [2.35, 2.62, 3.1, 4.1], r = [R + 0.12, R * 0.62, R * 0.28, 0.03];
    for (let side = 0; side < 4; side++) {
      const corner = (k: number, s: number): Vector3 => v(s * r[k]!, h[k]!, r[k]!).applyAxisAngle(UP, (side * Math.PI) / 2);
      for (let k = 0; k < 3; k++) { const a = corner(k, -1), b = corner(k, 1), c = corner(k + 1, 1), d = corner(k + 1, -1); for (const p of [a, b, c, a, c, d]) pos.push(p.x, p.y, p.z); }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    g.computeVertexNormals();
    this.put(g, roof);
    for (let i = 0; i < 4; i++) {
      const turn = new Quaternion().setFromAxisAngle(UP, (i * Math.PI) / 2);
      this.put(new BoxGeometry(2 * R + 0.26, 0.34, 0.04).translate(0, 2.22, R + 0.12).applyQuaternion(turn), edge);
      this.put(rod(v(R, 0, R), v(R, 2.4, R), 0.045).applyQuaternion(turn), 0xc7c9c6);
      if (i === 0 || i === (n % 2 ? 1 : 3)) this.put(new BoxGeometry(2 * R, 2.05, 0.03).translate(0, 1.06, R + 0.02).applyQuaternion(turn), roof);
    }
    this.box(2.2, 0.06, 0.75, -0.6, 0.78, 1.3, 0xb9bcb8);
    this.box(0.75, 1.0, 0.5, 1.6, 0.5, 1.5, 0xb8290f);
    for (let k = 0; k < 4; k++) this.put(new CylinderGeometry(0.32, 0.32, 0.22, 14).translate(1.5, 0.12 + k * 0.23, -0.4), 0x1b1d1e);
    for (const x of [-1.5, 0.3]) this.box(0.05, 0.78, 0.6, x, 0.39, 1.3, 0x7b807d);
  }

  /** The nose points along +z. */
  private truck(n: number): void {
    const { across: A, high, deep: D } = TRUCK, key = (['truck0', 'truck1', 'truck2', 'truck3'] as const)[n % 4]!;
    const back = ([0xf6f2e8, 0x123743, 0xd94a0b, 0xe9b521] as const)[n % 4]!, l = 6.7, z = -D + l / 2, top = high * 2, floor = 1.12;
    this.box(2 * A, top - floor, l, 0, (top + floor) / 2, z, back);
    for (const s of [-1, 1]) this.put(new PlaneGeometry(l - 0.1, top - floor - 0.1).rotateY((s * Math.PI) / 2).translate(s * (A + 0.012), (top + floor) / 2, z), '#ffffff', AREA[key]);
    this.box(2 * A - 0.3, 0.28, 2 * D - 0.4, 0, 0.92, 0, 0x26292a);
    // Doors at the back.
    this.box(2 * A - 0.2, top - floor - 0.2, 0.04, 0, (top + floor) / 2, -D - 0.02, 0xdfdacd);
    this.box(0.05, top - floor - 0.2, 0.06, 0, (top + floor) / 2, -D - 0.03, 0x55595a);
    // Cab.
    const c = D - 1.0;
    this.box(2 * A - 0.05, 1.35, 2.0, 0, 1.45, c, back);
    this.box(2 * A - 0.15, 1.05, 1.8, 0, 2.6, c - 0.08, back);
    this.pane(2 * A - 0.4, 0.95, 0.1, 0, 2.52, c + 0.85);
    for (const s of [-1, 1]) { this.pane(0.06, 0.8, 1.0, s * (A - 0.06), 2.5, c + 0.1); this.box(0.14, 0.5, 0.22, s * (A + 0.2), 2.4, c + 0.85, 0x202324); this.box(0.5, 0.2, 0.05, s * 0.85, 1.15, c + 1.02, 0xfff6de); }
    this.box(2 * A - 0.05, 0.4, 0.2, 0, 0.75, c + 0.98, 0x2b2f30);
    this.box(1.5, 0.55, 0.05, 0, 1.68, c + 1.0, 0x1b2022);
    for (const y of [1.55, 1.8]) this.box(1.42, 0.05, 0.07, 0, y, c + 1.01, 0x9aa0a2);
    this.box(2 * A - 0.1, 0.22, 0.5, 0, 3.05, c + 0.72, 0x1f2628);
    for (const s of [-1, 1]) for (const w of [c + 0.1, -1.7, -2.9]) this.put(new CylinderGeometry(0.5, 0.5, 0.34, 16).rotateZ(Math.PI / 2).translate(s * (A - 0.2), 0.5, w), 0x17191a);
  }

  private windsock(): void {
    this.put(rod(v(0, 0, 0), v(0, 7.4, 0), 0.07, 8), 0xe7e1d2);
    this.put(rod(v(0, 2.2, 0), v(0, 3.6, 0), 0.075, 8), 0xc9420c);
    const n = 5, l = 0.72, r = (k: number): number => 0.5 - 0.055 * k;
    for (let k = 0; k < n; k++) {
      const g = skin(new CylinderGeometry(r(k + 1), r(k), l, 14, 1, true).rotateZ(-Math.PI / 2 - 0.16).translate(0.1 + (k + 0.5) * l * 0.99, 7.1 - (k + 0.5) * l * 0.16, 0), k % 2 ? 0xf4f0e6 : 0xe2490c);
      this.free(g, (x) => Math.max(0, x) * 0.55);
    }
  }

  /** Cloth: how far each corner is from where it is tied. */
  private free(g: BufferGeometry, reach: (x: number) => number): void {
    const p = g.getAttribute('position'), a = g.getAttribute('aLow');
    for (let i = 0; i < p.count; i++) a.setX(i, reach(p.getX(i)));
    this.cloth.push(g);
  }

  private flag(n: number): void {
    this.put(rod(v(0, 0, 0), v(0, 4.2, 0), 0.025, 5), 0xd6d8d5);
    this.put(new CylinderGeometry(0.3, 0.34, 0.09, 12).translate(0, 0.04, 0), 0x202628);
    const s = new Shape();
    s.moveTo(0, 0.85); s.lineTo(0, 4.0); s.quadraticCurveTo(0.03, 4.4, 0.4, 4.34); s.quadraticCurveTo(0.86, 4.2, 0.82, 3.6); s.lineTo(0.68, 1.05); s.lineTo(0, 0.85);
    const g = new ShapeGeometry(s, 7), t = g.getAttribute('uv');
    for (let i = 0; i < t.count; i++) t.setXY(i, t.getX(i) / 0.86, (t.getY(i) - 0.85) / 3.5);
    const area = [AREA.flagHot, AREA.flagDeep, AREA.flagWhite][n % 3]!;
    // The driver comes from -z and has to be able to read it.
    this.free(skin(g.rotateY(0), '#ffffff', area, true), (x) => Math.abs(x));
  }

  /** `way` 1 = the bend goes left. */
  private chevron(way: number): void {
    const w = 1.25, h = 0.98, y = 1.12;
    this.box(w, h, 0.05, 0, y, 0, 0x8b8f8c);
    this.put(new PlaneGeometry(w, h).rotateY(Math.PI).translate(0, y, -0.03), '#ffffff', AREA.arrow, way < 0);
    for (const x of [-0.42, 0.42]) this.box(0.07, 1.65, 0.07, x, 0.75, 0.06, 0x6d5a44);
  }

  private sign(n: number): void {
    const w = 3.8, h = 1.66, y = 1.92;
    const back = skin(new BoxGeometry(w + 0.12, h + 0.12, 0.07).translate(0, y, 0.01), 0x20282b);
    this.solid.push(back);
    for (const x of [-1.45, 1.45]) { this.put(rod(v(x, -0.2, 0.1), v(x, 2.8, 0.1), 0.06, 8), 0x9aa0a2); this.put(rod(v(x, 0, 1.0), v(x, 1.6, 0.12), 0.035, 6), 0x9aa0a2); this.box(0.5, 0.16, 1.5, x, 0.06, 0.45, 0x55595a); }
    const g = skin(new PlaneGeometry(w, h).rotateY(Math.PI).translate(0, y, -0.035), '#ffffff'), t = g.getAttribute('uv');
    const plain = new PlaneGeometry(1, 1).toNonIndexed().getAttribute('uv');
    for (let i = 0; i < t.count; i++) t.setXY(i, ((n % 2) + plain.getX(i)) / 2, 1 - (Math.floor(n / 2) + 1 - plain.getY(i)) / 4);
    this.boards.push(g);
  }

  /** Hollow plastic, 1.6 m long, wider at the foot. */
  private block(n: number): void {
    const color = n % 2 ? 0xece7db : 0xd2330d;
    const s = new Shape();
    for (const [x, y] of [[-0.24, 0], [0.24, 0], [0.24, 0.2], [0.12, 0.42], [0.1, 0.84], [-0.1, 0.84], [-0.12, 0.42], [-0.24, 0.2]] as const) s.lineTo(x, y);
    const pos: number[] = [], pts = s.getPoints();
    const ring = pts.slice(0, 8), L = 0.8;
    for (let i = 0; i < ring.length; i++) { const a = ring[i]!, b = ring[(i + 1) % ring.length]!; pos.push(a.x, a.y, -L, b.x, b.y, -L, b.x, b.y, L, a.x, a.y, -L, b.x, b.y, L, a.x, a.y, L); }
    const side = new BufferGeometry();
    side.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    side.setAttribute('uv', new BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    side.computeVertexNormals();
    this.put(side, color);
    const cap = new ShapeGeometry(new Shape(ring));
    this.put(cap.clone().translate(0, 0, L), color);
    this.put(cap.rotateY(Math.PI).translate(0, 0, -L), color);
  }
}
