import { BufferGeometry, CapsuleGeometry, Float32BufferAttribute } from 'three';

/** A small lifting body, nose along +Z. Drawn far larger than life so it reads from orbit. */
export function carGeometry(length = 0.62, radius = 0.12): BufferGeometry {
  const g = new CapsuleGeometry(radius, length - radius * 2, 3, 10);
  g.rotateX(Math.PI / 2);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i) / (length / 2);
    // Flatten the belly, widen the shoulders, taper the tail.
    const taper = z < 0 ? 1 - 0.45 * z * z : 1 - 0.15 * z * z;
    const y = pos.getY(i);
    pos.setX(i, pos.getX(i) * 1.5 * taper);
    pos.setY(i, (y < 0 ? y * 0.45 : y * 0.95) * taper);
  }
  g.computeVertexNormals();
  return g;
}

export function lightGeometry(count: number): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('color', new Float32BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('size', new Float32BufferAttribute(new Float32Array(count), 1));
  return g;
}
