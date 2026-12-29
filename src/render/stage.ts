// A place to drive: course, ground, plants and everything beside the road. Only
// one place is in the picture; the other one waits ready on the graphics card,
// so that going from one to the other takes no longer than a cut.

import { Group, type Texture, type Vector3 } from 'three';
import { circuitItems, obstaclesFrom, trainingItems } from '../sim/layout.ts';
import type { Obstacle } from '../sim/sim.ts';
import { Track, type TrackDef } from '../sim/track.ts';
import { Airfield } from './airfield.ts';
import type { Assets } from './assets.ts';
import { Fields } from './field.ts';
import { Ground } from './ground.ts';
import { Guide } from './guide.ts';
import type { Lighting } from './lighting.ts';
import { Plants, treeSpots } from './plants.ts';
import { Props } from './props.ts';

export interface StageOptions { grass: number; bushes: number; stones: number; detail: number }

export class Stage {
  readonly group = new Group();
  readonly track: Track;
  readonly obstacles: Obstacle[];
  readonly fields: Fields;
  readonly ground: Ground;
  readonly guide: Guide;
  /** Pace of the driver the line on the road was made for; other tuning makes another line. */
  laid = 0;

  constructor(def: TrackDef, lighting: Lighting, sun: Vector3, noise: Texture, assets: Assets, o: StageOptions) {
    const track = this.track = new Track(def);
    const items = def.open ? trainingItems(track) : circuitItems(track);
    const trees = treeSpots(track, 1, sun);
    this.obstacles = obstaclesFrom(items, trees, track);
    this.ground = new Ground(track, lighting, assets.groundA, assets.groundB, noise);
    this.fields = new Fields(o.detail);
    this.guide = new Guide(track);
    this.group.add(this.ground.group, this.guide.group,
      new Plants(track, lighting, this.fields, trees, assets, assets, { grass: o.grass, bushes: o.bushes }).group,
      new Props(track, lighting, this.fields, items, assets, o.stones).group);
    if (def.open) this.group.add(new Airfield(lighting, items).group);
  }
}
