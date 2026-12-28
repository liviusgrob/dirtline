// Turns the pines and birches of LOLIPOP (assets/raw, CC BY 4.0) into one GLB
// with three levels per tree and the layers of one array texture:
//   0 pine bark, 1 pine twigs, 2 birch bark, 3 birch twigs, 4 and 5 pictures of
//   the whole trees from two sides, for the distance.
// The checker plate and the size reference of the pines are left out.
//   node tools/build-trees.mjs && node tools/build-textures.mjs trees
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const ROOT = new URL('..', import.meta.url).pathname;
const CACHE = `${ROOT}.cache/trees/`;
fs.mkdirSync(CACHE, { recursive: true });
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const SIZE = 1024;

/** Order = `kind` of a tree in the game. Mesh names per level: pictures, near, middle. */
const TREES = [
  ...['big_1', 'big_2', 'big_3', 'medium_1', 'medium_3', 'small_1'].map((n) => ({ file: 'trees-pine', full: `Pine_${n}_LOD0`, near: `Pine_${n}_LOD1`, middle: `Pine_${n}_LOD2`, layer: 0, keep: 0.6 })),
  ...['Birch', 'Birch_2'].map((n) => ({ file: 'trees-birch', full: n, near: `${n}_LOD2`, middle: `${n}_LOD2`, layer: 2, keep: 0.36 })),
];

const files = {};
for (const f of ['trees-pine', 'trees-birch']) files[f] = await io.read(`${ROOT}assets/raw/${f}/scene.gltf`);

/** Triangles of one tree, standing on the origin, as loose pieces of bark or twig. */
function read(tree, name) {
  const doc = files[tree.file];
  const re = new RegExp(`^${name}_(Bark_Mat|Clusters_Mat|Birch_bark|Birch_Atlas)_0$`);
  const parts = [];
  doc.getRoot().listScenes()[0].traverse((n) => {
    if (!n.getMesh() || !re.test(n.getName())) return;
    for (const p of n.getMesh().listPrimitives()) {
      const M = n.getWorldMatrix(), el = [];
      const [a, b, t] = ['POSITION', 'NORMAL', 'TEXCOORD_0'].map((s) => p.getAttribute(s));
      const move = p.getMaterial().getBaseColorTextureInfo().getExtension('KHR_texture_transform');
      const [ox, oy] = move?.getOffset() ?? [0, 0], [sx, sy] = move?.getScale() ?? [1, 1];
      const v = Array.from({ length: a.getCount() }, (_, i) => {
        a.getElement(i, el);
        const at = [0, 1, 2].map((k) => M[k] * el[0] + M[4 + k] * el[1] + M[8 + k] * el[2] + M[12 + k]);
        b.getElement(i, el);
        const nn = [0, 1, 2].map((k) => M[k] * el[0] + M[4 + k] * el[1] + M[8 + k] * el[2]);
        const l = Math.hypot(...nn) || 1;
        t.getElement(i, el);
        return { p: at, n: nn.map((x) => x / l), uv: [el[0] * sx + ox, el[1] * sy + oy] };
      });
      parts.push({ v, idx: [...p.getIndices().getArray()], twigs: /Clusters|Atlas/.test(n.getName()) });
    }
  });
  if (parts.length !== 2) throw new Error(`${name}: ${parts.length} parts`);
  // The foot of the trunk is the lowest ring of corners.
  const all = parts.flatMap((o) => o.v);
  const low = Math.min(...all.map((c) => c.p[1]));
  const foot = all.filter((c) => c.p[1] < low + 0.25);
  const mid = [0, 2].map((k) => foot.reduce((s, c) => s + c.p[k], 0) / foot.length);
  for (const c of all) { c.p[0] -= mid[0]; c.p[2] -= mid[1]; }
  return parts;
}

function pieces({ v, idx }) {
  const parent = v.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const at = new Map();
  v.forEach((c, i) => { const k = c.p.map((x) => x.toFixed(3)).join(); if (at.has(k)) parent[find(i)] = find(at.get(k)); else at.set(k, i); });
  for (let i = 0; i < idx.length; i += 3) { parent[find(idx[i + 1])] = find(idx[i]); parent[find(idx[i + 2])] = find(idx[i]); }
  const by = new Map();
  for (let i = 0; i < idx.length; i += 3) { const k = find(idx[i]); (by.get(k) ?? by.set(k, []).get(k)).push(idx[i], idx[i + 1], idx[i + 2]); }
  return [...by.values()];
}

/** Bark simplified to `bark` triangles; of the twigs only a share, but larger ones. */
function build(tree, name, bark, keep) {
  const out = { v: [], idx: [] };
  const push = (v, idx, look) => { const map = new Map(); for (const i of idx) { if (!map.has(i)) { map.set(i, out.v.length); out.v.push(look(v[i])); } out.idx.push(map.get(i)); } };
  const parts = read(tree, name);
  const twigs = parts.find((p) => p.twigs), wood = parts.find((p) => !p.twigs);
  const crownTop = Math.max(...twigs.v.map((c) => c.p[1]));
  const pos = new Float32Array(wood.v.flatMap((c) => c.p));
  const [short] = MeshoptSimplifier.simplify(new Uint32Array(wood.idx), pos, 3, Math.min(wood.idx.length, bark * 3), 1, ['Prune']);
  const flex = (c) => 0.02 * Math.max(0, c.p[1]) + 0.05 * Math.hypot(c.p[0], c.p[2]);
  push(wood.v, short, (c) => ({ ...c, layer: tree.layer, flex: 0.02 * Math.max(0, c.p[1]), wood: 1 }));
  const cards = pieces(twigs);
  const isFoot = (idx) => idx.length / 3 > 40 && idx.some((i) => twigs.v[i].p[1] < 0.5);
  const feet = cards.filter(isFoot), leaves = cards.filter((c) => !isFoot(c));
  const crownLow = Math.min(...leaves.flat().map((i) => twigs.v[i].p[1]));
  const heart = [0, crownLow + (crownTop - crownLow) * 0.4, 0];
  for (const f of feet) push(twigs.v, f, (c) => ({ ...c, layer: tree.layer + 1, flex: 0, wood: 1 }));
  leaves.forEach((idx, k) => {
    if (((k * 0.61803) % 1) >= keep) return;
    const own = [...new Set(idx)].map((i) => twigs.v[i].p);
    const mid = [0, 1, 2].map((a) => own.reduce((s, p) => s + p[a], 0) / own.length);
    const grow = Math.min(1.5, 1 / Math.sqrt(keep));
    push(twigs.v, idx, (c) => {
      const p = c.p.map((x, a) => mid[a] + (x - mid[a]) * grow);
      // Normals point away from the crown, so the tree is shaded as one volume.
      const n = [p[0] - heart[0], (p[1] - heart[1]) * 0.6, p[2] - heart[2]];
      const l = Math.hypot(...n) || 1;
      const m = [n[0] / l, n[1] / l + 0.35, n[2] / l], q = Math.hypot(...m);
      return { p, n: m.map((x) => x / q), uv: c.uv, layer: tree.layer + 1, flex: flex({ p }), wood: 0 };
    });
  });
  return out;
}

const box = (m) => { const r = Math.max(...m.v.map((c) => Math.max(Math.abs(c.p[0]), Math.abs(c.p[2])))); return { r, h: Math.max(...m.v.map((c) => c.p[1])), low: Math.min(...m.v.map((c) => c.p[1])) }; };

// ---- Textures.
const texture = (file, re) => files[file].getRoot().listTextures().find((t) => re.test(t.getName())).getImage();
/** Fills the clear parts with the colour next to them, so the edges do not turn dark. */
function bleed(data, w, h) {
  const known = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) known[i] = data[i * 4 + 3] > 40 ? 1 : 0;
  let front = [];
  for (let i = 0; i < w * h; i++) if (known[i]) front.push(i);
  while (front.length) {
    const next = [];
    for (const i of front) {
      const x = i % w, y = (i / w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const u = x + dx, v = y + dy, j = v * w + u;
        if (u < 0 || v < 0 || u >= w || v >= h || known[j]) continue;
        known[j] = 1;
        for (let k = 0; k < 3; k++) data[j * 4 + k] = data[i * 4 + k];
        next.push(j);
      }
    }
    front = next;
  }
  return data;
}
async function layer(i, img) {
  const { data } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  await sharp(bleed(data, SIZE, SIZE), { raw: { width: SIZE, height: SIZE, channels: 4 } }).png().toFile(`${CACHE}layer_${i}.png`);
}
await layer(0, sharp(await sharp(texture('trees-pine', /^Bark_Mat_base/)).resize(SIZE, SIZE, { fit: 'fill' }).removeAlpha().png().toBuffer()));
await layer(1, sharp(texture('trees-pine', /^Clusters_Mat_base/)).resize(SIZE, SIZE, { fit: 'fill' }));
await layer(2, sharp(await sharp(texture('trees-birch', /^Birch_bark_base/)).resize(SIZE, SIZE, { fit: 'fill' }).removeAlpha().png().toBuffer()));
await layer(3, sharp(texture('trees-birch', /^Birch_Atlas_base/)).resize(SIZE, SIZE, { fit: 'fill' }));

// ---- Pictures of the full trees, taken in Chrome from the front and the side.
const { chromium } = createRequire(import.meta.url)('playwright');
const [CW, CH] = [256, 512];
const full = TREES.map((t) => build(t, t.full, 1e9, 1));
const three = fs.readFileSync(`${ROOT}node_modules/three/build/three.module.js`, 'utf8'), core = fs.readFileSync(`${ROOT}node_modules/three/build/three.core.js`, 'utf8');
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.route('**/*', (r) => { const u = r.request().url(); return r.fulfill(u.endsWith('three.module.js') ? { contentType: 'text/javascript', body: three } : u.endsWith('three.core.js') ? { contentType: 'text/javascript', body: core } : { contentType: 'text/html', body: '<body></body>' }); });
await page.goto('http://trees.local/');
const maps = [0, 1, 2, 3].map((i) => `data:image/png;base64,${fs.readFileSync(`${CACHE}layer_${i}.png`).toString('base64')}`);
const shots = [];
for (const [i, m] of full.entries()) {
  const b = box(m);
  const cells = await page.evaluate(async ({ m, b, maps, CW, CH }) => {
    const T = await import('http://trees.local/three.module.js');
    const K = 4;
    const r = new T.WebGLRenderer({ alpha: true, antialias: false, preserveDrawingBuffer: true, premultipliedAlpha: false });
    r.setSize(CW * K, CH * K, false);
    r.setClearColor(0, 0);
    const scene = new T.Scene();
    for (const l of new Set(m.v.map((c) => c.layer))) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(m.v.flatMap((c) => c.p), 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(m.v.flatMap((c) => c.uv), 2));
      // The inside of a crown gets less light than its skin.
      g.setAttribute('color', new T.Float32BufferAttribute(m.v.flatMap((c) => { const k = c.wood ? 0.8 : 0.55 + 0.45 * Math.min(1, Math.hypot(c.p[0], c.p[2]) / (b.r * 0.62)); return [k, k, k]; }), 3));
      const idx = [];
      for (let i = 0; i < m.idx.length; i += 3) if (m.v[m.idx[i]].layer === l) idx.push(m.idx[i], m.idx[i + 1], m.idx[i + 2]);
      g.setIndex(idx);
      const t = await new T.TextureLoader().loadAsync(maps[l]);
      t.flipY = false; t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8;
      scene.add(new T.Mesh(g, new T.MeshBasicMaterial({ map: t, alphaTest: 0.35, side: T.DoubleSide, vertexColors: true })));
    }
    const out = [];
    for (const [x, z] of [[0, 1], [1, 0]]) {
      const cam = new T.OrthographicCamera(-b.r, b.r, b.h, b.low, 0.1, 100);
      cam.position.set(x * 50, 0, z * 50);
      cam.lookAt(0, 0, 0);
      r.render(scene, cam);
      out.push(r.domElement.toDataURL('image/png'));
    }
    r.dispose();
    return out;
  }, { m, b, maps, CW, CH });
  for (const c of cells) shots.push(await sharp(Buffer.from(c.split(',')[1], 'base64')).resize(CW, CH, { kernel: 'cubic' }).png().toBuffer());
  console.log(TREES[i].full, m.idx.length / 3, 'triangles,', b.h.toFixed(1), 'm high');
}
await browser.close();
for (const l of [0, 1]) await layer(4 + l, sharp(await sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(shots.slice(l * 8, l * 8 + 8).map((input, i) => ({ input, left: (i % 4) * CW, top: Math.floor(i / 4) * CH }))).png().toBuffer()));

/** Two crossed pictures of tree `i`. */
function cross(i, b) {
  const out = { v: [], idx: [] };
  [[1, 0], [0, -1]].forEach(([x, z], k) => {
    const cell = i * 2 + k, layer = 4 + Math.floor(cell / 8), col = cell % 4, row = Math.floor((cell % 8) / 4);
    const o = out.v.length;
    for (const [s, t] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) {
      const n = [s * x * 0.75, 0.2 + t * 0.55, s * z * 0.75], l = Math.hypot(...n);
      out.v.push({ p: [s * x * b.r, b.low + t * (b.h - b.low), s * z * b.r], n: n.map((q) => q / l), uv: [(col + 0.5 + s * 0.494) / 4, (row + 1 - 0.004 - t * 0.992) / 2], layer, flex: t * 0.02 * b.h, wood: 0 });
    }
    out.idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
  });
  return out;
}

const doc = new Document();
const buffer = doc.createBuffer(), scene = doc.createScene();
const acc = (type, data) => doc.createAccessor().setType(type).setArray(data).setBuffer(buffer);
TREES.forEach((t, i) => {
  const list = [build(t, t.near, t.layer ? 900 : 900, t.layer ? 0.8 : 1), build(t, t.middle, t.layer ? 260 : 260, t.keep), cross(i, box(full[i]))];
  list.forEach((m, k) => {
    const prim = doc.createPrimitive().setIndices(acc('SCALAR', new Uint32Array(m.idx)))
      .setAttribute('POSITION', acc('VEC3', new Float32Array(m.v.flatMap((c) => c.p)))).setAttribute('NORMAL', acc('VEC3', new Float32Array(m.v.flatMap((c) => c.n))))
      // The bark repeats along the trunk, so its coordinates leave 0..1: stored as an own attribute, divided by 32.
      .setAttribute('_TREE', acc('VEC4', new Float32Array(m.v.flatMap((c) => [c.uv[0] / 32, c.uv[1] / 32, (c.layer + (c.wood ? 8 : 0)) / 16, Math.min(1, c.flex)]))));
    scene.addChild(doc.createNode(`tree_${i}_${k}`).setMesh(doc.createMesh(`tree_${i}_${k}`).addPrimitive(prim)));
  });
  console.log(t.full, list.map((m) => m.idx.length / 3).join(' / '), 'triangles');
});
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizeGeneric: 16, quantizePosition: 14 }));
await io.write(`${ROOT}public/assets/plants/trees.glb`, doc);
console.log((fs.statSync(`${ROOT}public/assets/plants/trees.glb`).size / 1e6).toFixed(2), 'MB');
