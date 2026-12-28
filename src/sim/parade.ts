// Eight cars in an endless loop on the test stage: whoever has passed the
// finish starts again. Gives the performance test a full field at all times.

import type { CarInput } from './car.ts';
import { DT, type Sim } from './sim.ts';

export class Parade {
  readonly sim: Sim;
  /** Cars moved to the start in the last step. */
  readonly moved: number[] = [];
  private readonly inputs: CarInput[] = [];
  private wait = 0;

  constructor(sim: Sim) {
    this.sim = sim;
  }

  step(): void {
    const { sim } = this;
    this.moved.length = 0;
    this.wait = Math.max(0, this.wait - DT);
    sim.cars.forEach((car, i) => {
      this.inputs[i] = sim.autoInput(i);
      const p = car.state.position;
      const at = sim.track.locate(p.x, p.z);
      const stuck = car.state.speed < 0.6 && sim.tick > 600;
      if ((at.s < sim.track.def.finishAt + 3 && !stuck) || this.wait > 0) return;
      sim.put(i, 5, i % 2 === 0 ? 1.7 : -1.7, 15);
      this.moved.push(i);
      this.wait = 1.1;
    });
    sim.step(this.inputs);
  }
}
