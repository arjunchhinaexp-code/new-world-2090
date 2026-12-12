import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, ShaderMaterial, Vector2 } from 'three';
import { PALETTE } from '../../shaders/common';
import { dustFragment, dustVertex } from '../../shaders/dust';
import { world } from '../../lib/world';

const COUNT = 2600;

/** Motes of dust and data drifting through the light. They part around the pointer. */
export function Dust() {
  const geometry = useMemo(() => {
    const pos = new Float32Array(COUNT * 3);
    const seed = new Float32Array(COUNT * 4);
    let s = 9;
    const r = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < COUNT; i++) {
      const a = r() * Math.PI * 2;
      const d = 6 + Math.sqrt(r()) * 150;
      pos.set([Math.cos(a) * d, 0, Math.sin(a) * d], i * 3);
      seed.set([r(), r(), r(), r()], i * 4);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new Float32BufferAttribute(seed, 4));
    return g;
  }, []);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: dustVertex,
        fragmentShader: dustFragment,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uPointer: { value: new Vector2() },
          uPointerOn: { value: 0 },
          uPixelRatio: { value: 1 },
          uTitanium: { value: new Color(PALETTE.titanium) },
          uAmber: { value: new Color(PALETTE.amber) },
        },
      }),
    [],
  );

  useFrame((state, dt) => {
    const u = material.uniforms;
    u.uTime.value += dt;
    u.uPixelRatio.value = state.gl.getPixelRatio();
    (u.uPointer.value as Vector2).lerp(new Vector2(world.pointer.x, world.pointer.y), Math.min(1, dt * 6));
    u.uPointerOn.value += ((world.pointer.active ? 1 : 0) - u.uPointerOn.value) * Math.min(1, dt * 4);
  });

  return <points geometry={geometry} material={material} frustumCulled={false} />;
}
