import { Canvas, useFrame } from '@react-three/fiber';
import { world } from '../../lib/world';
import { PALETTE } from '../../shaders/common';
import { CameraRig } from './CameraRig';
import { Dust } from './Dust';
import { Markers } from './Markers';
import { Megastructure } from './Megastructure';
import { Mist } from './Mist';
import { Riders } from './Riders';
import { Settlements } from './Settlements';
import { Sky } from './Sky';
import { Terrain } from './Terrain';
import { Traffic } from './Traffic';

/** Advances the world clock. Everything that moves reads its position from it. */
function Clock() {
  useFrame((_, dt) => {
    world.t += Math.min(dt, 0.1);
    world.frameStart = performance.now();
  }, -10);
  return null;
}

export function Scene() {
  return (
    <Canvas
      dpr={[1, 1.75]}
      camera={{ fov: 40, near: 0.3, far: 2400, position: [120, 62, 132] }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      onPointerMove={(e) => {
        const r = (e.target as HTMLElement).getBoundingClientRect();
        world.pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
        world.pointer.y = -(((e.clientY - r.top) / r.height) * 2 - 1);
        world.pointer.active = true;
      }}
      onPointerLeave={() => (world.pointer.active = false)}
    >
      <color attach="background" args={[PALETTE.obsidian]} />
      <fogExp2 attach="fog" args={[PALETTE.obsidian, 0.0028]} />
      <Clock />

      {/* Low key light, and two rim lights from behind: warm on one side, cold on the other. */}
      <hemisphereLight args={['#6f7a90', '#0d1017', 0.95]} />
      <directionalLight position={[-140, 60, -120]} intensity={1.7} color="#ffc46b" />
      <directionalLight position={[160, 90, -60]} intensity={1.9} color="#aebfdc" />
      <directionalLight position={[40, 120, 160]} intensity={0.5} color={PALETTE.titanium} />
      <pointLight position={[0, 48.4, 0]} intensity={420} distance={60} color={PALETTE.amber} />
      <pointLight position={[0, 1.2, 0]} intensity={260} distance={50} color={PALETTE.amber} />

      <Sky />
      <Terrain />
      <Megastructure />
      <Settlements />
      <Mist />
      <Traffic />
      <Riders />
      <Dust />
      <Markers />
      <CameraRig />
    </Canvas>
  );
}
