// Invented paint schemes. No real brands: names and shapes are made up here.

import type { CarSpec, Livery } from '../cars/index.ts';
import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';

/** Where the views lie in one layer of the array texture, in pixels. */
const WIDE = 1280;
const SIDE = 362;
const TOP = 612;
export const LAYER = { width: WIDE, height: SIDE * 2 + TOP, side: SIDE, top: TOP };

/** Array texture with one layer per car: right side, left side, top view turned with the nose to the right. */
export class Paints {
  readonly texture: DataArrayTexture;
  private uploaded = false;
  private readonly data: Uint8Array;
  private readonly g: CanvasRenderingContext2D;

  constructor(count: number, anisotropy: number) {
    const { width, height } = LAYER;
    this.data = new Uint8Array(width * height * 4 * count);
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    this.g = c.getContext('2d', { willReadFrequently: true })!;
    this.g.imageSmoothingQuality = 'high';
    const t = (this.texture = new DataArrayTexture(this.data, width, height, count));
    t.colorSpace = SRGBColorSpace;
    t.generateMipmaps = true;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = anisotropy;
    t.onUpdate = () => { this.uploaded = true; };
  }

  /** Paints car `i` in one of the colours of its configuration. */
  draw(i: number, spec: CarSpec, livery = i): void {
    const { g, data, texture } = this;
    const { width, height } = LAYER;
    const l = spec.liveries[livery % spec.liveries.length]!;
    g.drawImage(sideView(l, false, spec.letters), 0, 0, WIDE, SIDE);
    g.drawImage(sideView(l, true, spec.letters), 0, SIDE, WIDE, SIDE);
    g.save();
    g.translate(WIDE, SIDE * 2);
    g.rotate(Math.PI / 2);
    g.drawImage(topView(l), 0, 0, TOP, WIDE);
    g.restore();
    data.set(g.getImageData(0, 0, width, height).data, i * width * height * 4);
    // The first upload takes all layers, later ones only what changed.
    if (this.uploaded) texture.addLayerUpdate(i);
    texture.needsUpdate = true;
  }
}

/** Side view, 4.6 m × 1.3 m, front of the car on the right; `left` = front on the left. */
function sideView(l: Livery, left: boolean, letters: CarSpec['letters']): HTMLCanvasElement {
  const w = 2048, h = 580;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = l.base;
  g.fillRect(0, 0, w, h);
  g.save();
  if (left) { g.translate(w, 0); g.scale(-1, 1); }
  const sweep = (color: string, x: number, width: number): void => {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x, h);
    g.lineTo(x + width, h);
    g.lineTo(x + width + 420, 0);
    g.lineTo(x + 420, 0);
    g.fill();
  };
  if (l.pattern === 'sweep') {
    sweep(l.second, -500, 760);
    sweep(l.accent, 292, 70);
    sweep(l.second, 392, 26);
  } else if (l.pattern === 'blocks') {
    for (const [x, y] of [[0, 0], [1, 1], [2, 0], [0, 2], [2, 2], [3, 1], [1, 3], [4, 0], [4, 2], [5, 3]] as const) { g.fillStyle = (x + y) % 4 === 0 ? l.accent : l.second; g.fillRect(x * 118 - 20, y * 118 - 20, 118, 118); }
    sweep(l.second, 1500, 90);
  } else if (l.pattern === 'split') {
    g.fillStyle = l.second;
    g.beginPath();
    g.moveTo(0, h); g.lineTo(0, 120); g.lineTo(700, 300); g.lineTo(w, 390); g.lineTo(w, h);
    g.fill();
    g.strokeStyle = l.accent;
    g.lineWidth = 16;
    g.beginPath();
    g.moveTo(0, 96); g.lineTo(700, 276); g.lineTo(w, 366);
    g.stroke();
  } else {
    for (const [x, width] of [[60, 190], [310, 60], [1560, 60], [1680, 190]] as const) { g.fillStyle = width > 100 ? l.second : l.accent; g.fillRect(x, 0, width, h); }
  }
  g.fillStyle = l.accent;
  g.fillRect(0, h * 0.8, w, h * 0.2);
  g.fillStyle = l.second;
  g.fillRect(0, h * 0.775, w, h * 0.025);
  g.restore();
  const [rear, door, front] = letters.map((x) => (left ? 1 - x : x) * w) as [number, number, number];

  // Door number on a plate.
  g.fillStyle = '#f6f4ee';
  round(g, door - 125, 215, 250, 215, 22);
  g.fill();
  g.fillStyle = '#101214';
  g.font = 'italic 900 215px "Arial Black", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(l.number), door - 7, 328);

  g.fillStyle = l.pattern === 'sweep' && l.number === 7 ? l.accent : ink(l.base);
  g.font = '900 78px "Arial Black", Arial, sans-serif';
  g.fillText(l.sponsors[0], front, 265);
  g.fillStyle = ink(l.second);
  g.font = 'italic 900 84px Georgia, serif';
  g.fillText(l.sponsors[1], rear, 300);
  g.font = '900 52px "Arial Black", Arial, sans-serif';
  g.fillStyle = ink(l.accent);
  g.fillText(l.sponsors[2], door, h * 0.9);
  return c;
}

/** Top view, 2.2 m × 4.6 m, front of the car up. */
function topView(l: Livery): HTMLCanvasElement {
  const w = 1024, h = 2140;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = l.base;
  g.fillRect(0, 0, w, h);
  g.fillStyle = l.second;
  if (l.pattern !== 'split') g.fillRect(0, h * 0.72, w, h * 0.28);
  if (l.pattern === 'sweep') g.fillRect(w * 0.33, 0, w * 0.11, h);
  else if (l.pattern === 'blocks') { for (let y = 0; y < 6; y++) g.fillRect(((y % 2) * w) / 2, y * 150, w / 2, 150); }
  else if (l.pattern === 'split') { g.fillRect(0, 0, w * 0.5, h); }
  else { g.fillRect(0, h * 0.03, w, 190); g.fillRect(0, h * 0.16, w, 60); }
  g.fillStyle = l.accent;
  if (l.pattern === 'sweep' || l.pattern === 'split') g.fillRect(w * 0.45, 0, w * 0.03, h);
  if (l.pattern !== 'split') g.fillRect(0, h * 0.7, w, h * 0.02);
  g.fillStyle = l.pattern === 'sweep' && l.number === 7 ? l.accent : ink(l.base);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 84px "Arial Black", Arial, sans-serif';
  // On the bonnet, to be read from the front.
  g.save();
  g.translate(w * 0.5, h * 0.185);
  g.rotate(Math.PI);
  g.fillText(l.sponsors[0], 0, 0);
  g.restore();
  g.fillStyle = '#f6f4ee';
  round(g, w * 0.5 + 40, h * 0.5 - 110, 240, 220, 22);
  g.fill();
  g.fillStyle = '#101214';
  g.font = 'italic 900 200px "Arial Black", Arial, sans-serif';
  g.fillText(String(l.number), w * 0.5 + 158, h * 0.5 + 6);
  return c;
}

/** Dark or light letters, whichever can be read on the colour. */
function ink(on: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(on.slice(i, i + 2), 16)) as [number, number, number];
  return r * 0.3 + g * 0.59 + b * 0.11 > 130 ? '#14181b' : '#f6f4ee';
}

function round(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

