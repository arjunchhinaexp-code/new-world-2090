import { create } from 'zustand';
import { DISTRICTS } from '../lib/districts';

export type RideStage = 'idle' | 'riding' | 'arrived';

interface State {
  entered: boolean;
  district: number;
  /** Bumped whenever the camera should fly to the current district, even if it has not changed. */
  flight: number;
  from: string;
  to: string;
  ride: RideStage;
  audio: boolean;
  lanesVisible: boolean;
  panel: 'district' | 'transit';
  enter(): void;
  goTo(index: number): void;
  step(delta: number): void;
  setTrip(from: string, to: string): void;
  setRide(stage: RideStage): void;
  setAudio(on: boolean): void;
  toggleLanes(): void;
  setPanel(p: 'district' | 'transit'): void;
}

export const useStore = create<State>((set, get) => ({
  entered: false,
  district: 1,
  flight: 0,
  from: 'basin',
  to: 'crown',
  ride: 'idle',
  audio: false,
  lanesVisible: true,
  panel: 'district',
  enter: () => set({ entered: true, flight: get().flight + 1 }),
  goTo: (index) => {
    const n = DISTRICTS.length;
    set({ district: ((index % n) + n) % n, flight: get().flight + 1, panel: 'district' });
  },
  step: (delta) => get().goTo(get().district + delta),
  setTrip: (from, to) => set({ from, to }),
  setRide: (ride) => set({ ride }),
  setAudio: (audio) => set({ audio }),
  toggleLanes: () => set({ lanesVisible: !get().lanesVisible }),
  setPanel: (panel) => set({ panel }),
}));
