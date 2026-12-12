import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { AdditiveBlending, Color, DoubleSide, Group, LatheGeometry, ShaderMaterial, Vector2 } from 'three';
import { PALETTE } from '../../shaders/common';
import { glowFragment, glowVertex } from '../../shaders/atmosphere';

function useGlow(color: string, core: string, power: number, strength: number) {
  return useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: glowVertex,
        fragmentShader: glowFragment,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
        uniforms: {
          uColor: { value: new Color(color) },
          uCore: { value: new Color(core) },
          uPower: { value: power },
          uStrength: { value: strength },
          uTime: { value: 0 },
        },
      }),
    [color, core, power, strength],
  );
}

const HULL = { color: '#4a4f59', metalness: 0.3, roughness: 0.62 } as const;
const HULL_DARK = { color: '#262a32', metalness: 0.3, roughness: 0.7 } as const;

/** Stacked living tiers: [top height, radius, thickness]. */
const TIERS: [number, number, number][] = [
  [5, 26, 1.5],
  [7, 23, 1.2],
  [9, 20, 1.2],
  [11, 15.5, 1.2],
  [13, 11, 1.2],
];

/** The spire's outline, radius against height. */
const SPIRE_PROFILE: [number, number][] = [
  [0.01, 1.4],
  [6.5, 3.4],
  [9.5, 5],
  [8.2, 9],
  [5.2, 13.5],
  [3.4, 18],
  [2.7, 26],
  [2.5, 34],
  [2.9, 40],
  [4.6, 44.4],
  [6.1, 45.9],
  [6.1, 46.3],
  [0.01, 46.3],
];

export function Megastructure() {
  const spire = useMemo(() => new LatheGeometry(SPIRE_PROFILE.map(([r, y]) => new Vector2(r, y)), 56), []);
  const dome = useGlow(PALETTE.emerald, '#0a3b2c', 2.2, 0.9);
  const halo = useGlow(PALETTE.amber, '#7a4a00', 2.6, 1.25);
  const beam = useGlow(PALETTE.amber, '#402700', 1.4, 0.55);
  const ring = useRef<Group>(null);
  const beacon = useRef<Group>(null);

  useFrame((state, dt) => {
    for (const m of [dome, halo, beam]) m.uniforms.uTime.value += dt;
    if (beacon.current) beacon.current.rotation.y += dt * 0.5;
    halo.uniforms.uStrength.value = 1.15 + Math.sin(state.clock.elapsedTime * 0.8) * 0.2;
  });

  return (
    <group>
      {/* Spire */}
      <mesh geometry={spire}>
        <meshStandardMaterial {...HULL} />
      </mesh>
      {/* Lit bands up the shaft */}
      {[16, 20, 24, 28, 32, 36, 39.5].map((y, i) => (
        <mesh key={y} position-y={y} rotation-x={Math.PI / 2}>
          <torusGeometry args={[y < 18 ? 4.1 : y > 38 ? 2.95 : 2.82, 0.05, 6, 64]} />
          <meshBasicMaterial color={i % 3 === 2 ? PALETTE.emerald : PALETTE.amber} toneMapped={false} />
        </mesh>
      ))}
      {/* Fins */}
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <mesh key={i} rotation-y={(i / 6) * Math.PI * 2} position-y={27}>
          <boxGeometry args={[0.22, 26, 7.2]} />
          <meshStandardMaterial {...HULL_DARK} />
        </mesh>
      ))}

      {/* Crown: landing deck, the mind's housing, its halo */}
      <mesh position-y={46.2}>
        <cylinderGeometry args={[6.1, 6.1, 0.25, 56]} />
        <meshStandardMaterial {...HULL} />
      </mesh>
      <mesh position-y={46.34} rotation-x={Math.PI / 2}>
        <torusGeometry args={[5.75, 0.045, 6, 72]} />
        <meshBasicMaterial color={PALETTE.amber} toneMapped={false} />
      </mesh>
      <mesh position-y={48.4}>
        <octahedronGeometry args={[1.7, 0]} />
        <meshStandardMaterial color="#14171d" metalness={0.6} roughness={0.25} emissive={PALETTE.amber} emissiveIntensity={0.35} flatShading />
      </mesh>
      <group ref={beacon} position-y={48.4}>
        <mesh rotation-x={Math.PI / 2}>
          <torusGeometry args={[2.6, 0.035, 6, 64]} />
          <meshBasicMaterial color={PALETTE.titanium} toneMapped={false} />
        </mesh>
        <mesh rotation-x={Math.PI / 2} rotation-y={Math.PI / 3}>
          <torusGeometry args={[3.1, 0.025, 6, 64]} />
          <meshBasicMaterial color={PALETTE.amber} toneMapped={false} />
        </mesh>
      </group>
      <mesh position-y={48.4} material={halo}>
        <sphereGeometry args={[4.6, 40, 24]} />
      </mesh>
      <mesh position-y={51.2}>
        <cylinderGeometry args={[0.04, 0.09, 7, 6]} />
        <meshBasicMaterial color={PALETTE.titanium} toneMapped={false} />
      </mesh>

      {/* Living tiers */}
      {TIERS.map(([top, r, h], i) => (
        <group key={top}>
          <mesh position-y={top - h / 2}>
            <cylinderGeometry args={[r, r - 0.9, h, 72]} />
            <meshStandardMaterial {...(i % 2 ? HULL : HULL_DARK)} />
          </mesh>
          {/* planted roof */}
          <mesh position-y={top + 0.012} rotation-x={-Math.PI / 2}>
            <ringGeometry args={[i < 4 ? TIERS[i + 1][1] + 0.4 : 3.2, r - 0.9, 72]} />
            <meshStandardMaterial color="#0c3a2b" emissive={PALETTE.emerald} emissiveIntensity={0.1} roughness={0.95} />
          </mesh>
          {/* edge light */}
          <mesh position-y={top + 0.03} rotation-x={Math.PI / 2}>
            <torusGeometry args={[r - 0.25, 0.04, 6, 96]} />
            <meshBasicMaterial color={i === 2 ? PALETTE.amber : '#8a6a2a'} toneMapped={false} />
          </mesh>
        </group>
      ))}
      {/* Dome over the upper tiers */}
      <mesh position-y={11} material={dome}>
        <sphereGeometry args={[14.2, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>

      {/* Underside and the lift column that holds it off the ground */}
      <mesh position-y={2.35}>
        <cylinderGeometry args={[25.1, 7, 2.3, 72]} />
        <meshStandardMaterial {...HULL_DARK} />
      </mesh>
      <mesh position-y={0.7} material={beam}>
        <cylinderGeometry args={[6.4, 9.5, 1.4, 48, 1, true]} />
      </mesh>
      <mesh position-y={0.04} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[9.2, 9.6, 72]} />
        <meshBasicMaterial color={PALETTE.amber} toneMapped={false} />
      </mesh>

      {/* Orbital ring, its tethers and the dock */}
      <group ref={ring} position-y={24}>
        <mesh rotation-x={Math.PI / 2}>
          <torusGeometry args={[47, 1.05, 10, 160]} />
          <meshStandardMaterial {...HULL} />
        </mesh>
        <mesh rotation-x={Math.PI / 2} position-y={1.08}>
          <torusGeometry args={[47, 0.05, 6, 200]} />
          <meshBasicMaterial color={PALETTE.amber} toneMapped={false} />
        </mesh>
        <mesh rotation-x={Math.PI / 2} position-y={-0.2}>
          <torusGeometry args={[48.08, 0.035, 6, 200]} />
          <meshBasicMaterial color={PALETTE.titanium} toneMapped={false} />
        </mesh>
        {[0.6, 0.6 + (Math.PI * 2) / 3, 0.6 + (Math.PI * 4) / 3].map((a) => (
          <mesh key={a} rotation-y={-a} position={[Math.cos(a) * 24.6, 1.5, Math.sin(a) * 24.6]}>
            <boxGeometry args={[44.6, 0.12, 0.12]} />
            <meshStandardMaterial {...HULL_DARK} />
          </mesh>
        ))}
        {/* Dock platform */}
        <group rotation-y={-0.1}>
          <mesh position={[49.4, 1.0, 0]}>
            <boxGeometry args={[4.6, 0.3, 9.5]} />
            <meshStandardMaterial {...HULL} />
          </mesh>
          <mesh position={[47.6, 2.4, 0]}>
            <boxGeometry args={[0.9, 2.6, 5]} />
            <meshStandardMaterial {...HULL_DARK} />
          </mesh>
          <mesh position={[49.4, 1.17, 0]} rotation-x={-Math.PI / 2}>
            <planeGeometry args={[4.2, 9.1]} />
            <meshBasicMaterial color="#1a1d24" />
          </mesh>
          {[-4.4, 4.4].map((z) => (
            <mesh key={z} position={[49.4, 1.2, z]}>
              <boxGeometry args={[4.4, 0.04, 0.06]} />
              <meshBasicMaterial color={PALETTE.amber} toneMapped={false} />
            </mesh>
          ))}
        </group>
      </group>
    </group>
  );
}
