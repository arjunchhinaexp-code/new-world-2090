import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { MathUtils, Plane, Raycaster, Vector2, Vector3 } from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { DISTRICTS } from '../../lib/districts';
import { world } from '../../lib/world';
import { useStore } from '../../state/store';

const OVERVIEW = { camera: new Vector3(120, 62, 132), target: new Vector3(0, 20, 0) };
const ground = new Plane(new Vector3(0, 1, 0), 0);

/**
 * Free orbit and zoom at all times. Choosing a district flies the camera there on a damped
 * path; touching the controls during a flight cancels it. During a ride the camera travels
 * with the car and can still be orbited around it.
 */
export function CameraRig() {
  const controls = useRef<OrbitControlsImpl>(null);
  const { camera } = useThree();
  const flight = useStore((s) => s.flight);
  const entered = useStore((s) => s.entered);
  const district = useStore((s) => s.district);
  const stage = useStore((s) => s.ride);
  const goal = useRef<{ camera: Vector3; target: Vector3 } | null>(null);
  const lastCar = useRef(new Vector3());
  const following = useRef(false);
  const handsOff = useRef(0);
  const ray = useRef(new Raycaster());
  const hit = useRef(new Vector3());

  useEffect(() => {
    camera.position.copy(OVERVIEW.camera);
    controls.current?.target.copy(OVERVIEW.target);
  }, [camera]);

  useEffect(() => {
    if (!entered || stage === 'riding') return;
    const d = DISTRICTS[district].district!;
    goal.current = { camera: new Vector3(...d.camera), target: new Vector3(...d.target) };
  }, [flight, entered, district, stage]);

  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    const onStart = () => {
      goal.current = null;
      handsOff.current = 0;
    };
    c.addEventListener('start', onStart);
    return () => c.removeEventListener('start', onStart);
  }, []);

  useFrame((state, dt) => {
    const c = controls.current;
    if (!c) return;
    const step = Math.min(dt, 0.05);
    handsOff.current += step;

    if (stage === 'riding' && world.ride) {
      const car = world.ridePos;
      if (!following.current) {
        following.current = true;
        lastCar.current.copy(car);
        goal.current = null;
      }
      // Carry the camera along with the car...
      camera.position.add(car.clone().sub(lastCar.current));
      lastCar.current.copy(car);
      // Look a little ahead of the car, so the view is of where it is going.
      const ahead = car.clone().addScaledVector(world.rideDir, 3.4).add(new Vector3(0, 0.8, 0));
      c.target.lerp(ahead, 1 - Math.exp(-step * 6));
      // ...and unless the visitor has just moved it, ease it to a seat behind and above.
      if (handsOff.current > 3.5) {
        const dir = world.rideDir;
        const flat = new Vector3(dir.x, 0, dir.z);
        const moving = flat.lengthSq() > 0.01;
        const seat = moving
          ? car.clone().addScaledVector(flat.normalize(), -6.0).add(new Vector3(0, 1.5, 0))
          : car.clone().add(new Vector3(-car.x, 0, -car.z).setLength(car.lengthSq() > 400 ? 8 : -8)).add(new Vector3(0, 4.5, 0));
        camera.position.lerp(seat, 1 - Math.exp(-step * 1.6));
      }
    } else {
      following.current = false;
      const g = goal.current;
      if (g) {
        const k = 1 - Math.exp(-step * 2.2);
        camera.position.lerp(g.camera, k);
        c.target.lerp(g.target, k);
        if (camera.position.distanceTo(g.camera) < 0.15) goal.current = null;
      }
    }
    c.update();

    // Telemetry for the HUD.
    const off = camera.position.clone().sub(c.target);
    const tel = world.telemetry;
    tel.range = off.length();
    tel.azimuth = (MathUtils.radToDeg(Math.atan2(off.x, off.z)) + 360) % 360;
    tel.elevation = MathUtils.radToDeg(Math.asin(MathUtils.clamp(off.y / tel.range, -1, 1)));
    tel.fps += (1 / Math.max(dt, 1e-3) - tel.fps) * 0.05;
    if (world.pointer.active) {
      ray.current.setFromCamera(new Vector2(world.pointer.x, world.pointer.y), state.camera);
      tel.cursor = ray.current.ray.intersectPlane(ground, hit.current) ? hit.current : null;
    } else tel.cursor = null;
    // This component is mounted last, so everything else has run by now.
    tel.cpuMs += (performance.now() - world.frameStart - tel.cpuMs) * 0.1;
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.07}
      rotateSpeed={0.55}
      zoomSpeed={0.8}
      panSpeed={0.6}
      minDistance={2}
      maxDistance={330}
      maxPolarAngle={Math.PI * 0.495}
      enablePan={stage !== 'riding'}
    />
  );
}
