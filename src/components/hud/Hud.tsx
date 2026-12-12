import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useStore } from '../../state/store';
import { DistrictPanel } from './DistrictPanel';
import { DistrictRail } from './DistrictRail';
import { Frame } from './Frame';
import { Intro } from './Intro';
import { Telemetry } from './Telemetry';
import { TransitConsole } from './TransitConsole';

function useWide(): boolean {
  const query = '(min-width: 900px)';
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

/**
 * Everything drawn over the world. The containers ignore the pointer so the scene behind can
 * always be orbited and zoomed; only the controls themselves take clicks.
 */
export function Hud() {
  const entered = useStore((s) => s.entered);
  const panel = useStore((s) => s.panel);
  const setPanel = useStore((s) => s.setPanel);
  const riding = useStore((s) => s.ride !== 'idle');
  const wide = useWide();
  const tab = (name: 'district' | 'transit', text: string) => (
    <button
      type="button"
      onClick={() => setPanel(name)}
      aria-pressed={panel === name}
      className={`pointer-events-auto flex-1 border px-2 py-2 text-[10px] uppercase tracking-[0.18em] ${
        panel === name ? 'border-amber bg-obsidian text-amber' : 'border-hairline bg-obsidian/80 text-titanium/60'
      }`}
    >
      {text}
    </button>
  );

  const title = (
    <div className="min-w-0" data-hud>
      <div className="label whitespace-nowrap !text-amber">
        Orbital observatory<span className="hidden sm:inline"> · Station 01</span>
      </div>
      <h1 className="mt-1 font-display text-[clamp(22px,4.4vw,56px)] font-extrabold uppercase leading-[0.86] tracking-[-0.03em] text-titanium">
        New World <span className="text-amber">2090</span>
      </h1>
    </div>
  );

  return (
    <div className="pointer-events-none absolute inset-0 z-10 select-none">
      <Frame />
      <Intro />
      {entered && (
        <motion.div className="pointer-events-none absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 1.1, delay: 0.3 }}>
          {wide ? (
            // Two columns that each fill the height: whatever does not fit scrolls inside its own
            // column, so nothing can ever be pushed over anything else.
            <div className="absolute inset-0 grid grid-cols-[minmax(0,1fr)_auto] gap-4 p-6 lg:p-8">
              <div className="flex min-h-0 flex-col justify-between gap-4">
                <div>
                  {title}
                  <div className="mt-6">{!riding && <DistrictRail />}</div>
                </div>
                <div className="pointer-events-auto min-h-0 w-fit overflow-y-auto">{!riding && <DistrictPanel />}</div>
              </div>
              <div className="flex min-h-0 flex-col items-end justify-between gap-3">
                <Telemetry />
                <div className="pointer-events-auto min-h-0 overflow-y-auto">
                  <TransitConsole />
                </div>
              </div>
              <div data-hud className="label absolute bottom-7 left-1/2 hidden -translate-x-1/2 whitespace-nowrap xl:block">
                {riding ? 'Drag to look round your car' : 'Drag to orbit · Scroll to zoom · ← → districts'}
              </div>
            </div>
          ) : (
            <div className="absolute inset-0 flex flex-col justify-between gap-3 p-4">
              <div className="flex items-start justify-between gap-3">
                {title}
                <Telemetry />
              </div>
              <div className="flex min-h-0 flex-col gap-2">
                {!riding && panel === 'district' && <DistrictRail />}
                <div className="pointer-events-auto min-h-0 max-h-[52vh] overflow-y-auto">{riding || panel === 'transit' ? <TransitConsole /> : <DistrictPanel />}</div>
                {!riding && (
                  <div className="flex gap-1.5">
                    {tab('district', 'Districts')}
                    {tab('transit', 'Transit')}
                  </div>
                )}
              </div>
            </div>
          )}
        </motion.div>
      )}
    </div>
  );
}
