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

function reduce(mesh, target, { error = 0.02 } = {}) {
  const have = triangles(mesh);
  if (have <= target) return;
  for (const p of mesh.listPrimitives()) {
    weldPrimitive(p, {});
    simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: target / have, error });
  }
}

/**
 * Adds coarser copies of every mesh under `parent` as nodes "<name>_l1", "_l2".
 * Small loose parts may disappear, that is what a level for the distance is for.
 */
function addLods(doc, parent, levels) {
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
      parent.addChild(doc.createNode(`${n.getName()}_l${k + 1}`).setMesh(mesh));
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
