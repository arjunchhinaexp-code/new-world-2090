import { Map as MlMap, NavigationControl, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { feature } from 'topojson-client';
import land from 'world-atlas/land-110m.json';
import { COLORS, style2090 } from './style2090';

export interface MapHandle {
  map: MlMap;
  /** True once real map tiles have arrived; until then the bundled coarse land outline is shown. */
  tilesLoaded: () => boolean;
}

export function createMap(container: HTMLElement): MapHandle {
  setWorkerUrl(workerUrl);
  const map = new MlMap({
    container,
    style: style2090(),
    center: [12, 24],
    zoom: 1.7,
    minZoom: 0.8,
    maxZoom: 18.5,
    maxPitch: 85,
    attributionControl: { compact: true },
    canvasContextAttributes: { antialias: true },
    dragRotate: true,
    renderWorldCopies: false,
  });
  map.addControl(new NavigationControl({ visualizePitch: true, showZoom: true }), 'bottom-right');

  let live = false;
  map.on('load', () => {
    // Coarse coastlines bundled with the game, so the planet is never blank.
    const topo = land as unknown as Parameters<typeof feature>[0];
    const geo = feature(topo, (topo as any).objects.land);
    (map.getSource('fallback-land') as GeoJSONSource).setData(geo as any);
  });
  map.on('sourcedata', (e) => {
    if (live || e.sourceId !== 'omt' || !e.tile) return;
    live = true;
    // Real tiles carry the oceans as polygons, so the background becomes land.
    map.setPaintProperty('background', 'background-color', COLORS.land);
    map.setLayoutProperty('fallback-land', 'visibility', 'none');
  });
  return { map, tilesLoaded: () => live };
}
