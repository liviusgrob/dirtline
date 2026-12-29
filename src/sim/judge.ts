// Watches one car and notes what went wrong: off the road, spun, hit something.
// The driver rating, the tutorial and the tests all count with these rules.

import type { Car } from './car.ts';
import { rotate, v3, wrapAngle } from './math.ts';
import { DT, type Hit } from './sim.ts';
import type { Track, TrackPoint } from './track.ts';

/** All four wheels past the edge of the road. */
const OFF = 0.85;
/** The nose points this far away from the course. */
const SPIN = 1.25;
/** Change of speed in m/s against something solid that ends a clean lap. */
const CRASH = 2.5;

export class Judge {
  offs = 0;
  spins = 0;
  crashes = 0;
  /** Seconds in the present trouble, for putting the car back. */
  offFor = 0;
  stuckFor = 0;
  turnedFor = 0;
  /** Angle between nose and course, and between nose and travel (radians). */
  turned = 0;
  slide = 0;
  private wasOff = false;
  private wasTurned = false;
  private calm = 0;
  private hit = 0;

  get mistakes(): number { return this.offs + this.spins + this.crashes; }

  /** After the car was put back: the trouble is over, the count stays. */
  settle(): void { this.offFor = this.stuckFor = this.turnedFor = 0; this.wasOff = this.wasTurned = false; }

  step(track: Track, car: Car, at: TrackPoint, hits: readonly Hit[], index: number, moving: boolean): void {
    const st = car.state;
    const f = rotate(st.rotation, v3(0, 0, 1)), up = rotate(st.rotation, v3(0, 1, 0));
    this.turned = wrapAngle(Math.atan2(f.x, f.z) - track.sample(track.heading, at.s));
    const speed = Math.hypot(st.velocity.x, st.velocity.z);
    this.slide = speed > 3 ? wrapAngle(Math.atan2(st.velocity.x, st.velocity.z) - Math.atan2(f.x, f.z)) : 0;

    // In the air over a verge nothing is lost yet.
    const off = at.edge > OFF && st.airborne < 0.1;
    if (off && !this.wasOff) { this.offs++; this.wasOff = true; }
    this.offFor = at.edge > OFF ? this.offFor + DT : 0;
    this.calm = at.edge < 0 ? this.calm + DT : 0;
    if (this.calm > 0.5) this.wasOff = false;

    const turned = Math.abs(this.turned) > SPIN;
    if (turned && !this.wasTurned) { this.spins++; this.wasTurned = true; }
    if (Math.abs(this.turned) < 0.6) this.wasTurned = false;
    this.turnedFor = turned || up.y < 0.4 ? this.turnedFor + DT : 0;

    this.stuckFor = moving && speed < 1.6 ? this.stuckFor + DT : 0;
    this.hit -= DT;
    for (const h of hits) if (h.car === index && h.other < 0 && h.power > CRASH) { if (this.hit <= 0) this.crashes++; this.hit = 1.5; }
  }
}
