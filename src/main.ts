import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import { App } from './app';

const app = new App();
// Handy when poking at the game from the browser console.
(window as unknown as { nw2090: App }).nw2090 = app;
