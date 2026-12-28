import { savedQuality, start, type Quality } from './game.ts';
import { CAMERAS, type CameraName } from './render/cameras.ts';

const q = new URLSearchParams(location.search);
const number = (key: string, fallback: number): number => { const v = Number(q.get(key)); return q.has(key) && Number.isFinite(v) ? v : fallback; };
const cam = q.get('cam');
const wanted = q.get('q');
const shot = q.get('shot') === '1';

const loading = document.getElementById('loading')!;
const bar = loading.querySelector('i')!;
const text = loading.querySelector('p')!;

start(document.getElementById('view') as HTMLCanvasElement, document.getElementById('ui')!, {
  shot,
  seed: number('seed', 1),
  time: Math.min(300, number('t', 6)),
  camera: CAMERAS.includes(cam as CameraName) ? (cam as CameraName) : 'chase',
  quality: wanted === 'low' || wanted === 'medium' || wanted === 'high' ? (wanted as Quality) : shot ? 'high' : savedQuality(),
  auto: q.get('auto') === '1',
  orbit: q.get('orbit')?.split(',').map(Number) ?? null,
}, (share, message) => {
  bar.style.transform = `scaleX(${share})`;
  text.textContent = message;
}).then(() => {
  loading.classList.add('done');
  if (shot) loading.remove();
}, (error: unknown) => {
  console.error(error);
  text.textContent = `The game could not start: ${error instanceof Error ? error.message : String(error)}`;
  document.title = 'failed';
});
