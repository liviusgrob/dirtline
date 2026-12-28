// Cleans, merges and reduces the raw glTF files into the GLBs of the game
// (Meshopt compression, KTX2 textures).
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { compactPrimitive, dedup, meshopt, prune, simplifyPrimitive, transformMesh, unpartition, weldPrimitive } from '@gltf-transform/functions';
import { ktx2 } from 'ktx2-encoder/gltf-transform';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const ROOT = new URL('..', import.meta.url).pathname;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

const triangles = (mesh) => mesh.listPrimitives().reduce((a, p) => a + p.getIndices().getCount() / 3, 0);
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function reduce(mesh, target, { outer = false, error = outer ? 0.0025 : 0.02 } = {}) {
  const have = triangles(mesh);
  if (have <= target) return;
  for (const p of mesh.listPrimitives()) {
    weldPrimitive(p, {});
    simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: target / have, error, lockBorder: outer });
  }
}

/**
 * Adds coarser copies of every mesh under `parent` as nodes "<name>_l1", "_l2".
 * Small loose parts may disappear, that is what a level for the distance is for.
 */
function addLods(doc, parent, levels, attach = parent) {
  for (const n of [...parent.listChildren()]) {
    if (!n.getMesh() || /_l\d$/.test(n.getName())) continue;
    levels.forEach((pick, k) => {
      const target = typeof pick === 'function' ? pick(n.getName(), triangles(n.getMesh())) : pick;
      if (!target) return;
      const mesh = doc.createMesh(n.getMesh().getName());
      for (const p of n.getMesh().listPrimitives()) {
        const q = p.clone();
        for (const s of q.listSemantics()) q.setAttribute(s, q.getAttribute(s).clone());
        q.setIndices(q.getIndices().clone());
        weldPrimitive(q, {});
        const pos = new Float32Array(q.getAttribute('POSITION').getArray());
        const idx = new Uint32Array(q.getIndices().getArray());
        const want = Math.min(idx.length, Math.round(target) * 3);
        let [out] = MeshoptSimplifier.simplify(idx, pos, 3, want, 1, ['Prune']);
        if (out.length < want * 0.4) [out] = MeshoptSimplifier.simplify(idx, pos, 3, want, 1); // pruning went too far
        if (out.length === 0 || out.length > want * 1.5) [out] = MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, want, 1);
        if (out.length === 0) throw new Error(`nothing left of ${n.getName()}`);
        q.setIndices(doc.createAccessor().setType('SCALAR').setArray(out).setBuffer(doc.getRoot().listBuffers()[0]));
        compactPrimitive(q);
        mesh.addPrimitive(q);
      }
      attach[k] ? attach[k].addChild(doc.createNode(n.getName()).setMesh(mesh)) : attach.addChild(doc.createNode(`${n.getName()}_l${k + 1}`).setMesh(mesh));
    });
  }
}

async function write(doc, name, { textureSize = 1024 } = {}) {
  for (const t of doc.getRoot().listTextures()) {
    const img = sharp(t.getImage());
    const m = await img.metadata();
    const k = Math.min(1, textureSize / Math.max(m.width, m.height));
    const w = Math.round((m.width * k) / 4) * 4, h = Math.round((m.height * k) / 4) * 4;
    t.setImage(await img.resize(w, h).png().toBuffer()).setMimeType('image/png');
  }
  const silent = console.log;
  console.log = () => {};
  await doc.transform(
    prune({ keepLeaves: true }), dedup(),
    ktx2({ isUASTC: false, qualityLevel: 200, compressionLevel: 2, enableDebug: false, generateMipmap: true, imageDecoder: async (b) => { const { data, info } = await sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data: new Uint8Array(data), width: info.width, height: info.height }; } }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }), unpartition(),
  );
  console.log = silent;
  const to = `${ROOT}public/assets/${name}.glb`;
  fs.mkdirSync(to.replace(/\/[^/]*$/, ''), { recursive: true });
  await io.write(to, doc);
  const total = doc.getRoot().listMeshes().reduce((a, m) => a + triangles(m), 0);
  console.log(name, total, 'triangles', (fs.statSync(to).size / 1e6).toFixed(2), 'MB');
}

// ---- Interim car. Source: "Car Concept", CC BY 4.0, see src/credits.ts.
async function car() {
  const src = process.env.CAR_CONCEPT ?? '/home/user/khronosgroup/gltf-sample-assets/Models/CarConcept/glTF/CarConcept.gltf';
  const doc = await io.read(src);
  const root = doc.getRoot();
  const scene = root.listScenes()[0];
  // Drop the material variants: the game paints the car itself.
  for (const e of root.listExtensionsUsed()) if (e.extensionName === 'KHR_materials_variants' || e.extensionName === 'KHR_materials_iridescence') e.dispose();

  // Trademarks are not covered by the licence, and wiper springs cost 24k triangles nobody sees.
  const drop = /License|SteeringEmblem|WindshieldWipers|SteeringHandle|Axles|InteriorFloormats|InteriorDoor[LR]06/;
  const limits = [
    [/WheelFrontLRim/, 3600], [/BrakePad/, 400], /* outer skin: keep the edges, or gaps open */ [/BodyRearPanelsColor1|BodyPanelsColor2|BodyHood$/, 8600, true], [/BodyPillars/, 4600, true], [/BodyWindshieldGasket|Gasket|Taillights/, 300],
    [/InteriorSeats/, 700], [/BodyHoodInterior01|InteriorMid|InteriorRearPanels|InteriorCage|InteriorPillar/, 900], [/BodyRearwindow|BodyWindshield$|BodyDoor.Window$/, 900],
    [/BodyHoodTopgrill/, 1400], [/InteriorSteeringBase|InteriorSteeringCylinder/, 500], [/InteriorDoor.01/, 700],
  ];
  const groups = { body: null, wheel: null, caliper: null, steering: null };
  for (const k of Object.keys(groups)) groups[k] = doc.createNode(k);
  let steerMatrix = null;

  const walk = (node, parent, group) => {
    const world = mul(parent, node.getMatrix());
    const name = node.getName();
    if (/^Wheel(FrontR|RearL|RearR)$/.test(name) || drop.test(name)) return;
    let g = group;
    let base = world;
    if (name === 'WheelFrontL') { g = 'wheel'; /* without the steering angle it was posed with */ base = [...parent]; base[12] = 0; base[13] = 0; base[14] = 0; }
    if (name === 'InteriorSteeringCylinder') { g = 'steering'; steerMatrix = world; base = IDENTITY; }
    const mesh = node.getMesh();
    if (mesh) {
      const copy = mesh.clone();
      copy.listPrimitives().forEach((p) => { copy.removePrimitive(p); const q = p.clone(); for (const s of q.listSemantics()) q.setAttribute(s, q.getAttribute(s).clone()); q.setIndices(q.getIndices().clone()); copy.addPrimitive(q); });
      transformMesh(copy, base);
      for (const [re, n, outer] of limits) if (re.test(name)) reduce(copy, n, { outer });
      const target = /BrakePad/.test(name) ? 'caliper' : g;
      const m = doc.createNode(name).setMesh(copy);
      groups[target].addChild(m);
    }
    for (const c of node.listChildren()) walk(c, base, g);
  };
  for (const n of scene.listChildren()) walk(n, IDENTITY, 'body');
  for (const n of [...scene.listChildren()]) { scene.removeChild(n); }
  // One glTF node per part and material keeps the draw calls low.
  for (const g of Object.values(groups)) scene.addChild(g);
  groups.steering.setMatrix(steerMatrix);

  for (const m of root.listMaterials()) {
    // The Khronos logo sits on rims, brakes, plates and trim, two more on the tyre wall.
    if (m.getEmissiveTexture()?.getURI().includes('Khronos')) m.setEmissiveTexture(null).setEmissiveFactor([0, 0, 0]);
    if (m.getName() === 'Tireside') m.setBaseColorTexture(null).setBaseColorFactor([0.013, 0.013, 0.013, 1]);
    if (!m.getName()) m.setName('Black');
    if (/Paint/.test(m.getName())) { m.setNormalTexture(null); m.setOcclusionTexture(null); }
    m.setExtension('KHR_materials_transmission', null);
  }
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) for (const s of p.listSemantics()) if (/TANGENT|TEXCOORD_[2-9]|COLOR/.test(s)) p.setAttribute(s, null);
  for (const g of Object.values(groups)) mergeByMaterial(doc, g);
  // Levels of detail: 1 = other cars nearby, 2 = far away and shadows.
  const bodies = [doc.createNode('body_l1'), doc.createNode('body_l2')];
  const wheels = [doc.createNode('wheel_l1'), doc.createNode('wheel_l2')];
  for (const n of [...bodies, ...wheels]) scene.addChild(n);
  const share = { 'Paint 1 Carmine': [7600, 1150], 'Paint 2 Carmine': [2500, 420], Black: [1500, 260], Glass: [700, 170], Mechanical: [250, 0], 'Interior 1': [420, 0], 'Interior 3 Carmine': [300, 0], 'Panel Sides': [200, 0], Mirror: [120, 0], Brakelight: [90, 40], Headlight: [90, 40], Rim1: [330, 60], Rim2: [70, 0], Disc: [60, 24] };
  const level = (k) => (name) => share[name.replace(/^[a-z]+_/, '')]?.[k] ?? 0;
  addLods(doc, groups.body, [level(0), level(1)], bodies);
  addLods(doc, groups.wheel, [level(0), level(1)], wheels);
  for (const g of [...bodies, ...wheels]) console.log(g.getName(), g.listChildren().reduce((a, n) => a + triangles(n.getMesh()), 0));
  const names = root.listTextures().map((t) => t.getURI());
  await doc.transform(prune({ keepLeaves: true }));
  console.log('textures dropped:', names.filter((n) => !root.listTextures().some((t) => t.getURI() === n)).join(', '));
  if (root.listTextures().some((t) => /Khronos|Tireside_C/.test(t.getURI()))) throw new Error('logo texture still in use');
  for (const g of Object.values(groups)) console.log(g.getName(), g.listChildren().map((n) => `${n.getName()}:${triangles(n.getMesh())}`).join(' '));
  await write(doc, 'cars/concept');
}

function mergeByMaterial(doc, group) {
  const by = new Map();
  for (const n of group.listChildren()) for (const p of n.getMesh().listPrimitives()) {
    const key = p.getMaterial().getName() || 'Black';
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(p);
  }
  for (const n of [...group.listChildren()]) n.dispose();
  const buffer = doc.getRoot().listBuffers()[0];
  for (const [name, prims] of by) {
    const semantics = prims[0].listSemantics().filter((s) => prims.every((p) => p.getAttribute(s)));
    const out = doc.createPrimitive().setMaterial(prims[0].getMaterial());
    for (const s of semantics) {
      const size = prims[0].getAttribute(s).getElementSize();
      const total = prims.reduce((a, p) => a + p.getAttribute(s).getCount(), 0);
      const arr = new Float32Array(total * size);
      let o = 0;
      const el = [];
      for (const p of prims) { const a = p.getAttribute(s); for (let i = 0; i < a.getCount(); i++) { a.getElement(i, el); for (let k = 0; k < size; k++) arr[o++] = el[k]; } }
      out.setAttribute(s, doc.createAccessor().setType(prims[0].getAttribute(s).getType()).setArray(arr).setBuffer(buffer));
    }
    const idx = new Uint32Array(prims.reduce((a, p) => a + p.getIndices().getCount(), 0));
    let o = 0, base = 0;
    for (const p of prims) { const a = p.getIndices(); for (let i = 0; i < a.getCount(); i++) idx[o++] = a.getScalar(i) + base; base += p.getAttribute('POSITION').getCount(); }
    out.setIndices(doc.createAccessor().setType('SCALAR').setArray(idx).setBuffer(buffer));
    weldPrimitive(out, {});
    group.addChild(doc.createNode(`${group.getName()}_${name}`).setMesh(doc.createMesh(name).addPrimitive(out)));
  }
}

// ---- Poly Haven props: pick parts, centre them, reduce them.
async function props(id, out, parts, opts = {}) {
  const doc = await io.read(`${ROOT}.cache/raw/models/${id}/${id}.gltf`);
  const root = doc.getRoot();
  const scene = root.listScenes()[0];
  for (const n of [...scene.listChildren()]) {
    const limit = parts[n.getName()] ?? parts['*'];
    if (!limit) { n.dispose(); continue; }
    transformMesh(n.getMesh(), [...n.getMatrix().slice(0, 12), 0, 0, 0, 1]);
    n.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
    reduce(n.getMesh(), limit, { error: opts.error ?? 0.05 });
  }
  if (opts.lods) addLods(doc, scene, opts.lods);
  if (opts.alpha) {
    const m = root.listMaterials()[0];
    const t = m.getBaseColorTexture();
    const { width, height } = await sharp(t.getImage()).metadata();
    const a = await sharp(`${ROOT}.cache/raw/models/${id}/alpha.png`).resize(width, height).toColourspace('b-w').raw().toBuffer();
    t.setImage(await sharp(opts.diffuse ?? t.getImage()).removeAlpha().joinChannel(a, { raw: { width, height, channels: 1 } }).png().toBuffer()).setMimeType('image/png');
    m.setAlphaMode('MASK').setAlphaCutoff(0.4).setDoubleSided(true);
  }
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) p.setAttribute('TANGENT', null);
  await write(doc, out, opts);
}

const jobs = {
  car,
  props: async () => {
    await props('old_tyre', 'props/tyre', { '*': 520 }, { textureSize: 512, error: 0.03, lods: [150] });
    await props('concrete_road_barrier', 'props/barrier', { '*': 2600 }, { textureSize: 1024, error: 0.02, lods: [420, 70] });
    await props('rock_moss_set_01', 'props/rocks', { '*': 700 }, { textureSize: 1024, lods: [130] });
    await props('namaqualand_stones_01', 'props/stones', { '*': 70 }, { textureSize: 512, error: 0.2, lods: [18] });
    await props('shrub_03', 'plants/shrub', { '*': 900 }, { textureSize: 512, alpha: true, error: 0.2, lods: [300, 90] });
    await props('grass_medium_02', 'plants/dry_grass', { '*': 420 }, { textureSize: 512, alpha: true, error: 0.3, lods: [130, 40], diffuse: `${ROOT}.cache/raw/models/grass_medium_02/dry_diff.jpg` });
  },
};
for (const j of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(jobs)) await jobs[j]();
