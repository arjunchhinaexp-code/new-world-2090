import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { Color, ShaderMaterial } from 'three';
import { PALETTE } from '../../shaders/common';
import { terrainFragment, terrainVertex } from '../../shaders/terrain';

/** Procedural ground: a survey basin under the structure, ridges at the rim. */
export function Terrain() {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: terrainVertex,
        fragmentShader: terrainFragment,
        uniforms: {
          uTime: { value: 0 },
          uObsidian: { value: new Color(PALETTE.obsidian) },
          uTitanium: { value: new Color(PALETTE.titanium) },
          uAmber: { value: new Color(PALETTE.amber) },
          uEmerald: { value: new Color(PALETTE.emerald) },
        },
      }),
    [],
  );
  useFrame((_, dt) => {
    material.uniforms.uTime.value += dt;
  });
  return (
    <mesh rotation-x={-Math.PI / 2} material={material} name="terrain">
      <planeGeometry args={[900, 900, 180, 180]} />
    </mesh>
  );
}
