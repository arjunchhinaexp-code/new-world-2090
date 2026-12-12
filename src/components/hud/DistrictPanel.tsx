import { AnimatePresence, motion } from 'framer-motion';
import { DISTRICTS } from '../../lib/districts';
import { useStore } from '../../state/store';

/** What the observatory knows about the district the camera is on. */
export function DistrictPanel() {
  const index = useStore((s) => s.district);
  const setTrip = useStore((s) => s.setTrip);
  const from = useStore((s) => s.from);
  const setPanel = useStore((s) => s.setPanel);
  const n = DISTRICTS[index];
  const d = n.district!;

  return (
    <div data-hud className="plate pointer-events-auto w-full overflow-hidden p-3.5 sm:p-4 min-[900px]:w-[372px]">
      <AnimatePresence mode="wait">
        <motion.div
          key={n.id}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.28, ease: [0.2, 0.7, 0.2, 1] }}
        >
          <div className="flex items-baseline justify-between">
            <span className="label">
              District {n.code} / {String(DISTRICTS.length).padStart(2, '0')}
            </span>
            <span className="label text-amber">{d.role}</span>
          </div>
          <h2 className="mt-1.5 font-display text-[26px] font-extrabold uppercase leading-[0.95] tracking-tight text-titanium sm:text-[32px]">{n.name}</h2>
          <p className="mt-2.5 text-[12px] leading-[1.6] text-titanium/70">{d.blurb}</p>
          <dl className="mt-3 grid grid-cols-3 gap-px border border-hairline bg-hairline">
            {d.facts.map(([k, v]) => (
              <div key={k} className="bg-obsidian px-2 py-2">
                <dt className="label !tracking-[0.1em]">{k}</dt>
                <dd className="readout mt-1 text-[12px] text-titanium">{v}</dd>
              </div>
            ))}
          </dl>
          <button
            type="button"
            disabled={from === n.id}
            onClick={() => {
              setTrip(from, n.id);
              setPanel('transit');
            }}
            className="mt-3 w-full border border-hairline px-3 py-2 text-left text-[10px] uppercase tracking-[0.16em] text-titanium/80 transition-colors hover:border-amber hover:text-amber disabled:opacity-40 disabled:hover:border-hairline disabled:hover:text-titanium/80"
          >
            {from === n.id ? 'Your car is parked here' : `Set as destination  →`}
          </button>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
