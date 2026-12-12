import { AnimatePresence, motion } from 'framer-motion';
import { useStore } from '../../state/store';

/** The threshold: what this is, and whether to come in with sound. */
export function Intro() {
  const entered = useStore((s) => s.entered);
  const enter = useStore((s) => s.enter);
  const setAudio = useStore((s) => s.setAudio);
  const button = 'pointer-events-auto px-4 py-3 text-[11px] uppercase tracking-[0.2em] transition-opacity';

  return (
    <AnimatePresence>
      {!entered && (
        <motion.div
          className="pointer-events-auto absolute inset-0 z-30 flex items-end bg-obsidian/70 p-6 sm:items-center sm:p-14"
          exit={{ opacity: 0 }}
          transition={{ duration: 0.9 }}
        >
          <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, ease: [0.2, 0.7, 0.2, 1] }} className="max-w-[640px]">
            <div className="label !text-amber">Orbital observatory · Station 01</div>
            <h1 className="mt-3 font-display text-[clamp(44px,11vw,128px)] font-extrabold uppercase leading-[0.82] tracking-[-0.03em] text-titanium">
              New
              <br />
              World
              <br />
              <span className="text-amber">2090</span>
            </h1>
            <p className="mt-6 max-w-[520px] text-[13px] leading-[1.7] text-titanium/75">
              Nobody drives. Every car flies, each in its own moving slot on a skylane, and one mind at the top of the spire issues every slot. Nothing has collided
              here in forty years. Look round the structure, then take a car across it and see what the same trip cost in 2026.
            </p>
            <div className="mt-7 flex flex-wrap gap-2">
              <button
                type="button"
                className={`${button} bg-amber font-medium text-obsidian hover:opacity-85`}
                onClick={() => {
                  setAudio(true);
                  enter();
                }}
              >
                Enter with sound
              </button>
              <button type="button" className={`${button} border border-hairline text-titanium/80 hover:border-amber hover:text-amber`} onClick={enter}>
                Enter silent
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
