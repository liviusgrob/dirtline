// Turns the raw files from fetch-assets into the textures the game loads:
// ground layers and plant atlases as KTX2, the sky as WebP plus a small RGBE map.
import fs from 'node:fs';
import { fork } from 'node:child_process';
import sharp from 'sharp';
import { encodeToKTX2 } from 'ktx2-encoder';

const ROOT = new URL('..', import.meta.url).pathname;
const RAW = `${ROOT}.cache/raw/`;
const OUT = `${ROOT}public/assets/`;

const raw = async (img, channels) => {
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  if (channels && info.channels !== channels) throw new Error(`expected ${channels} channels, got ${info.channels}`);
  return { data, width: info.width, height: info.height };
};

async function ktx(name, img, { color, uastc = false, quality = 210 }) {
  const t = Date.now();
  const { data, width, height } = img;
  const out = await encodeToKTX2(new Uint8Array(1), {
    isUASTC: uastc, generateMipmap: true, qualityLevel: quality, compressionLevel: 2, needSupercompression: uastc,
    enableRDO: uastc, rdoQualityLevel: 1.6, uastcLDRQualityLevel: 1,
    isPerceptual: color, isSetKTX2SRGBTransferFunc: color,
    imageDecoder: async () => ({ data: new Uint8Array(data.buffer, data.byteOffset, data.length), width, height }),
  });
  fs.mkdirSync(`${OUT}${name}`.replace(/\/[^/]*$/, ''), { recursive: true });
  fs.writeFileSync(`${OUT}${name}.ktx2`, out);
  console.log(name, `${width}×${height}`, (out.length / 1e6).toFixed(2), 'MB', ((Date.now() - t) / 1000).toFixed(0), 's');
}

// ---- Ground: RGB colour + height in alpha, and normal xy + roughness + AO.
async function ground(id) {
  const N = 2048;
  const M = 1024;
  const f = `${RAW}ground/${id}`;
  const diff = await raw(sharp(`${f}_diff.jpg`).resize(N, N).removeAlpha(), 3);
  const disp = await raw(sharp(`${f}_disp.png`).normalise().resize(N, N).toColourspace('b-w'), 1);
  // Flatten slow brightness changes inside the tile: they are what the eye
  // recognises when a texture repeats across a field.
  const tiny = await raw(sharp(`${f}_diff.jpg`).resize(24, 24, { fit: 'fill' }).blur(1.6).removeAlpha(), 3);
  const slow = await raw(sharp(tiny.data, { raw: { width: 24, height: 24, channels: 3 } }).resize(N, N, { fit: 'fill', kernel: 'cubic' }), 3);
  const mean = [0, 1, 2].map((c) => { let s = 0; for (let i = c; i < tiny.data.length; i += 3) s += tiny.data[i]; return s / (24 * 24); });
  const a = Buffer.alloc(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    for (let c = 0; c < 3; c++) a[i * 4 + c] = Math.min(255, diff.data[i * 3 + c] * (mean[c] / slow.data[i * 3 + c]) ** 0.75);
    a[i * 4 + 3] = disp.data[i];
  }
  await ktx(`ground/${id}_a`, { data: a, width: N, height: N }, { color: true });
  const nor = await raw(sharp(`${f}_nor.jpg`).resize(M, M).removeAlpha(), 3);
  const rough = await raw(sharp(`${f}_rough.jpg`).resize(M, M).toColourspace('b-w'), 1);
  const ao = await raw(sharp(`${f}_ao.jpg`).resize(M, M).toColourspace('b-w'), 1);
  const b = Buffer.alloc(M * M * 4);
  for (let i = 0; i < M * M; i++) { b[i * 4] = nor.data[i * 3]; b[i * 4 + 1] = nor.data[i * 3 + 1]; b[i * 4 + 2] = rough.data[i]; b[i * 4 + 3] = ao.data[i]; }
  await ktx(`ground/${id}_b`, { data: b, width: M, height: M }, { color: false, uastc: true });
}

// ---- Plants: sprites cut from the CC0 atlases and arranged into cards.
async function sprite(diffuse, alpha, scale, [x0, y0, x1, y1], tone = [1, 1, 1]) {
  const box = { left: Math.round(x0 * scale), top: Math.round(y0 * scale), width: Math.round((x1 - x0) * scale), height: Math.round((y1 - y0) * scale) };
  const c = await raw(sharp(diffuse).extract(box).removeAlpha(), 3);
  const m = await raw(sharp(alpha).toColourspace('b-w').extract(box), 1);
  const out = Buffer.alloc(box.width * box.height * 4);
  for (let i = 0; i < box.width * box.height; i++) {
    for (let k = 0; k < 3; k++) out[i * 4 + k] = Math.min(255, c.data[i * 3 + k] * tone[k]);
    out[i * 4 + 3] = m.data[i];
  }
  return { data: out, width: box.width, height: box.height };
}
/** Drops scraps of neighbouring leaves: keeps the parts that `keep` accepts. */
function clean(s, keep) {
  const { data, width: w, height: h } = s;
  const seen = new Int32Array(w * h);
  const parts = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || data[start * 4 + 3] < 40) continue;
    const id = parts.length + 1;
    const part = { size: 0, top: false, side: false };
    const stack = [start];
    seen[start] = id;
    while (stack.length) {
      const i = stack.pop();
      const x = i % w, y = (i / w) | 0;
      part.size++;
      if (y < 3) part.top = true;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (!seen[j] && data[j * 4 + 3] >= 40) { seen[j] = id; stack.push(j); }
      }
    }
    parts.push(part);
  }
  const biggest = Math.max(...parts.map((p) => p.size));
  for (let i = 0; i < w * h; i++) if (!seen[i] || !keep(parts[seen[i] - 1], biggest)) data[i * 4 + 3] = 0;
  return s;
}
const onlyBiggest = (p, biggest) => p.size === biggest;
const notCutOff = (p) => !p.top;
const image = (s) => sharp(s.data, { raw: { width: s.width, height: s.height, channels: 4 } });

/** Gives transparent pixels the average leaf colour, so mipmaps get no dark rims. */
function bleed(img) {
  const sum = [0, 0, 0];
  let n = 0;
  const { data } = img;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) { for (let c = 0; c < 3; c++) sum[c] += data[i + c]; n++; }
  const mean = sum.map((s) => s / n);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255;
    for (let c = 0; c < 3; c++) data[i + c] = data[i + c] * a + mean[c] * (1 - a);
  }
  return img;
}

function mulberry(a) {
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** One conifer branch: twigs along a stem, short towards the tip. */
async function branch(twigs, { width, height, seed, rows, angle, size, stem }) {
  const rnd = mulberry(seed);
  const layers = [];
  const stemSvg = `<svg width="${width}" height="${height}"><path d="M ${width / 2 - 5} ${height} L ${width / 2 - 1} ${height * 0.12} L ${width / 2 + 1} ${height * 0.12} L ${width / 2 + 5} ${height} Z" fill="${stem}"/></svg>`;
  layers.push({ input: Buffer.from(stemSvg), left: 0, top: 0 });
  const put = async (twig, deg, y, h) => {
    const w = Math.round((h * twig.width) / twig.height);
    const flip = rnd() < 0.5;
    let t = image(twig).resize(w, Math.round(h));
    if (flip) t = t.flop();
    // Rotate around the foot of the twig: pad so that the foot is the centre.
    const H = Math.round(h);
    const side = Math.max(w, 2);
    const padded = await sharp(await t.png().toBuffer()).extend({ top: Math.max(0, side - H), bottom: Math.max(H, side), left: Math.max(0, H - (side >> 1)), right: Math.max(0, H - (side >> 1)), background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
    const rot = await sharp(padded).rotate(deg, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer({ resolveWithObject: true });
    // Crop what leaves the canvas, sharp refuses larger layers.
    let left = Math.round(width / 2 - rot.info.width / 2);
    let top = Math.round(y - rot.info.height / 2);
    const cx = Math.max(0, -left), cy = Math.max(0, -top);
    const cw = Math.min(rot.info.width - cx, width - Math.max(0, left));
    const ch = Math.min(rot.info.height - cy, height - Math.max(0, top));
    if (cw <= 0 || ch <= 0) return;
    layers.push({ input: await sharp(rot.data).extract({ left: cx, top: cy, width: cw, height: ch }).png().toBuffer(), left: Math.max(0, left), top: Math.max(0, top) });
  };
  for (let i = 0; i < rows; i++) {
    const u = i / rows;
    const y = height * (0.9 - 0.72 * u);
    const h = height * size * (1 - 0.55 * u) * (0.85 + 0.3 * rnd());
    for (const s of [-1, 1]) await put(twigs[Math.floor(rnd() * twigs.length)], s * (angle * (1 - 0.35 * u) + (rnd() - 0.5) * 16), y + (rnd() - 0.5) * 20, h);
  }
  await put(twigs[0], 0, height * 0.24, height * 0.22);
  return raw(sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(layers), 4);
}

async function plants() {
  const fir = `${RAW}trees/fir_tree_01_twig`;
  const pine = `${RAW}trees/pine_tree_01_twig`;
  const S = 3.2; // Rectangles were measured in a 640 px preview of the 2K map.
  const firTwigs = await Promise.all([[418, 25, 602, 238], [197, 258, 404, 498], [412, 290, 612, 532], [120, 28, 275, 202]].map((r) => sprite(`${fir}_diff.jpg`, `${fir}_alpha.png`, S, r, [1.25, 1.2, 1.05]).then((t) => clean(t, onlyBiggest))));
  const pineTwigs = await Promise.all([[22, 22, 142, 282]].map((r) => sprite(`${pine}_diff.jpg`, `${pine}_alpha.png`, S, r, [1.15, 1.2, 1.0]).then((t) => clean(t, onlyBiggest))));
  const W = 512, H = 1024;
  const cards = [];
  for (let i = 0; i < 2; i++) cards.push(await branch(firTwigs, { width: W, height: H, seed: 5 + i, rows: 9, angle: 58, size: 0.34, stem: '#3a2c20' }));
  for (let i = 0; i < 2; i++) cards.push(await branch(pineTwigs, { width: W, height: H, seed: 25 + i, rows: 9, angle: 52, size: 0.3, stem: '#5a4030' }));
  const layers = await Promise.all(cards.map(async (c, i) => ({ input: await image(c).png().toBuffer(), left: i * W, top: 0 })));
  const trees = bleed(await raw(sharp({ create: { width: W * 4, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(layers), 4));
  await sharp(trees.data, { raw: { width: trees.width, height: trees.height, channels: 4 } }).png().toFile(`${ROOT}.cache/tree-cards.png`);
  await ktx('plants/tree_cards', trees, { color: true, quality: 220 });

  // Grass tufts: green in the upper row, the dry colour variant below.
  const cut = [[196, 760, 498, 897], [595, 772, 802, 877], [25, 890, 206, 1001], [244, 905, 512, 1007], [588, 880, 812, 1018]];
  const gw = 2048, gh = 1024;
  const tufts = [];
  for (const [row, map] of [[0, 'diff'], [1, 'dry']]) {
    for (let i = 0; i < cut.length; i++) {
      const s = await sprite(`${RAW}grass/${map}.jpg`, `${RAW}grass/alpha.png`, 2, cut[i], [1.1, 1.1, 1.05]).then((t) => clean(t, notCutOff));
      const cw = Math.floor(gw / 5);
      const k = Math.min((cw - 12) / s.width, (gh / 2 - 12) / s.height);
      const w = Math.round(s.width * k), h = Math.round(s.height * k);
      tufts.push({ input: await image(s).resize(w, h).png().toBuffer(), left: Math.round(i * cw + (cw - w) / 2), top: (row + 1) * (gh / 2) - h });
    }
  }
  const grass = bleed(await raw(sharp({ create: { width: gw, height: gh, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(tufts), 4));
  await sharp(grass.data, { raw: { width: gw, height: gh, channels: 4 } }).png().toFile(`${ROOT}.cache/grass-cards.png`);
  await ktx('plants/grass_cards', grass, { color: true, quality: 220 });

  const bark = await raw(sharp(`${RAW}trees/fir_tree_01_bark_diff.jpg`).resize(512, 512).ensureAlpha(), 4);
  await ktx('plants/bark', bark, { color: true, quality: 160 });
}

// ---- Sky: 8K HDR cut to the visible part, plus a small map for reflections.
async function sky() {
  const { HDRLoader } = await import('three/examples/jsm/loaders/HDRLoader.js');
  const { FloatType } = await import('three');
  const buf = fs.readFileSync(`${RAW}sky/spaichingen_hill_8k.hdr`);
  const { data, width: W, height: H } = new HDRLoader().setDataType(FloatType).parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
  const lum = (i) => 0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2];
  let max = 0;
  for (let i = 0; i < W * H; i++) max = Math.max(max, lum(i));
  // Direction and energy of the sun: everything near the peak.
  const dir = [0, 0, 0];
  const sun = [0, 0, 0];
  const dPhi = (2 * Math.PI) / W, dTheta = Math.PI / H;
  const vec = (x, y) => { const p = ((x + 0.5) / W) * 2 * Math.PI, t = ((y + 0.5) / H) * Math.PI; return [Math.sin(t) * Math.cos(p), Math.cos(t), Math.sin(t) * Math.sin(p)]; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (lum(y * W + x) > max * 0.5) { const v = vec(x, y); for (let k = 0; k < 3; k++) dir[k] += v[k]; }
  const len = Math.hypot(...dir);
  for (let k = 0; k < 3; k++) dir[k] /= len;
  const LIMIT = 24;
  for (let y = 0; y < H; y++) {
    const area = Math.sin(((y + 0.5) / H) * Math.PI) * dPhi * dTheta;
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const l = lum(i);
      if (l > LIMIT) for (let k = 0; k < 3; k++) sun[k] += (data[i * 4 + k] * (1 - LIMIT / l)) * area;
    }
  }
  const elevation = (Math.asin(dir[1]) * 180) / Math.PI;
  console.log('sun', dir.map((d) => d.toFixed(4)), 'elevation', elevation.toFixed(1), 'irradiance', sun.map((s) => s.toFixed(2)), 'peak', max.toFixed(0));

  // A group of trees stands before the sky in the photo. Replace it by the sky on
  // both sides of it, or it floats above our forest.
  const X0 = 1030, FEATHER = 90;
  for (let y = 0; y < H * 0.52; y++) {
    const X1 = Math.round(2700 - 270 * Math.min(1, Math.max(0, (y - 1380) / 120)));
    const mean = (from) => { const c = [0, 0, 0]; for (let x = from; x < from + 80; x++) for (let k = 0; k < 3; k++) c[k] += data[(y * W + x) * 4 + k] / 80; return c; };
    const a = mean(X0 - 80), b = mean(X1);
    for (let x = X0 - FEATHER; x < X1 + FEATHER; x++) {
      const t = Math.min(1, Math.max(0, (x - X0) / (X1 - X0)));
      const u = t * t * (3 - 2 * t);
      const w = Math.min(1, (x - X0 + FEATHER) / FEATHER, (X1 + FEATHER - x) / FEATHER);
      for (let k = 0; k < 3; k++) { const i = (y * W + x) * 4 + k; data[i] = data[i] * (1 - w) + (a[k] * (1 - u) + b[k] * u) * w; }
    }
  }

  // Rows from the zenith to 12° below the horizon, brightness range 0..16 in a 1/2.2 curve.
  const rows = Math.round(H * (102 / 180));
  const RANGE = 16;
  const px = Buffer.alloc(W * rows * 3);
  for (let i = 0; i < W * rows; i++) for (let k = 0; k < 3; k++) px[i * 3 + k] = Math.round(255 * Math.min(1, data[i * 4 + k] / RANGE) ** (1 / 2.2) + (((i * 7919 + k * 104729) % 97) / 97 - 0.5) * 0.9);
  fs.mkdirSync(`${OUT}sky`, { recursive: true });
  await sharp(px, { raw: { width: W, height: rows, channels: 3 } }).jpeg({ quality: 88, chromaSubsampling: '4:4:4' }).toFile(`${OUT}sky/spaichingen_hill.jpg`);

  // Environment map, sun removed (the directional light provides it).
  const EW = 512, EH = 256, B = W / EW;
  const env = Buffer.alloc(EW * EH * 4);
  for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) {
    const c = [0, 0, 0];
    for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) { const q = (y * B + j) * W + x * B + i; const l = lum(q); const f = l > LIMIT ? LIMIT / l : 1; for (let k = 0; k < 3; k++) c[k] += data[q * 4 + k] * f; }
    const m = Math.max(...c) / (B * B);
    const e = m > 1e-9 ? Math.ceil(Math.log2(m)) : -128;
    const s = (256 / 2 ** e) / (B * B);
    const o = (y * EW + x) * 4;
    for (let k = 0; k < 3; k++) env[o + k] = Math.min(255, Math.floor(c[k] * s));
    env[o + 3] = e + 128;
  }
  fs.writeFileSync(`${OUT}sky/spaichingen_hill_env.hdr`, Buffer.concat([Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${EH} +X ${EW}\n`), rle(env, EW, EH)]));
  fs.writeFileSync(`${OUT}sky/spaichingen_hill.json`, JSON.stringify({ sunDirection: dir, sunElevation: elevation, sunIrradiance: sun, range: RANGE, rowsFromZenith: rows / H }, null, 1));
  console.log('sky', (fs.statSync(`${OUT}sky/spaichingen_hill.jpg`).size / 1e6).toFixed(1), 'MB');
}

/** Radiance "new RLE" scanlines, written without runs. */
function rle(px, w, h) {
  const out = [];
  for (let y = 0; y < h; y++) {
    out.push(Buffer.from([2, 2, w >> 8, w & 255]));
    for (let c = 0; c < 4; c++) for (let x = 0; x < w; x += 128) {
      const n = Math.min(128, w - x);
      const b = Buffer.alloc(n + 1);
      b[0] = n;
      for (let i = 0; i < n; i++) b[i + 1] = px[(y * w + x + i) * 4 + c];
      out.push(b);
    }
  }
  return Buffer.concat(out);
}

const GROUND = ['gravelly_sand', 'dry_ground_rocks', 'brown_mud_dry', 'grass_path_2', 'withered_grass', 'sparse_grass', 'asphalt_track'];
const jobs = [...GROUND.map((g) => `ground:${g}`), 'plants', 'sky'];
const job = process.argv[2];
if (job) {
  const [name, arg] = job.split(':');
  await { ground, plants, sky }[name](arg);
  process.exit(0);
}
// Encoding is single threaded, so every job gets its own process.
const queue = [...jobs];
await Promise.all([0, 1, 2, 3].map(async () => {
  for (let j = queue.shift(); j; j = queue.shift()) await new Promise((ok, bad) => fork(new URL(import.meta.url).pathname, [j]).on('exit', (c) => (c ? bad(new Error(`${j} failed`)) : ok())));
}));
