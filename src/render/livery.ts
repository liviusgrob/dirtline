// Invented paint schemes. No real brands: names and shapes are made up here.

import { CanvasTexture, LinearMipmapLinearFilter, SRGBColorSpace, type Texture } from 'three';

export interface Livery { base: string; second: string; accent: string; number: number; sponsors: [string, string, string] }

export const LIVERIES: Livery[] = [
  { base: '#e9e6df', second: '#d9480f', accent: '#14303a', number: 7, sponsors: ['NORDHANG', 'Lindöl', 'KORVA'] },
];

/** Side view, 4.6 m × 1.3 m, front of the car on the right; `left` = front on the left. */
export function sideTexture(l: Livery, left: boolean): Texture {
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
  sweep(l.second, -500, 760);
  sweep(l.accent, 292, 70);
  sweep(l.second, 392, 26);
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

  g.fillStyle = l.accent;
  g.font = '900 78px "Arial Black", Arial, sans-serif';
  g.fillText(l.sponsors[0], at(1555), 265);
  g.fillStyle = '#f6f4ee';
  g.font = 'italic 900 84px Georgia, serif';
  g.fillText(l.sponsors[1], at(330), 300);
  g.font = '900 52px "Arial Black", Arial, sans-serif';
  g.fillText(l.sponsors[2], at(1050), h * 0.9);
  return finish(c);
}

/** Top view, 2.2 m × 4.6 m, front of the car up. */
export function topTexture(l: Livery): Texture {
  const w = 1024, h = 2140;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = l.base;
  g.fillRect(0, 0, w, h);
  g.fillStyle = l.second;
  g.fillRect(0, h * 0.72, w, h * 0.28);
  g.fillRect(w * 0.33, 0, w * 0.11, h);
  g.fillStyle = l.accent;
  g.fillRect(w * 0.45, 0, w * 0.03, h);
  g.fillRect(0, h * 0.7, w, h * 0.02);
  g.fillStyle = l.accent;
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
  return finish(c);
}

function round(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

function finish(c: HTMLCanvasElement): Texture {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 8;
  return t;
}
