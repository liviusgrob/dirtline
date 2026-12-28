// Light and colour of the stage in one place. The numbers come from the HDRI
// (public/assets/sky/spaichingen_hill.json), the mood from docs/ASSETS.md.

import { Color, MathUtils, Vector3 } from 'three';

export interface SkyInfo {
  sunDirection: [number, number, number];
  sunElevation: number;
  sunIrradiance: [number, number, number];
  range: number;
  rowsFromZenith: number;
}

/** Compass direction of the sun: the last straight runs almost into it. */
const SUN_HEADING = MathUtils.degToRad(-108 + 17);

export const LOOK = {
  exposure: 1.62,
  sunBoost: 1.15,
  /** Extra light from the sky; a clear sky alone leaves shadows very dark. */
  skyBoost: 1.35,
  fogDensity: 0.0021,
  fogColor: new Color(0.40, 0.44, 0.50),
  fogSunColor: new Color(1.75, 1.18, 0.66),
  dustColor: new Color(0.60, 0.475, 0.345),
  shadowFar: 150,
};

export function sunDirection(info: SkyInfo): Vector3 {
  const e = MathUtils.degToRad(info.sunElevation);
  return new Vector3(Math.sin(SUN_HEADING) * Math.cos(e), Math.sin(e), Math.cos(SUN_HEADING) * Math.cos(e)).normalize();
}

/** Horizontal shift of the sky image that brings its sun to `sunDirection`. */
export function skyShift(info: SkyInfo): number {
  const image = Math.atan2(info.sunDirection[2], info.sunDirection[0]) / (2 * Math.PI);
  const s = sunDirection(info);
  return Math.atan2(s.z, s.x) / (2 * Math.PI) + 0.5 - image;
}
