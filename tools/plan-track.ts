// Plan of the rallycross track for approval, before anything is built:
//   node tools/plan-track.ts   ->  docs/plans/rallycross.svg and the figures
// Lap time and speed come from the real car physics; the point mass only turns
// the standing lap into a flying one. --trace prints where the car leaves the road.
import fs from 'node:fs';
import { clamp, lerp, smoothstep } from '../src/sim/math.ts';
import { STAGE_ONE, Track, type TrackDef } from '../src/sim/track.ts';
import { DT, initPhysics, Sim } from '../src/sim/sim.ts';
import { defaultTuning } from '../src/sim/tuning.ts';

const LENGTH = 1200;
const BENDS: { turn: number; radius: number; name: string }[] = [
  { turn: -114, radius: 24, name: 'T1' }, { turn: 80, radius: 33, name: 'T2' }, { turn: -176, radius: 20, name: 'T3' }, { turn: 71, radius: 44, name: 'T4' },
  { turn: -130, radius: 20, name: 'T5' }, { turn: -55, radius: 51, name: 'T6' }, { turn: -36, radius: 35, name: 'T7' },
];
/** Straights before each bend; three of them are solved so that the loop closes at 1200 m. */
const straights = [165, 180, 68, 140, 67, 183, 71];
const SOLVE = [1, 3, 5];
const ELEVATION: [number, number][] = [
  [0, 0], [170, 0.4], [214, 0.6], [266, 1.2], [286, 3.3], [312, 2.2], [330, 2.6], [400, 4.2], [450, 5.6], [520, 6.4], [580, 6.1], [604, 5.9], [622, 7.3], [646, 5.2], [712, 3.9], [790, 2.2], [860, 1.0], [940, 0.2], [1050, -0.4], [1140, -0.2], [1200, 0],
];
const HALF_WIDTH = 7;
const JOKER_OUT = 18;
/** Start line: room for eight cars behind it, a sprint to T1 before it. */
const START = 50;
const de = (v: number, digits = 1): string => v.toFixed(digits).replace('.', ',');

const segments = (): TrackDef['segments'] => BENDS.flatMap((b, i) => [{ length: straights[i]!, turn: 0 }, { length: (Math.abs(b.turn) * Math.PI * b.radius) / 180, turn: b.turn }]);
// Two laps in a row as an open track: the second half is a clean flying lap.
const make = (): Track => new Track({ ...STAGE_ONE, segments: [...segments(), ...segments()], halfWidth: HALF_WIDTH, padRadius: HALF_WIDTH, elevation: [...ELEVATION, ...ELEVATION.slice(1).map(([s, h]): [number, number] => [s + LENGTH, h])] });
const heads: number[] = [];
BENDS.reduce((h, b) => (heads.push(h), h + (b.turn * Math.PI) / 180), 0);
const det = (m: number[][]): number => m[0]![0]! * (m[1]![1]! * m[2]![2]! - m[1]![2]! * m[2]![1]!) - m[1]![0]! * (m[0]![1]! * m[2]![2]! - m[0]![2]! * m[2]![1]!) + m[2]![0]! * (m[0]![1]! * m[1]![2]! - m[0]![2]! * m[1]![1]!);
let track = make();
for (let it = 0; it < 5; it++) {
  const a = track.position(400, 0);
  const b = track.position(400 + LENGTH, 0);
  const sum = segments().reduce((t, g) => t + g.length, 0);
  const rhs = [a.x - b.x, a.z - b.z, LENGTH - sum];
  const M = SOLVE.map((i) => [Math.sin(heads[i]!), Math.cos(heads[i]!), 1]);
  const D = det(M);
  SOLVE.forEach((i, k) => { const m = M.map((r) => [...r]); m[k] = rhs; straights[i]! += det(m) / D; });
  track = make();
}
const p0 = track.position(400, 0), p1 = track.position(400 + LENGTH, 0);
const gap = Math.hypot(p0.x - p1.x, p0.z - p1.z);

const starts: { from: number; to: number }[] = [];
straights.reduce((s, l, i) => { const arc = (Math.abs(BENDS[i]!.turn) * Math.PI * BENDS[i]!.radius) / 180; starts.push({ from: s + l, to: s + l + arc }); return s + l + arc; }, 0);

// Asphalt: last corner, start straight and T1; then T5 and the way down after it.
const A_FROM = 1200 - 88, A_TO = starts[0]!.to + 8, B_FROM = starts[4]!.from - 14, B_TO = B_FROM + (0.4 * LENGTH - (1200 - A_FROM) - A_TO);
const mod = (s: number): number => ((s % LENGTH) + LENGTH) % LENGTH;
const asphalt = (s: number): boolean => { const m = mod(s); return m >= A_FROM || m < A_TO || (m >= B_FROM && m < B_TO); };

// Joker lap: a wider loop around T5, on gravel.
const j0 = starts[4]!.from - 46, j1 = starts[4]!.to + 50;
const jokerOut = (s: number): number => JOKER_OUT * smoothstep(j0, j0 + 44, s) * (1 - smoothstep(j1 - 46, j1, s));

/** Point mass with the grip and the engine of the real car. */
function lap(t: Track, from: number, to: number, soil: (s: number) => boolean, off: ((s: number) => number) | null, entry = 60, commitment = 0.92): { time: number; v: number[]; length: number } {
  const u = defaultTuning();
  const pts: [number, number][] = [];
  for (let s = from; s <= to; s += 1) { const p = t.position(s, t.sample(t.line, s) * (off ? 0.4 : 1) + (off ? off(s - LENGTH) : 0)); pts.push([p.x, p.z]); }
  const n = pts.length;
  const ds = pts.map((p, i) => (i ? Math.hypot(p[0] - pts[i - 1]![0], p[1] - pts[i - 1]![1]) : 0));
  const k = pts.map((_, i) => {
    const a = pts[clamp(i - 4, 0, n - 1)]!, b = pts[i]!, c = pts[clamp(i + 4, 0, n - 1)]!;
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    if (l1 < 1 || l2 < 1) return 0;
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    return Math.abs(Math.asin(clamp(cross / l1 / l2, -1, 1)) / ((l1 + l2) / 2));
  });
  const mu = pts.map((_, i) => (soil(from + i) ? u.gripAsphalt : u.gripGravel) * u.gravity * commitment);
  const v = k.map((c, i) => Math.min(60, Math.sqrt((mu[i]! * 0.86) / Math.max(c, 1e-4))));
  for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i]!, Math.sqrt(v[i + 1]! ** 2 + 2 * mu[i]! * 0.72 * ds[i + 1]!));
  v[0] = Math.min(v[0]!, entry);
  for (let i = 1; i < n; i++) {
    const w = v[i - 1]!;
    const push = Math.min(mu[i]! * 0.8, (u.enginePower * 1000 * 0.82) / u.mass / Math.max(w, 3)) - (0.6 * u.dragArea * w * w) / u.mass;
    v[i] = Math.min(v[i]!, Math.sqrt(w * w + 2 * push * ds[i]!));
  }
  let time = 0;
  for (let i = 1; i < n; i++) time += ds[i]! / Math.max((v[i]! + v[i - 1]!) / 2, 1);
  return { time, v, length: ds.reduce((a, b) => a + b, 0) };
}

// How good is the estimate? The same model on the test stage against the full physics.
const stage = new Track(STAGE_ONE);
const from8 = lap(stage, 8, 252, () => false, null, 1);
const model = { time: from8.time - lap(stage, 8, 16, () => false, null, 1).time };

const flying = lap(track, LENGTH, 2 * LENGTH, asphalt, null);
const centre = (off: ((s: number) => number) | null): number => { let l = 0; let q = track.position(LENGTH, 0); for (let s = 1; s <= LENGTH; s++) { const p = track.position(LENGTH + s, off ? off(s) : 0); l += Math.hypot(p.x - q.x, p.z - q.z); q = p; } return l; };
const main = centre(null), withJoker = centre(jokerOut);
const jokerSoil = (s: number): boolean => { const m = mod(s); return asphalt(s) && !(m > j0 + 12 && m < j1 - 12); };
const joker = lap(track, LENGTH, 2 * LENGTH, jokerSoil, jokerOut);
const mainSame = lap(track, LENGTH, 2 * LENGTH, asphalt, () => 0);
const loss = joker.time - mainSame.time;

const share = Array.from({ length: LENGTH }, (_, s) => asphalt(s)).filter(Boolean).length / LENGTH;
const elev = Array.from({ length: LENGTH + 1 }, (_, s) => track.sample(track.elevation, LENGTH + s === 2 * LENGTH ? LENGTH : LENGTH + s));
const slope = Math.max(...elev.map((h, i) => (i > 9 ? Math.abs(h - elev[i - 10]!) / 10 : 0)));
let nearest = Infinity;
for (let a = 0; a < LENGTH; a += 3) for (let b = a + 75; b < LENGTH; b += 3) { if (LENGTH - (b - a) < 75) continue; const p = track.position(LENGTH + a, 0), q = track.position(LENGTH + b, 0); nearest = Math.min(nearest, Math.hypot(p.x - q.x, p.z - q.z)); }
let jokerNear = Infinity;
for (let a = j0 + 50; a < j1 - 50; a += 2) for (let b = 0; b < LENGTH; b += 2) { const p = track.position(LENGTH + a, jokerOut(a)), q = track.position(LENGTH + b, 0); jokerNear = Math.min(jokerNear, Math.hypot(p.x - q.x, p.z - q.z)); }
const kmh = (s: number): number => flying.v[Math.round(mod(s))]! * 3.6;
const rows = BENDS.map((b, i) => { const { from, to } = starts[i]!; let min = 999; for (let s = Math.floor(from); s <= to; s++) min = Math.min(min, kmh(s)); return { bend: b.name, turn: `${Math.abs(b.turn)}° ${b.turn < 0 ? 'rechts' : 'links'}`, radius: b.radius, straightBefore: Math.round(straights[i]!), at: Math.round(from), min: Math.round(min), soil: asphalt((from + to) / 2) ? 'Asphalt' : 'Schotter' }; });

console.log(`closure ${gap.toFixed(3)} m, length ${main.toFixed(1)} m, joker +${(withJoker - main).toFixed(1)} m (${loss.toFixed(1)} s), asphalt ${(share * 100).toFixed(0)} %`);
console.log(`lap ${flying.time.toFixed(1)} s, top ${(Math.max(...flying.v) * 3.6).toFixed(0)} km/h, height ${(Math.max(...elev) - Math.min(...elev)).toFixed(1)} m, steepest ${(slope * 100).toFixed(0)} %, nearest parts ${nearest.toFixed(0)} m, joker to main ${jokerNear.toFixed(0)} m`);
console.log(`check: model on the test stage ${model.time.toFixed(1)} s, physics 13.0 s (npm run sim)`);
console.table(rows);

// The real car and the autonomous driver on the planned layout, one lap from a
// standing start: gives the lap time and shows whether the jumps can be driven.
await initPhysics();
const solo = new Track({ ...STAGE_ONE, segments: segments(), halfWidth: HALF_WIDTH, padRadius: HALF_WIDTH, elevation: ELEVATION, startAt: 6, finishAt: 1185 });
const plain = solo.surface.bind(solo);
solo.surface = (p, x, z) => { const g = plain(p, x, z); return g === 'gravel' && asphalt(p.s) ? 'asphalt' : g; };
const sim = new Sim({ track: solo });
const flights: { s: number; time: number; kmh: number }[] = [];
const speeds = new Array<number>(LENGTH + 1).fill(NaN);
let flight = 0, edge = -Infinity, topSpeed = 0, hardest = 0;
for (let i = 0; i < 100 / DT && sim.lastRun === null; i++) {
  const c = sim.step(sim.autoInput());
  const p = solo.locate(c.position.x, c.position.z);
  speeds[Math.round(p.s)] = c.speed * 3.6;
  if (c.airborne > flight) flight = c.airborne;
  else if (flight > 0) { if (flight > 0.2) flights.push({ s: Math.round(p.s), time: +flight.toFixed(2), kmh: Math.round(c.speed * 3.6) }); flight = 0; }
  if (process.argv.includes('--trace') && i % 15 === 0 && (p.edge > -1.2 || c.airborne > 0)) console.log(`t ${(i * DT).toFixed(1)} s ${p.s.toFixed(0)} d ${p.d.toFixed(1)} line ${solo.sample(solo.line, p.s).toFixed(1)} edge ${p.edge.toFixed(1)} ${(c.speed * 3.6).toFixed(0)} km/h air ${c.airborne.toFixed(2)}`);
  edge = Math.max(edge, p.edge); topSpeed = Math.max(topSpeed, c.speed); hardest = Math.max(hardest, c.impact);
}
const standing = lap(solo, 6, 1185, asphalt, null, 1).time;
const driven = sim.lastRun;
const factor = driven === null ? NaN : driven / standing;
const lapTime = flying.time * factor;
console.log(`physics: standing lap ${driven?.toFixed(1) ?? 'no finish'} s (model ${standing.toFixed(1)} s, factor ${factor.toFixed(3)}) -> flying lap ${lapTime.toFixed(1)} s, top ${(topSpeed * 3.6).toFixed(0)} km/h, margin to edge ${(-edge).toFixed(1)} m, hardest hit ${hardest.toFixed(1)}`, flights);

const known = speeds.findIndex((v) => !Number.isNaN(v));
speeds[0] = speeds[known]!;
for (let i = 1; i <= LENGTH; i++) if (Number.isNaN(speeds[i])) speeds[i] = speeds[i - 1]!;

// ---- Drawing. Ink and series colours: validated for all pairs on white.
const INK = '#191919', SOFT = '#666666', GRID = '#e6e6e6';
const COLOR = { asphalt: '#257de0', gravel: '#f47230', joker: '#00b894' };
const W = 1600, H = 1470;
const pts = Array.from({ length: LENGTH + 1 }, (_, s) => track.position(LENGTH + (s === LENGTH ? 0 : s), 0));
// Turn the map so that it lies wide: x to the right, driving direction of the start to the left-up.
const minX = Math.min(...pts.map((p) => p.x)), maxX = Math.max(...pts.map((p) => p.x)), minZ = Math.min(...pts.map((p) => p.z)), maxZ = Math.max(...pts.map((p) => p.z));
const scale = Math.min(1060 / (maxZ - minZ), 700 / (maxX - minX));
const X = (p: { x: number; z: number }): number => 340 + (p.z - minZ) * scale;
const Y = (p: { x: number; z: number }): number => 190 + (p.x - minX) * scale;
const path = (from: number, to: number, off: (s: number) => number = () => 0): string => { let d = ''; for (let s = from; s <= to + 0.01; s += 2) { const p = track.position(LENGTH + s, off(s)); d += `${d ? 'L' : 'M'}${X(p).toFixed(1)} ${Y(p).toFixed(1)}`; } return d; };
const at = (s: number, d = 0): [number, number] => { const p = track.position(LENGTH + s, d); return [X(p), Y(p)]; };
const text = (x: number, y: number, t: string, o: { size?: number; weight?: number; fill?: string; anchor?: string } = {}): string => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${o.size ?? 20}" font-weight="${o.weight ?? 400}" fill="${o.fill ?? INK}" text-anchor="${o.anchor ?? 'start'}">${t}</text>`;
const out: string[] = [];
out.push(text(60, 62, 'Rallycross-Strecke, Plan für Phase 2', { size: 34, weight: 700 }));
out.push(text(60, 98, `${main.toFixed(0)} m · 7 Kurven · 14 m breit · ${Math.round((1 - share) * 100)} % Schotter, ${Math.round(share * 100)} % Asphalt · Joker Lap +${(withJoker - main).toFixed(0)} m`, { fill: SOFT, size: 22 }));
const band = 14 * scale;
out.push(`<path d="${path(j0 + 6, j1 - 6, jokerOut)}" fill="none" stroke="${COLOR.joker}" stroke-width="${(9 * scale).toFixed(1)}"/>`);
const spans: [number, number, boolean][] = [];
for (let s = 0, from = 0; s <= LENGTH; s += 2) if (s === LENGTH || asphalt(s) !== asphalt(from)) { spans.push([from, s, asphalt(from)]); from = s; }
for (const [a, b] of spans) out.push(`<path d="${path(a, b)}" fill="none" stroke="#fff" stroke-width="${(band + 4).toFixed(1)}"/>`);
for (const [a, b, hard] of spans) out.push(`<path d="${path(a, b - (b === LENGTH ? 0 : 1))}" fill="none" stroke="${hard ? COLOR.asphalt : COLOR.gravel}" stroke-width="${band.toFixed(1)}"/>`);
for (const s of [60, 380, 640, 1010]) { const [x, y] = at(s), [x2, y2] = at(s + 3); const r = (Math.atan2(y2 - y, x2 - x) * 180) / Math.PI; out.push(`<path d="M-9 -10L9 0L-9 10" fill="none" stroke="#fff" stroke-width="4" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${r.toFixed(0)})"/>`); }
{ const [ax, ay] = at(START, -HALF_WIDTH), [bx, by] = at(START, HALF_WIDTH); out.push(`<path d="M${ax} ${ay}L${bx} ${by}" stroke="${INK}" stroke-width="7"/>`); const [tx, ty] = at(START, 17); out.push(text(tx, ty + 6, 'Start und Ziel', { weight: 700, anchor: 'middle' })); }
BENDS.forEach((b, i) => { const { from, to } = starts[i]!; const mid = (from + to) / 2; const [x, y] = at(mid, [22, 27, 24, 24, -30, -27, -27][i]!); out.push(text(x, y + 2, b.name, { weight: 700, size: 24, anchor: 'middle' })); out.push(text(x, y + 24, `R ${b.radius} m`, { size: 17, fill: SOFT, anchor: 'middle' })); });
const JUMPS = [286, 622];
JUMPS.forEach((s, i) => { const [ax, ay] = at(s, -HALF_WIDTH - 1.5), [bx, by] = at(s, HALF_WIDTH + 1.5); out.push(`<path d="M${ax} ${ay}L${bx} ${by}" stroke="${INK}" stroke-width="4"/>`); const [tx, ty] = at(s, i === 0 ? 26 : 20); out.push(text(tx, ty + 6, `Sprung ${i + 1}`, { weight: 700, anchor: 'middle' })); });
{ const m = (starts[4]!.from + starts[4]!.to) / 2; const [x, y] = at(m, JOKER_OUT + 13); out.push(text(x, y, 'Joker Lap', { weight: 700, anchor: 'middle' })); }
// Legend, scale, sun.
[['Schotter', COLOR.gravel], ['Asphalt', COLOR.asphalt], ['Joker Lap (Schotter)', COLOR.joker]].forEach(([t, c], i) => { out.push(`<rect x="1290" y="${190 + i * 38}" width="30" height="16" rx="3" fill="${c}"/>`, text(1332, 205 + i * 38, t!)); });
out.push(`<path d="M1290 340H${(1290 + 50 * scale).toFixed(1)}" stroke="${INK}" stroke-width="3"/>`, text(1290, 370, '50 m', { fill: SOFT }));
[`Runde etwa ${lapTime.toFixed(0)} s`, `6 Runden etwa ${Math.floor((lapTime * 6 + loss * factor + 4) / 60)}:${String(Math.round((lapTime * 6 + loss * factor + 4) % 60)).padStart(2, '0')} min`, `Spitze etwa ${(topSpeed * 3.6).toFixed(0)} km/h`, `Joker kostet etwa ${de(loss * factor, 0)} s`, `Höhenunterschied ${de(Math.max(...elev) - Math.min(...elev))} m`].forEach((t, i) => out.push(text(1290, 440 + i * 34, t, { size: 21, weight: i === 0 ? 700 : 400 })));

// Two charts below, same distance axis.
const px0 = 120, px1 = 1540;
const sx = (s: number): number => lerp(px0, px1, s / LENGTH);
const chart = (top: number, height: number, title: string, values: number[], lo: number, hi: number, step: number, unit: string): void => {
  const sy = (v: number): number => top + height - ((v - lo) / (hi - lo)) * height;
  out.push(text(60, top - 22, title, { weight: 700, size: 22 }));
  for (let v = lo; v <= hi + 1e-6; v += step) out.push(`<path d="M${px0} ${sy(v).toFixed(1)}H${px1}" stroke="${GRID}"/>`, text(px0 - 12, sy(v) + 6, `${v}`, { anchor: 'end', size: 17, fill: SOFT }));
  out.push(text(px0 - 12, top - 22 + 0, '', {}), text(px1, top - 22, unit, { anchor: 'end', size: 17, fill: SOFT }));
  const d = values.map((v, s) => `${s ? 'L' : 'M'}${sx(s).toFixed(1)} ${sy(v).toFixed(1)}`).join('');
  out.push(`<path d="${d}L${px1} ${top + height}L${px0} ${top + height}Z" fill="${INK}" fill-opacity="0.07"/>`, `<path d="${d}" fill="none" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`);
};
const T1 = 975, T2 = 1235;
chart(T1, 130, 'Höhenprofil', elev, -2, 8, 2, 'Meter über Start');
chart(T2, 160, 'Tempo des autonomen Fahrers, stehender Start', speeds, 0, 150, 50, 'km/h');
for (const top of [T1 + 130 + 6, T2 + 160 + 6]) for (const [a, b, hard] of spans) out.push(`<rect x="${sx(a).toFixed(1)}" y="${top}" width="${(sx(b) - sx(a) - (b === LENGTH ? 0 : 2)).toFixed(1)}" height="9" fill="${hard ? COLOR.asphalt : COLOR.gravel}"/>`);
BENDS.forEach((b, i) => { const { from, to } = starts[i]!; out.push(text(sx((from + to) / 2), T1 + 130 + 38, b.name, { anchor: 'middle', size: 17, weight: 700 })); });
JUMPS.forEach((s, i) => out.push(text(sx(s), T1 + 130 - ((elev[s]! + 2) / 10) * 130 - 12, `Sprung ${i + 1}`, { anchor: 'middle', size: 17 })));
for (let s = 0; s <= LENGTH; s += 200) out.push(text(sx(s), T2 + 160 + 38, `${s} m`, { anchor: 'middle', size: 17, fill: SOFT }));
fs.writeFileSync(new URL('../docs/plans/rallycross.svg', import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Arial, Helvetica, sans-serif"><rect width="${W}" height="${H}" fill="#fff"/>${out.join('\n')}</svg>\n`);
