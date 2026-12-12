import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/syne/600.css';
import '@fontsource/syne/800.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import './index.css';
import { App } from './App';
import { world } from './lib/world';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Handy when poking at the world from the browser console.
(window as unknown as { nw2090: typeof world }).nw2090 = world;
