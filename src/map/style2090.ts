// The look of the ground in 2090: a quiet night map. The old road network is still there, but
// nothing drives on it any more, so it is drawn as the green corridors it has become.

import type { StyleSpecification, LayerSpecification } from 'maplibre-gl';

export const TILES_URL = 'https://tiles.openfreemap.org/planet';
const GLYPHS_URL = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

export const COLORS = {
  space: '#02040a',
  ocean: '#040a16',
  land: '#0a111e',
  landOffline: '#0f1a2c',
  coast: '#1b3a63',
};

const FONT = ['Noto Sans Regular'];
const SRC = 'omt';

function label(
  id: string,
  filter: unknown,
  size: unknown,
  color: string,
  extra: Record<string, unknown> = {},
  zoom: { min?: number; max?: number } = {},
): LayerSpecification {
  return {
    id,
    type: 'symbol',
    source: SRC,
    'source-layer': 'place',
    filter,
    ...(zoom.min != null ? { minzoom: zoom.min } : {}),
    ...(zoom.max != null ? { maxzoom: zoom.max } : {}),
    layout: {
      'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
      'text-font': FONT,
      'text-size': size,
      'text-max-width': 8,
      'text-letter-spacing': 0.06,
      ...extra,
    },
    paint: {
      'text-color': color,
      'text-halo-color': 'rgba(2,4,10,0.85)',
      'text-halo-width': 1.4,
    },
  } as LayerSpecification;
}

export function style2090(): StyleSpecification {
  const layers: LayerSpecification[] = [
    { id: 'background', type: 'background', paint: { 'background-color': COLORS.ocean } },
    {
      id: 'fallback-land',
      type: 'fill',
      source: 'fallback-land',
      paint: { 'fill-color': COLORS.landOffline, 'fill-antialias': true },
    },
    {
      id: 'fallback-coast',
      type: 'line',
      source: 'fallback-land',
      maxzoom: 5,
      paint: { 'line-color': COLORS.coast, 'line-width': 1, 'line-opacity': 0.7 },
    },
    {
      id: 'landcover',
      type: 'fill',
      source: SRC,
      'source-layer': 'landcover',
      filter: ['match', ['get', 'class'], ['wood', 'grass', 'farmland', 'wetland'], true, false],
      paint: {
        'fill-color': ['match', ['get', 'class'], 'wood', '#0b1c1a', 'wetland', '#0a1a20', '#0b171b'],
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 3, 0.5, 9, 0.8],
      },
    },
    {
      id: 'landuse',
      type: 'fill',
      source: SRC,
      'source-layer': 'landuse',
      filter: ['match', ['get', 'class'], ['residential', 'commercial', 'industrial', 'retail'], true, false],
      paint: { 'fill-color': '#0e1728', 'fill-opacity': 0.7 },
    },
    {
      id: 'park',
      type: 'fill',
      source: SRC,
      'source-layer': 'park',
      paint: { 'fill-color': '#0c221c', 'fill-opacity': 0.7 },
    },
    {
      id: 'water',
      type: 'fill',
      source: SRC,
      'source-layer': 'water',
      paint: { 'fill-color': COLORS.ocean },
    },
    {
      id: 'waterway',
      type: 'line',
      source: SRC,
      'source-layer': 'waterway',
      minzoom: 8,
      paint: { 'line-color': '#07142a', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.5, 14, 2.5] },
    },
    {
      id: 'aeroway',
      type: 'line',
      source: SRC,
      'source-layer': 'aeroway',
      minzoom: 10,
      paint: { 'line-color': '#16303a', 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 10, 1, 15, 22], 'line-opacity': 0.6 },
    },
    {
      id: 'boundary',
      type: 'line',
      source: SRC,
      'source-layer': 'boundary',
      filter: ['all', ['<=', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
      paint: { 'line-color': '#27405f', 'line-width': 0.8, 'line-opacity': 0.55, 'line-dasharray': [3, 2] },
    },
    // The old roads, now linear parks.
    {
      id: 'greenway-minor',
      type: 'line',
      source: SRC,
      'source-layer': 'transportation',
      minzoom: 12,
      filter: ['match', ['get', 'class'], ['minor', 'service', 'tertiary', 'secondary'], true, false],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#123a31',
        'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, 0.4, 16, 5, 18, 14],
        'line-opacity': 0.75,
      },
    },
    {
      id: 'greenway-major',
      type: 'line',
      source: SRC,
      'source-layer': 'transportation',
      minzoom: 5,
      filter: ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], true, false],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['interpolate', ['linear'], ['zoom'], 5, '#0f2c2a', 11, '#18503f', 15, '#1c5c47'],
        'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 5, 0.4, 10, 1.2, 14, 4, 18, 22],
        'line-opacity': 0.85,
      },
    },
    {
      id: 'rail',
      type: 'line',
      source: SRC,
      'source-layer': 'transportation',
      minzoom: 10,
      filter: ['==', ['get', 'class'], 'rail'],
      paint: { 'line-color': '#1a2a44', 'line-width': 0.8, 'line-opacity': 0.7 },
    },
    {
      id: 'building-flat',
      type: 'fill',
      source: SRC,
      'source-layer': 'building',
      minzoom: 12,
      maxzoom: 14,
      paint: { 'fill-color': '#141e31', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 12, 0, 13, 0.9] },
    },
    {
      id: 'building-3d',
      type: 'fill-extrusion',
      source: SRC,
      'source-layer': 'building',
      minzoom: 13.5,
      filter: ['!', ['has', 'hide_3d']],
      paint: {
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
        'fill-extrusion-color': [
          'interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 8],
          0, '#111a2c', 40, '#16233b', 150, '#1e3353', 400, '#2a4a78',
        ],
        'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, 0, 14.2, 0.94],
        'fill-extrusion-vertical-gradient': true,
      },
    },
    label('place-suburb', ['match', ['get', 'class'], ['suburb', 'neighbourhood', 'quarter'], true, false], 11, '#5d7396', { 'text-transform': 'uppercase', 'text-letter-spacing': 0.12 }, { min: 12 }),
    label('place-town', ['match', ['get', 'class'], ['town', 'village'], true, false], ['interpolate', ['linear'], ['zoom'], 8, 10, 14, 13], '#7890b4', {}, { min: 8.5 }),
    label('place-city', ['all', ['==', ['get', 'class'], 'city'], ['>', ['get', 'rank'], 3]], ['interpolate', ['linear'], ['zoom'], 5, 10, 12, 15], '#93a9cc', {}, { min: 5 }),
    label('place-city-large', ['all', ['==', ['get', 'class'], 'city'], ['<=', ['get', 'rank'], 3]], ['interpolate', ['linear'], ['zoom'], 3, 10.5, 10, 17], '#b4c6e4', {}, { min: 2.6 }),
    label('place-country', ['==', ['get', 'class'], 'country'], ['interpolate', ['linear'], ['zoom'], 1, 9.5, 5, 14], '#6f86ab', { 'text-transform': 'uppercase', 'text-letter-spacing': 0.18 }, { min: 1.2, max: 6.5 }),
  ];

  return {
    version: 8,
    name: 'New World 2090',
    glyphs: GLYPHS_URL,
    projection: { type: 'globe' },
    sources: {
      [SRC]: { type: 'vector', url: TILES_URL, attribution: '© <a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' },
      'fallback-land': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    sky: {
      'sky-color': '#03060d',
      'horizon-color': '#12305a',
      'fog-color': '#0a1424',
      'fog-ground-blend': 0.55,
      'horizon-fog-blend': 0.12,
      'sky-horizon-blend': 0.85,
      'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.85, 5, 0.6, 9, 0.15, 11, 0],
    },
    light: { anchor: 'viewport', color: '#a9c2ff', intensity: 0.32, position: [1.4, 220, 35] },
    layers,
  };
}
