import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { Vector3 } from 'three';
import { DISTRICTS } from '../../lib/districts';
import { blip } from '../../lib/audio';
import { useStore } from '../../state/store';

const v = new Vector3();

/**
 * A tag floating on each district of the structure. Clicking one flies the camera there.
 * A tag that would sit under any part of the HUD is hidden, so HUD text is never overprinted.
 */
export function Markers() {
  const current = useStore((s) => s.district);
  const goTo = useStore((s) => s.goTo);
  const stage = useStore((s) => s.ride);
  const entered = useStore((s) => s.entered);
  const tags = useRef<(HTMLButtonElement | null)[]>([]);
  const zones = useRef<DOMRect[]>([]);
  const frame = useRef(0);
  const { size } = useThree();
  const visible = entered && stage !== 'riding';

  useFrame((state) => {
    if (!visible) return;
    if (frame.current++ % 20 === 0) {
      zones.current = Array.from(document.querySelectorAll('[data-hud]')).map((n) => n.getBoundingClientRect());
    }
    DISTRICTS.forEach((n, i) => {
      const tag = tags.current[i];
      if (!tag) return;
      const [x, y, z] = n.district!.target;
      v.set(x, y + lift(n.id), z).project(state.camera);
      const px = (v.x * 0.5 + 0.5) * size.width;
      const py = (-v.y * 0.5 + 0.5) * size.height;
      const w = tag.offsetWidth / 2 + 8;
      const h = tag.offsetHeight / 2 + 8;
      const covered = v.z > 1 || zones.current.some((r) => px + w > r.left && px - w < r.right && py + h > r.top && py - h < r.bottom);
      tag.style.opacity = covered ? '0' : '1';
      tag.style.pointerEvents = covered ? 'none' : 'auto';
    });
  });

  if (!visible) return null;
  return (
    <>
      {DISTRICTS.map((n, i) => {
        const [x, y, z] = n.district!.target;
        const on = i === current;
        return (
          <Html key={n.id} position={[x, y + lift(n.id), z]} center zIndexRange={[5, 0]}>
            <button
              ref={(el) => {
                tags.current[i] = el;
              }}
              type="button"
              onClick={() => {
                blip(on ? 520 : 780);
                goTo(i);
              }}
              aria-label={`Fly to ${n.name}`}
              className={`node-tag ${on ? 'is-on' : ''}`}
            >
              <span className="node-tag__code">{n.code}</span>
              <span className="node-tag__name">{n.name}</span>
            </button>
          </Html>
        );
      })}
    </>
  );
}

function lift(id: string): number {
  return id === 'crown' ? 9 : id === 'basin' ? 8 : 5;
}
