import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Float32BufferAttribute, InstancedMesh, Object3D, ShaderMaterial, Vector3 } from 'three';
import { LANES, laneAt, slotU } from '../../lib/lanes';
import { world } from '../../lib/world';
import { PALETTE } from '../../shaders/common';
import { lightFragment, lightVertex } from '../../shaders/dust';
import { useStore } from '../../state/store';
import { carGeometry, lightGeometry } from './carGeometry';

interface Car {
  lane: number;
  slot: number;
}

const TINTS = [new Color(PALETTE.amber), new Color(PALETTE.titanium), new Color(PALETTE.emerald)];

export function useLightMaterial(scale: number) {
  return useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: lightVertex,
        fragmentShader: lightFragment,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { uPixelRatio: { value: 1 }, uScale: { value: scale } },
      }),
    [scale],
  );
}

/** Every car riding a lane slot, and the lanes themselves drawn as hairlines. */
export function Traffic() {
  const cars = useMemo(() => {
    const list: Car[] = [];
    LANES.forEach((l, lane) => {
      for (let slot = 0; slot < l.slots; slot++) if (l.filled[slot]) list.push({ lane, slot });
    });
    return list;
  }, []);
  const body = useMemo(() => carGeometry(), []);
  const lights = useMemo(() => lightGeometry(cars.length), [cars]);
  const lightMaterial = useLightMaterial(520);
  const mesh = useRef<InstancedMesh>(null);
  const lanesVisible = useStore((s) => s.lanesVisible);

  const laneLines = useMemo(
    () =>
      LANES.map((l) => {
        const g = new BufferGeometry();
        g.setAttribute('position', new Float32BufferAttribute(l.table, 3));
        return g;
      }),
    [],
  );

  useLayoutEffect(() => {
    const color = lights.getAttribute('color') as BufferAttribute;
    const size = lights.getAttribute('size') as BufferAttribute;
    cars.forEach((c, i) => {
      const tint = TINTS[LANES[c.lane].tint];
      color.setXYZ(i, tint.r, tint.g, tint.b);
      size.setX(i, 0.8 + ((i * 7919) % 13) / 26);
      mesh.current!.setColorAt(i, new Color('#aeb3bd'));
    });
    color.needsUpdate = true;
    size.needsUpdate = true;
    if (mesh.current!.instanceColor) mesh.current!.instanceColor.needsUpdate = true;
    world.telemetry.laneCars = cars.length;
  }, [cars, lights]);

  const o = useMemo(() => new Object3D(), []);
  const p = useMemo(() => new Vector3(), []);
  const q = useMemo(() => new Vector3(), []);

  useFrame((state) => {
    const t = world.t;
    const pos = lights.getAttribute('position') as BufferAttribute;
    const m = mesh.current!;
    for (let i = 0; i < cars.length; i++) {
      const lane = LANES[cars[i].lane];
      const u = slotU(lane, cars[i].slot, t);
      laneAt(lane, u, p);
      laneAt(lane, u + 0.6 / lane.length, q);
      o.position.copy(p);
      o.lookAt(q);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      pos.setXYZ(i, p.x, p.y, p.z);
    }
    m.instanceMatrix.needsUpdate = true;
    pos.needsUpdate = true;
    lightMaterial.uniforms.uPixelRatio.value = state.gl.getPixelRatio();
  });

  return (
    <group>
      <instancedMesh ref={mesh} args={[body, undefined, cars.length]} frustumCulled={false}>
        <meshStandardMaterial metalness={0.45} roughness={0.4} />
      </instancedMesh>
      <points geometry={lights} material={lightMaterial} frustumCulled={false} />
      {lanesVisible &&
        laneLines.map((g, i) => (
          <lineLoop key={LANES[i].id} geometry={g}>
            <lineBasicMaterial color={TINTS[LANES[i].tint]} transparent opacity={0.16} depthWrite={false} />
          </lineLoop>
        ))}
    </group>
  );
}
