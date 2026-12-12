import { useLayoutEffect, useMemo, useRef } from 'react';
import { BufferGeometry, Color, Float32BufferAttribute, InstancedMesh, Object3D } from 'three';
import { NODES, PADS } from '../../lib/districts';
import { PALETTE } from '../../shaders/common';

function rand(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

interface Block {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  lit: boolean;
}

/** Brutalist blocks on a street grid round each ground node, and the old streets themselves. */
function layout() {
  const blocks: Block[] = [];
  const streets: number[] = [];
  NODES.filter((n) => n.pad[1] < 5).forEach((n, ni) => {
    const r = rand(77 + ni * 13);
    const [cx, , cz] = n.pad;
    const out = Math.atan2(cz, cx);
    const big = n.id === 'basin';
    const span = big ? 5 : 3;
    const cell = 4.4;
    // The grid sits behind the pads, away from the spire.
    const ox = cx + Math.cos(out) * (span * cell * 0.5 + 4);
    const oz = cz + Math.sin(out) * (span * cell * 0.5 + 4);
    const c = Math.cos(out);
    const s = Math.sin(out);
    const place = (lx: number, lz: number): [number, number] => [ox + lx * c - lz * s, oz + lx * s + lz * c];
    for (let i = -span; i <= span; i++) {
      const a = place(i * cell, -span * cell);
      const b = place(i * cell, span * cell);
      const e = place(-span * cell, i * cell);
      const f = place(span * cell, i * cell);
      streets.push(a[0], 0.06, a[1], b[0], 0.06, b[1], e[0], 0.06, e[1], f[0], 0.06, f[1]);
    }
    for (let i = -span; i < span; i++) {
      for (let j = -span; j < span; j++) {
        if (r() < 0.22) continue;
        const [x, z] = place((i + 0.5) * cell, (j + 0.5) * cell);
        const tall = r() < 0.16;
        blocks.push({ x, z, w: 2.2 + r() * 1.4, d: 2.2 + r() * 1.4, h: tall ? 4 + r() * 7 : 0.8 + r() * 2.6, lit: r() < 0.3 });
      }
    }
  });
  return { blocks, streets };
}

export function Settlements() {
  const { blocks, streets } = useMemo(layout, []);
  const mesh = useRef<InstancedMesh>(null);
  const caps = useRef<InstancedMesh>(null);
  const pads = useRef<InstancedMesh>(null);
  const lit = useMemo(() => blocks.filter((b) => b.lit), [blocks]);

  const streetGeometry = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(streets, 3));
    return g;
  }, [streets]);

  useLayoutEffect(() => {
    const o = new Object3D();
    const shade = new Color();
    blocks.forEach((b, i) => {
      o.position.set(b.x, b.h / 2, b.z);
      o.rotation.set(0, Math.atan2(b.z, b.x), 0);
      o.scale.set(b.w, b.h, b.d);
      o.updateMatrix();
      mesh.current!.setMatrixAt(i, o.matrix);
      mesh.current!.setColorAt(i, shade.set(i % 3 === 0 ? '#2b3038' : '#1d2128'));
    });
    mesh.current!.instanceMatrix.needsUpdate = true;
    if (mesh.current!.instanceColor) mesh.current!.instanceColor.needsUpdate = true;
    lit.forEach((b, i) => {
      o.position.set(b.x, b.h + 0.03, b.z);
      o.rotation.set(0, Math.atan2(b.z, b.x), 0);
      o.scale.set(b.w * 0.82, 0.05, b.d * 0.82);
      o.updateMatrix();
      caps.current!.setMatrixAt(i, o.matrix);
    });
    caps.current!.instanceMatrix.needsUpdate = true;
    PADS.forEach((p, i) => {
      o.position.set(p.pad[0], p.pad[1] - 0.3, p.pad[2]);
      o.rotation.set(-Math.PI / 2, 0, 0);
      o.scale.setScalar(1);
      o.updateMatrix();
      pads.current!.setMatrixAt(i, o.matrix);
      pads.current!.setColorAt(i, shade.set(p.spot === 0 ? PALETTE.emerald : PALETTE.amber));
    });
    pads.current!.instanceMatrix.needsUpdate = true;
    if (pads.current!.instanceColor) pads.current!.instanceColor.needsUpdate = true;
  }, [blocks, lit]);

  return (
    <group>
      <instancedMesh ref={mesh} args={[undefined, undefined, blocks.length]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial metalness={0.35} roughness={0.6} />
      </instancedMesh>
      {/* planted roofs */}
      <instancedMesh ref={caps} args={[undefined, undefined, lit.length]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#0c3a2b" emissive={PALETTE.emerald} emissiveIntensity={0.16} roughness={0.9} />
      </instancedMesh>
      {/* the old streets, planted now */}
      <lineSegments geometry={streetGeometry}>
        <lineBasicMaterial color={PALETTE.emerald} transparent opacity={0.42} />
      </lineSegments>
      {/* landing rings */}
      <instancedMesh ref={pads} args={[undefined, undefined, PADS.length]}>
        <ringGeometry args={[0.42, 0.5, 28]} />
        <meshBasicMaterial toneMapped={false} transparent opacity={0.9} />
      </instancedMesh>
    </group>
  );
}
