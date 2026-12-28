// Headless run: `npm run sim`. Phase 1 has one car; the 200 races of phase 2
// will build on the same loop.
import type { CarInput } from '../src/sim/car.ts';
import { dot, rotate, v3 } from '../src/sim/math.ts';
import { DT, initPhysics, Sim } from '../src/sim/sim.ts';
import { STAGE_ONE, Track } from '../src/sim/track.ts';
import { defaultTuning } from '../src/sim/tuning.ts';

await initPhysics();
const track = new Track(STAGE_ONE);
const input = (over: Partial<CarInput>): CarInput => ({ steer: 0, throttle: 0, brake: 0, handbrake: false, ...over });

function autonomous(steering: boolean, stability: boolean): Record<string, string | number> {
  const sim = new Sim({ track, assists: { steering, stability } });
  let top = 0, air = 0, edge = -Infinity, angle = 0, minBend = Infinity, longest = 0;
  for (let i = 0; i < 40 / DT && sim.lastRun === null; i++) {
    const s = sim.step(sim.autoInput());
    const at = track.locate(s.position.x, s.position.z);
    top = Math.max(top, s.speed);
    air = Math.max(air, s.airborne);
    if (s.airborne === 0 && air > longest) longest = air;
    edge = Math.max(edge, at.edge);
    if (s.speed > 6) {
      const left = rotate(s.rotation, v3(1, 0, 0));
      angle = Math.max(angle, Math.abs(Math.atan2(dot(s.velocity, left), s.speed)));
    }
    if (at.s > 118 && at.s < 170) minBend = Math.min(minBend, s.speed);
  }
  return {
    'steering help': steering ? 'on' : 'off', stability: stability ? 'on' : 'off',
    'run s': sim.lastRun?.toFixed(2) ?? 'no finish', 'top km/h': (top * 3.6).toFixed(0), 'slowest in bend km/h': (minBend * 3.6).toFixed(0),
    'longest jump s': air.toFixed(2), 'drift angle °': ((angle * 180) / Math.PI).toFixed(0), 'margin to edge m': (-edge).toFixed(1),
  };
}

console.log(`${track.def.name}: ${track.length} m, timed ${track.def.finishAt - track.def.startAt} m`);
console.table([autonomous(true, true), autonomous(true, false), autonomous(false, true), autonomous(false, false)]);

// Basic figures of the car, on the straights.
const sim = new Sim({ track: new Track({ ...STAGE_ONE, segments: [{ length: 700, turn: 0 }], elevation: [[0, 0], [700, 0]] }) });
for (let i = 0; i < 60; i++) sim.step();
const marks: Record<string, string> = {};
let t = 0;
while (sim.car.state.speed < 27.8 && t < 20) { sim.step(input({ throttle: 1 })); t += DT; if (!marks.a && sim.car.state.speed > 16.7) marks.a = t.toFixed(1); }
marks.b = t.toFixed(1);
const from = { ...sim.car.state.position };
while (sim.car.state.speed > 0.5) sim.step(input({ brake: 1 }));
const to = sim.car.state.position;
const d = defaultTuning();
console.log(`0–60 km/h ${marks.a} s, 0–100 km/h ${marks.b} s, 100–0 km/h ${Math.hypot(to.x - from.x, to.z - from.z).toFixed(0)} m (${d.mass} kg, ${d.enginePower} kW, grip ${d.gripGravel})`);
