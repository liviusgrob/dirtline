// Downloads the raw Poly Haven files (all CC0) into .cache/raw. The processed
// results in public/assets are committed, so only a rebuild needs this step.
import fs from 'node:fs';
import path from 'node:path';

const RAW = new URL('../.cache/raw/', import.meta.url).pathname;
const api = async (id) => (await fetch(`https://api.polyhaven.com/files/${id}`)).json();

async function save(url, file) {
  const to = path.join(RAW, file);
  if (fs.existsSync(to)) return;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  fs.writeFileSync(to, Buffer.from(await res.arrayBuffer()));
  console.log(file, (fs.statSync(to).size / 1e6).toFixed(1), 'MB');
}

const GROUND = ['gravelly_sand', 'dry_ground_rocks', 'brown_mud_dry', 'grass_path_2', 'withered_grass', 'sparse_grass', 'asphalt_track'];
const MODELS = [
  ['old_tyre', '1k'], ['concrete_road_barrier', '1k'], ['grass_medium_01', '1k'], ['grass_medium_02', '1k'], ['grass_bermuda_01', '1k'],
  ['shrub_03', '1k'], ['weed_plant_02', '1k'], ['rock_moss_set_01', '1k'], ['namaqualand_stones_01', '1k'],
];

const jobs = [];
for (const id of GROUND) {
  jobs.push(api(id).then(async (f) => {
    await save(f.Diffuse['2k'].jpg.url, `ground/${id}_diff.jpg`);
    await save(f.Displacement['1k'].png.url, `ground/${id}_disp.png`);
    await save(f.nor_gl['1k'].jpg.url, `ground/${id}_nor.jpg`);
    await save(f.Rough['1k'].jpg.url, `ground/${id}_rough.jpg`);
    await save(f.AO['1k'].jpg.url, `ground/${id}_ao.jpg`);
  }));
}
for (const [id, res] of MODELS) {
  jobs.push(api(id).then(async (f) => {
    const g = f.gltf[res].gltf;
    await save(g.url, `models/${id}/${id}.gltf`);
    for (const [name, file] of Object.entries(g.include)) await save(file.url, `models/${id}/${name}`);
    // The JPEG diffuse has no alpha; foliage needs the separate mask.
    if (f.Alpha) await save(f.Alpha[res].png.url, `models/${id}/alpha.png`);
    if (f.dry_diff) await save(f.dry_diff[res].jpg.url, `models/${id}/dry_diff.jpg`);
  }));
}
for (const id of ['fir_tree_01', 'pine_tree_01']) {
  jobs.push(api(id).then(async (f) => {
    for (const m of ['twig_diff', 'twig_nor_gl', 'twig_arm', 'bark_diff', 'bark_nor_gl']) if (f[m]) await save(f[m]['2k'].jpg.url, `trees/${id}_${m}.jpg`);
    if (f.twig_alpha) await save(f.twig_alpha['2k'].png.url, `trees/${id}_twig_alpha.png`);
  }));
}
jobs.push(api('grass_medium_01').then(async (f) => {
  await save(f.Diffuse['2k'].jpg.url, 'grass/diff.jpg');
  await save(f.dry_diff['2k'].jpg.url, 'grass/dry.jpg');
  await save(f.Alpha['2k'].png.url, 'grass/alpha.png');
}));
jobs.push(api('spaichingen_hill').then((f) => save(f.hdri['8k'].hdr.url, 'sky/spaichingen_hill_8k.hdr')));
await Promise.all(jobs);
