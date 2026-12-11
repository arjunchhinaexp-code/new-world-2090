# New World 2090

A browser game set in 2090. Nobody drives. You step into a pod at your own front door, it lifts
straight up, joins an invisible lane in the sky, and one traffic brain flies every vehicle on
Earth so that no two of them ever meet.

You play on the real planet:

- **Watch the sky.** Spin the globe and see traffic stream between 2,200 real cities. Zoom into
  any city and the same map becomes real streets and buildings, with pods lifting off rooftops and
  merging onto lanes stacked by heading.
- **Plan a trip.** Type any two real places, or click the map. You get the door-to-door time
  today (a real road route, at rush hour, midday or night; a flight for long trips) against the
  time in 2090.
- **Ride it.** A chase camera follows your pod from lift-off to landing while a red marker shows
  where you would be in 2026, on the old roads.
- **Brain view.** Shows the lanes and the moving slots every pod is assigned to.
- **Missions.** First Flight, Time Thief, Ocean Hop, Guess the Future, and Be the Brain, where
  you run one junction by hand for a minute and are then compared with the brain.
- **Logbook and links.** Rides are saved on your device; any trip can be copied as a link.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm run test     # time model, share links, and the no-collision proof
npm run build    # type-check and build to dist/
npm run preview  # serve the build on http://localhost:4173
```

It is a static site: no server, no account, no analytics. It needs WebGL2 and an internet
connection for the map.

## What is real and what is assumed

**Real, from OpenStreetMap:** the map, building shapes and heights, the address search, and
today's road routes.

**Today's times**

| | |
|---|---|
| Driving | the road route's free-flow time, slowed by 1.6× at rush hour or 1.25× at midday (on long drives only the first 75 minutes of city driving is slowed), plus 6 minutes to park and walk |
| Flying (trips over 250 km, when quicker than driving) | 45 min to the airport, 2 h inside it, the flight at 850 km/h plus 30 min of taxi and climb, 45 min at the far end |

Trains and ferries are not modelled, so "today" is too slow for city pairs with fast rail. The
congestion factors are one figure for the whole world, which is kind to the worst cities: a real
rush hour in Bengaluru or Lagos is slower than the game says.

**2090 times** are a stated model, not a forecast. You can change the speeds and the population
in the game under *World rules*.

| Lane | Trips | Cruise | Height |
|---|---|---|---|
| Neighbourhood lanes | up to 8 km | 150 km/h | just above the skyline |
| Metro express | up to 120 km | 350 km/h | 700 m |
| Continental corridor | up to 2,500 km | 1,000 km/h | 10 km |
| Stratolane | beyond | 4,000 km/h | 30 km |

Pods lift at 20 m/s and speed up and slow down at a gentle 0.3 g. Because each kind of lane has a
distance rule, a trip just over 8 km (express) is quicker than one just under it (neighbourhood
lanes).

**Population** is today's or lower (the default is 90%). It changes how busy the sky is and never
changes your travel time, because nothing queues.

## How the brain works

At city scale every pod you see has a route that was actually scheduled; none of it is decoration.

- Lanes form a grid 720 m apart. Each heading has its own height, 15 m from the next, so lanes
  never cross at the same level.
- A lane is a conveyor of 60 m slots moving at lane speed. A pod is granted one slot per lane
  for the whole time it is on it.
- Joining, turning, leaving, lift-off and landing are checked against every other reserved
  movement in space and time. If a pod cannot get a clear path it waits on the ground for a few
  seconds; it never waits in the air.
- `tests/brain.test.ts` plans thousands of trips through a crowded sky and then measures the
  distance between every pair of pods through the whole run. The guaranteed minimum is 10 m; the
  on-screen "closest pair" figure is the same measurement, live.

The globe view is different: traffic between cities is drawn as about 43,000 animated lights
standing for the tens of millions of pods aloft, and is not individually scheduled.

## Services it calls from your browser

All free and keyless. Places you search for and trips you plan are sent to them to be looked up.

- [OpenFreeMap](https://openfreemap.org) for map tiles (OpenMapTiles schema)
- [Photon](https://photon.komoot.io) for address search
- [OSRM](https://project-osrm.org) public server for road routes

If the router cannot be reached the game estimates the drive from distance and marks it
"estimated". If map tiles cannot be reached you still get a plain globe with land outlines.

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. City list from
GeoNames via `all-the-cities`; land outlines from Natural Earth via `world-atlas`.

## Layout

```
src/sky/      the sky renderer (one WebGL2 layer inside MapLibre), the brain, city and global traffic
src/trip/     time model, address search, today's route, the 2090 route, share links
src/game/     missions, the two mini-games, saved progress
src/ui/       all panels and the ride display
src/map/      the 2090 map style
tests/        unit tests
```
