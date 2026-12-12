import { useRef } from 'react';
import { DISTRICTS } from '../../lib/districts';
import { blip } from '../../lib/audio';
import { useStore } from '../../state/store';

/** The four districts as a ruled index. Click one, or scroll over the rail, to fly there. */
export function DistrictRail() {
  const current = useStore((s) => s.district);
  const goTo = useStore((s) => s.goTo);
  const step = useStore((s) => s.step);
  const lastWheel = useRef(0);

  return (
    <nav
      data-hud
      aria-label="Districts"
      className="pointer-events-auto flex gap-1.5 min-[900px]:flex-col min-[900px]:gap-0"
      onWheel={(e) => {
        const now = performance.now();
        if (now - lastWheel.current < 420 || Math.abs(e.deltaY) < 8) return;
        lastWheel.current = now;
        blip(700);
        step(e.deltaY > 0 ? 1 : -1);
      }}
    >
      {DISTRICTS.map((n, i) => {
        const on = i === current;
        return (
          <button
            key={n.id}
            type="button"
            aria-current={on}
            onClick={() => {
              blip(on ? 520 : 780);
              goTo(i);
            }}
            className={`group flex items-center gap-3 border border-hairline bg-obsidian/80 px-2.5 py-2 text-left transition-colors min-[900px]:border-0 min-[900px]:border-l min-[900px]:bg-transparent min-[900px]:py-2.5 min-[900px]:pl-3 ${
              on ? 'border-amber min-[900px]:border-amber' : 'hover:border-titanium/50'
            }`}
          >
            <span className={`readout text-[11px] ${on ? 'text-amber' : 'text-titanium/45'}`}>{n.code}</span>
            <span
              className={`hidden text-[11px] uppercase tracking-[0.16em] min-[900px]:inline ${on ? 'text-titanium' : 'text-titanium/45 group-hover:text-titanium/80'}`}
            >
              {n.name}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
