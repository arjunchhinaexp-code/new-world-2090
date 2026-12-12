// The places in the world: four districts of the megastructure the camera can visit, and two
// outposts that exist only as trip destinations. One world unit is 100 metres.

export const METRES_PER_UNIT = 100;

export type Vec3 = [number, number, number];

export interface Node {
  id: string;
  /** Two-digit index shown in the HUD. */
  code: string;
  name: string;
  /** Where a car parks and lifts off. */
  pad: Vec3;
  /** District nodes have a camera pose and a description; outposts do not. */
  district?: {
    role: string;
    blurb: string;
    target: Vec3;
    camera: Vec3;
    facts: [string, string][];
  };
}

export const NODES: Node[] = [
  {
    id: 'crown',
    code: '01',
    name: 'Helix Crown',
    pad: [4.2, 46.4, 0],
    district: {
      role: 'Traffic mind',
      blurb:
        'The top of the spire houses the single mind that flies every vehicle below. It does not steer cars: it hands each one a moving slot on a skylane and never issues the same slot twice.',
      target: [0, 41, 0],
      camera: [48, 60, 42],
      facts: [
        ['Altitude', '4,640 m'],
        ['Slots issued', 'continuous'],
        ['Human drivers', 'none'],
      ],
    },
  },
  {
    id: 'terraces',
    code: '02',
    name: 'Terrace Commons',
    pad: [17.5, 9.05, 6],
    district: {
      role: 'Living tiers',
      blurb:
        'Five planted tiers under one dome. Every household keeps a car at its own door; it lifts off the terrace edge, joins the nearest ring lane and is gone in seconds.',
      target: [0, 11, 0],
      camera: [38, 40, 46],
      facts: [
        ['Residents', '212,000'],
        ['Cars per household', '0.9'],
        ['Walk to your car', '0 min'],
      ],
    },
  },
  {
    id: 'dock',
    code: '03',
    name: 'Ring Dock',
    pad: [49.6, 25.2, 5],
    district: {
      role: 'Long-haul port',
      blurb:
        'The orbital ring is where city lanes hand over to the fast corridors that cross continents. Cars arriving from far away shed speed here before they drop into the rings.',
      target: [47, 24, 0],
      camera: [94, 40, 42],
      facts: [
        ['Ring radius', '4.7 km'],
        ['Corridor speed', '1,000 km/h'],
        ['Queue', 'never'],
      ],
    },
  },
  {
    id: 'basin',
    code: '04',
    name: 'Foundry Basin',
    pad: [-70, 0.35, 40],
    district: {
      role: 'Old ground city',
      blurb:
        'The city that was here before. Its roads still trace the ground, but nothing has driven on them for forty years; they are planted now, and the car parks are workshops.',
      target: [-78, 3, 48],
      camera: [-40, 24, 96],
      facts: [
        ['Last traffic jam', '2049'],
        ['Road area returned', '31 km²'],
        ['Parking spaces', '0'],
      ],
    },
  },
  { id: 'saltport', code: '05', name: 'Salt Flats Port', pad: [62, 0.35, -84] },
  { id: 'array', code: '06', name: 'North Array', pad: [-42, 0.35, -96] },
];

export const DISTRICTS = NODES.filter((n) => n.district);

export function nodeById(id: string): Node {
  const n = NODES.find((x) => x.id === id);
  if (!n) throw new Error(`Unknown node ${id}`);
  return n;
}

/** A parking spot at a node. Spot 0 is kept for the visitor's own car. */
export interface Pad extends Node {
  node: Node;
  spot: number;
}

export const SPOTS_PER_NODE = 7;

function padPosition(n: Node, spot: number): Vec3 {
  const [x, y, z] = n.pad;
  const r = Math.hypot(x, z);
  if (y > 5) {
    // Elevated nodes: spots sit round the structure at the same radius and height.
    const a0 = Math.atan2(z, x);
    const step = 1.5 / Math.max(r, 1.5);
    const a = a0 + (spot % 2 === 0 ? 1 : -1) * Math.ceil(spot / 2) * step;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  }
  // Ground nodes: a row of spots, square to the line back to the spire.
  const tx = -z / r;
  const tz = x / r;
  const k = (spot % 2 === 0 ? 1 : -1) * Math.ceil(spot / 2) * 1.7;
  return [x + tx * k, y, z + tz * k];
}

export const PADS: Pad[] = NODES.flatMap((node) =>
  Array.from({ length: SPOTS_PER_NODE }, (_, spot) => ({
    ...node,
    id: `${node.id}#${spot}`,
    pad: padPosition(node, spot),
    node,
    spot,
  })),
);

export function padOf(nodeId: string, spot = 0): Pad {
  return PADS.find((p) => p.node.id === nodeId && p.spot === spot)!;
}
