// Plan of the rallycross track:  npm run plan  ->  docs/plans/rallycross.svg and the figures.
// Every time and speed comes from the autonomous driver with the real car physics.
import fs from 'node:fs';
import { lerp } from '../src/sim/math.ts';
import { bendsOf, RALLYCROSS, Track } from '../src/sim/track.ts';
import { DT, initPhysics, Sim } from '../src/sim/sim.ts';
import { Driver } from '../src/sim/driver.ts';

const track = new Track(RALLYCROSS);
const LENGTH = track.length;
const HALF_WIDTH = RALLYCROSS.halfWidth;
const JOKER = RALLYCROSS.joker!;
const START = RALLYCROSS.startAt;
const de = (v: number, digits = 1): string => v.toFixed(digits).replace('.', ',');
const asphalt = (s: number): boolean => track.sample(track.tarmac, s) > 0.5;
const jokerOut = (s: number): number => track.sample(track.jokerOffset, s);
const starts = bendsOf(RALLYCROSS);
const BENDS = starts.map((b, i) => ({ ...b, name: `T${i + 1}`, radius: Math.round(b.radius), straight: b.from - (i ? starts[i - 1]!.to : 0) }));

const centre = (off: (s: number) => number): number => { let l = 0; let q = track.position(0, off(0)); for (let s = 1; s <= LENGTH; s++) { const p = track.position(s, off(s)); l += Math.hypot(p.x - q.x, p.z - q.z); q = p; } return l; };
const main = centre(() => 0), withJoker = centre(jokerOut);
const share = Array.from({ length: LENGTH }, (_, s) => asphalt(s)).filter(Boolean).length / LENGTH;
const elev = Array.from({ length: LENGTH + 1 }, (_, s) => track.sample(track.elevation, s));
const slope = Math.max(...elev.map((h, i) => (i > 9 ? Math.abs(h - elev[i - 10]!) / 10 : 0)));
let nearest = Infinity;
for (let a = 0; a < LENGTH; a += 3) for (let b = a + 80; b < LENGTH; b += 3) { if (LENGTH - (b - a) < 80) continue; const p = track.position(a, 0), q = track.position(b, 0); nearest = Math.min(nearest, Math.hypot(p.x - q.x, p.z - q.z)); }

// Three laps in a row: from the grid, flying, and with the joker lane.
await initPhysics();
const sim = new Sim({ track });
const lines = [new Driver(track, sim.tuning), new Driver(track, sim.tuning, 0.92, track.jokerLine)];
sim.put(0, START - 8, 0);
const laps: number[] = [];
const flights: { s: number; time: number; kmh: number }[] = [];
const speeds = new Array<number>(LENGTH + 1).fill(NaN);
const pull = BENDS.map(() => 0);
let previous = START - 8, begun = 0, flight = 0, edge = -Infinity, topSpeed = 0;
for (let i = 0; i < 240 / DT && laps.length < 3; i++) {
  const c = sim.step(lines[laps.length === 2 ? 1 : 0]!.drive(sim.car));
  const p = track.locate(c.position.x, c.position.z);
  if (previous < START && p.s >= START && p.s < START + 50) { if (begun > 0) laps.push(i * DT - begun); begun = i * DT; }
  previous = p.s;
  edge = Math.max(edge, p.edge); topSpeed = Math.max(topSpeed, c.speed);
  if (laps.length === 1) {
    speeds[Math.round(p.s)] = c.speed * 3.6;
    const v = Math.hypot(c.velocity.x, c.velocity.z);
    BENDS.forEach((b, k) => { if (p.s > b.from && p.s < b.to) pull[k] = Math.max(pull[k]!, (v * v * Math.abs(track.sample(track.lineCurvature, p.s))) / 9.81); });
    if (c.airborne > flight) flight = c.airborne;
    else if (flight > 0) { if (flight > 0.2) flights.push({ s: Math.round(p.s - flight * c.speed), time: +flight.toFixed(2), kmh: Math.round(c.speed * 3.6) }); flight = 0; }
  }
}
const [standing, lapTime, jokerLap] = laps as [number, number, number];
const loss = jokerLap - lapTime;
for (let i = 1; i <= LENGTH; i++) if (Number.isNaN(speeds[i]!)) speeds[i] = speeds[i - 1]!;
speeds[0] = speeds[LENGTH]!;
const race = standing + 4 * lapTime + jokerLap;
console.log(`length ${main.toFixed(1)} m, joker +${(withJoker - main).toFixed(1)} m, asphalt ${(share * 100).toFixed(0)} %, height ${(Math.max(...elev) - Math.min(...elev)).toFixed(1)} m, steepest ${(slope * 100).toFixed(0)} %, nearest parts ${nearest.toFixed(0)} m`);
console.log(`laps driven: standing ${standing.toFixed(1)} s, flying ${lapTime.toFixed(1)} s, joker ${jokerLap.toFixed(1)} s (+${loss.toFixed(1)} s), race ${race.toFixed(0)} s, top ${(topSpeed * 3.6).toFixed(0)} km/h, margin to the edge ${(-edge).toFixed(1)} m`, flights);
console.table(BENDS.map((b, i) => ({ bend: b.name, turn: `${Math.round(Math.abs(b.turn))}° ${b.turn < 0 ? 'rechts' : 'links'}`, radius: b.radius, straightBefore: Math.round(b.straight), at: Math.round(b.from), 'min km/h': Math.round(Math.min(...speeds.slice(Math.floor(b.from), Math.ceil(b.to)))), 'max g': pull[i]!.toFixed(2), soil: asphalt(b.from) ? 'Asphalt' : 'Schotter' })));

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
out.push(text(60, 62, 'Rallycross-Strecke, Phase 2', { size: 34, weight: 700 }));
out.push(text(60, 98, `${main.toFixed(0)} m · 7 Kurven · 14 m breit · ${Math.round((1 - share) * 100)} % Schotter, ${Math.round(share * 100)} % Asphalt · Joker Lap +${(withJoker - main).toFixed(0)} m`, { fill: SOFT, size: 22 }));
const band = 14 * scale;
out.push(`<path d="${path(JOKER.from + 6, JOKER.to - 6, jokerOut)}" fill="none" stroke="${COLOR.joker}" stroke-width="${(9 * scale).toFixed(1)}"/>`);
const spans: [number, number, boolean][] = [];
for (let s = 0, from = 0; s <= LENGTH; s += 2) if (s === LENGTH || asphalt(s) !== asphalt(from)) { spans.push([from, s, asphalt(from)]); from = s; }
for (const [a, b] of spans) out.push(`<path d="${path(a, b)}" fill="none" stroke="#fff" stroke-width="${(band + 4).toFixed(1)}"/>`);
for (const [a, b, hard] of spans) out.push(`<path d="${path(a, b - (b === LENGTH ? 0 : 1))}" fill="none" stroke="${hard ? COLOR.asphalt : COLOR.gravel}" stroke-width="${band.toFixed(1)}"/>`);
for (const s of [60, 380, 640, 1010]) { const [x, y] = at(s), [x2, y2] = at(s + 3); const r = (Math.atan2(y2 - y, x2 - x) * 180) / Math.PI; out.push(`<path d="M-9 -10L9 0L-9 10" fill="none" stroke="#fff" stroke-width="4" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${r.toFixed(0)})"/>`); }
{ const [ax, ay] = at(START, -HALF_WIDTH), [bx, by] = at(START, HALF_WIDTH); out.push(`<path d="M${ax} ${ay}L${bx} ${by}" stroke="${INK}" stroke-width="7"/>`); const [tx, ty] = at(START, 17); out.push(text(tx, ty + 6, 'Start und Ziel', { weight: 700, anchor: 'middle' })); }
BENDS.forEach((b, i) => { const { from, to } = starts[i]!; const mid = (from + to) / 2; const [x, y] = at(mid, [22, 27, 24, 24, -30, -27, -27][i]!); out.push(text(x, y + 2, b.name, { weight: 700, size: 24, anchor: 'middle' })); out.push(text(x, y + 24, `R ${b.radius} m`, { size: 17, fill: SOFT, anchor: 'middle' })); });
const JUMPS = [286, 622];
JUMPS.forEach((s, i) => { const [ax, ay] = at(s, -HALF_WIDTH - 1.5), [bx, by] = at(s, HALF_WIDTH + 1.5); out.push(`<path d="M${ax} ${ay}L${bx} ${by}" stroke="${INK}" stroke-width="4"/>`); const [tx, ty] = at(s, i === 0 ? 26 : 20); out.push(text(tx, ty + 6, `Sprung ${i + 1}`, { weight: 700, anchor: 'middle' })); });
{ const m = (starts[4]!.from + starts[4]!.to) / 2; const [x, y] = at(m, JOKER.out + 14); out.push(text(x, y, 'Joker Lap', { weight: 700, anchor: 'middle' })); }
// Legend, scale, sun.
[['Schotter', COLOR.gravel], ['Asphalt', COLOR.asphalt], ['Joker Lap (Schotter)', COLOR.joker]].forEach(([t, c], i) => { out.push(`<rect x="1290" y="${190 + i * 38}" width="30" height="16" rx="3" fill="${c}"/>`, text(1332, 205 + i * 38, t!)); });
out.push(`<path d="M1290 340H${(1290 + 50 * scale).toFixed(1)}" stroke="${INK}" stroke-width="3"/>`, text(1290, 370, '50 m', { fill: SOFT }));
[`Runde ${de(lapTime)} s`, `6 Runden etwa ${Math.floor(race / 60)}:${String(Math.round(race % 60)).padStart(2, '0')} min`, `Spitze etwa ${(topSpeed * 3.6).toFixed(0)} km/h`, `Joker kostet ${de(loss)} s`, `Höhenunterschied ${de(Math.max(...elev) - Math.min(...elev))} m`].forEach((t, i) => out.push(text(1290, 440 + i * 34, t, { size: 21, weight: i === 0 ? 700 : 400 })));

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
chart(T2, 160, 'Tempo des autonomen Fahrers, fliegende Runde', speeds, 0, 150, 50, 'km/h');
for (const top of [T1 + 130 + 6, T2 + 160 + 6]) for (const [a, b, hard] of spans) out.push(`<rect x="${sx(a).toFixed(1)}" y="${top}" width="${(sx(b) - sx(a) - (b === LENGTH ? 0 : 2)).toFixed(1)}" height="9" fill="${hard ? COLOR.asphalt : COLOR.gravel}"/>`);
BENDS.forEach((b, i) => { const { from, to } = starts[i]!; out.push(text(sx((from + to) / 2), T1 + 130 + 38, b.name, { anchor: 'middle', size: 17, weight: 700 })); });
JUMPS.forEach((s, i) => out.push(text(sx(s), T1 + 130 - ((elev[s]! + 2) / 10) * 130 - 12, `Sprung ${i + 1}`, { anchor: 'middle', size: 17 })));
for (let s = 0; s <= LENGTH; s += 200) out.push(text(sx(s), T2 + 160 + 38, `${s} m`, { anchor: 'middle', size: 17, fill: SOFT }));
fs.writeFileSync(new URL('../docs/plans/rallycross.svg', import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Arial, Helvetica, sans-serif"><rect width="${W}" height="${H}" fill="#fff"/>${out.join('\n')}</svg>\n`);
