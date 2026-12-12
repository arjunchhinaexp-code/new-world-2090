import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { METRES_PER_UNIT, NODES, nodeById, padOf } from '../../lib/districts';
import { TIME_WARP } from '../../lib/lanes';
import { phaseAt, positionAt, speedAt, type Phase, type Plan } from '../../lib/riders';
import { PARK_WALK_MIN, RUSH_KMH, formatMinutes, sky, today } from '../../lib/tripModel';
import { blip, setMotion } from '../../lib/audio';
import { world } from '../../lib/world';
import { useStore } from '../../state/store';
import { Vector3 } from 'three';

const PHASE_TEXT: Record<Phase, string> = {
  hold: 'Waiting on the pad for your gap',
  lift: 'Lifting off',
  climb: 'Climbing to join the lane',
  lane: 'In your slot',
  descend: 'Leaving the lane',
  land: 'Setting down',
  done: 'Arrived',
};

function Step({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-titanium/55">{label}</span>
      <span className="readout text-titanium/85">{value}</span>
    </div>
  );
}

const secs = (s: number) => (s < 90 ? `${Math.round(s)} s` : formatMinutes(s / 60));

/** Plan a trip between two places, compare it with 2026, and ride it. */
export function TransitConsole() {
  const from = useStore((s) => s.from);
  const to = useStore((s) => s.to);
  const setTrip = useStore((s) => s.setTrip);
  const stage = useStore((s) => s.ride);
  const setRide = useStore((s) => s.setRide);
  const [flown, setFlown] = useState<Plan | null>(null);
  const live = useRef<HTMLDivElement>(null);

  const a = nodeById(from);
  const b = nodeById(to);
  const old = useMemo(() => today(a, b), [a, b]);
  // A quote: what the mind would do if you left now. Nothing is reserved until you ride.
  const quote = useMemo(() => {
    const plan = world.mind.plan(padOf(from), padOf(to), world.t, false);
    return plan ? sky(plan) : null;
  }, [from, to]);
  const actual = useMemo(() => (flown ? sky(flown) : null), [flown]);
  const shown = stage === 'idle' ? quote : (actual ?? quote);

  const start = () => {
    const plan = world.mind.plan(padOf(from), padOf(to), world.t, true);
    if (!plan) return;
    world.ride = plan;
    setFlown(plan);
    setRide('riding');
    blip(990);
  };

  const finish = () => {
    setMotion(0);
    world.ride = null;
    setFlown(null);
    setRide('idle');
  };

  // Once you have arrived, your car is where you landed.
  const again = () => {
    finish();
    setTrip(to, from);
  };

  // Live ride readouts, written straight to the DOM.
  useEffect(() => {
    if (stage !== 'riding' || !flown) return;
    let raf = 0;
    const p = new Vector3();
    const total = flown.tArrive - flown.tRequest;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const root = live.current;
      if (!root) return;
      const t = Math.min(world.t, flown.tArrive);
      const phase = phaseAt(flown, t);
      const speed = phase === 'hold' ? 0 : speedAt(flown, t);
      positionAt(flown, t, p);
      const elapsed = (t - flown.tRequest) * TIME_WARP;
      const done = Math.min(1, (t - flown.tRequest) / total);
      const set = (key: string, text: string) => {
        const n = root.querySelector<HTMLElement>(`[data-ride="${key}"]`);
        if (n && n.textContent !== text) n.textContent = text;
      };
      const lane = phase === 'lane' ? ` ${String(flown.slot).padStart(3, '0')} · ${flown.lane.name}` : '';
      set('phase', PHASE_TEXT[phase] + lane);
      set('kmh', String(Math.round((speed * METRES_PER_UNIT * 3.6) / TIME_WARP)).padStart(3, '0'));
      set('alt', String(Math.round(p.y * METRES_PER_UNIT)).padStart(4, '0'));
      set('time', `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(Math.floor(elapsed % 60)).padStart(2, '0')}`);
      const ghost = Math.min(1, elapsed / 60 / old.totalMin);
      set('ghost', `${(ghost * 100).toFixed(ghost < 0.1 ? 1 : 0)}%`);
      root.querySelector<HTMLElement>('[data-bar="you"]')!.style.width = `${done * 100}%`;
      root.querySelector<HTMLElement>('[data-bar="ghost"]')!.style.width = `${Math.max(0.6, ghost * 100)}%`;
      setMotion(speed / flown.lane.speed);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [stage, flown, old.totalMin]);

  const ratio = shown ? old.totalMin / shown.totalMin : 0;
  const ghostAtArrival = actual ? Math.min(1, actual.totalMin / old.totalMin) : 0;

  return (
    <div data-hud className="plate pointer-events-auto w-full p-3.5 sm:p-4 min-[900px]:w-[372px]">
      <div className="flex items-baseline justify-between">
        <span className="label">Transit console</span>
        <span className="label text-emerald">{stage === 'riding' ? 'In flight' : stage === 'arrived' ? 'Arrived' : 'Ready'}</span>
      </div>

      {stage === 'idle' && (
        <div className="mt-2.5 grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          <label className="block">
            <span className="label">From</span>
            <select className="mt-1" value={from} onChange={(e) => setTrip(e.target.value, e.target.value === to ? from : to)}>
              {NODES.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            aria-label="Swap start and destination"
            onClick={() => setTrip(to, from)}
            className="mb-px h-[31px] border border-hairline px-2 text-amber transition-colors hover:border-amber"
          >
            ⇄
          </button>
          <label className="block">
            <span className="label">To</span>
            <select className="mt-1" value={to} onChange={(e) => setTrip(e.target.value === from ? to : from, e.target.value)}>
              {NODES.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {stage !== 'idle' && (
        <div className="mt-2 font-display text-[17px] font-semibold uppercase leading-tight tracking-tight text-titanium">
          {a.name} <span className="text-amber">→</span> {b.name}
        </div>
      )}

      {/* The comparison */}
      {shown && (
        <div className="mt-3 grid grid-cols-2 gap-px border border-hairline bg-hairline">
          <div className="bg-obsidian p-2.5">
            <div className="label">2026 · by road</div>
            <div className="mt-1 font-display text-[24px] font-extrabold leading-none text-titanium/80 sm:text-[27px]">{formatMinutes(old.totalMin)}</div>
          </div>
          <div className="bg-obsidian p-2.5">
            <div className="label text-amber">2090 · skylane</div>
            <div className="mt-1 font-display text-[24px] font-extrabold leading-none text-amber sm:text-[27px]">{formatMinutes(shown.totalMin)}</div>
          </div>
        </div>
      )}

      {stage === 'idle' && shown && (
        <>
          <div className="mt-2 flex h-1.5 gap-px">
            <motion.span className="bg-titanium/40" initial={false} animate={{ width: '100%' }} />
          </div>
          <div className="mt-px flex h-1.5">
            <motion.span
              className="bg-amber"
              initial={false}
              animate={{ width: `${Math.max(1.5, (shown.totalMin / old.totalMin) * 100)}%` }}
              transition={{ duration: 0.5, ease: 'easeOut' }}
            />
          </div>
          <p className="mt-2 text-[12px] text-titanium/80">
            <span className="text-amber">{ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1)}× quicker.</span> {formatMinutes(old.totalMin - shown.totalMin)} of the trip
            simply does not happen.
          </p>
          <details className="mt-2 border-t border-hairline pt-2 text-[11px]">
            <summary className="label cursor-pointer !text-titanium/70 hover:!text-amber">Show the working</summary>
            <div className="mt-2 grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <Step label={`Drive ${old.roadKm.toFixed(1)} km`} value={formatMinutes(old.driveMin)} />
                <Step label="Park, walk" value={`${PARK_WALK_MIN} min`} />
                {old.verticalMin > 0.5 && <Step label="Lifts, ramps" value={formatMinutes(old.verticalMin)} />}
                <p className="pt-1 text-[10px] leading-snug text-titanium/40">Rush hour at {RUSH_KMH} km/h over the same ground.</p>
              </div>
              <div className="space-y-1">
                <Step label="Wait for gap" value={secs(shown.holdS)} />
                <Step label="Lift, land" value={secs(shown.liftS)} />
                <Step label="Join, leave" value={secs(shown.joinS + shown.leaveS)} />
                <Step label={`Lane ${shown.laneKmh} km/h`} value={secs(shown.laneS)} />
                <p className="pt-1 text-[10px] leading-snug text-titanium/40">
                  {shown.km.toFixed(1)} km flown on the {shown.laneName.toLowerCase()}.
                </p>
              </div>
            </div>
          </details>
          <button
            type="button"
            onClick={start}
            className="sticky bottom-0 mt-3 w-full bg-amber px-3 py-2.5 text-[11px] font-medium uppercase tracking-[0.2em] text-obsidian transition-[filter] hover:brightness-90"
          >
            Ride this trip
          </button>
        </>
      )}

      {stage === 'riding' && (
        <div ref={live} className="mt-3">
          <div className="readout min-h-[18px] text-[12px] text-emerald" data-ride="phase">
            —
          </div>
          <div className="mt-2 grid grid-cols-3 gap-px border border-hairline bg-hairline">
            {[
              ['kmh', 'km/h'],
              ['alt', 'metres up'],
              ['time', 'elapsed'],
            ].map(([key, label]) => (
              <div key={key} className="bg-obsidian px-2 py-2">
                <div className="readout text-[17px] text-titanium" data-ride={key}>
                  —
                </div>
                <div className="label mt-0.5 !tracking-[0.1em]">{label}</div>
              </div>
            ))}
          </div>
          <div className="mt-3 space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="label w-[74px] shrink-0 !text-amber">You, 2090</span>
              <div className="h-1.5 flex-1 bg-white/10">
                <div className="h-full bg-amber" data-bar="you" style={{ width: 0 }} />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="label w-[74px] shrink-0">You, 2026</span>
              <div className="h-1.5 flex-1 bg-white/10">
                <div className="h-full bg-titanium/60" data-bar="ghost" style={{ width: 0 }} />
              </div>
              <span className="readout w-9 text-right text-[10px] text-titanium/60" data-ride="ghost">
                0%
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={finish}
            className="mt-3 w-full border border-hairline px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-titanium/80 transition-colors hover:border-amber hover:text-amber"
          >
            End ride
          </button>
        </div>
      )}

      {stage === 'arrived' && actual && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mt-3">
          <p className="text-[12px] leading-[1.6] text-titanium/80">
            Door to door in <span className="text-amber">{formatMinutes(actual.totalMin)}</span>, including {secs(actual.holdS)} waiting for a gap. In 2026 you would
            be <span className="text-titanium">{(ghostAtArrival * 100).toFixed(ghostAtArrival < 0.1 ? 1 : 0)}%</span> of the way there, with{' '}
            {formatMinutes(old.totalMin - actual.totalMin)} still to go.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={again}
              className="bg-amber px-3 py-2.5 text-[10px] font-medium uppercase tracking-[0.18em] text-obsidian transition-opacity hover:opacity-85"
            >
              Plan the way back
            </button>
            <button
              type="button"
              onClick={() => {
                finish();
                setTrip(to, from === to ? 'basin' : from);
              }}
              className="border border-hairline px-3 py-2.5 text-[10px] uppercase tracking-[0.18em] text-titanium/80 transition-colors hover:border-amber hover:text-amber"
            >
              Somewhere else
            </button>
          </div>
        </motion.div>
      )}
    </div>
  );
}
