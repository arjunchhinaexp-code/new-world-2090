// Things that change every frame and must not go through React: the world clock, the traffic
// mind, and the numbers the HUD reads out.

import { Vector3 } from 'three';
import { Mind, type Plan } from './riders';

export const world = {
  /** World-clock seconds since the page opened. */
  t: 0,
  /** When this frame's simulation work began, for the cost readout. */
  frameStart: 0,
  mind: new Mind(),
  /** The visitor's own trip, if one is under way. */
  ride: null as Plan | null,
  ridePos: new Vector3(),
  rideDir: new Vector3(1, 0, 0),
  telemetry: {
    azimuth: 0,
    elevation: 0,
    range: 0,
    cursor: null as Vector3 | null,
    laneCars: 0,
    trips: 0,
    closest: Infinity,
    fps: 60,
    /** Milliseconds of simulation and scene-update work per frame, smoothed. */
    cpuMs: 0,
  },
  /** Pointer in normalised device coordinates, for the dust. */
  pointer: { x: 0, y: 0, active: false },
};
