import { QUALITIES, savedQuality, start, type Quality } from './game.ts';
import { CAMERAS, type CameraName } from './render/cameras.ts';

const q = new URLSearchParams(location.search);
const number = (key: string, fallback: number): number => { const v = Number(q.get(key)); return q.has(key) && Number.isFinite(v) ? v : fallback; };
const cam = q.get('cam');
const wanted = q.get('q');
const shot = q.get('shot') === '1';
const bench = !shot && q.get('bench') === '1';

const loading = document.getElementById('loading')!;
const bar = loading.querySelector('i')!;
const text = loading.querySelector('p')!;

start(document.getElementById('view') as HTMLCanvasElement, document.getElementById('ui')!, {
  shot,
  seed: number('seed', 1),
  time: Math.min(300, number('t', 6)),
  camera: CAMERAS.includes(cam as CameraName) ? (cam as CameraName) : 'chase',
  // The test runs on fixed `medium` unless told otherwise: results stay comparable.
  quality: QUALITIES.includes(wanted as Quality) ? (wanted as Quality) : shot ? 'high' : bench ? 'medium' : savedQuality(),
  auto: q.get('auto') === '1',
  bench,
  cars: bench ? 8 : shot ? Math.min(8, Math.max(1, Math.round(number('cars', 1)))) : 1,
  orbit: q.get('orbit')?.split(',').map(Number) ?? null,
}, (share, message) => {
  bar.style.transform = `scaleX(${share})`;
  text.textContent = message;
}, async () => {
  // Resolves when nothing covers the picture any more.
  loading.classList.add('done');
  await new Promise((r) => setTimeout(r, 380));
  loading.remove();
}).then(() => {
  if (shot) loading.remove();
}, (error: unknown) => {
  console.error(error);
  text.textContent = `The game could not start: ${error instanceof Error ? error.message : String(error)}`;
  document.title = 'failed';
});
