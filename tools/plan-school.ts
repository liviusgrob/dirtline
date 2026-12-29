// Plan of the training ground:  node tools/plan-school.ts  ->  docs/plans/training.svg and the figures.
// Every time and speed comes from the autonomous driver with the real car physics.
import fs from 'node:fs';
import { lerp } from '../src/sim/math.ts';
import { bendsOf, Track } from '../src/sim/track.ts';
import { DT, initPhysics, Sim } from '../src/sim/sim.ts';
import { Driver } from '../src/sim/driver.ts';
import { STRETCHES, TRAINING } from '../src/sim/training.ts';

const track = new Track(TRAINING);
const LENGTH = Math.round(track.length);
const JOKER = TRAINING.joker!;
const de = (v: number, digits = 1): string => v.toFixed(digits).replace('.', ',');
const asphalt = (s: number): boolean => track.sample(track.tarmac, s) > 0.5;
const jokerOut = (s: number): number => track.sample(track.jokerOffset, s);
const bends = bendsOf(TRAINING);
const share = Array.from({ length: LENGTH }, (_, s) => asphalt(s)).filter(Boolean).length / LENGTH;
const elev = Array.from({ length: LENGTH + 1 }, (_, s) => track.sample(track.elevation, s));

await initPhysics();
const drive = (joker: boolean): { lap: number; speeds: number[]; air: number; edge: number } => {
  const sim = new Sim({ track });
  const driver = new Driver(track, sim.tuning, 0.92, joker ? track.jokerLine : track.main);
  sim.put(0, 2, 0);
  const speeds = new Array<number>(LENGTH + 1).fill(NaN);
  let before = 0, begun = 0, lap = 0, air = 0, edge = -Infinity;
  for (let i = 0; i < 200 / DT && !lap; i++) {
    const c = sim.step(driver.drive(sim.car));
    const p = track.locate(c.position.x, c.position.z);
    if (before > LENGTH - 60 && p.s < 60) { if (begun) lap = i * DT - begun; begun = i * DT; }
    before = p.s;
    if (begun) { speeds[Math.round(p.s)] = c.speed * 3.6; air = Math.max(air, c.airborne); edge = Math.max(edge, p.edge); }
  }
  for (let i = 1; i <= LENGTH; i++) if (Number.isNaN(speeds[i]!)) speeds[i] = speeds[i - 1]!;
  return { lap, speeds, air, edge };
};
const main = drive(false), extra = drive(true);
console.log(`length ${LENGTH} m, asphalt ${(share * 100).toFixed(0)} %, height ${(Math.max(...elev) - Math.min(...elev)).toFixed(1)} m, lap ${main.lap.toFixed(1)} s, joker ${extra.lap.toFixed(1)} s, longest flight ${main.air.toFixed(2)} s, margin ${(-main.edge).toFixed(1)} / ${(-extra.edge).toFixed(1)} m, top ${Math.max(...main.speeds).toFixed(0)} km/h`);
console.table(bends.map((b) => ({ from: Math.round(b.from), turn: `${Math.abs(b.turn)}° ${b.turn < 0 ? 'rechts' : 'links'}`, radius: Math.round(b.radius), 'min km/h': Math.round(Math.min(...main.speeds.slice(Math.floor(b.from), Math.ceil(b.to)))) })));

// ---- Drawing, in the colours of the rallycross plan.
const INK = '#191919', SOFT = '#666666', GRID = '#e6e6e6';
const COLOR = { asphalt: '#257de0', gravel: '#f47230', joker: '#00b894' };
const W = 1600, H = 1500;
const pts = Array.from({ length: LENGTH + 1 }, (_, s) => track.position(s % LENGTH, 0));
// Turned so that the runway stands upright on the left.
const turn = track.sample(track.heading, 340);
const flat = (p: { x: number; z: number }): [number, number] => [-(p.x * Math.cos(turn) - p.z * Math.sin(turn)), -(p.x * Math.sin(turn) + p.z * Math.cos(turn))];
const all = pts.map(flat);
const minX = Math.min(...all.map((p) => p[0])), maxX = Math.max(...all.map((p) => p[0])), minY = Math.min(...all.map((p) => p[1]));
const maxY = Math.max(...all.map((p) => p[1]));
const scale = Math.min(620 / (maxX - minX), 760 / (maxY - minY));
const pt = (p: { x: number; z: number }): [number, number] => { const [a, b] = flat(p); return [300 + (a - minX) * scale, 190 + (b - minY) * scale]; };
const at = (s: number, d = 0): [number, number] => pt(track.position((s + LENGTH) % LENGTH, d));
const text = (x: number, y: number, t: string, o: { size?: number; weight?: number; fill?: string; anchor?: string } = {}): string => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${o.size ?? 20}" font-weight="${o.weight ?? 400}" fill="${o.fill ?? INK}" text-anchor="${o.anchor ?? 'start'}">${t}</text>`;
const area = (from: number, to: number, half: (s: number) => number, off: (s: number) => number = () => 0): string => {
  const l: string[] = [], r: string[] = [];
  for (let s = from; s <= to + 0.01; s += 2) { const [a, b] = at(s, off(s) + half(s)), [c, d] = at(s, off(s) - half(s)); l.push(`${a.toFixed(1)} ${b.toFixed(1)}`); r.push(`${c.toFixed(1)} ${d.toFixed(1)}`); }
  return `M${l.join('L')}L${r.reverse().join('L')}Z`;
};
const out: string[] = [];
out.push(text(60, 62, 'Trainingsgelände der Rally School', { size: 34, weight: 700 }));
out.push(text(60, 98, `«Falkenried», ein alter Flugplatz · ${LENGTH} m Rundkurs · 14 bis 20 m breit · ${Math.round(share * 100)} % Asphalt, ${Math.round((1 - share) * 100)} % Schotter`, { fill: SOFT, size: 22 }));
// The free space around: a car that leaves the road meets grass, not a wall.
out.push(`<path d="${area(0, LENGTH, () => 32)}" fill="#eef1e8"/>`);
out.push(`<path d="${area(JOKER.from + 6, JOKER.to - 6, () => JOKER.halfWidth, jokerOut)}" fill="${COLOR.joker}"/>`);
const spans: [number, number, boolean][] = [];
for (let s = 0, from = 0; s <= LENGTH; s += 2) if (s >= LENGTH - 1 || asphalt(s) !== asphalt(from)) { spans.push([from, s, asphalt(from)]); from = s; }
for (const [a, b, hard] of spans) out.push(`<path d="${area(a, b, (s) => track.half(s))}" fill="${hard ? COLOR.asphalt : COLOR.gravel}"/>`);
for (const s of [80, 420, 570, 1010]) { const [x, y] = at(s), [x2, y2] = at(s + 3); out.push(`<path d="M-9 -10L9 0L-9 10" fill="none" stroke="#fff" stroke-width="4" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${((Math.atan2(y2 - y, x2 - x) * 180) / Math.PI).toFixed(0)})"/>`); }

const LESSONS: { id: keyof typeof STRETCHES; name: string; note: string; label: [number, number]; anchor?: string }[] = [
  { id: 'gas', name: 'Gas geben', note: '140 m gerade Bahn', label: [78, 27], anchor: 'middle' },
  { id: 'steer', name: 'Lenken', note: 'drei Tore, 20 m breit', label: [276, 16], anchor: 'end' },
  { id: 'brake', name: 'Bremsen', note: '90°, R 24 m', label: [440, 16], anchor: 'end' },
  { id: 'lift', name: 'Gas wegnehmen', note: '50° links, R 48 m', label: [568, 26], anchor: 'middle' },
  { id: 'drift', name: 'Drift', note: '140°, R 27 m, Schotter', label: [768, 17] },
  { id: 'catch', name: 'Gegenlenken', note: 'Schotterplatz, 20 m breit', label: [846, 16] },
  { id: 'jump', name: 'Sprung', note: '2 m Rampe, lange Landung', label: [936, 16] },
  { id: 'joker', name: 'Joker Lap', note: 'Schlaufe links aussen', label: [1104, 28] },
];
LESSONS.forEach((l, i) => {
  const [a, b] = STRETCHES[l.id];
  for (const s of [a, b]) { const half = track.half(s) + 3; const [ax, ay] = at(s, -half), [bx, by] = at(s, half); out.push(`<path d="M${ax.toFixed(1)} ${ay.toFixed(1)}L${bx.toFixed(1)} ${by.toFixed(1)}" stroke="${s === a ? INK : SOFT}" stroke-width="${s === a ? 4 : 2}"/>`); }
  const [x, y] = at(...l.label);
  out.push(text(x, y, `${i + 1} ${l.name}`, { weight: 700, size: 21, anchor: l.anchor }), text(x, y + 24, l.note, { size: 17, fill: SOFT, anchor: l.anchor }));
});
// The three gates, the ramp, and what stands in the middle.
for (const [s, d] of [[240, 2.6], [276, -2.6], [312, 2.6]] as const) { const [ax, ay] = at(s, d - 3.2), [bx, by] = at(s, d + 3.2); out.push(`<path d="M${ax} ${ay}L${bx} ${by}" stroke="#ffc247" stroke-width="6"/>`); }
{ const [ax, ay] = at(938, -8), [bx, by] = at(938, 8); out.push(`<path d="M${ax} ${ay}L${bx} ${by}" stroke="#fff" stroke-width="5"/>`); }
const spot = (s: number, d: number, w: number, h: number, name: string): void => { const [x, y] = at(s, d); out.push(`<rect x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" width="${w}" height="${h}" rx="4" fill="#d5dbd9"/>`, text(x, y + 6, name, { size: 17, anchor: 'middle' })); };
spot(300, -95, 210, 88, 'Fahrerlager, Hangar');
spot(400, -95, 170, 40, 'Windsack, Tower');
const x0 = 1130;
[['Asphalt', COLOR.asphalt], ['Schotter', COLOR.gravel], ['Joker Lap (Schotter)', COLOR.joker], ['Auslauf, flache Wiese', '#dfe5d4'], ['Tor', '#ffc247']].forEach(([t, c], i) => { out.push(`<rect x="${x0}" y="${190 + i * 36}" width="30" height="16" rx="3" fill="${c}"/>`, text(x0 + 42, 205 + i * 36, t!)); });
out.push(`<path d="M${x0} 400H${(x0 + 50 * scale).toFixed(1)}" stroke="${INK}" stroke-width="3"/>`, text(x0, 430, '50 m', { fill: SOFT }));
[`Runde am Stück ${de(main.lap)} s`, `Schule etwa 2:00 min plus Schlussrennen`, `Spitze ${Math.max(...main.speeds).toFixed(0)} km/h`, `Höhenunterschied ${de(Math.max(...elev) - Math.min(...elev))} m`, `Flug am Sprung ${de(main.air, 2)} s`, `Auslauf rundum mindestens 24 m`].forEach((t, i) => out.push(text(x0, 500 + i * 33, t, { size: 20, weight: i === 0 ? 700 : 400 })));

const px0 = 120, px1 = 1540;
const sx = (s: number): number => lerp(px0, px1, s / LENGTH);
const chart = (top: number, height: number, title: string, values: number[], lo: number, hi: number, step: number, unit: string): void => {
  const sy = (v: number): number => top + height - ((v - lo) / (hi - lo)) * height;
  out.push(text(60, top - 22, title, { weight: 700, size: 22 }), text(px1, top - 22, unit, { anchor: 'end', size: 17, fill: SOFT }));
  for (let v = lo; v <= hi + 1e-6; v += step) out.push(`<path d="M${px0} ${sy(v).toFixed(1)}H${px1}" stroke="${GRID}"/>`, text(px0 - 12, sy(v) + 6, `${v}`, { anchor: 'end', size: 17, fill: SOFT }));
  const d = values.map((v, s) => `${s ? 'L' : 'M'}${sx(s).toFixed(1)} ${sy(v).toFixed(1)}`).join('');
  out.push(`<path d="${d}L${px1} ${top + height}L${px0} ${top + height}Z" fill="${INK}" fill-opacity="0.07"/>`, `<path d="${d}" fill="none" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`);
};
const T1 = 1040, T2 = 1290;
chart(T1, 110, 'Höhenprofil', elev, -1, 3, 1, 'Meter');
chart(T2, 130, 'Tempo des autonomen Fahrers, Runde am Stück', main.speeds, 0, 150, 50, 'km/h');
for (const top of [T1 + 116, T2 + 136]) for (const [a, b, hard] of spans) out.push(`<rect x="${sx(a).toFixed(1)}" y="${top}" width="${(sx(b) - sx(a)).toFixed(1)}" height="9" fill="${hard ? COLOR.asphalt : COLOR.gravel}"/>`);
LESSONS.forEach((l, i) => { const [a, b] = STRETCHES[l.id]; out.push(text(sx((a + b) / 2), T1 + 148, String(i + 1), { anchor: 'middle', size: 18, weight: 700 })); });
for (let s = 0; s <= LENGTH; s += 200) out.push(text(sx(s), T2 + 168, `${s} m`, { anchor: 'middle', size: 17, fill: SOFT }));
fs.writeFileSync(new URL('../docs/plans/training.svg', import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Arial, Helvetica, sans-serif"><rect width="${W}" height="${H}" fill="#fff"/>${out.join('\n')}</svg>\n`);
