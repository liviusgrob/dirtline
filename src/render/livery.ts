// Invented paint schemes. No real brands: names and shapes are made up here.

import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';

export interface Livery { base: string; second: string; accent: string; number: number; pattern: Pattern; sponsors: [string, string, string] }

type Pattern = 'sweep' | 'blocks' | 'split' | 'hoops';

export const LIVERIES: Livery[] = [
  { base: '#e9e6df', second: '#d9480f', accent: '#14303a', number: 7, pattern: 'sweep', sponsors: ['NORDHANG', 'Lindöl', 'KORVA'] },
  { base: '#17406b', second: '#f2b705', accent: '#0c1a2b', number: 21, pattern: 'blocks', sponsors: ['BRISK', 'Lindöl', 'KORVA'] },
  { base: '#a8161b', second: '#f3efe6', accent: '#1b1b1d', number: 3, pattern: 'split', sponsors: ['KORVA', 'waldtal.', 'NORDHANG'] },
  { base: '#1f6b43', second: '#e9e6df', accent: '#0d2b1c', number: 44, pattern: 'hoops', sponsors: ['waldtal.', 'BRISK', 'KORVA'] },
  { base: '#f0b400', second: '#17181a', accent: '#17181a', number: 12, pattern: 'sweep', sponsors: ['BRISK', 'KORVA', 'Lindöl'] },
  { base: '#26282b', second: '#2fa7b8', accent: '#d8dcdd', number: 58, pattern: 'split', sponsors: ['NORDHANG', 'BRISK', 'waldtal.'] },
  { base: '#e87722', second: '#17324a', accent: '#17324a', number: 9, pattern: 'hoops', sponsors: ['Lindöl', 'NORDHANG', 'BRISK'] },
  { base: '#c9d4dc', second: '#7a1f4b', accent: '#3a1027', number: 33, pattern: 'blocks', sponsors: ['KORVA', 'Lindöl', 'NORDHANG'] },
];

/** Where the views lie in one layer of the array texture, in pixels. */
const WIDE = 1280;
const SIDE = 362;
const TOP = 612;
export const LAYER = { width: WIDE, height: SIDE * 2 + TOP, side: SIDE, top: TOP };

/** One layer per car: right side, left side, top view turned with the nose to the right. */
export function liveryArray(liveries: Livery[], anisotropy: number): DataArrayTexture {
  const { width, height } = LAYER;
  const data = new Uint8Array(width * height * 4 * liveries.length);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  liveries.forEach((l, i) => {
    g.drawImage(sideView(l, false), 0, 0, WIDE, SIDE);
    g.drawImage(sideView(l, true), 0, SIDE, WIDE, SIDE);
    g.save();
    g.translate(WIDE, SIDE * 2);
    g.rotate(Math.PI / 2);
    g.drawImage(topView(l), 0, 0, TOP, WIDE);
    g.restore();
    data.set(g.getImageData(0, 0, width, height).data, i * width * height * 4);
  });
  const t = new DataArrayTexture(data, width, height, liveries.length);
  t.colorSpace = SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

/** Side view, 4.6 m × 1.3 m, front of the car on the right; `left` = front on the left. */
function sideView(l: Livery, left: boolean): HTMLCanvasElement {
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
  const at = (x: number): number => (left ? w - x : x);

  // Door number on a plate.
  g.fillStyle = '#f6f4ee';
  round(g, at(1055) - 125, 215, 250, 215, 22);
  g.fill();
  g.fillStyle = '#101214';
  g.font = 'italic 900 215px "Arial Black", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(l.number), at(1055) - 7, 328);

  g.fillStyle = l.pattern === 'sweep' && l.number === 7 ? l.accent : ink(l.base);
  g.font = '900 78px "Arial Black", Arial, sans-serif';
  g.fillText(l.sponsors[0], at(1480), 265);
  g.fillStyle = ink(l.second);
  g.font = 'italic 900 84px Georgia, serif';
  g.fillText(l.sponsors[1], at(330), 300);
  g.font = '900 52px "Arial Black", Arial, sans-serif';
  g.fillStyle = ink(l.accent);
  g.fillText(l.sponsors[2], at(1050), h * 0.9);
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
  g.fillText(l.sponsors[0], w * 0.5, h * 0.185);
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

