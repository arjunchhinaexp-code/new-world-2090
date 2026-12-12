# New World 2090

An interactive 3D simulator of a city in 2090. Nobody drives. Every car flies in its own moving
slot on a skylane, and one traffic mind at the top of the spire issues every slot. You look
round the megastructure from an orbital observatory, then take a car across it and see what the
same trip would have cost in a city of 2026.

Live: https://new-world-2090.vercel.app

## What you can do

- **Orbit and zoom** a floating megastructure (spire, planted living tiers under a dome, an
  orbital ring with a dock) over procedural terrain, with about 750 cars riding seven skylanes.
- **Visit four districts.** Click a tag on the structure, click the index on the left, scroll
  over the index, or press the arrow keys. The camera flies there and the HUD updates.
- **Plan a trip** between any two of six places and compare it with 2026, step by step.
- **Ride it.** Your car waits on its pad for a gap, lifts, climbs, slots in between two other
  cars, leaves the lane and sets down. The camera travels with it and can be orbited.
- **Ambient sound**, synthesised in the browser with the Web Audio API. Off until you ask.

## Stack

React 19, Three.js with `@react-three/fiber` and `@react-three/drei`, Tailwind CSS 4, Framer
Motion, Zustand, Vite, TypeScript, Vitest. No backend, no accounts, no tracking, no network
requests after the page loads (fonts are bundled).

```
src/components/world/   the 3D scene: megastructure, terrain, sky, mist, dust, traffic, camera
src/components/hud/     the instrument overlay: telemetry, district index and panel, transit console
src/shaders/            GLSL: terrain survey grid, atmospheric glow, sky, dust and running lights
src/lib/                skylanes, the traffic mind, the trip model, places, audio
src/state/              the small amount of state React needs to know about
tests/                  unit tests, including the no-collision proof
```

```bash
npm install
npm run dev      # http://localhost:5173
npm run test
npm run build
```

## How the traffic works (it is simulated, not animated)

- A **lane** is a closed loop with a fixed number of slots moving round it at lane speed. A car on
  a lane sits in one slot, so cars on a lane cannot close on each other. Lanes are separated from
  one another by height and radius.
- A **trip** (yours, and those of two dozen resident cars) is planned by `src/lib/riders.ts`. It
  picks a lane, finds an empty slot that will pass the joining point at the right moment, and
  checks the whole flight against every lane car and every other trip. If anything would come
  within 30 m it tries the next gap. The car waits on its pad until its gap is due.
- `tests/mind.test.ts` plans 160 trips through the full traffic and then steps through time
  measuring every trip against everything else in the sky. The "closest pair" readout in the HUD
  is the same measurement, live.

## What the numbers mean

One world unit is 100 m, and the world clock runs 8 times faster than real time so a trip takes
under a minute to watch. Cars are drawn far larger than life so they can be seen from orbit.

- **2090** is not estimated. It is the flight the mind actually schedules: the wait for a gap,
  lift-off, the climb to the lane, the lane itself at its posted speed (160 to 340 km/h), the
  descent and the landing.
- **2026** is a stated model of the same ground in a city of that era: the straight-line distance
  times 1.45 for winding roads, driven at a rush-hour average of 24 km/h, plus 9 minutes to park
  and walk, plus 3 minutes per kilometre of height for lifts and ramps.

The world and its places are invented. Earlier versions of this project used the real Earth; that
code is in the git history before version 2.
