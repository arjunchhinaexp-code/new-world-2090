import { useEffect } from 'react';
import { Scene } from './components/world/Scene';
import { Hud } from './components/hud/Hud';
import { setAmbient } from './lib/audio';
import { useStore } from './state/store';

export function App() {
  const audio = useStore((s) => s.audio);
  const step = useStore((s) => s.step);
  const entered = useStore((s) => s.entered);
  const riding = useStore((s) => s.ride === 'riding');

  useEffect(() => setAmbient(audio), [audio]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!entered || riding) return;
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'SELECT' || tag === 'INPUT') return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') step(1);
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') step(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [entered, riding, step]);

  return (
    <div className="fixed inset-0">
      <Scene />
      <Hud />
    </div>
  );
}
