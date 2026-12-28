// Turns the two Sketchfab cars in assets/raw into the GLBs of the game.
//
// No texture of the originals is used: they carry sponsors, tyre makers and
// number plates. Shapes stay, badges and stickers are left out, and every
// corner gets a plain colour and a surface instead:
//   COLOR_0 = square root of the linear colour, _SURF = roughness, metalness, kind / 8
// Kinds are listed in src/render/fleet.ts.
//   node tools/build-cars.mjs [delta] [e30]
import fs from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const ROOT = new URL('..', import.meta.url).pathname;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const KIND = { trim: 0, paint: 1, inside: 2, brake: 3, lamp: 4, still: 7 };
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const hex = (h) => [16, 8, 0].map((s) => lin(((h >> s) & 255) / 255));

/** Average colour of a texture around a point, linear. Lettering drowns in it. */
async function sampler(texture) {
  if (!texture) return null;
  const { data, info } = await sharp(texture.getImage()).removeAlpha().resize(64, 64, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  return (u, v) => {
    const x = Math.floor((((u % 1) + 1) % 1) * 64) % 64, y = Math.floor((((v % 1) + 1) % 1) * 64) % 64;
    return [0, 1, 2].map((k) => lin(data[(y * info.width + x) * info.channels + k] / 255));
  };
}

/** All triangles of the file in car space, sorted into parts by material. */
async function read(file) {
  const doc = await io.read(file);
  const jobs = [];
  doc.getRoot().listScenes()[0].traverse((n) => { for (const p of n.getMesh()?.listPrimitives() ?? []) jobs.push([n, p]); });
  const out = [];
  for (const [n, p] of jobs) {
    const M = n.getWorldMatrix();
    const mat = p.getMaterial();
    const pick = await sampler(mat.getBaseColorTexture());
    const info = mat.getBaseColorTextureInfo();
    const move = info?.getExtension('KHR_texture_transform');
    const [ox, oy] = move?.getOffset() ?? [0, 0], [sx, sy] = move?.getScale() ?? [1, 1];
    const a = p.getAttribute('POSITION'), b = p.getAttribute('NORMAL'), t = p.getAttribute(`TEXCOORD_${info?.getTexCoord() ?? 0}`);
    const el = [];
    const corners = Array.from({ length: a.getCount() }, (_, i) => {
      a.getElement(i, el);
      const at = [0, 1, 2].map((k) => M[k] * el[0] + M[4 + k] * el[1] + M[8 + k] * el[2] + M[12 + k]);
      b.getElement(i, el);
      const nn = [0, 1, 2].map((k) => M[k] * el[0] + M[4 + k] * el[1] + M[8 + k] * el[2]);
      const l = Math.hypot(...nn) || 1;
      let c = mat.getBaseColorFactor().slice(0, 3);
      if (pick && t) { t.getElement(i, el); const s = pick(el[0] * sx + ox, el[1] * sy + oy); c = c.map((v, k) => v * s[k]); }
      return { p: at, n: nn.map((v) => v / l), c };
    });
    const ix = p.getIndices().getArray();
    const tris = [];
    for (let i = 0; i < ix.length; i += 3) tris.push([corners[ix[i]], corners[ix[i + 1]], corners[ix[i + 2]]]);
    out.push({ node: n.getName(), mat: mat.getName(), tris });
  }
  return out;
}

const centre = (tri) => [0, 1, 2].map((k) => (tri[0].p[k] + tri[1].p[k] + tri[2].p[k]) / 3);
const box = (tris) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const t of tris) for (const c of t) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], c.p[k]); hi[k] = Math.max(hi[k], c.p[k]); } return { lo, hi, mid: lo.map((v, k) => (v + hi[k]) / 2) }; };

/** Loose pieces of a heap of triangles. */
function pieces(tris) {
  const id = new Map(), parent = [];
  const at = (c) => { const k = c.p.map((v) => v.toFixed(4)).join(); if (!id.has(k)) { id.set(k, parent.length); parent.push(parent.length); } return id.get(k); };
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const own = tris.map((t) => { const [a, b, c] = t.map(at); parent[find(b)] = find(a); parent[find(c)] = find(a); return a; });
  const by = new Map();
  tris.forEach((t, i) => { const k = find(own[i]); (by.get(k) ?? by.set(k, []).get(k)).push(t); });
  return [...by.values()];
}

/** Gives triangles their look. `look(tri, corner)` returns colour, roughness, metalness and kind. */
const dress = (tris, look) => tris.map((t) => { const m = centre(t); return t.map((c) => { const f = typeof look === 'function' ? look(m, c, t) : look; return { p: c.p, n: c.n, c: f.c, s: [f.r, f.m ?? 0, (KIND[f.kind ?? 'trim']) / 8] }; }); });
const F = (c, r, m = 0, kind = 'trim') => ({ c: typeof c === 'number' ? hex(c) : c, r, m, kind });

/** Indexed mesh with at most `target` triangles; `outer` keeps the open edges in place. */
function mesh(tris, target, { outer = false, sloppy = true } = {}) {
  const key = new Map(), v = [], idx = [];
  for (const t of tris) for (const c of t) {
    const k = [...c.p.map((x) => x.toFixed(4)), ...c.n.map((x) => x.toFixed(2)), ...c.c.map((x) => x.toFixed(3)), ...c.s.map((x) => x.toFixed(3))].join();
    if (!key.has(k)) { key.set(k, v.length); v.push(c); }
    idx.push(key.get(k));
  }
  let index = new Uint32Array(idx);
  const pos = new Float32Array(v.flatMap((c) => c.p));
  if (target * 3 < index.length) {
    const want = Math.round(target) * 3;
    const attr = new Float32Array(v.flatMap((c) => [...c.n, ...c.s]));
    let [out] = MeshoptSimplifier.simplifyWithAttributes(index, pos, 3, attr, 6, [0.5, 0.5, 0.5, 0.3, 0.3, 2], null, want, 1, outer ? ['LockBorder'] : ['Prune']);
    if (out.length > want * 1.35 || out.length < want * 0.4) [out] = MeshoptSimplifier.simplify(index, pos, 3, want, 1, out.length < want * 0.4 ? [] : ['Prune']);
    if (sloppy && out.length > want * 1.6) [out] = MeshoptSimplifier.simplifySloppy(index, pos, 3, null, want, 1);
    index = out;
  }
  return { v, index };
}

/** Joins meshes into one glTF node and drops corners nobody uses. */
function node(doc, name, list) {
  const v = [], idx = [];
  for (const m of list) { const map = new Map(); for (const i of m.index) { if (!map.has(i)) { map.set(i, v.length); v.push(m.v[i]); } idx.push(map.get(i)); } }
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const acc = (type, data) => doc.createAccessor().setType(type).setArray(data).setBuffer(buffer);
  const p = doc.createPrimitive().setIndices(acc('SCALAR', new Uint32Array(idx)))
    .setAttribute('POSITION', acc('VEC3', new Float32Array(v.flatMap((c) => c.p)))).setAttribute('NORMAL', acc('VEC3', new Float32Array(v.flatMap((c) => c.n))))
    .setAttribute('COLOR_0', acc('VEC3', new Float32Array(v.flatMap((c) => c.c.map((x) => Math.sqrt(Math.max(0, Math.min(1, x)))))))).setAttribute('_SURF', acc('VEC3', new Float32Array(v.flatMap((c) => c.s))));
  const n = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(p));
  doc.getRoot().listScenes()[0].addChild(n);
  console.log(`  ${name}: ${idx.length / 3} triangles`);
  return n;
}

/**
 * Lamps by the colour of their glass: red ones glow under braking, clear ones
 * in front shine with a bright middle, the rest is coloured glass.
 */
function lenses(tris) {
  return pieces(tris).flatMap((piece) => {
    const b = box(piece);
    const half = Math.max(b.hi[0] - b.lo[0], b.hi[1] - b.lo[1]) / 2;
    return dress(piece, (m, c, t) => {
      const [r, g, bl] = [0, 1, 2].map((k) => (t[0].c[k] + t[1].c[k] + t[2].c[k]) / 3);
      const top = Math.max(r, g, bl, 0.02);
      if (g / top > 0.75) {
        if (m[2] < 0) return F(0x9a9a98, 0.12);
        const d = Math.min(1, Math.hypot(c.p[0] - b.mid[0], c.p[1] - b.mid[1]) / half);
        const glow = 0.1 + 0.9 * (1 - d) ** 1.6;
        return F([glow, 0.87 * glow, 0.64 * glow], 0.1, 0, 'lamp');
      }
      if (g / top > 0.12 || m[2] > 0) return F(0xb04a08, 0.12);
      return F([0.42, 0.012, 0.008], 0.12, 0, 'brake');
    });
  });
}

/** Colour of a trim texture without its odd bits, light enough to read as a surface. */
const calm = (c, lift = 1, floor = 0.006) => { const l = Math.min(0.2, (c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1) * lift); return [0, 1, 2].map((k) => Math.max(floor, l * 0.75 + Math.min(c[k], 0.2) * 0.25)); };

/** Direction of the wheel axis: the way in which a tyre is thinnest. */
function axis(tris, mid) {
  let best = null;
  for (let a = -45; a <= 45; a += 0.1) {
    const [s, c] = [Math.sin(a / 57.2958), Math.cos(a / 57.2958)];
    let lo = 1e9, hi = -1e9;
    for (const t of tris) for (const q of t) { const x = (q.p[0] - mid[0]) * c - (q.p[2] - mid[2]) * s; lo = Math.min(lo, x); hi = Math.max(hi, x); }
    if (!best || hi - lo < best.w) best = { a, w: hi - lo };
  }
  return best;
}
/** Wheel in its own space: axis along x, outside towards +x, straight ahead. */
const setUp = (tris, mid, turn) => { const [s, c] = [Math.sin(turn / 57.2958), Math.cos(turn / 57.2958)]; const r = ([x, y, z]) => [x * c - z * s, y, x * s + z * c]; return tris.map((t) => t.map((q) => ({ ...q, p: r([q.p[0] - mid[0], q.p[1] - mid[1], q.p[2] - mid[2]]), n: r(q.n) }))); };

/** Takes the steering wheel out of the trim: it has to turn. Returns its place in the car. */
function steering(tris, area) {
  const inside = (t) => t.every((c) => c.p.every((v, k) => v > area[0][k] && v < area[1][k]));
  const wheel = [], rest = [];
  for (const p of pieces(tris)) (p.every(inside) && p.length > 40 ? wheel : rest).push(...p);
  const b = box(wheel);
  console.log('  steering wheel', wheel.length, 'triangles at', b.mid.map((v) => v.toFixed(3)).join(' '), 'tilt', (Math.atan2(b.hi[2] - b.lo[2], b.hi[1] - b.lo[1]) * 57.3).toFixed(0), '°');
  return { rest, at: b.mid, size: b.hi[0] - b.lo[0] };
}

async function write(doc, name) {
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizeColor: 12, quantizeGeneric: 12, quantizePosition: 15 }));
  const to = `${ROOT}public/assets/cars/${name}.glb`;
  await io.write(to, doc);
  console.log(`  ${(fs.statSync(to).size / 1e6).toFixed(2)} MB`);
}

/** `parts`: name → triangles; `budget`: name → triangles per level. */
function levels(doc, parts, budget, glass) {
  [0, 1, 2].forEach((k) => {
    const list = Object.entries(parts).filter(([n]) => budget[n][k] > 0).map(([n, tris]) => mesh(tris, budget[n][k], { outer: k === 0 && n === 'paint', sloppy: k > 0 }));
    // Far away the windows are part of the body: nobody sees through them.
    if (k === 2) list.push(mesh(dress(glass, F(0x070a0b, 0.05)), 160));
    node(doc, k ? `body_l${k}` : 'body', list);
  });
  node(doc, 'glass', [mesh(dress(glass, F(0x070a0b, 0.05)), 900)]);
  node(doc, 'glass_l1', [mesh(dress(glass, F(0x070a0b, 0.05)), 260)]);
}

function wheels(doc, name, parts) {
  const share = { rim: [3400, 340, 60], disc: [500, 0, 0], caliper: [420, 0, 0], fan: [1500, 200, 40] };
  [0, 1, 2].forEach((k) => node(doc, `${name}${k ? `_l${k}` : ''}`, Object.entries(parts).filter(([n]) => share[n][k]).map(([n, t]) => mesh(t, share[n][k]))));
}

const start = () => { const doc = new Document(); doc.createBuffer(); doc.createScene(); return doc; };
const report = (what, b) => console.log(`  ${what}: ${b.lo.map((v) => v.toFixed(3)).join(' ')} .. ${b.hi.map((v) => v.toFixed(3)).join(' ')} centre ${b.mid.map((v) => v.toFixed(3)).join(' ')}`);

const cars = {
  // "Lancia Delta" by TARANTULA, CC BY 4.0
  async delta() {
    const all = await read(`${ROOT}assets/raw/car-delta/scene.gltf`);
    const of = (re) => all.filter((o) => re.test(o.mat) && !/^(rim|Tire)/.test(o.node)).flatMap((o) => o.tris);
    // Left out: Logo, Shield_2, Red_Suns, Legend, Legion, Number (badges, stickers, plate), Cube (dice), the second lens layer.
    const cabin = ([x, y, z]) => Math.abs(x) < 0.7 - 0.42 * Math.max(0, y - 0.85) - 0.05 && y > 0.3 && y < 1.24 && z > -1.2 && z < 0.86 - 1.45 * Math.max(0, y - 0.86) - 0.06;
    const { rest, at, size } = steering(of(/^Black$/), [[0.12, 0.6, 0.36], [0.54, 1, 0.66]]);
    const paint = dress(of(/^Paint$/), (m, c, t) => (t.reduce((a, q) => a + q.c[1], 0) / 3 < 0.2 ? F(0x0c0d0e, 0.6) : F(0xffffff, 0.42, 0, 'paint')));
    const trim = dress(of(/^detail_1$|^Alpha_mask$/), (m, c) => (cabin(m) ? F(calm(c.c, 2.2, 0.022), 0.9, 0, 'inside') : F(calm(c.c, 1.2), 0.62)));
    const black = dress(rest, (m) => (cabin(m) ? F(0x26282a, 0.92, 0, 'inside') : F(0x0a0b0b, 0.8)));
    const chrome = dress(of(/^Chrome_Detail$/).filter((t) => !(centre(t)[1] > 0.98 && centre(t)[2] < -1.1)), (m) => (m[1] < 0.62 && m[2] < -1.5 && Math.abs(m[0]) < 0.62 ? F(0x5a5450, 0.42, 0.9) : F(0x9a9da0, 0.16, 1)));
    const doc = start();
    levels(doc, { paint, trim, black, chrome, lens: lenses(of(/^(Light|Light_Rear)$/)) }, { paint: [21000, 6200, 1250], trim: [17000, 3600, 420], black: [4200, 900, 260], chrome: [2600, 500, 0], lens: [1700, 420, 110] }, of(/^glass$/));
    const wheel = (tyre, rim, fan) => {
      const tris = all.find((o) => o.node === tyre).tris;
      const b = box(tris);
      report(tyre, b);
      const rims = all.filter((o) => rim.test(o.node)).flatMap((o) => o.tris).filter((t) => centre(t)[0] > 0);
      const parts = { rim: setUp(dress(rims, F(0xd9d4c8, 0.42, 0.25)), b.mid, 0) };
      if (fan) parts.fan = setUp(dress(all.filter((o) => fan.test(o.node)).flatMap((o) => o.tris), F(0xcdc8bc, 0.4, 0.3)), b.mid, 0);
      return parts;
    };
    // The rear rims are one mesh in the file; only the left half is kept, the game sets it up on both sides.
    wheels(doc, 'wheel_front', wheel('Tire_Low_Tire_0', /^rim F_(Rim|Black)/, /^rim 2_/));
    wheels(doc, 'wheel_rear', wheel('Tire_Low.001_Tire_0', /^rim F\.001_/));
    console.log('  steering at', at.map((v) => v.toFixed(3)), size.toFixed(3));
    await write(doc, 'delta');
  },
  // "BMW M3 E30" by Martin Trafas, CC BY 4.0
  async e30() {
    const all = await read(`${ROOT}assets/raw/car-e30.glb`);
    const of = (re) => all.filter((o) => re.test(o.mat)).flatMap((o) => o.tris);
    const cabin = ([x, y, z]) => Math.abs(x) < 0.68 - 0.42 * Math.max(0, y - 0.85) - 0.05 && y > 0.3 && y < 1.25 && z > -1.3 && z < 0.88 - 1.4 * Math.max(0, y - 0.86) - 0.06;
    const { rest, at, size } = steering(of(/_BLACKOUT$/), [[0.1, 0.62, 0.17], [0.53, 1.02, 0.47]]);
    // Left out: EMBLEMS and Logo_Plane.
    const paint = dress(of(/_PAINT$/), F(0xffffff, 0.42, 0, 'paint'));
    const trim = dress(of(/_PLASTIC$/), (m) => (cabin(m) ? F(0x2c2e31, 0.9, 0, 'inside') : F(0x0c0d0e, 0.45)));
    const black = dress(rest, (m) => (cabin(m) ? F(0x26282a, 0.92, 0, 'inside') : F(0x070808, 0.9)));
    const chrome = dress(of(/_CHROME$|_REFLECTOR$|_SIDE_MIRROR$/), (m) => (m[1] < 0.3 ? F(0x5a5450, 0.42, 0.9) : F(0x9a9da0, 0.16, 1)));
    const doc = start();
    levels(doc, { paint, trim, black, chrome, lens: lenses(of(/_LENS$/)) }, { paint: [22000, 6600, 1300], trim: [13500, 3000, 380], black: [2500, 700, 260], chrome: [3400, 500, 0], lens: [1500, 420, 110] }, of(/_WINDOWS$/));
    const wheel = (first) => {
      const i = all.findIndex((o) => o.node === first);
      const [rim, tyre, disc, caliper] = [0, 1, 2, 3].map((k) => all[i + k].tris);
      const b = box(tyre);
      const turn = axis(tyre, b.mid);
      console.log(`  ${first}: turned by ${turn.a.toFixed(1)}°, tyre ${turn.w.toFixed(3)} m wide`);
      report(first, b);
      const put = (tris, look) => setUp(dress(tris, look), b.mid, turn.a);
      return { rim: put(rim, F(0xb9bcbf, 0.34, 0.6)), disc: put(disc, F(0x77716a, 0.45, 0.9)), caliper: put(caliper, F(0xb02010, 0.45, 0.2, 'still')) };
    };
    wheels(doc, 'wheel_front', wheel('Object_15'));
    wheels(doc, 'wheel_rear', wheel('Object_35'));
    console.log('  steering at', at.map((v) => v.toFixed(3)), size.toFixed(3));
    await write(doc, 'e30');
  },
};
for (const c of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(cars)) { console.log(c); await cars[c](); }
