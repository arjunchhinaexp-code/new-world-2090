import { useEffect, useRef } from 'react';
import { METRES_PER_UNIT } from '../../lib/districts';
import { TIME_WARP } from '../../lib/lanes';
import { blip } from '../../lib/audio';
import { world } from '../../lib/world';
import { useStore } from '../../state/store';

function Row({ label, id, desk = false }: { label: string; id: string; desk?: boolean }) {
  return (
    <div className={`items-baseline justify-between gap-3 ${desk ? 'hidden sm:flex' : 'flex'}`}>
      <span className="label whitespace-nowrap">{label}</span>
      <span className="readout whitespace-nowrap" data-tel={id}>
        —
      </span>
    </div>
  );
}

const pad = (n: number, width: number, digits = 1) => n.toFixed(digits).padStart(width, '0');

/** Live readouts, written straight to the DOM each frame so React never re-renders for them. */
export function Telemetry() {
  const root = useRef<HTMLDivElement>(null);
  const audio = useStore((s) => s.audio);
  const setAudio = useStore((s) => s.setAudio);
  const lanes = useStore((s) => s.lanesVisible);
  const toggleLanes = useStore((s) => s.toggleLanes);

  useEffect(() => {
    let raf = 0;
    let last = 0;
    const cells = new Map<string, HTMLElement>();
    root.current!.querySelectorAll<HTMLElement>('[data-tel]').forEach((n) => cells.set(n.dataset.tel!, n));
    const put = (id: string, text: string) => {
      const n = cells.get(id);
      if (n && n.textContent !== text) n.textContent = text;
    };
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 90) return;
      last = now;
      const t = world.telemetry;
      put('az', `${pad(t.azimuth, 5)}°`);
      put('el', `${t.elevation >= 0 ? '+' : '−'}${pad(Math.abs(t.elevation), 4)}°`);
      put('rng', `${pad((t.range * METRES_PER_UNIT) / 1000, 5, 2)} km`);
      const c = t.cursor;
      put(
        'cur',
        c && Math.abs(c.x) < 500 && Math.abs(c.z) < 500
          ? `${c.x >= 0 ? 'E' : 'W'}${pad(Math.abs(c.x) / 10, 5, 2)} ${c.z >= 0 ? 'S' : 'N'}${pad(Math.abs(c.z) / 10, 5, 2)}`
          : '—',
      );
      put('cars', String(t.laneCars + t.trips).padStart(4, '0'));
      put('trips', String(t.trips).padStart(2, '0'));
      put('gap', Number.isFinite(t.closest) ? `${Math.round(t.closest * METRES_PER_UNIT)} m` : '—');
      const sim = world.t * TIME_WARP;
      const hh = Math.floor(sim / 3600) + 7;
      const mm = Math.floor((sim % 3600) / 60);
      const ss = Math.floor(sim % 60);
      put('clock', `${String(hh % 24).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const toggle = 'pointer-events-auto whitespace-nowrap border px-1 py-1.5 text-[10px] uppercase tracking-[0.14em] transition-colors sm:px-2';
  const on = 'border-amber text-amber';
  const off = 'border-hairline text-titanium/60 hover:text-titanium';

  return (
    <div ref={root} data-hud className="plate w-[150px] shrink-0 p-2.5 sm:w-[232px] sm:p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="label text-emerald">● Live</span>
        <span className="readout text-[11px]" data-tel="clock">
          07:00:00
        </span>
      </div>
      <div className="hidden space-y-1 border-t border-hairline pt-2 sm:block">
        <Row label="Azimuth" id="az" />
        <Row label="Elevation" id="el" />
        <Row label="Range" id="rng" />
        <Row label="Cursor" id="cur" />
      </div>
      <div className="space-y-1 border-t border-hairline pt-2 sm:mt-2">
        <Row label="Cars aloft" id="cars" />
        <Row label="Trips in flight" id="trips" desk />
        <Row label="Closest pair" id="gap" desk />
        <div className="flex items-baseline justify-between gap-4">
          <span className="label">Collisions</span>
          <span className="readout text-emerald">0000</span>
        </div>
        <div className="hidden items-baseline justify-between gap-4 sm:flex">
          <span className="label">Clock</span>
          <span className="readout">×{TIME_WARP}</span>
        </div>
      </div>
      <div className="mt-2.5 flex gap-1.5 border-t border-hairline pt-2.5">
        <button
          type="button"
          className={`${toggle} flex-1 ${audio ? on : off}`}
          aria-pressed={audio}
          onClick={() => {
            setAudio(!audio);
            window.setTimeout(() => blip(audio ? 440 : 880), 120);
          }}
        >
          <span className="hidden items-end gap-[2px] pr-1.5 align-middle sm:inline-flex" aria-hidden="true">
            {[5, 9, 6, 10, 4].map((h, i) => (
              <i key={i} className={`inline-block w-[2px] ${audio ? 'bg-amber' : 'bg-titanium/40'}`} style={{ height: audio ? h : 2 }} />
            ))}
          </span>
          Sound
        </button>
        <button type="button" className={`${toggle} flex-1 ${lanes ? on : off}`} aria-pressed={lanes} onClick={toggleLanes}>
          Lanes
        </button>
      </div>
    </div>
  );
}
