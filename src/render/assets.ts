// Loads everything once, with progress for the loading screen.

import {
  CompressedArrayTexture, DataArrayTexture, ImageBitmapLoader, LinearFilter, LinearMipmapLinearFilter, LoadingManager, RepeatWrapping, SRGBColorSpace, Texture, HalfFloatType,
  type ColorSpace, type CompressedPixelFormat, type CompressedTexture, type DataTexture, type WebGLRenderer,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { SkyInfo } from './look.ts';

export const GROUND_LAYERS = ['gravelly_sand', 'dry_ground_rocks', 'brown_mud_dry', 'grass_path_2', 'withered_grass', 'sparse_grass', 'asphalt_track'] as const;

export interface Assets {
  groundA: Texture;
  groundB: Texture;
  treeCards: Texture;
  grassCards: Texture;
  bark: Texture;
  skyInfo: SkyInfo;
  skyImage: Texture;
  skyEnv: DataTexture;
  car: GLTF;
  tyre: GLTF;
  barrier: GLTF;
  rocks: GLTF;
  stones: GLTF;
  shrub: GLTF;
  dryGrass: GLTF;
}

export async function loadAssets(renderer: WebGLRenderer, progress: (share: number) => void, anisotropy: number): Promise<Assets> {
  const base = `${import.meta.env.BASE_URL}assets/`;
  const manager = new LoadingManager();
  const expected = 30;
  let done = 0;
  manager.itemEnd = ((end) => (url: string) => { end.call(manager, url); done++; progress(Math.min(1, done / expected)); })(manager.itemEnd);

  const ktx = new KTX2Loader(manager).setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).detectSupport(renderer);
  const gltf = new GLTFLoader(manager).setKTX2Loader(ktx).setMeshoptDecoder(MeshoptDecoder);
  const texture = (name: string): Promise<CompressedTexture> => ktx.loadAsync(`${base}${name}.ktx2`);
  const model = (name: string): Promise<GLTF> => gltf.loadAsync(`${base}${name}.glb`);
  const layers = (suffix: string, space: ColorSpace): Promise<Texture> =>
    Promise.all(GROUND_LAYERS.map((g) => texture(`ground/${g}_${suffix}`))).then((t) => stack(t, space, Math.min(anisotropy, renderer.capabilities.getMaxAnisotropy())));

  const [groundA, groundB, treeCards, grassCards, bark, skyInfo, skyImage, skyEnv, car, tyre, barrier, rocks, stones, shrub, dryGrass] = await Promise.all([
    layers('a', SRGBColorSpace), layers('b', ''), texture('plants/tree_cards'), texture('plants/grass_cards'), texture('plants/bark'),
    fetch(`${base}sky/spaichingen_hill.json`).then((r) => r.json() as Promise<SkyInfo>),
    new ImageBitmapLoader(manager).setOptions({ imageOrientation: 'flipY', colorSpaceConversion: 'none' }).loadAsync(`${base}sky/spaichingen_hill.jpg`).then((b) => {
      const t = new Texture(b);
      t.flipY = false;
      t.needsUpdate = true;
      return t;
    }),
    new HDRLoader(manager).setDataType(HalfFloatType).loadAsync(`${base}sky/spaichingen_hill_env.hdr`),
    model('cars/concept'), model('props/tyre'), model('props/barrier'), model('props/rocks'), model('props/stones'), model('plants/shrub'), model('plants/dry_grass'),
  ]);
  for (const t of [treeCards, grassCards, bark]) { t.colorSpace = SRGBColorSpace; t.anisotropy = 4; }
  bark.wrapS = bark.wrapT = RepeatWrapping;
  ktx.dispose();
  return { groundA, groundB, treeCards, grassCards, bark, skyInfo, skyImage, skyEnv, car, tyre, barrier, rocks, stones, shrub, dryGrass };
}

/** Joins equally sized KTX2 textures into one array texture. */
function stack(textures: CompressedTexture[], space: ColorSpace, anisotropy: number): Texture {
  const first = textures[0]!;
  const { width, height } = first.image as { width: number; height: number };
  let out: Texture;
  if ((first as Texture & { isCompressedTexture?: boolean }).isCompressedTexture) {
    const mipmaps = first.mipmaps!.map((m, level) => {
      const size = (m as { data: Uint8Array }).data.byteLength;
      const data = new Uint8Array(size * textures.length);
      textures.forEach((t, i) => {
        const src = (t.mipmaps![level] as { data: Uint8Array }).data;
        data.set(new Uint8Array(src.buffer, src.byteOffset, src.byteLength), i * size);
      });
      return { data, width: (m as { width: number }).width, height: (m as { height: number }).height };
    });
    out = new CompressedArrayTexture(mipmaps as never, width, height, textures.length, first.format as CompressedPixelFormat, first.type);
  } else {
    // No compressed format available (software rendering): plain RGBA.
    const size = width * height * 4;
    const data = new Uint8Array(size * textures.length);
    textures.forEach((t, i) => data.set((t.mipmaps?.[0] as { data: Uint8Array } | undefined)?.data ?? (t.image as unknown as { data: Uint8Array }).data, i * size));
    const plain = new DataArrayTexture(data, width, height, textures.length);
    plain.generateMipmaps = true;
    out = plain;
  }
  out.colorSpace = space;
  out.minFilter = LinearMipmapLinearFilter;
  out.magFilter = LinearFilter;
  out.wrapS = out.wrapT = RepeatWrapping;
  out.anisotropy = anisotropy;
  out.needsUpdate = true;
  textures.forEach((t) => t.dispose());
  return out;
}
