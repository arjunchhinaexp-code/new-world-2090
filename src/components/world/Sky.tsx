import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { BackSide, Color, ShaderMaterial } from 'three';
import { PALETTE } from '../../shaders/common';
import { skyFragment, skyVertex } from '../../shaders/atmosphere';

/** The far sky: obsidian, with a band of afterglow on the horizon and a few stars. */
export function Sky() {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: skyVertex,
        fragmentShader: skyFragment,
        side: BackSide,
        depthWrite: false,
        uniforms: {
          uObsidian: { value: new Color(PALETTE.obsidian) },
          uAmber: { value: new Color(PALETTE.amber) },
          uEmerald: { value: new Color(PALETTE.emerald) },
          uTime: { value: 0 },
        },
      }),
    [],
  );
  useFrame((_, dt) => {
    material.uniforms.uTime.value += dt;
  });
  return (
    <mesh material={material} frustumCulled={false} renderOrder={-10}>
      <sphereGeometry args={[1, 32, 16]} />
    </mesh>
  );
}
