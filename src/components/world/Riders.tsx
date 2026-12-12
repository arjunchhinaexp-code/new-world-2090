import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import { BufferAttribute, Color, Group, InstancedMesh, Object3D, Vector3 } from 'three';
import { PADS, padOf, type Pad } from '../../lib/districts';
import { LANES, laneAt, slotU } from '../../lib/lanes';
import { positionAt, type Plan } from '../../lib/riders';
import { world } from '../../lib/world';
import { PALETTE } from '../../shaders/common';
import { useStore } from '../../state/store';
import { carGeometry, lightGeometry } from './carGeometry';
import { useLightMaterial } from './Traffic';

const COUNT = 24;

interface Resident {
  pad: Pad;
  plan: Plan | null;
  /** World-clock time at which this car next wants to go somewhere. */
  wakes: number;
}

/** Sets o to the car's place and attitude at time t on its plan; returns its position. */
function pose(plan: Plan, t: number, o: Object3D, a: Vector3, b: Vector3): void {
  positionAt(plan, t, a);
  positionAt(plan, t + 0.06, b);
  o.position.copy(a);
  b.sub(a);
  // Rising or settling straight up or down: keep the nose level.
  if (b.x * b.x + b.z * b.z < 1e-5) return;
  const climb = Math.atan2(b.y, Math.hypot(b.x, b.z));
  o.rotation.set(0, Math.atan2(b.x, b.z), 0);
  o.rotateX(-climb * 0.8);
}

/**
 * The cars that make whole trips. Two dozen of them live in the world: each waits at a pad,
 * asks the mind for a flight somewhere else, flies it, and parks. One more is the visitor's.
 */
export function Riders() {
  const residents = useMemo(() => {
    let s = 5;
    const r = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const spots = PADS.filter((p) => p.spot > 0).sort(() => r() - 0.5);
    return spots.slice(0, COUNT).map<Resident>((pad, i) => ({ pad, plan: null, wakes: 1 + i * 0.45 + r() * 3 }));
  }, []);

  const body = useMemo(() => carGeometry(), []);
  const lights = useMemo(() => lightGeometry(COUNT + 1), []);
  const lightMaterial = useLightMaterial(760);
  const mesh = useRef<InstancedMesh>(null);
  const hero = useRef<Group>(null);
  const heroRing = useRef<Group>(null);
  const from = useStore((s) => s.from);
  const stage = useStore((s) => s.ride);
  const setRide = useStore((s) => s.setRide);
  const o = useMemo(() => new Object3D(), []);
  const a = useMemo(() => new Vector3(), []);
  const b = useMemo(() => new Vector3(), []);
  const nextTry = useRef(0);
  const nextAudit = useRef(0);

  useLayoutEffect(() => {
    const color = lights.getAttribute('color') as BufferAttribute;
    const size = lights.getAttribute('size') as BufferAttribute;
    const c = new Color(PALETTE.titanium);
    for (let i = 0; i < COUNT; i++) {
      color.setXYZ(i, c.r, c.g, c.b);
      size.setX(i, 1.1);
      mesh.current!.setColorAt(i, new Color('#e4e6ea'));
    }
    const e = new Color(PALETTE.emerald);
    color.setXYZ(COUNT, e.r, e.g, e.b);
    size.setX(COUNT, 2.6);
    color.needsUpdate = true;
    size.needsUpdate = true;
    if (mesh.current!.instanceColor) mesh.current!.instanceColor.needsUpdate = true;
  }, [lights]);

  // The line of the visitor's flight, drawn while it is under way.
  const routePoints = useMemo(() => {
    const plan = world.ride;
    if (stage === 'idle' || !plan) return null;
    const pts: [number, number, number][] = [];
    const v = new Vector3();
    for (let t = plan.tDepart; t <= plan.tArrive; t += 0.08) {
      positionAt(plan, t, v);
      pts.push([v.x, v.y, v.z]);
    }
    return pts;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, world.ride]);

  useFrame((state) => {
    const t = world.t;
    const mind = world.mind;
    mind.sweep(t);

    // One resident at a time asks for a flight, so planning never costs more than a frame can spare.
    if (t >= nextTry.current) {
      nextTry.current = t + 0.12;
      const idle = residents.filter((r) => !r.plan && t >= r.wakes);
      if (idle.length) {
        const who = idle[Math.floor(Math.random() * idle.length)];
        const taken = new Set(residents.map((r) => (r.plan ? r.plan.to.id : r.pad.id)));
        const free = PADS.filter((p) => p.spot > 0 && p.node.id !== who.pad.node.id && !taken.has(p.id));
        if (free.length) {
          const plan = mind.plan(who.pad, free[Math.floor(Math.random() * free.length)], t);
          if (plan) who.plan = plan;
          else who.wakes = t + 1;
        }
      }
    }

    const pos = lights.getAttribute('position') as BufferAttribute;
    const m = mesh.current!;
    residents.forEach((r, i) => {
      if (r.plan && t >= r.plan.tArrive) {
        r.pad = r.plan.to as Pad;
        r.plan = null;
        r.wakes = t + 2.5 + Math.random() * 6;
      }
      if (r.plan) {
        pose(r.plan, t, o, a, b);
      } else {
        o.position.set(r.pad.pad[0], r.pad.pad[1], r.pad.pad[2]);
        o.rotation.set(0, Math.atan2(r.pad.pad[0], r.pad.pad[2]) + Math.PI / 2, 0);
      }
      o.position.y += 0.07;
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      pos.setXYZ(i, o.position.x, o.position.y + 0.05, o.position.z);
    });
    m.instanceMatrix.needsUpdate = true;

    // The visitor's car.
    const h = hero.current!;
    const ride = world.ride;
    if (ride && stage !== 'idle') {
      pose(ride, t, h, a, b);
      if (stage === 'riding' && t >= ride.tArrive) setRide('arrived');
    } else {
      const pad = padOf(from).pad;
      h.position.set(pad[0], pad[1], pad[2]);
      h.rotation.set(0, Math.atan2(pad[0], pad[2]) + Math.PI / 2, 0);
    }
    h.position.y += 0.1;
    world.ridePos.copy(h.position);
    h.getWorldDirection(world.rideDir);
    pos.setXYZ(COUNT, h.position.x, h.position.y + 0.1, h.position.z);
    pos.needsUpdate = true;
    if (heroRing.current) {
      // A locator ring that always faces the viewer; it shrinks away when the camera is close.
      const ring = heroRing.current;
      ring.quaternion.copy(h.quaternion).invert().multiply(state.camera.quaternion);
      const far = state.camera.position.distanceTo(h.position);
      const pulse = 1 + 0.12 * Math.sin(state.clock.elapsedTime * 3);
      ring.scale.setScalar(pulse * Math.max(1, far / 55));
      ring.visible = far > 22;
    }
    lightMaterial.uniforms.uPixelRatio.value = state.gl.getPixelRatio();
    world.telemetry.trips = residents.reduce((n, r) => n + (r.plan && t >= r.plan.tDepart ? 1 : 0), 0) + (ride && stage === 'riding' ? 1 : 0);

    // Twice a second, measure the real closest approach between any trip and anything else.
    if (t >= nextAudit.current) {
      nextAudit.current = t + 0.5;
      const flying: Vector3[] = [];
      for (const r of residents) if (r.plan && t > r.plan.tDepart) flying.push(positionAt(r.plan, t, new Vector3()));
      if (ride && stage === 'riding' && t > ride.tDepart) flying.push(positionAt(ride, t, new Vector3()));
      let best = Infinity;
      for (let i = 0; i < flying.length; i++) {
        for (let j = i + 1; j < flying.length; j++) best = Math.min(best, flying[i].distanceTo(flying[j]));
        for (const lane of LANES) {
          if (Math.abs(lane.table[1] - flying[i].y) > 1.5) continue;
          for (let s = 0; s < lane.slots; s++) {
            if (lane.filled[s]) best = Math.min(best, laneAt(lane, slotU(lane, s, t), a).distanceTo(flying[i]));
          }
        }
      }
      world.telemetry.closest = best;
    }
  });

  return (
    <group>
      <instancedMesh ref={mesh} args={[body, undefined, COUNT]} frustumCulled={false}>
        <meshStandardMaterial metalness={0.4} roughness={0.35} />
      </instancedMesh>
      <group ref={hero}>
        <group scale={1.5}>
          <mesh geometry={body}>
            <meshStandardMaterial color="#eef0f3" metalness={0.3} roughness={0.32} />
          </mesh>
          {/* canopy */}
          <mesh position={[0, 0.062, 0.07]} scale={[0.12, 0.07, 0.19]}>
            <sphereGeometry args={[1, 20, 12]} />
            <meshStandardMaterial color="#0b0f16" metalness={0.7} roughness={0.12} />
          </mesh>
          {/* four lift fans on stub arms */}
          {[
            [0.2, 0.17],
            [-0.2, 0.17],
            [0.2, -0.2],
            [-0.2, -0.2],
          ].map(([x, z]) => (
            <group key={`${x}:${z}`} position={[x, -0.01, z]}>
              <mesh rotation-x={Math.PI / 2}>
                <torusGeometry args={[0.07, 0.014, 6, 20]} />
                <meshStandardMaterial color="#2a2e36" metalness={0.4} roughness={0.5} />
              </mesh>
              <mesh rotation-x={-Math.PI / 2} position-y={-0.012}>
                <circleGeometry args={[0.062, 16]} />
                <meshBasicMaterial color={PALETTE.emerald} toneMapped={false} side={2} />
              </mesh>
            </group>
          ))}
          <mesh position-y={-0.015}>
            <boxGeometry args={[0.42, 0.014, 0.05]} />
            <meshStandardMaterial color="#2a2e36" metalness={0.4} roughness={0.5} />
          </mesh>
          {/* head and tail lights */}
          <mesh position={[0, 0.01, 0.3]}>
            <boxGeometry args={[0.1, 0.012, 0.012]} />
            <meshBasicMaterial color="#ffffff" toneMapped={false} />
          </mesh>
          <mesh position={[0, 0.012, -0.29]}>
            <boxGeometry args={[0.1, 0.012, 0.012]} />
            <meshBasicMaterial color={PALETTE.amber} toneMapped={false} />
          </mesh>
        </group>
        <group ref={heroRing}>
          <mesh>
            <ringGeometry args={[0.95, 1.02, 48]} />
            <meshBasicMaterial color={PALETTE.emerald} transparent opacity={0.9} depthTest={false} toneMapped={false} />
          </mesh>
        </group>
      </group>
      <points geometry={lights} material={lightMaterial} frustumCulled={false} />
      {routePoints && routePoints.length > 2 && (
        <Line points={routePoints} color={PALETTE.emerald} lineWidth={1.6} transparent opacity={0.75} dashed dashSize={0.5} gapSize={0.35} />
      )}
    </group>
  );
}
